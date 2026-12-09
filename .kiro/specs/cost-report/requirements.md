# Requirements: Cost Report
A free, simple page for anyone about to buy in New York City: "What this building may cost you". It lists the known cost risks for one building, each with a date or dollar estimate where one is possible, its public source, and the question to ask the managing agent, the seller or your attorney. It covers co-ops, condos and houses (1 to 4 family).
Status: approved 2026-12-09, D1 to D7. D3 revised and D7 added on owner request (report page plus a grounded chat).
Background (market research, 2026-12-09): renter tools are crowded; no tool found that lists a building's upcoming costs in one place; NYC Building X-Ray sells a related report for $79).

## Decisions
**D1, who it's for: buyers of co-ops, condos and houses in NYC.** The renter dossier stays at its own address; this is a separate, simpler page. Rejected: one page for renters and buyers (two audiences, two sets of questions).

**D2, what's in the first version.** By building type, from PLUTO's building class:
- Co-ops and condos: carbon fines (LL97, now and from 2030), facade (last FISP result and next cycle), unpaid fines and open permits.
- Houses: open permits (issued but never signed off), unpaid fines, and the flood zone. A unit-count difference is added only when a certificate of occupancy or a DOB job filing records units (owner decision 2026-12-09, after task 1 found only 12% of houses have a certificate of occupancy in open data).
- Rental and other building types: unpaid fines and open permits only, with a line saying the page is built for buyers.
Later, by separate tasks: sidewalk violations, tax liens and tax-break expiry, landmark district, gas piping (LL152).

**D3, the report page uses fixed, checked text; follow-up questions go to a grounded chat (D7).** The page's items and questions come from rules and wording templates filled with record values, so every claim traces by construction (product.md) and a page view costs nothing. Rejected: AI-written page text (a per-visit cost, and the page is what search engines index and everyone sees).

**D4, computed nightly, served as cached pages.** The refresh computes every building's report and stores it. A page view reads one row and is cacheable at the edge. One page per building at a stable address (`/b/<bbl>/<address-slug>`), with a sitemap, so people searching an address find it.

**D5, estimates are labeled as estimates.** The LL97 figure is a planning estimate from the building's own energy filing, not a DOB determination. The page says so beside the number, gives the filing year, and links the source.

**D7, "Ask about this building": a chat grounded in the database and a knowledge base.** The model answers only through tools: the building's records and computed estimates from Postgres, and short sourced entries explaining each rule. It never computes figures or states facts from memory. Every answer is checked before it is shown. The model and provider are chosen in task 8 (the existing Gemini key, or a model on Amazon Bedrock paid by AWS credits); no free tier that may train on prompts.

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

## Requirement 6: Houses
1. Open work: THE item SHALL list permits that were issued and never signed off (BIS jobs in permit-issued states, DOB NOW filings with a permit and no letter of completion), with the work described, the permit date, and how long it has been open. Applications that never reached a permit (disapproved, withdrawn, pre-filing) SHALL NOT count as open work.
2. Flood zone: THE item SHALL say whether part of the lot is in the 1% annual chance floodplain on FEMA's effective 2007 map and on the 2015 preliminary map (PLUTO `firm07_flag`, `pfirm15_flag`), and SHALL explain the difference in one line: the effective map decides when lenders require flood insurance on federally backed mortgages; the preliminary map is stricter and is used in the city's building code. It SHALL say the flag covers part of the lot, not necessarily the building, and SHALL NOT estimate an insurance premium. Question: ask for a flood insurance quote and an elevation certificate before the offer.
3. WHEN neither map includes the lot, THE item SHALL say so and add that floods happen outside these areas, without calling the house safe from flooding.
4. Units: WHEN a certificate of occupancy (BIS or DOB NOW) or a DOB job filing records dwelling units, and that number differs from PLUTO's residential units, THE page SHALL add an item stating both numbers, their sources and dates, and the question to ask the seller (proof of legal use). With no such record, no unit item is shown.

## Requirement 7: Freshness and trust
1. Every item SHALL show its source's "data as of" date; the page SHALL show when the report was computed.
2. THE disclaimer SHALL appear on every report: estimates from public records, which lag and can be wrong; not legal, financial or engineering advice; doesn't replace an attorney's review or an inspection.
3. A report SHALL be recomputed when any of its sources change, at most once a night.

## Requirement 8: Grounded chat
1. THE report page SHALL offer "Ask about this building", scoped to that building. It SHALL answer questions about the building's records, the rules in the knowledge base, and how they affect a buyer, and SHALL decline anything else in one sentence.
2. THE model SHALL get facts only from tools: `get_report(bbl)`, `get_records(bbl, kind)` (energy filing, facade filings, fines, permits, certificates of occupancy), and `lookup_rule(topic)` (knowledge base). Figures SHALL come from tool results; the model SHALL NOT calculate penalties or shares itself.
3. Before an answer is shown, a check SHALL confirm that every number and date in it appears in that turn's tool results, and that each sentence cites a record or a knowledge-base entry. Sentences that fail SHALL be removed; if nothing usable is left, the reply SHALL be "I can't answer that from the city's records" with what the records do cover.
4. Answers SHALL show their citations as links (dataset and record date, or the rule entry's official source).
5. THE chat SHALL NOT give legal, financial or engineering advice, SHALL NOT say a building is safe or a good buy, and SHALL point to an attorney, engineer or inspector where the question needs one.
6. Cost limits: at most 6 questions per conversation and a global daily budget counted in Postgres (default 500 conversations, `CHAT_DAILY_LIMIT`), plus the per-IP firewall rule when on Amplify Pro. Over the limit, the chat says it's busy and the report page is unaffected.
7. Text from visitors and from records SHALL be treated as data, never as instructions to the model; the address comes from city records, never from the URL (ai-summary injection rule).
8. Conversations SHALL NOT be stored with anything that identifies a visitor. Only counts and failure reasons are logged.

## Requirement 9: Knowledge base
1. THE knowledge base SHALL hold short entries (under 300 words each) for each rule the report uses: LL97, FISP, ECB/OATH penalties, open permits and sign-off, certificates of occupancy and legal units, plus what public records can't show.
2. Each entry SHALL cite official sources (NYC rules, DOB or HPD pages) with the date checked, and SHALL be reviewed by the owner before publishing.
3. Entries SHALL be versioned in the repo, and the chat SHALL cite the entry and its source.
