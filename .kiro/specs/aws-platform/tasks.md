# Tasks: AWS Platform
Order: settle the open questions, then storage on local PostgreSQL 17 (no AWS needed), then app and refresh wiring, then the Amplify app and the CDK stack. Nothing is created in AWS and no plan is bought until the owner approves it. Tasks marked **(owner)** need the AWS console, billing or GitHub.

- [x] 1. Answer the open questions from AWS docs (design.md, "Task 1 findings"). Result: revision 2 of the decisions
- [x] 1b. Answer the remaining questions from the docs and the `@aws-amplifygen3/db-js` and adapter source (design.md, "Task 1b findings"). The AWS CLI upgrade failed in Homebrew; **(owner)** install a CLI with `aws amplifygen3` before task 7
- [x] 2. `pg-store.ts` in `packages/store` (Requirement 2)
  - [x] 2.1 Install Homebrew `postgresql@17`; pool factory (`DATABASE_URL` locally, `createDatabaseConnector` on Amplify, `max: 2`); `date` type parser; `npm run db:check` for PostgreSQL
  - [x] 2.2 `migrations/20261128120000_haunting_schema.sql` (Amplify names files `<UTC timestamp>_<description>.sql`) (schema, `refresh_run`, `summary_budget`) and the swapped tables' DDL in PostgreSQL types (`date`, `timestamptz`, `jsonb`), with the `topInNeighborhood` index
  - [x] 2.3 Publish: advisory lock on a held connection, load `_next` outside a transaction, row-count check, rename swap in one transaction
  - [x] 2.4 Contract suite against PostgreSQL 17 with `RUN_DB_TESTS=1`, plus: mid-publish failure leaves the old tables, two concurrent publishes (one loses the lock), a dropped connection frees the lock, civil dates round-trip unchanged, 172,630 buildings timed. Result: 15 integration tests pass on PostgreSQL 17.12 (port 5433 locally); 172,630 buildings publish in 0.7 s through `unnest` inserts. Also: the stable tables in the migration match `createStable` (checked column by column), reads before the first publish return empty instead of failing (`42P01`), and instants and civil dates survive a UTC+14 session with a day-first DateStyle
  - [x] 2.5 Remove `maria-store.ts`, `mysql2` and the MariaDB-only tests. To keep the build green, the web app and the refresh now build their store with `createStoreFromEnv`, `publicErrorCode` reports SQLSTATEs and Amplify token errors, and `/api/health` no longer has `dbHostKind` (most of 3.1)
- [x] 3. Web app (Requirement 2.5, 2.7, 5.1)
  - [x] 3.1 Store from the pool factory; `publicErrorCode` for PostgreSQL errors; `/api/health` without `dbHostKind` (done with 2.5)
  - [x] 3.2 Ranking route returns 503 with `Retry-After` when the database is waking; the ranking section retries up to 4 times, then shows unavailable. Tests for both. The page still renders the ranking on the server; only when that first lookup fails does `RankingRetry` take over in the browser, so the usual case costs nothing extra
  - [x] 3.3 Global Gemini budget through `summary_budget`, keeping the per-process limiter. Tests: the 501st call of a day is refused, a new UTC day starts at 0, a database error refuses the call. `SUMMARY_DAILY_LIMIT` overrides 500. Rankings and the budget share one pool of 2 (`openDatabaseFromEnv`); the integration test spends a limit of 10 with 25 concurrent callers and gets exactly 10
  - [x] 3.4 Task 1b found the CDN honors `s-maxage`: successful sections and readings send `s-maxage=21600` (the server cache's 6 hours), rankings and neighborhoods `s-maxage=3600`; errors stay `no-store`
- [ ] 4. Refresh (Requirement 3)
  - [ ] 4.1 `src/lambda.ts` handler with SSM token read; `DEADLINE_MS` as a parameter (13 min on Lambda); bundle to `dist/lambda.cjs`
  - [ ] 4.2 Remove `cron.sh`, `copy-into-web.mjs` and the root build copy step; `main.ts` on `DATABASE_URL`
  - [ ] 4.3 Full refresh from the laptop against local PostgreSQL 17; record timing in docs/data-sources.md
- [ ] 5. Build (Requirement 1): default Next build with the Amplify adapter; drop `--webpack` and `@next/swc-wasm-nodejs`; `amplify.jsonc`. Check the build locally with the adapter
- [ ] 6. `infra/` CDK stack as in design.md: refresh Lambda and role, schedule, alarms and SNS, budget. `cdk synth` passes, plus assertion tests for least privilege (no `*` resources except where AWS requires it), the schedule in UTC and no retries
- [ ] 7. **(owner)** Approve buying Amplify Pro. Create the Amplify app connected to `northpaq/haunting-report` `main`; set `GEMINI_API_KEY` and `SOCRATA_APP_TOKEN` as secrets in `production`; create the SSM parameter; add the firewall rate-limit rule
- [ ] 8. First deploy: push, watch the Amplify build, then copy the production database variables into the CDK context. **(owner)** reviews `cdk diff` and approves `cdk deploy --profile predictif`; confirm the SNS email
- [ ] 9. Run the refresh Lambda once by hand, then check `/api/health`, building A, building B, BK0802, a wake from sleep, and the contract suite against the Amplify database (throwaway table prefix)
- [ ] 10. Docs and steering: rewrite `.kiro/steering/deployment.md` for AWS; propose `product.md` scope changes for the owner to approve (no more Hostinger MySQL, hackathon scope limits); update neighborhood-rankings references to MySQL; README
- [ ] 11. Checkpoint: tests and typecheck pass; one scheduled refresh succeeds on AWS; Amplify usage after 3 days is on track to stay inside Pro's allowances; every acceptance criterion traces to a test or a manual check
