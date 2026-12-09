# Tasks: Cost Report
Order: confirm the data first (it decides what's possible), then pure core with property tests, then refresh and storage, then the page. Tasks marked **(owner)** need the owner.

- [x] 0. **(owner)** Approve D1 to D7 (2026-12-09)
- [x] 1. Data probes, recorded in docs/data-sources.md: LL84 `5zyy-y8am` (fields per fuel, floor area by type, latest year, coverage of co-ops and condos), FISP `xubg-57si` (result codes, cycles), ECB/OATH balances, DOB NOW jobs and BIS jobs sign-off status, certificates of occupancy (BIS and DOB NOW), PLUTO building class and co-op indicator. For each: join key, row counts, timing, quirks. Stop and report if certificates of occupancy can't be matched to lots. Result (2026-12-09, docs/data-sources.md): LL84 and facade data cover 86% and 89% of sampled large co-ops and condos; ECB balances are usable. **Stopped on houses:** only 12% of sampled 1–2 family houses have a certificate of occupancy in open data (records start in 2012), so the legal-units item can't work as designed; owner chose (2026-12-09): houses get open permits, unpaid fines and the flood zone (PLUTO's 2007 and 2015 flood map flags; 19,314 of 566,595 houses are in the 2007 floodplain, 42,979 in the 2015 one), plus a unit item only when a record gives a unit count
- [ ] 2. Pure core: `building-type.ts`, `ll97.ts` (factors from 1 RCNY 103-14 with property tests and the rule's examples), `fisp.ts`, `items.ts`, `wording.ts`
- [ ] 3. Source adapters in packages/core with fixtures, normalized at the edge (data-conventions)
- [ ] 4. Refresh: compute and publish `cost_report` with the ranking tables; new migration; timing inside the Lambda deadline
- [ ] 5. Web: single input (address or StreetEasy link), `/b/[bbl]/[slug]`, renter dossier kept at `/building/[bbl]`, sitemap, edge caching
- [ ] 6. Demand check before polishing: reports for 20 buildings now for sale (co-ops, condos, houses), shown to a few buyers and buyer's agents. **(owner)** picks who
- [ ] 7. Knowledge base: about 10 entries in `content/rules/`, each with official sources and the date checked. **(owner)** reviews every entry
- [ ] 8. Chat model choice: run 20 real buyer questions against the existing Gemini key and one or two Bedrock models; compare check pass rate, latency and cost per conversation; record in design.md. **(owner)** picks
- [ ] 9. Chat: tools over the stored tables, the answer check with property tests, `/api/chat/[bbl]`, daily budget and per-conversation cap, the chat panel on the report page with citations
- [ ] 10. Abuse and safety tests: off-topic questions declined, injection text in records and messages ignored, advice questions redirected, budget exhausted leaves the page working
- [ ] 11. Deploy to preview, check on phone and desktop with screenshots, then production with the owner's yes
