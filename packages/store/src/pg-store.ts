/** PostgreSQL RankingStore (aws-platform task 2). Amplify's backend database runs PostgreSQL 17. */
import type pg from "pg";
import {
  assertCivilDate,
  BUILDING_COLUMNS,
  buildingToRow,
  InvalidRowError,
  NEIGHBORHOOD_COLUMNS,
  neighborhoodToRow,
  rowToBuilding,
  rowToNeighborhood,
  validateBuilding,
  validateNeighborhood,
} from "./rows";
import { assertSchemaName, createStable, createSwapped, dropNextStatement, qualified, swapStatements } from "./schema";
import { createPool, dbConfigFromEnv, type PoolOptions } from "./pg-pool";
import { createPgBudget, type SummaryBudget } from "./budget";
import { MAX_TOP, type NewRun, type PublishedRanking, type RankingSnapshot, type RankingStore, type RefreshRun, type RunOutcome } from "./types";

export interface PgStoreOptions {
  pool: pg.Pool;
  /** Default "haunting". Tests pass a throwaway schema. */
  schema: string;
  /** Close the pool on `close()`. Default true. */
  ownsPool?: boolean;
  /** Rows per insert statement. Default 5,000. */
  batchSize?: number;
  /** Longest the swap waits for readers' locks before giving up. Default 15 s. */
  swapLockTimeoutMs?: number;
  /** Tests only: runs after the _next tables are filled, just before the swap. */
  beforeSwap?: () => Promise<void>;
}

/** Postgres array types for `unnest`, in BUILDING_COLUMNS and NEIGHBORHOOD_COLUMNS order. */
const BUILDING_TYPES = ["text", "text", "integer", "text", "text", "integer", "integer", "integer", "integer", "integer", "float8", "text", "integer", "integer", "float8"];
const NEIGHBORHOOD_TYPES = ["text", "text", "text", "integer", "float8", "boolean"];

/** `INSERT ... SELECT * FROM unnest($1::t[], ...)`: one parameter per column, however many rows. */
function unnestInsert(table: string, columns: readonly string[], types: string[]): string {
  const params = types.map((t, i) => `$${i + 1}::${t}[]`).join(", ");
  return `insert into ${table} (${columns.join(", ")}) select * from unnest(${params})`;
}

/** Row-major rows → one array per column. */
function toColumns(rows: unknown[][], width: number): unknown[][] {
  const cols: unknown[][] = Array.from({ length: width }, () => new Array(rows.length));
  rows.forEach((row, r) => row.forEach((v, c) => ((cols[c] as unknown[])[r] = v)));
  return cols;
}

// Dates come back as text no matter how the pool parses `date`, and in ISO form whatever the session's DateStyle.
const civil = (col: string) => `to_char(${col}, 'YYYY-MM-DD') as ${col}`;
// Instants come back as epoch milliseconds, so neither DateStyle nor the session's time zone can change them.
const instant = (col: string) => `(extract(epoch from ${col}) * 1000)::bigint as ${col}`;
const iso = (ms: unknown): string => new Date(Number(ms)).toISOString();

/**
 * Before the first publish, the ranking tables don't exist yet (on Amplify the migration makes only the stable ones).
 * Reads then mean "nothing published", not a database failure.
 */
async function orEmpty<T>(read: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if ((err as { code?: unknown }).code === "42P01") return empty; // undefined_table
    throw err;
  }
}

