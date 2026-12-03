/**
 * PostgreSQL 17 DDL (aws-platform design, "Schema and migrations").
 * Everything lives in one schema of our own ("haunting" in production), which the Amplify data API does not serve.
 * Tests use a throwaway schema per store, so they never touch the live tables.
 * The stable tables (refresh_run, summary_budget) must match migrations/*.sql; an integration test compares them.
 */

export const DEFAULT_SCHEMA = "haunting";

const IDENT = /^[a-z][a-z0-9_]{0,39}$/;

/** Schema names are interpolated into SQL, so only a strict identifier shape is allowed. */
export function assertSchemaName(schema: string): string {
  if (!IDENT.test(schema)) throw new TypeError(`Invalid schema name: ${schema}`);
  return schema;
}

/** The three tables that `publish` rebuilds as `*_next` and swaps in together. */
export const SWAPPED_TABLES = ["building_metric", "nta_summary", "ranking_meta"] as const;
export type SwappedTable = (typeof SWAPPED_TABLES)[number];

/** `"schema"."table"`. Both parts are checked identifiers. */
export function qualified(schema: string, table: string): string {
  if (!IDENT.test(table.replace(/_next$/, ""))) throw new TypeError(`Invalid table name: ${table}`);
  return `"${assertSchemaName(schema)}"."${table}"`;
}

// BBLs and NTA codes sort with the "C" collation, so "ties by BBL" is the same order locally and on Amplify,
// whose database sorts text with a language collation by default.
function createBuildingMetric(schema: string, name: string, ifNotExists: boolean): string[] {
  return [
    `create table ${ifNotExists ? "if not exists " : ""}${qualified(schema, name)} (
  bbl text collate "C" not null,
  address text not null,
  units_res integer not null,
  nta_code text collate "C",
  nta_name text,
  viol_a integer not null,
  viol_b integer not null,
  viol_c integer not null,
  complaints integer not null,
  evictions integer not null,
  score double precision not null,
  status text not null,
  nta_rank integer,
  nta_count integer,
  more_haunted_than double precision,
  constraint "${name}_pkey" primary key (bbl)
)`,
    `create index ${ifNotExists ? "if not exists " : ""}"${name}_nta_score" on ${qualified(schema, name)} (nta_code, status, score desc, bbl)`,
  ];
}

function createNtaSummary(schema: string, name: string, ifNotExists: boolean): string[] {
  return [
    `create table ${ifNotExists ? "if not exists " : ""}${qualified(schema, name)} (
  nta_code text collate "C" not null,
  nta_name text not null,
  borough text not null,
  building_count integer not null,
  median_score double precision not null,
  ranked boolean not null,
  constraint "${name}_pkey" primary key (nta_code)
)`,
  ];
}

function createRankingMeta(schema: string, name: string, ifNotExists: boolean): string[] {
  return [
    `create table ${ifNotExists ? "if not exists " : ""}${qualified(schema, name)} (
  id smallint not null check (id = 1),
  run_id bigint not null,
  formula_version text not null,
  window_start date not null,
  window_end date not null,
  source_as_of jsonb not null,
  published_at timestamptz not null,
  constraint "${name}_pkey" primary key (id)
)`,
  ];
}

const CREATORS: Record<SwappedTable, (schema: string, name: string, ifNotExists: boolean) => string[]> = {
  building_metric: createBuildingMetric,
  nta_summary: createNtaSummary,
  ranking_meta: createRankingMeta,
};

/** Live tables if missing (suffix ""), or fresh `_next` tables to load. */
export function createSwapped(schema: string, suffix: "" | "_next"): string[] {
  return SWAPPED_TABLES.flatMap((t) => CREATORS[t](schema, t + suffix, suffix === ""));
}

/** Index and constraint names that belong to each swapped table, renamed along with it. */
function ownedIndexes(table: SwappedTable): string[] {
  return table === "building_metric" ? [`${table}_pkey`, `${table}_nta_score`] : [`${table}_pkey`];
}

/**
 * Statements for one transaction: drop each live table and rename its `_next` copy into place,
 * indexes included, so names stay stable from run to run. PostgreSQL DDL is transactional,
 * so either every table is replaced or none is.
 */
export function swapStatements(schema: string): string[] {
  const s = assertSchemaName(schema);
  return SWAPPED_TABLES.flatMap((t) => [
    `drop table if exists ${qualified(s, t)}`,
    `alter table ${qualified(s, `${t}_next`)} rename to "${t}"`,
    ...ownedIndexes(t).map((ix) => `alter index "${s}"."${ix.replace(t, `${t}_next`)}" rename to "${ix}"`),
  ]);
}

export function dropNextStatement(schema: string): string {
  return `drop table if exists ${SWAPPED_TABLES.map((t) => qualified(schema, `${t}_next`)).join(", ")}`;
}

/** The tables no publish replaces. Same columns as the migration files. */
export function createStable(schema: string): string[] {
  const s = assertSchemaName(schema);
  return [
    `create table if not exists "${s}"."refresh_run" (
  id bigint generated always as identity primary key,
  started_at timestamptz not null,
  finished_at timestamptz,
  status text not null,
  formula_version text not null,
  window_start date not null,
  window_end date not null,
  source_as_of jsonb,
  row_counts jsonb,
  error text
)`,
    `create index if not exists "refresh_run_status_id" on "${s}"."refresh_run" (status, id)`,
    `create table if not exists "${s}"."summary_budget" (
  day date primary key,
  calls integer not null check (calls >= 0)
)`,
  ];
}
