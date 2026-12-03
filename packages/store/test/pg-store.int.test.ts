/**
 * Runs the store contract against a real PostgreSQL 17, each store in its own throwaway schema.
 * Skipped unless RUN_DB_TESTS=1. Uses TEST_DATABASE_URL, else DATABASE_URL (from the root .env):
 *   npm run test:db -w @haunting/store
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { createPgBudget, createPgStore, createStable, pgTypes, type RankingStore } from "../src";
import { runStoreContract } from "./contract";
import { makeSnapshot, META } from "./helpers";

const enabled = process.env.RUN_DB_TESTS === "1";
const envFile = new URL("../../../.env", import.meta.url);
if (enabled && existsSync(envFile)) process.loadEnvFile(envFile);
const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";

const schemas: string[] = [];
const pools: pg.Pool[] = [];

function newSchema(): string {
  const s = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  schemas.push(s);
  return s;
}

function newPool(options?: string): pg.Pool {
  const p = new pg.Pool({ connectionString: url, max: 3, types: pgTypes, ...(options ? { options } : {}) });
  pools.push(p);
  return p;
}

async function open(extra: { beforeSwap?: () => Promise<void>; schema?: string; pool?: pg.Pool } = {}): Promise<RankingStore> {
  return createPgStore({ pool: extra.pool ?? newPool(), schema: extra.schema ?? newSchema(), ownsPool: false, beforeSwap: extra.beforeSwap });
}

async function tablesIn(schema: string): Promise<string[]> {
  const { rows } = await newPool().query("select table_name from information_schema.tables where table_schema = $1 order by 1", [schema]);
  return rows.map((r) => String(r.table_name));
}

describe.skipIf(!enabled)("PostgreSQL store", () => {
  afterAll(async () => {
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    for (const s of schemas) await admin.query(`drop schema if exists "${s}" cascade`);
    await admin.end();
    for (const p of pools) await p.end().catch(() => undefined);
  }, 60_000);

  it("is PostgreSQL 17, the version Amplify runs", async () => {
    const { rows } = await newPool().query("show server_version_num");
    expect(Math.floor(Number(rows[0]?.server_version_num) / 10_000)).toBe(17);
  });

  runStoreContract("postgres", () => open(), { timeoutMs: 30_000 });

  it("keeps the previous rankings live when the database fails mid-publish", { timeout: 30_000 }, async () => {
    let fail = false;
    const s = await open({
      beforeSwap: async () => {
        if (fail) throw new Error("simulated failure after the _next tables were filled");
      },
    });
    const first = makeSnapshot(90, 0);
    const meta = await s.publish(first, META);
    fail = true;
    await expect(s.publish(makeSnapshot(40, 3), { ...META, runId: 2 })).rejects.toThrow(/simulated/);
    expect(await s.published()).toEqual(meta);
    for (const b of first.buildings) expect(await s.getBuilding(b.bbl)).toEqual(b);
    fail = false;
    await expect(s.publish(makeSnapshot(40, 3), { ...META, runId: 2 })).resolves.toMatchObject({ runId: 2 });
  });

  it("leaves no _next tables behind, after a success or a failure, and keeps index names stable", { timeout: 30_000 }, async () => {
    const schema = newSchema();
    const s = await open({ schema });
    await s.publish(makeSnapshot(), META);
    await s.publish(makeSnapshot(), { ...META, runId: 2 });
    await s.publish(makeSnapshot(), { ...META, runId: 3, windowEnd: "bad" }).catch(() => undefined);
    let fail = true;
    const failing = await open({ schema, beforeSwap: async () => { if (fail) throw new Error("boom"); } });
    await failing.publish(makeSnapshot(), { ...META, runId: 4 }).catch(() => undefined);
    fail = false;
    expect(await tablesIn(schema)).toEqual(["building_metric", "nta_summary", "ranking_meta", "refresh_run", "summary_budget"]);
    const { rows } = await newPool().query("select indexname from pg_indexes where schemaname = $1 order by 1", [schema]);
    expect(rows.map((r) => r.indexname)).toEqual([
      "building_metric_nta_score",
      "building_metric_pkey",
      "nta_summary_pkey",
      "ranking_meta_pkey",
      "refresh_run_pkey",
      "refresh_run_status_id",
      "summary_budget_pkey",
    ]);
  });

  it("refuses a publish while another holds the lock, and a dropped connection frees it", { timeout: 30_000 }, async () => {
    const schema = newSchema();
    const s = await open({ schema });
    const holder = new pg.Client({ connectionString: url });
    await holder.connect();
    await holder.query("select pg_advisory_lock(hashtext($1))", [`${schema}.publish`]);
    await expect(s.publish(makeSnapshot(), META)).rejects.toThrow(/in progress/);
    await holder.end(); // as if the Lambda holding it were killed
    await expect(s.publish(makeSnapshot(), META)).resolves.toMatchObject({ runId: 1 });
  });

  it("lets only one of two concurrent publishes through", { timeout: 30_000 }, async () => {
    const schema = newSchema();
    let releaseFirst!: () => void;
    const firstWaits = new Promise<void>((r) => (releaseFirst = r));
    const a = await open({ schema, beforeSwap: () => firstWaits });
    const b = await open({ schema });
    const first = a.publish(makeSnapshot(), META);
    // Wait until the first publish holds the lock (its _next tables exist), then start the second.
    for (let i = 0; i < 100 && !(await tablesIn(schema)).includes("ranking_meta_next"); i++) await new Promise((r) => setTimeout(r, 50));
    await expect(b.publish(makeSnapshot(40, 3), { ...META, runId: 2 })).rejects.toThrow(/in progress/);
    releaseFirst();
    await expect(first).resolves.toMatchObject({ runId: 1 });
    expect((await b.published())?.runId).toBe(1);
  });

  it("round-trips civil dates unchanged, whatever the session's time zone and date style", { timeout: 30_000 }, async () => {
    // UTC+14 and a day-first date style: a Date round-trip or a plain ::text cast would both show here.
    const pool = newPool("-c TimeZone=Pacific/Kiritimati -c DateStyle=SQL,DMY");
    const s = await open({ pool });
    const meta = { ...META, windowStart: "2024-02-29", windowEnd: "2027-02-28" };
    await s.publish(makeSnapshot(), meta);
    expect(await s.published()).toMatchObject({ windowStart: "2024-02-29", windowEnd: "2027-02-28" });
    const id = await s.startRun({ startedAt: "2026-12-31T23:30:00.000Z", formulaVersion: "v1:test", windowStart: "2023-12-31", windowEnd: "2026-12-31" });
    await s.finishRun(id, { finishedAt: "2027-01-01T00:10:00.000Z", status: "succeeded", sourceAsOf: {}, rowCounts: {}, error: null });
    expect(await s.lastSuccessfulRun()).toMatchObject({
      startedAt: "2026-12-31T23:30:00.000Z",
      finishedAt: "2027-01-01T00:10:00.000Z",
      windowStart: "2023-12-31",
      windowEnd: "2026-12-31",
    });
  });

  it("creates the same stable tables as the migration files", { timeout: 30_000 }, async () => {
    const fromMigrations = newSchema();
    const fromCode = newSchema();
    const pool = newPool();
    const dir = new URL("../../../migrations/", import.meta.url);
    const files = readdirSync(dir).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const sql = readFileSync(new URL(f, dir), "utf8").replace(/\bhaunting\b(?=[.;\s])/g, fromMigrations);
      await pool.query(sql);
    }
    for (const ddl of [`create schema "${fromCode}"`, ...createStable(fromCode)]) await pool.query(ddl);
    const describe = async (schema: string) =>
      (
        await pool.query(
          `select table_name, column_name, data_type, is_nullable, is_identity, coalesce(column_default, '') as column_default
           from information_schema.columns where table_schema = $1 order by table_name, ordinal_position`,
          [schema],
        )
      ).rows;
    const indexes = async (schema: string) =>
      (await pool.query("select indexname, replace(indexdef, $1, 'S') as def from pg_indexes where schemaname = $1 order by 1", [schema])).rows;
    expect(await describe(fromMigrations)).toEqual(await describe(fromCode));
    const norm = (rows: { indexname: string; def: string }[], schema: string) => rows.map((r) => ({ ...r, def: r.def.replaceAll(`"${schema}"`, "S").replaceAll(schema, "S") }));
    expect(norm(await indexes(fromMigrations), fromMigrations)).toEqual(norm(await indexes(fromCode), fromCode));
  });

  it("spends the summary budget exactly up to the limit, even with concurrent callers", { timeout: 30_000 }, async () => {
    const schema = newSchema();
    await (await open({ schema })).ensureSchema();
    const budget = createPgBudget({ pool: newPool(), schema });
    const results = await Promise.all(Array.from({ length: 25 }, () => budget.trySpend("2026-12-01", 10)));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await budget.trySpend("2026-12-01", 10)).toBe(false);
    expect(await budget.trySpend("2026-12-02", 10)).toBe(true);
    const { rows } = await newPool().query(`select to_char(day, 'YYYY-MM-DD') as day, calls from "${schema}".summary_budget order by day`);
    expect(rows).toEqual([{ day: "2026-12-01", calls: 10 }, { day: "2026-12-02", calls: 1 }]);
  });

  it("publishes 172,630 buildings, and reports the time", { timeout: 300_000 }, async () => {
    const s = await open();
    const snap = makeSnapshot(172_630);
    const t0 = performance.now();
    await s.publish(snap, META);
    const secs = (performance.now() - t0) / 1000;
    console.log(`publish 172,630 buildings to local PostgreSQL 17: ${secs.toFixed(1)} s`);
    for (const i of [0, 12_345, 99_999, 172_629]) expect(await s.getBuilding(snap.buildings[i]!.bbl)).toEqual(snap.buildings[i]);
  });
});
