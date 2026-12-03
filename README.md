# Haunting Report

How haunted is your next NYC building? Type an address and get a report built from the city's own records: HPD housing violations, HPD complaints and evictions, ranked against every comparable building in the neighborhood.

Built with [Kiro](https://kiro.dev) for Kiroween 2026, Frankenstein category. NYC publishes these records as separate datasets that use different building identifiers. Haunting Report stitches them together into one record per building.

> Records can lag or be incomplete. This is not legal advice or a safety guarantee.

**Hackathon version (live):** https://perky-mediumvioletred-giraffe-73.hostingersite.com, from [bliu9881/haunting-report](https://github.com/bliu9881/haunting-report). **Demo video:** https://www.youtube.com/watch?v=UQHhXXxCmYs

This repo continues the project after the hackathon and is moving to AWS Amplify with PostgreSQL (spec: `.kiro/specs/aws-platform`).

The Kiroween write-up, including how Kiro was used, is in [docs/SUBMISSION.md](docs/SUBMISSION.md).

## What it does
- **Address search.** Resolves free text to one building with NYC's geosearch service. When an address is ambiguous (no house number, no borough, a street that doesn't match), it asks the user to choose instead of guessing.
- **Neighborhood ranking.** Every residential building with 3 or more apartments (about 172,000) is scored and ranked within its 2020 Neighborhood Tabulation Area. Score = (3 × class C + 2 × class B + 1 × class A) HPD violations over 36 months, divided by apartments.
- **Neighborhood pages.** The 10 highest-scoring buildings in each neighborhood, with their raw counts.
- **Nightly refresh.** A scheduled job pulls fresh counts from NYC Open Data and swaps them in atomically. If a source fails or comes back short, the previous rankings stay live.

## Use it from Kiro (MCP)
`apps/mcp` is an MCP server with four read-only tools: `find_building`, `building_report`, `neighborhood_most_haunted` and `rankings_status`. It reads the live site's public JSON API, so it needs no keys.

```sh
npm install
mkdir -p .kiro/settings && cp apps/mcp/kiro-mcp.json .kiro/settings/mcp.json
```
Then reconnect MCP servers in Kiro and ask, for example, "Find 1248 St Marks Ave, Brooklyn and summarize its open violations." Set `HAUNTING_BASE_URL=http://localhost:3000` in the server's `env` to use a local copy of the site. `npx tsx apps/mcp/scripts/smoke.ts` checks every tool from the command line.

## Repository layout
| Path | What it is |
|---|---|
| `packages/core` | Pure logic: identifier normalization, address resolution, the Socrata client, scoring, ranking and assembly. |
| `packages/store` | Ranking storage and the Gemini daily budget: a PostgreSQL 17 store and an in-memory store with one shared test suite. |
| `apps/refresh` | The nightly refresh: an AWS Lambda bundle and a local command. |
| `apps/web` | The Next.js app. |
| `apps/mcp` | The MCP server for Kiro and other MCP clients. |
| `infra` | AWS CDK stack for the refresh Lambda, its schedule, alarms and budget. |
| `migrations` | SQL migrations Amplify applies to the database on each deploy. |
| `docs/data-sources.md` | Every dataset, its identifiers and quirks, and what each probe found. |
| `.kiro/` | Kiro specs, steering and hooks used to build the project. |

## Run it locally
Requirements: Node.js 22 or later (production runs Node 24), npm, and PostgreSQL 17.
```sh
npm install
cp .env.example .env        # DATABASE_URL points at a local PostgreSQL 17
createdb -p 5433 haunting && createdb -p 5433 haunting_test
psql -p 5433 -d haunting -f migrations/20261128120000_haunting_schema.sql
npm test                    # unit and property tests; no network or database needed
npm run test:db -w @haunting/store    # store tests against PostgreSQL
# Load the rankings (a few minutes; longer when NYC Open Data is slow)
npm run build -w @haunting/refresh
npm run refresh -w @haunting/refresh
# Start the web app on http://localhost:3000
npm run dev -w @haunting/web
```
`SOCRATA_APP_TOKEN` is optional. It raises NYC Open Data's rate limits.
## Production build
```sh
npm run build -w @haunting/web      # Amplify's Next.js adapter; output in apps/web/.amplify
npm run build -w @haunting/refresh  # dist/lambda/lambda.cjs for the Lambda, dist/refresh.cjs for local runs
npm test --prefix infra             # CDK stack assertions
```
Amplify builds and deploys on every push to `main` (`amplify.jsonc`). See `.kiro/steering/deployment.md` for the AWS setup.
## Data
All data comes from [NYC Open Data](https://opendata.cityofnewyork.us/): HPD Housing Maintenance Code Violations (`wvxf-dwi5`), HPD Complaints and Problems (`ygpa-z7cr`), Evictions (`6z8x-wfk4`), PLUTO (`64uk-42ks`) and the 2020 Census Tract to NTA equivalency (`hm78-6dwm`). Address search uses [NYC Geosearch](https://geosearch.planninglabs.nyc/).

## License
MIT. See [LICENSE](LICENSE).
