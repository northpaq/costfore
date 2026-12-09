# Design: Cost Report
Implements requirements.md D1 to D7. Visual direction and name come from the rebrand spec (Home Holmes, the Sanborn sheet); the neighborhood strip is not on this page.

## Data flow
```
nightly refresh (Lambda, existing)
  ├─ rankings, as today
  └─ cost reports:
       1. PLUTO           building class, floors, units, floor area, firm07_flag, pfirm15_flag (existing pull, more fields)
       2. LL84            energy use by fuel, floor area by type       5zyy-y8am
       3. FISP filings    result, cycle, filing date                   xubg-57si
       4. DOB ECB         active violations, balance due               6bgk-3dad
       5. DOB jobs        BIS ic3t-wcy2, DOB NOW w9ak-ipjd: permit issued, not signed off
       6. Certificates of occupancy  BIS bs8b-p36w, DOB NOW pkdm-hqz6 (2012 onward; units only)
       7. compute items per building (pure), write cost_report rows
web: /b/<bbl>/<slug> reads one row, renders, Cache-Control: public, s-maxage=86400
```
All dataset IDs were probed in task 1 (docs/data-sources.md, "Cost report probes"). FEMA's NFHL service refused connections from the laptop on 2026-12-09; PLUTO's flood flags replace it for the first version. Zone type and base flood elevation would need NFHL, probed from AWS later.

## Pure core (`packages/core/src/costs/`)
- `building-type.ts`: PLUTO building class to `coop | condo | house | rental | other`. Houses are classes A and B (and S0-S2 with 1-4 units); condos R; co-ops by class (C6, C8, D0, D4) and, when known, the DOF co-op indicator. Unit-tested on real class codes.
- `ll97.ts`: `estimateLl97(filing, period) -> { tonsOver, penalty } | { kind: "cannot_estimate", reason }`. Factors and limits are constants copied from 1 RCNY 103-14 with a source comment and the rule's date; a test pins them to the rule's published example values.
- `fisp.ts`: latest filing and next cycle from the filings and the published cycle schedule.
- `items.ts`: `buildItems(inputs, type) -> CostItem[]`, ordering and the "doesn't apply" and "missing record" cases.
- `wording.ts`: one template per item kind and state. Templates take only typed values, never free text from a record except the permit's work description, which is clipped and escaped.

```ts
interface CostItem {
  kind: "ll97" | "facade" | "money_owed" | "open_work" | "flood" | "units";
  state: "finding" | "not_applicable" | "missing_record" | "clear";
  finding: string;                 // one sentence
  figure?: { dollarsPerYear?: number; date?: string; count?: number };
  question?: string;               // absent for not_applicable
  source: { dataset: string; recordDate: string; url: string };
  estimate: boolean;               // D5
}
```

## Storage
- `haunting.cost_report(bbl text primary key, building_type text, items jsonb, computed_at timestamptz, sources_as_of jsonb)`, swapped nightly like the ranking tables (same publish path, same lock). A new migration file; nothing edits the existing one.
- Size: one row per lot with any applicable item, likely a few hundred thousand rows of about 2 KB, under the 1 GiB Basic limit. Task 1 measures it.

## Web (`apps/web`)
- `/` gets the single input. A StreetEasy link is parsed for the address (path segments); anything else goes to the geosearch resolver.
- `/b/[bbl]/[slug]`: server-rendered from one row. Slug mismatch redirects to the canonical slug. No row: the building isn't in PLUTO, or nothing was computed; say so plainly.
- `sitemap.xml` from the table, split by borough (the 50,000-URL sitemap limit).
- The renter dossier moves to `/building/[bbl]` unchanged and is linked from the report ("City records for renters").

## Grounded chat (D7)
```
browser ─► POST /api/chat/<bbl>  { messages }   (no cookies, no account)
  server:
    1. budget check (Postgres, like summary_budget) and per-conversation cap
    2. model call with tools:
         get_report(bbl)           -> the stored cost_report row
         get_records(bbl, kind)    -> rows from the nightly tables (energy, facade, fines, permits, CO)
         lookup_rule(topic)        -> knowledge-base entry + its sources
    3. loop until the model answers (at most 4 tool rounds, 20 s total, under the 60 s function limit)
    4. check: every number and date in the answer appears in this turn's tool results; every sentence
       has a citation id that matches a tool result. Drop failing sentences (reuses checkSummary's approach)
    5. return { sentences: [{ text, citations }] } with Cache-Control: no-store
```
- Tools read only the stored nightly tables, so a chat never calls Socrata and a question costs one model conversation and a few indexed reads.
- The building's address and type come from `get_report`, never from the request.
- `packages/core/src/chat/`: pure pieces with tests: the tool schemas, the answer check (property: an answer whose numbers all come from tool results passes; adding any number not in them fails), and citation matching.
- Knowledge base: `content/rules/*.md` in the repo, front matter with `topic`, `sources` (url, checked date), `reviewed_by`. Loaded at build time; `lookup_rule` matches by topic id, not free-text search, so the model can only fetch entries that exist.
- Model: task 8 compares the existing Gemini key and Amazon Bedrock models on 20 real questions for accuracy (check pass rate), latency and cost per conversation.

## Copy examples
- LL97 finding: "Based on its 2025 energy filing, this building is about 410 tons of carbon over its limit, which is about $110,000 a year now and about $370,000 a year from 2030." Question: "What is the board's plan for Local Law 97, and is the cost in the budget or reserve study?"
- Not applicable: "Local Law 97 doesn't apply: the building is about 9,000 sq ft, under the 25,000 sq ft threshold."
- Flood: "Part of this lot is in the high-risk flood area on FEMA's 2015 preliminary map, but not on the 2007 map that lenders use today." Question: "Can you get a flood insurance quote and an elevation certificate before making an offer?"
- Units: "The 2016 certificate of occupancy allows 2 apartments; city tax records count 3." Question: "Can the seller show the third unit is legal, or plan for it not being rentable?"

## Out of scope for the first version
Flood zone types and base flood elevations, stormwater flood maps, sidewalk, tax liens and abatements, landmarks, LL152; unit-level data; accounts, alerts, payments; other cities; chat across several buildings or neighborhoods.
