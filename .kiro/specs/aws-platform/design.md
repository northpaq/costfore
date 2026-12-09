# Design: AWS Platform
Implements requirements.md revision 2, D1 to D5.

## Architecture
```
GitHub northpaq/before-you-sign (main)
  └─ Amplify app, production environment, Pro plan
       ├─ build: Amplify Next.js adapter on apps/web
       ├─ CDN + firewall (rate-limit rule on the summary route)
       └─ server functions (execution role, scoped mode)
            ├─ live city data: Socrata, geosearch, Gemini (as today)
            ├─ secrets from process.env (Amplify secret variables)
            └─ pg + @aws-amplifygen3/db-js ──► Amplify backend PostgreSQL 17, schema "haunting"
                                                ▲
EventBridge Scheduler 06:00 UTC ─► Lambda "refresh" (Node, 2 GB, 15 min) ─┘
                                   ├─ SSM SecureString: SOCRATA_APP_TOKEN
                                   └─ CloudWatch alarms ─► SNS email
```
No VPC, no NAT gateway, no Aurora, no Secrets Manager.

## Storage (`packages/store`)
- `pg-store.ts` implements `RankingStore` on a `pg.Pool`. It replaces `maria-store.ts`. The pool comes from a small factory:
  - Amplify (server functions and the Lambda): `new pg.Pool({ ...(await createDatabaseConnector().pgConfig()), max: 2 })`.
  - Local and tests: `DATABASE_URL`.
- Tests run against Homebrew `postgresql@17`, matching Amplify's version, with `RUN_DB_TESTS=1`. The contract suite runs against the memory store and Postgres.
- `pg` returns `date` columns as JS `Date` by default, which shifts civil dates. The store sets a type parser so `date` (OID 1082) comes back as the `YYYY-MM-DD` string (data-conventions).

### Schema and migrations
- An Amplify migration (`migrations/0001_haunting.sql`) creates the `haunting` schema and the tables that never get swapped: `refresh_run`, `summary_budget`. Deployments apply migrations; nothing else changes stable tables.
- The swapped tables (`building_metric`, `nta_summary`, `ranking_meta`) are created by the refresh at publish time, as today. They live in `haunting`, so the data API's schema cache and `db lint` never see them.
- Local development runs the same migration file with `psql`, so local and deployed schemas match.
- Ordering: `topInNeighborhood` uses `ORDER BY score DESC, bbl COLLATE "C"`, because the deployed database sorts text with a language collation and the local one by code point. BBLs are digits, so both orders agree today; the `COLLATE` keeps it that way.

### Publish
1. `pg_try_advisory_lock(<constant>)` on a dedicated connection held for the whole publish. If it returns false, another publish is running: fail without writing. A killed Lambda drops its connection, and PostgreSQL releases the lock.
2. `CREATE TABLE haunting.*_next`, then batched multi-row inserts (2,000 rows per statement, as today). This runs outside a transaction, since the deployed database ends a transaction that sits idle for 10 minutes.
3. Check row counts, as today.
4. One transaction: rename live tables to `_old`, `_next` to live, drop `_old`. PostgreSQL DDL is transactional, so a failure leaves the old tables live.
5. Release the lock.

## Web app (`apps/web`)
- `lib/rankings.ts` builds the store from the pool factory. `publicErrorCode` returns PostgreSQL `SQLSTATE` codes (`57P03`, `53300`, …) or `node-postgres` error codes, never messages. `/api/health` drops `dbHostKind`.
- Waking database: the ranking API route returns `503` with `Retry-After: 3` when a connection fails or times out, and the client-fetched ranking section retries up to 4 times, 3 s apart, while showing "Consulting the city's records…".
- Secrets: `GEMINI_API_KEY` and `SOCRATA_APP_TOKEN` stay `process.env` reads. No code change.
- Gemini budget: `haunting.summary_budget(day date primary key, calls integer)`. Before each Gemini call, `INSERT … ON CONFLICT (day) DO UPDATE SET calls = summary_budget.calls + 1 WHERE summary_budget.calls < $limit RETURNING calls`. No row returned means the budget is spent. A database error refuses the call (fail closed). The per-process limiter stays as a first, cheaper check.
- Report cache: stays in memory per instance; the hit rate drops, nothing breaks. Task 1b checks whether Amplify's CDN caches API responses with `s-maxage`; if it does, successful building sections send it.
- `next.config.mjs` drops `serverExternalPackages: ["mysql2"]` and adds `pg`.
- `amplify.jsonc` at the repo root: `deploy.install` `npm ci`, `deploy.build` running the adapter for `apps/web` (task 1b confirms the monorepo form), `backend.database.maxBackendCapacityUnits: 1`.

