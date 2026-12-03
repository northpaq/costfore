# Design: AWS Platform
Implements requirements.md D1 to D5.

## Architecture
```
GitHub northpaq/haunting-report (main)
  └─ Amplify Hosting: build apps/web, serve via Amplify's CDN
       └─ SSR compute (IAM compute role)
            ├─ live city data: Socrata, geosearch, Gemini (as today)
            ├─ Secrets Manager: SOCRATA_APP_TOKEN, GEMINI_API_KEY (read once per instance)
            └─ RDS Data API ──► Aurora Serverless v2 PostgreSQL (private subnets, 0 to 2 ACU)
                                 ▲
EventBridge Scheduler 06:00 UTC ─► Lambda "refresh" (Node, 2 GB, 15 min) ─┘
                                   └─ CloudWatch alarm on errors or no success in 26 h ─► SNS email
AWS WAF web ACL ─► attached to the Amplify app (rate rule on the summary route)
```
No NAT gateway: neither Amplify nor the Lambda runs in the VPC. The VPC exists only for the Aurora cluster (two private subnets, no internet gateway).

## Storage: one store, two SQL clients (`packages/store`)
```ts
interface SqlClient {
  query<T>(sql: string, params?: Record<string, SqlValue>): Promise<T[]>;
  batch(sql: string, paramSets: Record<string, SqlValue>[]): Promise<void>;
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
```
- `pg-client.ts` wraps `pg` for local development and `RUN_DB_TESTS=1` integration tests against Homebrew PostgreSQL 16. It rewrites `:name` parameters to `$n`.
- `data-api-client.ts` wraps `@aws-sdk/client-rds-data`: `ExecuteStatement` with `formatRecordsAs: "JSON"`, `BatchExecuteStatement` in chunks, and `Begin/Commit/RollbackTransaction`.
- `pg-store.ts` implements `RankingStore` once, in PostgreSQL SQL with `:name` parameters, on top of `SqlClient`. It replaces `maria-store.ts`. The contract suite runs against the memory store, `pg` and (manually, task 9) the Data API.
- Rewriting `:name` to `$n` is a pure function with property tests: every name maps to one index, names inside string literals are left alone, and the parameter count matches.

### Publish
1. Take the lock (below).
2. `CREATE TABLE … _next` for each swapped table, then batched inserts into them, outside any transaction. A Data API transaction expires after a few minutes without calls, so the slow load must not hold one.
3. Check row counts, as today.
4. In one transaction: rename live tables to `_old`, rename `_next` to live, update `ranking_meta`, drop `_old`. PostgreSQL DDL is transactional, so a failure here leaves the old tables live. This is stronger than the MariaDB `RENAME TABLE`, which needed separate cleanup.
5. Release the lock.

### Lock
`GET_LOCK` and `pg_advisory_lock` belong to a session, and the Data API has no session across calls. Use a row instead: `publish_lock(id = 1, holder text, expires_at timestamptz)`. Take it with `UPDATE … SET holder = :run, expires_at = now() + interval '20 minutes' WHERE id = 1 AND (holder IS NULL OR expires_at < now()) RETURNING holder`. The expiry frees a lock left by a Lambda that was killed.

### Types
- `date` for civil dates (window start and end, `source_as_of`). Read and written as `YYYY-MM-DD` strings, never through `Date`, so they can't shift by a day (data-conventions).
- `timestamptz` for `published_at`, `started_at`, `finished_at`.
- Scores as `double precision`; counts as `integer`; `row_counts` as `jsonb`.
- `topInNeighborhood`: `ORDER BY score DESC, bbl ASC LIMIT :limit`, with an index on `(nta_code, status, score DESC, bbl)`.

