-- Haunting Report rankings schema (spec: aws-platform, design "Schema and migrations").
-- Kept out of the public schema, so the Amplify data API does not serve it.
-- The ranking tables (building_metric, nta_summary, ranking_meta) are created and swapped by the nightly refresh.
-- Applied files must never change (Amplify checks their checksum). Add a new file for any change.
create schema if not exists haunting;

create table if not exists haunting.refresh_run (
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
);

create index if not exists refresh_run_status_id on haunting.refresh_run (status, id);

create table if not exists haunting.summary_budget (
  day date primary key,
  calls integer not null check (calls >= 0)
);
