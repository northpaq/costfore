# Deployment: AWS Amplify and Lambda

Target: the new AWS Amplify (Pro plan) in account 476932321065 (your own, created 2026-12-09 through AWS's new sign-up; organization `o-poo0dfj1ot`, management account 566856298222), region **us-east-2**, deployed from `northpaq/costfore` `main`. Spec: aws-platform (revision 2). The Hostinger deployment belongs to the hackathon repo `bliu9881/haunting-report` and is not changed from here.
Sources: Amplify user guide (Next.js, quotas, PostgreSQL differences, connect to your database, permissions, environment variables, caching, custom firewall, configuration reference), RDS and Lambda docs, checked 2026-12-02.

## Local AWS work
- Every CLI, CDK and script call uses `AWS_PROFILE=northpaq` (IAM user `bl@northpaq.com`), default region us-east-2. The root `.env` sets it; `infra/` scripts pass `--profile northpaq`.
- **Region rule:** the organization's service control policy `p-tcxt4sse` (AWS-managed, from the new sign-up) denies nearly everything in us-east-1 except global services (IAM, Route 53, CloudFront, ACM, WAF, billing, budgets, KMS, logs, STS, sign-in), allows only a few services in us-west-2, and denies all other regions except us-east-2. Run workloads in **us-east-2**; keep only global resources (WAF for CloudFront, ACM, Route 53) in us-east-1. Don't edit the policy.
- The old account 779227446268 (profile `predictif`) belongs to a work organization (Predictif). Its app `before-you-sign` was deleted on 2026-12-09 with the owner's yes. An empty app `haunting-report` (no deployment, empty backend) remains there pending the owner's decision.
- AWS CLI 2.43.0 or later has `aws amplifygen3`. Installed: AWS's own package, `/usr/local/bin/aws` 2.43.3 (Homebrew's copy failed to upgrade on a python@3.15 symlink conflict). `aws amplifygen3 help` crashes ("list index out of range"); run a command group with no arguments to list its commands.
- The Amplify Gen 3 agent skill is installed at user level (`~/.kiro/skills/aws-amplify`).

## Constraints the code must respect
- **Node 24** on Amplify's server functions and on the Lambda (`NodeJs-24.x` in the build manifest; Lambda `nodejs24.x`). Local development is on Node 25; don't use APIs newer than Node 24.
- **Server functions are short-lived and many.** In-memory caches and the per-process rate limiter are per instance. Anything that must be global (the Gemini budget) is counted in Postgres.
- **60 s per server function, 10 s per middleware, 2,048 MB, 6 MB request body.** Each upstream call keeps its own timeout (geosearch 5 s, Gemini 15 s, rankings 3 s).
- **Database connections:** at most 2 per instance (`createPool`, `max: 2`); 150 connections at 1 BCU; 20 new connections a second per branch.
- **The database sleeps** after 5 minutes without traffic and wakes in seconds. The page's ranking lookup can fail on a cold wake; `RankingRetry` retries from the browser.
- **Edge caching:** responses with `Cache-Control: public, s-maxage=N` are cached by Amplify's CDN; `no-store` and responses that set cookies are not. Errors are always `no-store` (`lib/cache-headers.ts`).
- **Scheduled work** goes in the refresh Lambda (EventBridge Scheduler), never a timer in the app. The Amplify backend has no scheduled jobs.

## Build
- Amplify app **`costfore`** (created 2026-12-09, `arn:aws:amplifygen3:us-east-2:476932321065:app/costfore`), environments `preview` and `production`, backend created with the app, Basic plan, no Git connection yet. The name is permanent and is the `costfore.amplify.app` URL. The earlier app `before-you-sign` in 779227446268 was deleted on 2026-12-09 (its log groups under `/aws/amplifygen3/before-you-sign/` remain there).
- `amplify.jsonc` at the repo root: `npm ci`, then `npm run build:amplify -w @haunting/web`, output `apps/web/.amplify`. `build:amplify` runs Amplify's Next.js adapter, which runs the package's own `build` script; keep that `next build` (the skill: a `build` script that calls the adapter is replaced by a bare `next build`).
- `backupRetentionDays` is 1, Basic's limit; raise it to 7 after upgrading to Pro.
- The adapter needs Node 22 or later; root `engines` says so.
- `apps/web/next.config.mjs` lists `@haunting/core` and `@haunting/store` in `transpilePackages` (they ship TypeScript source) and `pg` in `serverExternalPackages`.
- Local production check: `npm run build -w @haunting/web`, then `DATABASE_URL=... node apps/web/.amplify/compute/default/index.js` (listens on port 3000).
- `infra/` is a separate npm package, not a workspace, so Amplify's `npm ci` never installs CDK.