## Web app (`apps/web`)
- `lib/rankings.ts` builds the store from `DB_CLUSTER_ARN`, `DB_SECRET_ARN` and `DB_NAME` when they are set, and from `DATABASE_URL` (local `pg`) otherwise. `publicErrorCode` maps Data API error names (`DatabaseResumingException`, `AccessDeniedException`, …) instead of MySQL codes. `/api/health` drops `dbHostKind`.
- Cold start: the ranking API route returns `503` with `Retry-After: 5` on `DatabaseResumingException`, and the client-fetched ranking section retries up to 4 times, 5 s apart, while showing "Consulting the city's records…". Covers the up-to-15-second resume.
- `lib/secrets.ts` reads one Secrets Manager secret (`haunting/app`, JSON with both keys) on first use and caches it for the life of the instance. Env vars with the same names still win, for local development.
- Gemini budget: `summary_budget(day date primary key, calls integer)`. Before each Gemini call, `INSERT … ON CONFLICT (day) DO UPDATE SET calls = summary_budget.calls + 1 WHERE summary_budget.calls < :limit RETURNING calls`. No row returned means the budget is spent. The existing per-process limiter stays as a first, cheaper check.
- The 6-hour report cache stays in memory per instance; the hit rate drops, nothing breaks. Building API routes also send `Cache-Control: public, s-maxage=21600` for successful sections so Amplify's CDN can share them across instances (task 1 checks Amplify honors it).
- `next.config.mjs` drops `serverExternalPackages: ["mysql2"]`. It stays `.mjs`; converting it is not needed.

## Refresh (`apps/refresh`)
- New `src/lambda.ts` exports `handler`, which builds the Data API store, calls `runRefresh`, and throws on failure so Lambda records an error. `main.ts` stays for local runs against `pg`.
- `DEADLINE_MS` becomes a parameter: 13 minutes on Lambda (15-minute timeout), 25 minutes locally.
- esbuild bundles `lambda.ts` to `dist/lambda.cjs`; the AWS SDK v3 clients are bundled too, to pin versions.
- Removed: `scripts/cron.sh`, `scripts/copy-into-web.mjs`, the root `build` step that copies the bundle.

## Infrastructure (`infra/`, CDK TypeScript)
One stack, `HauntingPlatform`:
- VPC: 2 AZs, private isolated subnets only.
- Aurora PostgreSQL cluster: Serverless v2 writer, min 0 ACU, max 2 ACU, auto-pause 3600 s, Data API enabled, generated secret, storage encrypted, 7-day backups, deletion protection on, final snapshot on destroy.
- Secret `haunting/app` created empty; the owner fills it in (task 10).
- Amplify compute role: `rds-data:ExecuteStatement`, `BatchExecuteStatement`, `BeginTransaction`, `CommitTransaction`, `RollbackTransaction` on this cluster ARN; `secretsmanager:GetSecretValue` on the two secrets only. The Amplify app itself is created in the console (GitHub connection) and the role is attached to it.
- Lambda `refresh`: Node runtime, 2048 MB, 900 s timeout, same permissions; EventBridge Scheduler `cron(0 6 * * ? *)` UTC, no retries from Scheduler or Lambda async invocation. A failed run leaves yesterday's rankings live and the alarm fires; an automatic retry would pull every source again for a failure that is usually upstream.
- CloudWatch alarms: Lambda errors ≥ 1; no successful invocation in 26 h. SNS topic with the owner's email.
- WAF web ACL (CloudFront scope, us-east-1) with a rate-based rule on `/api/building/*/summary`, associated with the Amplify app.
- AWS Budgets: $50 a month, email at 80% and 100%.

## Cost estimate (us-east-1, low traffic)
| Item | Monthly |
|---|---|
| Aurora compute, paused most of the day | $1 to $10, depends on traffic |
| Aurora storage and I/O | under $1 |
| Data API | under $1 |
| Secrets Manager, 2 secrets | about $0.80 |
| Amplify build minutes, hosting, SSR requests | a few dollars |
| WAF, 1 ACL and 1 rule | about $6 |
| Lambda, Scheduler, CloudWatch, SNS | under $1 |

## New dependencies (code-style: reason required)
- `pg`, `@types/pg`: local PostgreSQL for tests and development. Replaces `mysql2`.
- `@aws-sdk/client-rds-data`: the only way Amplify compute can reach a private database (D2).
- `@aws-sdk/client-secrets-manager`: runtime secrets (Requirement 4).
- `aws-cdk-lib`, `constructs` (in `infra/` only): D5.

## Open questions (task 1)
- Does Amplify build and run Next.js 16.4.6, and which Node versions does it offer for build and SSR?
- Which Aurora PostgreSQL versions support both the Data API and 0-ACU auto-pause? Pick the newest.
- Data API limits that affect the bulk load: maximum request size and parameter sets per `BatchExecuteStatement`.
- Amplify SSR request timeout, against the slowest report route (Gemini summary).
- Does Amplify pass runtime env vars to SSR directly, or only through a `.env.production` written at build time?
- Does Amplify's CDN honor `s-maxage` from SSR API routes?
