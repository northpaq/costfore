# Requirements: AWS Platform
Move Haunting Report from Hostinger to AWS (account 779227446268, profile `predictif`, region us-east-1), and replace MariaDB with PostgreSQL. This repo (`northpaq/haunting-report`) continues past the hackathon; the Hostinger deployment stays with `bliu9881/haunting-report` and is not touched.
Status: approved 2026-11-28. D1 to D5 accepted as recommended.

## Decisions
**D1, web hosting: AWS Amplify Hosting (Next.js SSR).** Builds from GitHub on push, serves through Amplify's CDN, and runs server code under an IAM compute role. Rejected: App Runner (closed to new customers), ECS Express Mode (owner preference; an Application Load Balancer costs about $17 a month before any traffic).

**D2, database: Aurora Serverless v2 PostgreSQL, reached through the RDS Data API.** Amplify's SSR compute can't join a VPC, so it can't reach a private RDS instance. The Data API is HTTPS with IAM auth, so the cluster stays private and the app holds no database password. Minimum capacity 0 ACU with auto-pause after 1 hour idle; resuming can take up to 15 seconds. Rejected: a publicly reachable RDS instance (open to the internet, since Amplify has no fixed IPs), DynamoDB (future features need queries we can't list in advance), S3 Tables (kept for later analytics; too slow for page requests).

**D3, nightly refresh: AWS Lambda started by EventBridge Scheduler at 06:00 UTC.** Hostinger runs took 256 to 451 s, well inside Lambda's 15-minute limit. If the refresh outgrows it, move the same bundle to a scheduled Fargate task.

**D4, Gemini cost limits: a global daily budget in Postgres, plus a per-IP rate rule in AWS WAF.** Amplify runs many short-lived instances, so the per-process limiter (20 a minute, 500 a day) no longer caps total spend.

**D5, infrastructure as code: AWS CDK in TypeScript, in `infra/`.** The Amplify app is connected to GitHub once by the owner in the console; CDK owns everything else.

## Requirement 1: Hosting
**User story:** As the owner, I want every push to `main` to deploy the site on AWS without manual steps.
Acceptance criteria:
1. WHEN a commit is pushed to `main` of `northpaq/haunting-report`, THE Amplify app SHALL build and deploy `apps/web`.
2. THE build SHALL use the default Next.js build (Turbopack). The Hostinger workarounds (`--webpack`, `@next/swc-wasm-nodejs`, the standalone copy of the refresh bundle) SHALL be removed.
3. THE site SHALL serve every existing route (`/`, `/search`, `/building/[bbl]`, `/neighborhood/[nta]`, `/api/*`) over HTTPS with no login.
4. THE site SHALL run on a Node.js version Amplify supports that is 22 or newer, and the code SHALL NOT use APIs newer than that version.

## Requirement 2: Database
**User story:** As the owner, I want the rankings in PostgreSQL, private, with no password in the app, and costing almost nothing when idle.
Acceptance criteria:
1. THE rankings SHALL be stored in Aurora Serverless v2 PostgreSQL, with no public endpoint.
2. THE web app and the refresh SHALL reach the database only through the Data API, authorized by IAM roles scoped to this cluster and its secret.
3. THE `RankingStore` interface and its contract tests SHALL be unchanged in behavior. The same store code SHALL run against a local PostgreSQL (tests, development) and the Data API (AWS).
4. A publish SHALL replace all ranking tables at once or change nothing (neighborhood-rankings Requirement 4.2), and at most one publish SHALL run at a time.
5. WHILE the cluster is resuming from pause, THE building report SHALL show the ranking section as loading, retry, and if the lookup still fails, mark only that section as unavailable (neighborhood-rankings Requirement 1.5).
6. Civil dates SHALL be stored as `date` and instants as `timestamptz` (data-conventions).

## Requirement 3: Nightly refresh
**User story:** As the owner, I want rankings refreshed every night without a server to look after, and to know when a run fails.
Acceptance criteria:
1. THE refresh SHALL run daily at 06:00 UTC and publish through the same guards as today (shrink guard, first-run floors).
2. THE refresh deadline SHALL leave at least 60 s before the Lambda timeout, so a slow run records a failed `refresh_run` instead of being killed.
3. WHEN a run fails or does not finish, THE previous rankings SHALL stay live, and a CloudWatch alarm SHALL notify the owner by email.
4. `/api/health` SHALL report the latest published run, as today.

## Requirement 4: Secrets and configuration
1. `SOCRATA_APP_TOKEN` and `GEMINI_API_KEY` SHALL be stored in AWS Secrets Manager and read at runtime through the IAM role, never in the repo, the build output or logs.
2. Non-secret settings (cluster ARN, secret ARN, database name, `GEMINI_MODEL`) SHALL be environment variables.
3. Without `GEMINI_API_KEY`, THE summary panel SHALL say no reading is available, and nothing else SHALL change (ai-summary).

## Requirement 5: Cost limits
1. THE AI summary SHALL stop calling Gemini for the rest of the UTC day once a global daily budget (default 500 calls) is spent, counted in Postgres.
2. A WAF rate-based rule SHALL block a single IP that sends more than a set number of requests to `/api/building/*/summary` in 5 minutes.
3. THE stack SHALL set an AWS Budgets alert at $50 a month.
4. Idle cost (no traffic, one refresh a night) SHOULD stay under $15 a month.

## Requirement 6: Reversibility
1. `cdk destroy` SHALL remove every resource the stack created, except a final database snapshot.
2. No AWS resource SHALL be created before the owner reviews `cdk diff`.