## Database
- The Amplify backend's PostgreSQL 17, `production` environment. Rankings live in schema `haunting`, which the data API doesn't serve.
- Server code connects with `pg` and `@aws-amplifygen3/db-js` (IAM token, no password) from `AMPLIFY_BACKEND_BRANCH_ARN` and `AMPLIFY_DATABASE_HOST/PORT/NAME`, which Amplify sets in every deployment. Locally: `DATABASE_URL`.
- `migrations/` (next to `amplify.jsonc`) is applied on every deployment, each file once, by name order. Never edit an applied file (checksum check); add a new `<UTC timestamp>_<description>.sql`. The migration creates `refresh_run` and `summary_budget`; the refresh creates and swaps the ranking tables.
- Local: Homebrew `postgresql@17` on port 5433 (`pg_ctl -D /opt/homebrew/var/postgresql@17 -o "-p 5433" start`), databases `haunting` and `haunting_test`. `npm run db:check -w @haunting/store`; `npm run test:db -w @haunting/store`.

## Nightly refresh
- CDK stack `HauntingRefresh` (`infra/`): Lambda (Node 24, arm64, 2 GB, 15 min) at 06:00 UTC by EventBridge Scheduler, no retries; alarms for a failed run and for no success in 26 hours, by email; a $30 monthly budget alert.
- The Lambda stops itself 13 minutes in (`LAMBDA_DEADLINE_MS`) so a slow run is recorded as failed. Socrata is sometimes much slower than usual: on 2026-12-02 one Brooklyn violations query took 241 s from a laptop (14 s on 2026-11-25), and a local run hit the 300 s query timeout. Borough queries now run five at once, so a source takes as long as its slowest borough. If runs keep failing on time anyway, move the same bundle to a scheduled Fargate task (aws-platform D3). A Socrata 503 fails the run wherever it runs.
- Values for `cdk.json` context (`branchArn`, `databaseHost`, `databasePort`, `databaseName`, `alertEmail`) come from `aws amplifygen3 deployment get` after the first deploy. They aren't secrets.
- Local runs: `npm run refresh -w @haunting/refresh` against `DATABASE_URL`; `REFRESH_QUERY_TIMEOUT_MS` and `REFRESH_DEADLINE_MS` raise the limits on slow days.

## Secrets and configuration
- Amplify secret variables in `production`: `GEMINI_API_KEY`, `SOCRATA_APP_TOKEN`. Optional plain variables: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `SUMMARY_DAILY_LIMIT` (default 500). All variables together: 4 KB at most. Never use `AWS_*` names or names Amplify sets.
- SSM SecureString `/haunting/socrata-app-token` for the Lambda.
- Never put AWS keys in env vars: Amplify and the Lambda use their IAM roles.

## Owner steps (aws-platform tasks 7 to 9)
1. Buy Amplify Pro; leave overage off.
2. Done: app `costfore` exists in us-east-2. Set the two secrets in it, deploy to `preview`, then connect Git only with the owner's yes, because pushes to `main` then deploy to production. Deploy to `preview` first.
3. Set the two secrets in `production`; create the SSM parameter.
4. Add the firewall rate-limit rule (Security page; WAF protection pack in CLOUDFRONT scope, us-east-1) on `/api/building/*/summary`. Start it in Count mode. A custom protection pack replaces the managed firewall, so it must also contain the three AWS managed rule groups.
5. After the first deploy, fill in `infra/cdk.json` context, review `npm run diff --prefix infra`, then `npm run deploy --prefix infra`, and confirm the SNS email.

## Unverified until the first deploy
- That Amplify builds this npm workspace with `amplify.jsonc` at the root and output in `apps/web/.amplify`.
- That `amplify_admin` can create and rename tables in the `haunting` schema at runtime (the refresh's swap).
- That the Lambda reaches the database with its own role and the copied `AMPLIFY_DATABASE_*` values.
