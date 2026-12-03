# Tasks: AWS Platform
Order: answer the open questions, then storage on local PostgreSQL (no AWS needed), then the Data API, then app and refresh wiring, then infrastructure. Nothing is created in AWS until task 9, and only after the owner reviews `cdk diff`. Tasks marked **(owner)** need the AWS console or GitHub.

- [ ] 1. Answer the open questions in design.md from AWS docs, and record answers with sources in design.md. If Amplify can't run Next.js 16 or the Data API can't pause to 0 ACU, stop and revisit D1 or D2 with the owner
- [ ] 2. SQL clients in `packages/store` (Requirement 2.3)
  - [ ] 2.1 `SqlClient` interface and the pure `:name` to `$n` rewrite, with property tests (names map one to one, literals untouched, counts match)
  - [ ] 2.2 `pg-client.ts` on `pg`; `DATABASE_URL` config; `npm run db:check` for PostgreSQL
- [ ] 3. `pg-store.ts` (Requirement 2.3, 2.4, 2.6)
  - [ ] 3.1 Schema DDL in PostgreSQL types (`date`, `timestamptz`, `jsonb`), the `topInNeighborhood` index, `publish_lock`, `summary_budget`
  - [ ] 3.2 Publish: load `_next` outside a transaction, row-count check, rename swap in one transaction, row lock with expiry
  - [ ] 3.3 Contract suite against local PostgreSQL 16 with `RUN_DB_TESTS=1`, plus: mid-publish failure leaves old tables, two concurrent publishes (one loses the lock), an expired lock is taken over, civil dates round-trip unchanged, 172,630 buildings timed
  - [ ] 3.4 Remove `maria-store.ts`, `mysql2` and the MariaDB-only tests
- [ ] 4. `data-api-client.ts` on `@aws-sdk/client-rds-data` (Requirement 2.2). Unit tests with a fake RDS Data client: parameter typing (null, date strings, numbers, JSON), batch chunking, transaction commit and rollback, `DatabaseResumingException` surfaced as its own error
- [ ] 5. Web app (Requirement 2.5, 4, 5.1)
  - [ ] 5.1 Store selection from env (Data API or `pg`); `publicErrorCode` for Data API errors; `/api/health` without `dbHostKind`
  - [ ] 5.2 Ranking route returns 503 with `Retry-After` while resuming; the ranking section retries up to 4 times, then shows unavailable. Tests for both
  - [ ] 5.3 `lib/secrets.ts`: Secrets Manager read once per instance, env vars take precedence. Tests with an injected client
  - [ ] 5.4 Global Gemini budget through `summary_budget`, keeping the per-process limiter. Tests: the 501st call of a day is refused, a new UTC day starts at 0, a database failure refuses the call (fail closed, no Gemini spend)
  - [ ] 5.5 `Cache-Control: s-maxage` on successful building sections, never on errors
- [ ] 6. Refresh (Requirement 3)
  - [ ] 6.1 `src/lambda.ts` handler; `DEADLINE_MS` as a parameter (13 min on Lambda); bundle to `dist/lambda.cjs`
  - [ ] 6.2 Remove `cron.sh`, `copy-into-web.mjs` and the root build copy step
  - [ ] 6.3 Full refresh from the laptop against local PostgreSQL; record timing in docs/data-sources.md
- [ ] 7. Build cleanup (Requirement 1.2): default Next build, drop `--webpack` and `@next/swc-wasm-nodejs`, drop `mysql2` from `next.config.mjs`. `amplify.yml` for the npm workspace monorepo (`appRoot: apps/web`)
- [ ] 8. `infra/` CDK stack as in design.md: VPC, Aurora cluster, secrets, compute role, Lambda and schedule, alarms and SNS, WAF, budget. `cdk synth` passes, plus assertion tests for least-privilege policies (no `*` resources), deletion protection, 0-ACU minimum and the schedule
- [ ] 9. **(owner)** Review `cdk diff` for account 779227446268, then approve `cdk deploy --profile predictif`
- [ ] 10. **(owner)** Fill in the `haunting/app` secret; create the Amplify app connected to `northpaq/haunting-report` `main`, attach the compute role and the WAF ACL; confirm the SNS email subscription
- [ ] 11. First deploy: run the refresh Lambda once by hand, then check `/api/health`, building A, building B, BK0802, a paused-cluster cold start, and the contract suite against the Data API
- [ ] 12. Docs and steering: rewrite `.kiro/steering/deployment.md` for AWS; propose `product.md` scope changes for the owner to approve (no more Hostinger MySQL, hackathon scope limits); update neighborhood-rankings references to MySQL; README
- [ ] 13. Checkpoint: tests and typecheck pass; one scheduled refresh succeeds on AWS; idle cost over 3 days is on track for under $15 a month; every acceptance criterion traces to a test or a manual check