## Refresh (`apps/refresh`)
- New `src/lambda.ts` exports `handler`: read `SOCRATA_APP_TOKEN` from SSM, build the pool from `createDatabaseConnector()`, call `runRefresh`, throw on failure so Lambda records an error.
- The Lambda gets `AMPLIFY_BACKEND_BRANCH_ARN`, `AMPLIFY_DATABASE_HOST`, `AMPLIFY_DATABASE_PORT` and `AMPLIFY_DATABASE_NAME` as environment variables, copied from `aws amplifygen3 deployment get` for production. They aren't secrets (Amplify docs). Task 1b confirms `createDatabaseConnector` works outside an Amplify deployment with these set.
- `DEADLINE_MS` becomes a parameter: 13 minutes on Lambda (15-minute timeout), 25 minutes locally.
- The five borough queries of each grouped source run at once (owner decision, 2026-12-02), so a source takes as long as its slowest borough instead of the sum. On 2026-12-02 one borough took 241 s, so the sum no longer fit Lambda. A failure stops the other four.
- esbuild bundles `lambda.ts` to `dist/lambda.cjs`.
- Removed: `scripts/cron.sh`, `scripts/copy-into-web.mjs`, the root build copy step, `main.ts`'s MariaDB setup (it uses `DATABASE_URL`).

## Infrastructure (`infra/`, CDK TypeScript)
All local AWS work (CLI, `cdk diff`/`deploy`, scripts that reach the Amplify database) runs with `AWS_PROFILE=predictif` (account 779227446268, us-east-1). The root `.env` sets it for scripts that load `.env`; `infra/` scripts pass it explicitly. Deployed code never uses a profile: Amplify and the Lambda get credentials from their IAM roles.

One stack, `HauntingRefresh`:
- Lambda `refresh`: Node runtime, 2048 MB, 900 s timeout, log retention 30 days.
- Its role: `amplifygen3:Connect` on `arn:aws:amplifygen3:us-east-1:779227446268:app/<app>/environment/production/branch/*` with `aws:ResourceAccount`; `signin:CreateOAuth2Token` on `arn:aws:signin:*:*:service-principal/amplifygen3.amazonaws.com` (Amplify docs); `ssm:GetParameter` on the one parameter, with `kms:Decrypt` through the AWS-managed key.
- SSM parameter `/haunting/socrata-app-token`, SecureString, created by the owner (CDK references it, so the value never passes through CloudFormation).
- EventBridge Scheduler `cron(0 6 * * ? *)` in UTC, no retries. A failed run leaves yesterday's rankings live and fires the alarm; a retry would pull every source again for a failure that is usually upstream.
- CloudWatch alarms: Lambda errors ≥ 1; no successful invocation in 26 h. SNS topic with the owner's email.
- AWS Budgets: $30 a month, email at 80% and 100%.

## Cost estimate (us-east-1)
| Item | Monthly |
|---|---|
| Amplify Pro (hosting, compute, database, firewall) | $20 |
| Lambda, Scheduler, CloudWatch, SNS, SSM standard parameter | under $1 |
| CloudWatch Logs beyond the free 5 GB | likely $0 |

Allowance check for the refresh: one nightly run of 5 to 8 minutes at 1 BCU is about 4 BCU-hours a month, against 300 on Pro.

## New dependencies (code-style: reason required)
- `pg`, `@types/pg`: PostgreSQL driver for the app, the Lambda and tests. Replaces `mysql2`.
- `@aws-amplifygen3/db-js`: the only supported way to get the IAM token the Amplify database accepts (D2).
- `@aws-amplifygen3/adapter-nextjs` (build only): Amplify's Next.js build (D1).
- `@aws-sdk/client-ssm` (refresh only): the Socrata token for the Lambda.
- `aws-cdk-lib`, `constructs` (in `infra/` only): D5.

