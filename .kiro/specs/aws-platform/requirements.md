# Requirements: AWS Platform
Move Haunting Report from Hostinger to AWS (account 476932321065, profile `northpaq`, region us-east-2; first tried in 779227446268 / us-east-1, see deployment.md), and replace MariaDB with PostgreSQL. This repo (`northpaq/homeholmes`) continues past the hackathon; the Hostinger deployment stays with `bliu9881/haunting-report` and is not touched.
Status: revision 2 approved 2026-12-02. Revision 1 (approved the same day) used Amplify Hosting with Aurora Serverless v2 and the RDS Data API. Task 1 found that the new AWS Amplify bundles a PostgreSQL database and a firewall, so D1, D2, D4 and D5 changed (design.md, "Task 1 findings").

## Decisions
**D1, web hosting: the new AWS Amplify, Pro plan ($20 a month).** Builds `apps/web` from GitHub, serves through Amplify's CDN, and runs server code under the environment's IAM execution role. Pro rather than the free Basic plan: Basic allows 5 vCPU-hours of compute a month including builds, has no rate-limit rules, and pauses an unused backend after 7 days until someone resumes it by hand. Rejected: App Runner (closed to new customers), ECS Express Mode (owner preference), Amplify Hosting with Aurora (revision 1; more parts for a similar cost).

**D2, database: the Amplify backend's PostgreSQL 17.** Server code connects with `pg`, signed in with a short-lived IAM token from `@aws-amplifygen3/db-js`; no password exists. The database sleeps after 5 minutes without traffic and wakes in seconds, with no compute charge while asleep. Ranking tables live in a schema of our own, `haunting`, which the Amplify data API does not serve. Overage stays off: if an allowance runs out, the backend pauses rather than billing more (Requirement 5.4).

**D3, nightly refresh: AWS Lambda started by EventBridge Scheduler at 06:00 UTC.** The Amplify backend has no scheduled jobs. The Lambda connects the same way as the app, with its own role. Hostinger runs took 256 to 451 s, inside Lambda's 15-minute limit.

**D4, Gemini cost limits: a global daily budget in Postgres, plus an Amplify firewall rate-limit rule.** Amplify runs many short-lived instances, so the per-process limiter (20 a minute, 500 a day) no longer caps total spend. Pro includes rate-limit rules with a 5-minute window.

**D5, infrastructure as code: Amplify's `amplify.jsonc` in the repo for the app, and AWS CDK in `infra/` for the refresh Lambda, its schedule, alarms and the budget.** The owner creates the Amplify app, picks the plan and connects GitHub in the console.

## Requirement 1: Hosting
**User story:** As the owner, I want every push to `main` to deploy the site on AWS without manual steps.
Acceptance criteria:
1. WHEN a commit is pushed to `main` of `northpaq/homeholmes`, THE Amplify `production` environment SHALL build and deploy `apps/web`.
2. THE build SHALL use Amplify's Next.js adapter on the default Next.js build. The Hostinger workarounds (`--webpack`, `@next/swc-wasm-nodejs`, the standalone copy of the refresh bundle) SHALL be removed.
3. THE site SHALL serve every existing route (`/`, `/search`, `/building/[bbl]`, `/neighborhood/[nta]`, `/api/*`) over HTTPS with no login.
4. No server route SHALL need more than 60 s, Amplify's limit per server function.

## Requirement 2: Database
**User story:** As the owner, I want the rankings in PostgreSQL with no password anywhere, costing nothing while idle.
Acceptance criteria:
1. THE rankings SHALL be stored in the Amplify backend database of the `production` environment, in the `haunting` schema.
2. THE web app and the refresh SHALL connect with IAM tokens only. No database password SHALL exist in the repo, env vars or logs.
3. THE `RankingStore` interface and its contract tests SHALL be unchanged in behavior. The same store code SHALL run against a local PostgreSQL 17 (tests, development) and the Amplify database.
4. A publish SHALL replace all ranking tables at once or change nothing (neighborhood-rankings Requirement 4.2), and at most one publish SHALL run at a time.
5. WHILE the database is waking, THE building report SHALL show the ranking section as loading, retry, and if the lookup still fails, mark only that section as unavailable (neighborhood-rankings Requirement 1.5).
6. Civil dates SHALL be stored as `date` and instants as `timestamptz` (data-conventions).
7. Each server instance SHALL hold at most 2 database connections, to stay well under the 150-connection limit at 1 BCU.

## Requirement 3: Nightly refresh
**User story:** As the owner, I want rankings refreshed every night without a server to look after, and to know when a run fails.
Acceptance criteria:
1. THE refresh SHALL run daily at 06:00 UTC and publish through the same guards as today (shrink guard, first-run floors).
2. THE refresh deadline SHALL leave at least 60 s before the Lambda timeout, so a slow run records a failed `refresh_run` instead of being killed.
3. WHEN a run fails or does not finish, THE previous rankings SHALL stay live, and a CloudWatch alarm SHALL email the owner.
4. `/api/health` SHALL report the latest published run, as today.

## Requirement 4: Secrets and configuration
1. `GEMINI_API_KEY` and `SOCRATA_APP_TOKEN` SHALL be Amplify secret environment variables of the `production` environment. The Lambda SHALL read `SOCRATA_APP_TOKEN` from an SSM Parameter Store SecureString. Neither SHALL appear in the repo, the build output or logs.
2. Without `GEMINI_API_KEY`, THE summary panel SHALL say no reading is available, and nothing else SHALL change (ai-summary).

## Requirement 5: Cost limits
1. THE AI summary SHALL stop calling Gemini for the rest of the UTC day once a global daily budget (default 500 calls) is spent, counted in Postgres.
2. An Amplify firewall rate-limit rule SHALL block a single IP that sends more than a set number of requests to `/api/building/*/summary` in 5 minutes.
3. An AWS Budgets alert SHALL email the owner at $30 a month (the $20 plan plus headroom).
4. Overage SHALL stay off. THE owner SHALL get an email when any Amplify allowance passes 80%, if Amplify offers usage alerts; otherwise the deployment steering SHALL say where to check usage.

## Requirement 6: Reversibility
1. `cdk destroy` SHALL remove every resource the CDK stack created. Deleting the Amplify app is a manual owner step, documented with a `pg_dump` of the `haunting` schema first.
2. No AWS resource SHALL be created and no paid plan bought before the owner approves it.
