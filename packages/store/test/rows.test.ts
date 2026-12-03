import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { BuildingMetric, RankStatus } from "@haunting/core";
import {
  assertSchemaName,
  BUILDING_COLUMNS,
  buildingToRow,
  createStable,
  createSwapped,
  dropNextStatement,
  InvalidRowError,
  NEIGHBORHOOD_COLUMNS,
  neighborhoodToRow,
  rowToBuilding,
  rowToNeighborhood,
  swapStatements,
  SWAPPED_TABLES,
  validateBuilding,
} from "../src";

const count = fc.nat(10_000);
const buildingArb: fc.Arbitrary<BuildingMetric> = fc
  .record({
    bbl: fc.stringMatching(/^[1-5]\d{9}$/),
    address: fc.string({ maxLength: 60 }),
    unitsRes: fc.integer({ min: 3, max: 3000 }),
    ntaCode: fc.option(fc.stringMatching(/^[A-Z]{2}\d{4}$/), { nil: null }),
    ntaName: fc.option(fc.string({ maxLength: 60 }), { nil: null }),
    violations: fc.record({ a: count, b: count, c: count }),
    complaints: count,
    evictions: count,
    score: fc.double({ min: 0, max: 1e6, noNaN: true, noDefaultInfinity: true }),
    status: fc.constantFrom<RankStatus>("ranked", "small_neighborhood", "non_residential_nta", "unknown_tract", "no_tract"),
    neighborhoodCount: fc.option(fc.integer({ min: 1, max: 5000 }), { nil: null }),
    rank: fc.integer({ min: 1, max: 5000 }),
    moreHauntedThan: fc.double({ min: 0, max: 0.999, noNaN: true }),
  })
  .map((b) => ({
    ...b,
    rank: b.status === "ranked" ? b.rank : null,
    moreHauntedThan: b.status === "ranked" ? b.moreHauntedThan : null,
  }));

/** A DB row as node-postgres returns it: column name → value. */
const asDbRow = (values: unknown[]) => Object.fromEntries(BUILDING_COLUMNS.map((c, i) => [c, values[i]]));

describe("building rows", () => {
  it("round-trips every valid building exactly", () => {
    fc.assert(
      fc.property(buildingArb, (b) => {
        validateBuilding(b);
        expect(rowToBuilding(asDbRow(buildingToRow(b)))).toEqual(b);
      }),
    );
  });

  it("produces one value per column", () => {
    fc.assert(
      fc.property(buildingArb, (b) => {
        expect(buildingToRow(b)).toHaveLength(BUILDING_COLUMNS.length);
      }),
    );
  });

  it("clips text to 255 characters instead of failing the whole publish", () => {
    fc.assert(
      fc.property(buildingArb, fc.string({ minLength: 256, maxLength: 400 }), (b, long) => {
        const row = buildingToRow({ ...b, address: long });
        expect((row[1] as string).length).toBe(255);
      }),
    );
  });

  it("rejects buildings the database would refuse or the UI would misread", () => {
    const ok = fc.sample(buildingArb, 1)[0] as BuildingMetric;
    const bad: Partial<BuildingMetric>[] = [
      { bbl: "0" },
      { unitsRes: 0 },
      { complaints: -1 },
      { violations: { a: 1.5, b: 0, c: 0 } },
      { score: Number.NaN },
      { score: -1 },
      { status: "haunted" as RankStatus },
      { status: "ranked", rank: null },
      { status: "no_tract", rank: 3 },
      { moreHauntedThan: 1 },
      { ntaCode: "TOO-LONG-CODE" },
    ];
    for (const patch of bad) expect(() => validateBuilding({ ...ok, ...patch } as BuildingMetric)).toThrow(InvalidRowError);
  });
});

describe("neighborhood rows", () => {
  it("round-trips, with ranked as a boolean column", () => {
    fc.assert(
      fc.property(
        fc.record({
          ntaCode: fc.stringMatching(/^[A-Z]{2}\d{4}$/),
          ntaName: fc.string({ maxLength: 60 }),
          borough: fc.constantFrom("1", "2", "3", "4", "5"),
          count: fc.nat(5000),
          medianScore: fc.double({ min: 0, max: 1e6, noNaN: true, noDefaultInfinity: true }),
          ranked: fc.boolean(),
        }),
        (n) => {
          const row = neighborhoodToRow(n);
          expect(typeof row[5]).toBe("boolean");
          expect(rowToNeighborhood(Object.fromEntries(NEIGHBORHOOD_COLUMNS.map((c, i) => [c, row[i]])))).toEqual(n);
        },
      ),
    );
  });
});

describe("schema", () => {
  const identArb = fc.stringMatching(/^[a-z][a-z0-9_]{0,39}$/);

  it("accepts only safe schema names", () => {
    fc.assert(fc.property(identArb, (s) => {
      expect(assertSchemaName(s)).toBe(s);
    }));
    for (const bad of ["", "1t", "T", 't"x', "t;drop", "t.x", "a".repeat(41), "haunting\n"]) expect(() => assertSchemaName(bad)).toThrow(TypeError);
  });

  it("references only its own schema, in every statement", () => {
    fc.assert(
      fc.property(identArb, (s) => {
        const all = [...createStable(s), ...createSwapped(s, ""), ...createSwapped(s, "_next"), ...swapStatements(s), dropNextStatement(s)];
        for (const sql of all) {
          const schemas = [...sql.matchAll(/"([a-z0-9_]+)"\."/g)].map((m) => m[1]);
          expect(schemas.length).toBeGreaterThan(0);
          expect(new Set(schemas)).toEqual(new Set([s]));
        }
      }),
    );
  });

  it("creates live tables only if missing, and _next tables fresh", () => {
    const live = createSwapped("haunting", "");
    const next = createSwapped("haunting", "_next");
    expect(live.every((d) => /^create (table|index) if not exists /.test(d))).toBe(true);
    expect(next.every((d) => /^create (table|index) "/.test(d) && d.includes("_next"))).toBe(true);
  });

  it("swaps each table by dropping the live one and renaming _next and its indexes into place", () => {
    const sql = swapStatements("haunting");
    for (const t of SWAPPED_TABLES) {
      const drop = sql.indexOf(`drop table if exists "haunting"."${t}"`);
      const rename = sql.indexOf(`alter table "haunting"."${t}_next" rename to "${t}"`);
      expect(drop).toBeGreaterThanOrEqual(0);
      expect(rename).toBeGreaterThan(drop);
      expect(sql).toContain(`alter index "haunting"."${t}_next_pkey" rename to "${t}_pkey"`);
    }
    expect(sql).toContain(`alter index "haunting"."building_metric_next_nta_score" rename to "building_metric_nta_score"`);
    // Every name a _next table creates is renamed back, so the next run can create them again.
    const created = createSwapped("haunting", "_next").join("\n").match(/"[a-z_]+_next[a-z_]*"/g) ?? [];
    const renamed = sql.join("\n").match(/"haunting"\."([a-z_]+_next[a-z_]*)" rename/g) ?? [];
    expect(new Set(renamed.map((r) => r.match(/\."(.+)"/)?.[1]))).toEqual(new Set(created.map((c) => c.slice(1, -1))));
  });
});
