# Tasks: Rebrand to Home Holmes
Order: the visible rebrand first, behind tests that catch leftover theme words and weak contrast; internal names last (D6). Tasks marked **(owner)** need the owner.

- [x] 0. Repo renamed `northpaq/homeholmes` (2026-12-09); old names `haunting-report` and `before-you-sign` redirect
- [ ] 1. **(owner)** Approve D1 to D6. Run a trademark search for "Home Holmes" (USPTO). Buy homeholmes.com (Route 53, $16 a year, privacy protection on)
- [ ] 2. Guard tests first: the banned-word scan over rendered pages and API JSON (fails today), and the contrast test over the new tokens
- [ ] 3. Tokens, Archivo, and `design-system.md` rewritten for the Sanborn sheet; haunted-design spec marked superseded
- [ ] 4. Neighborhood strip replaces the spirit board: pure `stripPosition` with property tests, the component, its text equivalent, one motion
- [ ] 5. Copy: every row of the copy table in design.md; home page for renters and buyers; disclaimer wording kept
- [ ] 6. Summary title, loading line and prompt role wording; ai-summary tests still pass, including the sentence check
- [ ] 7. Logo and images: lens-and-lot mark in all five files, rendered from `docs/brand/`
- [ ] 8. Metadata and URLs: title, Open Graph, `metadataBase` from a `SITE_URL` variable (Amplify URL until the domain is connected)
- [ ] 9. Deploy to `preview`, check at 320 px, 768 px and 1280 px with screenshots, keyboard focus, reduced motion; fix what the screenshots show
- [ ] 10. **(owner)** Connect homeholmes.com to the app after production is live (`aws amplifygen3 domain`), with the owner's yes
- [ ] 11. Internal names (D6): `@homeholmes/*` packages, MCP server name, `homeholmes` schema by a new migration; drop `haunting` after one refresh publishes into the new schema
- [ ] 12. Docs: README, product.md wording (owner approval), SUBMISSION.md left as the hackathon record