export function createPgStore(opts: PgStoreOptions): RankingStore {
  const schema = assertSchemaName(opts.schema);
  const { pool } = opts;
  const batchSize = opts.batchSize ?? 5000;
  const T = {
    building: qualified(schema, "building_metric"),
    neighborhood: qualified(schema, "nta_summary"),
    meta: qualified(schema, "ranking_meta"),
    run: qualified(schema, "refresh_run"),
  };
  const NEXT = {
    building: qualified(schema, "building_metric_next"),
    neighborhood: qualified(schema, "nta_summary_next"),
    meta: qualified(schema, "ranking_meta_next"),
  };
  const lockKey = `${schema}.publish`;

  async function ensureSchema(q: pg.Pool | pg.PoolClient = pool) {
    // CREATE SCHEMA needs CREATE on the database even with IF NOT EXISTS, and on Amplify the migration
    // already made it. So only create it when it's missing.
    const { rowCount } = await q.query("select 1 from pg_namespace where nspname = $1", [schema]);
    if (rowCount === 0) await q.query(`create schema "${schema}"`);
    for (const ddl of [...createStable(schema), ...createSwapped(schema, "")]) await q.query(ddl);
  }

  async function insertBatches(client: pg.PoolClient, table: string, columns: readonly string[], types: string[], rows: unknown[][]) {
    const sql = unnestInsert(table, columns, types);
    for (let i = 0; i < rows.length; i += batchSize) {
      await client.query(sql, toColumns(rows.slice(i, i + batchSize), columns.length));
    }
  }

  async function countRows(client: pg.PoolClient, table: string): Promise<number> {
    const { rows } = await client.query(`select count(*)::integer as n from ${table}`);
    return Number(rows[0]?.n);
  }

  function validate(snapshot: RankingSnapshot, meta: Omit<PublishedRanking, "publishedAt">) {
    assertCivilDate(meta.windowStart, "windowStart");
    assertCivilDate(meta.windowEnd, "windowEnd");
    const seen = new Set<string>();
    for (const b of snapshot.buildings) {
      validateBuilding(b);
      if (seen.has(b.bbl)) throw new InvalidRowError(`Duplicate building ${b.bbl}`);
      seen.add(b.bbl);
    }
    seen.clear();
    for (const n of snapshot.neighborhoods) {
      validateNeighborhood(n);
      if (seen.has(n.ntaCode)) throw new InvalidRowError(`Duplicate neighborhood ${n.ntaCode}`);
      seen.add(n.ntaCode);
    }
  }

  const store: RankingStore = {
    ensureSchema: () => ensureSchema(),

    async publish(snapshot, meta) {
      // Validate everything before touching the database, so bad input never reaches it.
      validate(snapshot, meta);
      // One connection for the whole publish: the advisory lock belongs to its session,
      // and PostgreSQL releases it if the process dies and the connection drops.
      const client = await pool.connect();
      let locked = false;
      let broken: Error | undefined;
      try {
        const { rows } = await client.query("select pg_try_advisory_lock(hashtext($1)) as got", [lockKey]);
        if (rows[0]?.got !== true) throw new Error("Another publish is in progress");
        locked = true;
        await ensureSchema(client);
        await client.query(dropNextStatement(schema)); // leftovers from a crashed run
        for (const ddl of createSwapped(schema, "_next")) await client.query(ddl);
        // The slow load runs outside a transaction: Amplify ends a transaction left idle for 10 minutes.
        await insertBatches(client, NEXT.building, BUILDING_COLUMNS, BUILDING_TYPES, snapshot.buildings.map(buildingToRow));
        await insertBatches(client, NEXT.neighborhood, NEIGHBORHOOD_COLUMNS, NEIGHBORHOOD_TYPES, snapshot.neighborhoods.map(neighborhoodToRow));
        const publishedAt = new Date().toISOString();
        await client.query(
          `insert into ${NEXT.meta} (id, run_id, formula_version, window_start, window_end, source_as_of, published_at)
           values (1, $1, $2, $3::date, $4::date, $5::jsonb, $6::timestamptz)`,
          [meta.runId, meta.formulaVersion, meta.windowStart, meta.windowEnd, JSON.stringify(meta.sourceAsOf), publishedAt],
        );
        // Check that what landed matches what was sent, before it goes live.
        const nb = await countRows(client, NEXT.building);
        const nn = await countRows(client, NEXT.neighborhood);
        if (nb !== snapshot.buildings.length || nn !== snapshot.neighborhoods.length) {
          throw new Error(`Row count mismatch after insert: buildings ${nb}/${snapshot.buildings.length}, neighborhoods ${nn}/${snapshot.neighborhoods.length}`);
        }
        await opts.beforeSwap?.();
        await client.query("begin");
        try {
          await client.query(`set local lock_timeout = ${Math.max(1, Math.round(opts.swapLockTimeoutMs ?? 15_000))}`);
          for (const sql of swapStatements(schema)) await client.query(sql);
          await client.query("commit");
        } catch (err) {
          await client.query("rollback").catch(() => undefined);
          throw err;
        }
        return { ...meta, sourceAsOf: { ...meta.sourceAsOf }, publishedAt };
      } catch (err) {
        // Live tables are untouched unless the swap committed; remove the half-built copies.
        if (locked) await client.query(dropNextStatement(schema)).catch((e: Error) => (broken = e));
        throw err;
      } finally {
        if (locked && !broken) await client.query("select pg_advisory_unlock(hashtext($1))", [lockKey]).catch((e: Error) => (broken = e));
        // A connection in an unknown state is destroyed, not returned to the pool; that also drops the lock.
        client.release(broken);
      }
    },

    async startRun(run: NewRun) {
      assertCivilDate(run.windowStart, "windowStart");
      assertCivilDate(run.windowEnd, "windowEnd");
      await ensureSchema(); // the migration makes it on Amplify; locally the first run may come first
      const { rows } = await pool.query(
        `insert into ${T.run} (started_at, status, formula_version, window_start, window_end)
         values ($1::timestamptz, 'running', $2, $3::date, $4::date) returning id`,
        [run.startedAt, run.formulaVersion, run.windowStart, run.windowEnd],
      );
      return Number(rows[0]?.id);
    },

    async finishRun(id: number, o: RunOutcome) {
      const { rowCount } = await pool.query(
        `update ${T.run} set finished_at = $1::timestamptz, status = $2, source_as_of = $3::jsonb, row_counts = $4::jsonb, error = $5 where id = $6`,
        [o.finishedAt, o.status, JSON.stringify(o.sourceAsOf), JSON.stringify(o.rowCounts), o.error, id],
      );
      if (rowCount !== 1) throw new Error(`No refresh run ${id}`);
    },

    async lastSuccessfulRun() {
      const rows = await orEmpty(async () => (await pool.query(
        `select id, ${instant("started_at")}, ${instant("finished_at")}, status, formula_version, ${civil("window_start")}, ${civil("window_end")}, source_as_of, row_counts, error
         from ${T.run} where status = 'succeeded' order by id desc limit 1`,
      )).rows, []);
      const r = rows[0];
      if (!r) return null;
      return {
        id: Number(r.id),
        startedAt: iso(r.started_at),
        finishedAt: r.finished_at === null ? null : iso(r.finished_at),
        status: r.status,
        formulaVersion: r.formula_version,
        windowStart: r.window_start,
        windowEnd: r.window_end,
        sourceAsOf: r.source_as_of ?? {},
        rowCounts: r.row_counts ?? {},
        error: r.error ?? null,
      } satisfies RefreshRun;
    },

    async published() {
      const sql = `select run_id, formula_version, ${civil("window_start")}, ${civil("window_end")}, source_as_of, ${instant("published_at")} from ${T.meta} where id = 1`;
      const rows = await orEmpty(async () => (await pool.query(sql)).rows, []);
      const r = rows[0];
      if (!r) return null;
      return {
        runId: Number(r.run_id),
        formulaVersion: String(r.formula_version),
        windowStart: r.window_start,
        windowEnd: r.window_end,
        sourceAsOf: r.source_as_of,
        publishedAt: iso(r.published_at),
      };
    },

    async getBuilding(bbl: string) {
      const rows = await orEmpty(async () => (await pool.query(`select ${BUILDING_COLUMNS.join(", ")} from ${T.building} where bbl = $1`, [bbl])).rows, []);
      return rows[0] ? rowToBuilding(rows[0]) : null;
    },

    async getNeighborhood(ntaCode: string) {
      const rows = await orEmpty(async () => (await pool.query(`select ${NEIGHBORHOOD_COLUMNS.join(", ")} from ${T.neighborhood} where nta_code = $1`, [ntaCode])).rows, []);
      return rows[0] ? rowToNeighborhood(rows[0]) : null;
    },

    async topInNeighborhood(ntaCode: string, limit: number) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_TOP) throw new RangeError(`limit must be 1 to ${MAX_TOP}`);
      const sql = `select ${BUILDING_COLUMNS.join(", ")} from ${T.building}
         where nta_code = $1 and status = 'ranked' order by score desc, bbl limit $2`;
      const rows = await orEmpty(async () => (await pool.query(sql, [ntaCode, limit])).rows, []);
      return rows.map(rowToBuilding);
    },

    async close() {
      if (opts.ownsPool ?? true) await pool.end();
    },
  };
  return store;
}

/** The store the refresh uses: pool and schema from the environment (`dbConfigFromEnv`). */
export async function createStoreFromEnv(env: NodeJS.ProcessEnv = process.env, poolOptions: PoolOptions = {}): Promise<RankingStore> {
  const config = dbConfigFromEnv(env);
  return createPgStore({ pool: await createPool(config, poolOptions), schema: config.schema });
}

/** What the web app uses: rankings and the summary budget over one small pool (aws-platform Requirement 2.7). */
export interface Database {
  rankings: RankingStore;
  budget: SummaryBudget;
  close(): Promise<void>;
}

export async function openDatabaseFromEnv(env: NodeJS.ProcessEnv = process.env, poolOptions: PoolOptions = {}): Promise<Database> {
  const config = dbConfigFromEnv(env);
  const pool = await createPool(config, poolOptions);
  return {
    rankings: createPgStore({ pool, schema: config.schema, ownsPool: false }),
    budget: createPgBudget({ pool, schema: config.schema }),
    close: () => pool.end(),
  };
}