## Task 1 findings (2026-12-02, AWS docs)
- **Next.js:** the Amplify adapter supports Next.js 15.5.15 and later, and recommends 16.2 and later. 16.4.6 is covered. ([Amplify: Next.js](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-amplify-support.html))
- **Server limits:** 60 s per server function, 10 s per middleware, 2,048 MB memory, 512 MB package, 6 MB request body. ([quotas](https://docs.aws.amazon.com/amplify/latest/userguide/quotas-chapter.html))
- **Database:** PostgreSQL 17; direct connections time out statements after 30 minutes and idle transactions after 10; no superuser, no `CREATE ROLE`, no scheduled jobs; deployed text sorts with a language collation ([PostgreSQL differences](https://docs.aws.amazon.com/amplify/latest/userguide/backend-postgres.html)). Server code connects with `pg` and `@aws-amplifygen3/db-js` as `amplify_admin` ([connect](https://docs.aws.amazon.com/amplify/latest/userguide/backend-database-connect.html)). 150 connections at 1 BCU; 20 new connections a second per branch ([quotas](https://docs.aws.amazon.com/amplify/latest/userguide/quotas-chapter.html)).
- **Sleep:** the backend sleeps after 5 minutes without traffic and wakes in seconds ([capacity](https://docs.aws.amazon.com/amplify/latest/userguide/backend-capacity.html)).
- **Permissions:** a role outside Amplify needs `amplifygen3:Connect` on the branch and `signin:CreateOAuth2Token` ([permissions](https://docs.aws.amazon.com/amplify/latest/userguide/add-IAM-roles.html)).
- **Secrets:** Amplify secret variables are read through `process.env` in server code; 4 KB total for all variables of an environment ([environment variables](https://docs.aws.amazon.com/amplify/latest/userguide/environment-variables.html)).
- **Plans:** Basic $0, Pro $20, Pro Plus $45; overage off by default; on Pro, rate-limit rules with a 5-minute window ([pricing](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html)).
- **Revision 1 path, for reference:** Aurora PostgreSQL 16.3+ has both the Data API and 0-ACU auto-pause ([Data API versions](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Concepts.Aurora_Fea_Regions_DB-eng.Feature.Data_API.html), [auto-pause](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html)).
- **Local tooling:** AWS CLI 2.34.12 on the laptop has no `amplifygen3` command; it needs an upgrade. `@aws-amplifygen3/db-js` 1.0.0 and `@aws-amplifygen3/adapter-nextjs` 1.0.2 are on npm, Apache-2.0.

## Task 1b findings (2026-12-02)
- **Lambda database access:** `createDatabaseConnector()` in `@aws-amplifygen3/db-js` 1.0.0 needs a branch ARN (option or `AMPLIFY_BACKEND_BRANCH_ARN`) and the relay connection in `AMPLIFY_DATABASE_HOST`, `AMPLIFY_DATABASE_PORT`, `AMPLIFY_DATABASE_NAME`. It signs with the Node default credential chain, which works in Lambda. Nothing ties it to an Amplify deployment, so the design above holds. Its source notes that a first IAM login after hours idle has taken several seconds, which the ranking retry covers. (Package type definitions, `dist/main/connector.d.ts`.)
- **Monorepo build:** `amplify.jsonc` sits in the app root, and `deploy.output_directory` is relative to it and can't contain `..` ([configuration reference](https://docs.aws.amazon.com/amplify/latest/userguide/yml-specification-syntax.html)). So `amplify.jsonc` goes at the repo root, with `install: "npm ci"`, `build: "npm run build -w @haunting/web"` (the web build script calls the adapter) and `output_directory: "apps/web/.amplify"`; the console's root directory stays `./`. The first Amplify build confirms it (task 8).
- **Next.js adapter:** 16.2 and later use Next's native deployment adapter (`adapterPath`, or `npx @aws-amplifygen3/adapter-nextjs build` from the app folder); output lands in `.amplify/`. The adapter needs Node 22 or later. (Package README.)
- **CDN caching:** server responses with `Cache-Control: public, s-maxage=N` are cached at the edge; `private`, `no-store` or a `Set-Cookie` are not; cookies are not part of the cache key ([caching](https://docs.aws.amazon.com/amplify/latest/userguide/caching.html)). Task 3.4 goes ahead. Building sections contain no per-user data, so a shared cache is safe.
- **Firewall:** a custom firewall is an AWS WAF protection pack in CLOUDFRONT scope in us-east-1, attached on the app's Security page or with the CLI; rules are edited in the WAF console. It is not part of `amplify.jsonc` ([custom firewall](https://docs.aws.amazon.com/amplify/latest/userguide/customize-your-app-firewall-custom.html)). The rate rule stays an owner step (task 7); test it in Count mode first, as the docs advise.
- **Usage alerts:** the docs show usage on the Amplify usage page and in Cost Management, but no allowance alert. With overage off, spend can't pass the plan price, so the $30 AWS Budget covers money; the deployment steering will say where to check allowances (Requirement 5.4).
- **AWS CLI:** `brew upgrade awscli` (2.34.12 to 2.43.2) failed while installing its `python@3.15` dependency ("same file: /opt/homebrew/bin/python3"), so the CLI is still 2.34.12 with no `amplifygen3` command. The failed upgrade had relinked `openssl` to 4.1.1; that link was restored to 3.6.4. Not needed until task 7.
