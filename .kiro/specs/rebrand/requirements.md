# Requirements: Rebrand to Costfore
> Name changed 2026-12-09 from Home Holmes to **Costfore** (cost + fore): the product became a cost report for buyers (cost-report spec), and "Home Holmes" sat next to Mike Holmes's home-inspection brand. Domain costfore.com unregistered on 2026-12-09; trademark search not done.
Turn the Kiroween "Haunting Report" into **Costfore**, a check of the costs a New York building may bring its buyer (cost-report spec), with the renter report kept alongside. The facts, sources and rules stay; the Halloween framing goes.
Status: draft, 2026-12-09, awaiting owner approval of D1 to D6. Domain: costfore.com (available on 2026-12-09, owner to buy; trademark search not done).
Out of scope: buyer features (sales, liens, certificates of occupancy), which need new datasets and their own spec (product.md). This spec only keeps the wording from shutting buyers out.

## Decisions
**D1, name and address: Costfore, costfore.com.** Repo `northpaq/costfore`. The Amplify app keeps its permanent name `before-you-sign`; only its `.amplify.app` address shows it.

**D2, voice: plain.** (Written for Home Holmes; the name no longer carries a detective idea, so the logo needs a new concept, task 7.) Section titles, the score and the summary use ordinary words ("Open violations", "Compared with nearby buildings", "Summary of the records"). No puns in the body, no "case closed". Reason: renters and buyers read this before a large decision; a theme in every heading would get in the way, which is what the séance framing risked too. Rejected: a full detective voice ("the evidence", "the suspect").

**D3, the score in words: "trouble score" is dropped; the score is "violations per apartment".** The ranking line becomes "More violations per apartment than 91% of comparable buildings in Crown Heights (North). 262nd of 2,955." The five named levels (Peaceful to Cursed) are removed. The formula, window and ranks don't change (neighborhood-rankings D2, D3).
- Alternative: keep five levels with neutral names (Low, Below average, Typical, High, Very high). Rejected because a level name adds a judgment the numbers already make, and "Very high" reads as a safety verdict, which product.md forbids.

**D4, the one bold element: a neighborhood strip** replaces the spirit board. A horizontal line from fewest to most violations per apartment among the neighborhood's comparable buildings, with this building's position, the neighborhood median, and the exact rank printed beside it. It is information, not decoration, and it never replaces the rank (product.md).
- Uses only stored data (percentile, median). A strip with the real distribution behind it (deciles per neighborhood) would need the refresh to store more; left as a later option.

**D5, visual direction: "the Sanborn sheet".** Grounded in New York's own building records: the Sanborn fire-insurance maps, which colored every building by material (pink brick, yellow frame, blue stone, grey iron). Colors carry meaning here too (violation classes, links), on a cool paper ground, with one type family whose widths do the work. Details and the check against templated defaults are in design.md.

**D6, internal names change last.** `@haunting/*` packages, the `haunting` database schema, `lib/haunting.ts`, the MCP server name and tool descriptions are renamed in a final task, after the visible rebrand ships. The schema rename needs a migration and a coordinated refresh.

## Requirement 1: Name everywhere a visitor sees it
1. THE site title, header lockup, page titles, Open Graph and Twitter cards, favicon, Apple icon and `metadataBase` SHALL say Costfore and point at https://costfore.com (until the domain is connected, the Amplify URL).
2. No visitor-facing text SHALL use haunted, haunting, cursed, possessed, restless, medium, séance, spirit or ghost. A test SHALL scan rendered pages and API JSON for these words.
3. THE disclaimer on every report SHALL stay: the data can lag or be incomplete, and this isn't legal advice, an inspection or a safety guarantee.

## Requirement 2: Ranking in plain words
1. THE ranking section SHALL show the percentile sentence, the rank and count, the neighborhood link, the score with its formula, and the neighborhood median (D3).
2. THE neighborhood strip SHALL mark the building's percentile and the median, and SHALL have a text equivalent for screen readers that states the same numbers.
3. Neighborhood pages SHALL be titled "Buildings with the most violations per apartment in <neighborhood>".
4. All not-rankable messages SHALL keep their current meaning in plain words.

## Requirement 3: Summary
1. THE AI summary SHALL be titled "Summary of the records", with the loading line "Reading the city's records…".
2. THE prompt SHALL keep every rule in ai-summary (facts only, sources per sentence, the sentence check) and SHALL NOT change what the summary may claim. Only its title, its system role wording and any themed phrasing change.

## Requirement 4: Renters and buyers
1. THE home page SHALL address both: "Check a New York building before you rent or buy." It SHALL NOT promise buyer data the app doesn't have.
2. Copy that says "renter" where it would apply to a buyer too SHALL say "you".

## Requirement 5: Design system
1. `.kiro/steering/design-system.md` SHALL be replaced with the Sanborn sheet tokens, type and layout (design.md), and the haunted-design spec SHALL be marked superseded.
2. Text and interactive colors SHALL meet WCAG AA (4.5:1 for body text, 3:1 for large text and UI marks) on their backgrounds, checked by a test that computes the ratios from the tokens.
3. Pages SHALL work from 320 px wide, with visible keyboard focus, and the strip's one motion SHALL be off under `prefers-reduced-motion`.

## Requirement 6: Internal names (D6)
1. Packages SHALL be renamed `@costfore/*`, the schema `costfore` through a new migration, and the MCP server `costfore`, with tests and builds passing, and the old schema dropped only after a refresh has published into the new one.
