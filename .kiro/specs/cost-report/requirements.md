# Requirements: Cost Report
A free, simple page for anyone about to buy in New York City: "What this building may cost you". It lists the known cost risks for one building, each with a date or dollar estimate where one is possible, its public source, and the question to ask the managing agent, the seller or your attorney. It covers co-ops, condos and houses (1 to 4 family).
Status: draft, 2026-12-09, awaiting owner approval of D1 to D6.
Background (market research, 2026-12-09): renter tools are crowded; no tool found that lists a building's upcoming costs in one place; NYC Building X-Ray sells a related report for $79).

## Decisions
**D1, who it's for: buyers of co-ops, condos and houses in NYC.** The renter dossier stays at its own address; this is a separate, simpler page. Rejected: one page for renters and buyers (two audiences, two sets of questions).

**D2, what's in the first version.** By building type, from PLUTO's building class:
- Co-ops and condos: carbon fines (LL97, now and from 2030), facade (last FISP result and next cycle), unpaid fines and open permits.
- Houses: open permits and work not signed off, and legal units (the certificate of occupancy against the units PLUTO records).
- Rental and other building types: unpaid fines and open permits only, with a line saying the page is built for buyers.
Later, by separate tasks: flood zone, sidewalk violations, tax liens and tax-break expiry, landmark district, gas piping (LL152).

**D3, no AI on the page.** Cost items and questions come from rules and fixed wording templates, filled with values from the records. Each sentence is generated from one record or one calculation, so every claim traces by construction (product.md). Gemini is not used. Rejected: AI-written summaries (per-visit cost, and a second check would still be needed).

**D4, computed nightly, served as cached pages.** The refresh computes every building's report and stores it. A page view reads one row and is cacheable at the edge. One page per building at a stable address (`/b/<bbl>/<address-slug>`), with a sitemap, so people searching an address find it.

**D5, estimates are labeled as estimates.** The LL97 figure is a planning estimate from the building's own energy filing, not a DOB determination. The page says so beside the number, gives the filing year, and links the source.

**D6, free, no accounts, no ads.** Revenue options (agent plan, change alerts) are out of scope. No broker or lender placements, ever, because they would undercut trust.

## Requirement 1: One box, one page
1. THE home page SHALL have one input that accepts an NYC address or a StreetEasy listing link, and SHALL resolve it to one building, asking the user to choose when the address is ambiguous (building-linker rules).
2. THE report page SHALL show the address it resolved, the building type, and a "Not this building?" link (product.md).
3. THE report page SHALL show at most five cost items, most costly first where a dollar estimate exists, then by date.
4. THE page SHALL work at 320 px, load with no client-side data fetching for the cost items, and need no sign-up.

## Requirement 2: Each cost item
1. Every item SHALL have: a one-sentence finding, a figure (dollars a year, a date, or a count) when the record supports one, the dataset and record date it came from with a link, and one question to ask.
2. An item SHALL say which rule or record it is about in plain words, without codes as the main text (codes may follow in parentheses).
3. WHEN a rule doesn't apply to the building (for example LL97 under 25,000 sq ft, FISP at six stories or fewer), THE page SHALL say so in one line, with the reason, and SHALL NOT present it as good news.
4. WHEN a rule applies but the record is missing (no energy filing, no facade filing on file), THE page SHALL say the record is missing and that a missing filing can itself carry penalties, and SHALL NOT estimate.
5. WHEN no item has a finding, THE page SHALL say what was checked and that public records don't cover the building's finances, reserves, board minutes or physical condition. It SHALL never say the building is fine.

## Requirement 3: Carbon fines (LL97), co-ops and condos
1. THE estimate SHALL use the building's latest LL84 filing: energy use by fuel, gross floor area by property type, and the emissions factors and limits in 1 RCNY 103-14, and SHALL report tons over the limit and the penalty at $268 per ton, for 2024–2029 and for 2030–2034.
2. THE calculation SHALL be a pure function with property tests: no penalty at or under the limit; the penalty never decreases when any fuel's use increases; the 2030 penalty is never below the 2024 one for the same inputs; zero floor area or missing data returns "can't estimate", never zero.
3. THE page SHALL show the yearly figure for the current period and from 2030, and the share per apartment when the unit count is known, labeled as a rough split.

## Requirement 4: Facade (FISP), co-ops and condos
1. THE item SHALL show the latest filing's result (safe, safe with a repair and maintenance program, or unsafe), its filing date and cycle, and when the next cycle is due.
2. WHEN the latest result is unsafe, or no report was filed for the current cycle, THE item SHALL come first among items without a dollar figure.

## Requirement 5: Money owed and open work
1. THE item SHALL show unpaid ECB/OATH penalty balances in dollars, the number of open violations they come from, and the oldest one's date.
2. THE item SHALL show permits or jobs that are open or not signed off, how old they are, and what work they describe.

## Requirement 6: Legal units, houses
1. THE item SHALL compare the dwelling units on the latest certificate of occupancy with the residential units in PLUTO, and SHALL flag a difference in either direction.
2. WHEN no certificate of occupancy is on file (common for older houses), THE item SHALL say so and suggest asking the seller for proof of legal use (for example a letter of no objection), without implying the use is illegal.

## Requirement 7: Freshness and trust
1. Every item SHALL show its source's "data as of" date; the page SHALL show when the report was computed.
2. THE disclaimer SHALL appear on every report: estimates from public records, which lag and can be wrong; not legal, financial or engineering advice; doesn't replace an attorney's review or an inspection.
3. A report SHALL be recomputed when any of its sources change, at most once a night.
