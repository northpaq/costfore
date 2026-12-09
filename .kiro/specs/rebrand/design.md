# Design: Rebrand to Costfore
Implements requirements.md D1 to D6. Built with the `frontend-design` skill (`.kiro/skills/frontend-design`).

## Subject, audience, job
- Subject: one New York building's public record, read before signing a lease or a contract.
- Audience: renters first, buyers later; on a phone, often standing outside the building.
- Primary job: say plainly how this building compares with its neighbors, then show the records behind it.

## Direction: the Sanborn sheet
From 1867 to the 2000s, Sanborn maps recorded every New York building, colored by what it was made of: pink for brick, yellow for wood frame, blue for stone, grey for iron and fireproof. They are the city's most familiar building record and are what a researcher still pulls first. The site borrows their logic, not their look: color is a legend, every color means one thing, and the page reads like a sheet of a survey, not a marketing page.

## Tokens
| Token | Hex | Meaning |
|---|---|---|
| `--paper` | #EEF1EE | Page. Cool, slightly green-grey survey paper (not a warm cream) |
| `--ink` | #1D2733 | Text. Blue-black ink |
| `--graphite` | #55606B | Secondary text, rules, the strip's line |
| `--brick` | #A33A2C | Class C violations, the building's marker on the strip. Sanborn brick, deepened for text contrast |
| `--frame` | #7E600C | Class B violations. Sanborn frame yellow, darkened to an ochre that passes as text |
| `--stone` | #2F5F80 | Links and focus. Sanborn stone blue |
Contrast on `--paper` (computed 2026-12-09; the token test keeps it true, Requirement 5.2): ink 13.3:1, graphite 5.6:1, brick 5.8:1, frame 5.2:1, stone 6.0:1. All pass AA for body text. Frame was #8A6A10 at first (4.45:1, just under AA) and was darkened.

## Type
- One family: **Archivo** (variable, OFL, with a width axis from 62 to 125). Widths do the work instead of a second face:
  - The address headline in Archivo Expanded (width 125), weight 700, large. Addresses are the thing a visitor came for, and the expanded cut reads like a lettered map label.
  - Body in normal width, weight 400, 17 px, line height 1.55, measure under 70 characters.
  - Figures in tables and the counts row: tabular, semi-condensed (width 87), so columns align without a monospace face.
- Scale (1.25): 13, 15, 17, 21, 27, 34, 42, 53 px. Sentence case everywhere. No all-caps labels.
- Rejected: IBM Plex or Public Sans (common civic-tech defaults); a serif display over a sans body (the cream-and-serif default).

## Layout
```
 ┌───────────────────────────────────────────────┐
 │ [lens mark] Costfore                        │
 ├───────────────────────────────────────────────┤
 │ 1248 ST MARKS AVENUE          (Archivo Expanded)
 │ Brooklyn · tax lot 3-01361-0043 · Not this building? │
 │                                               │
 │ More violations per apartment than 91% of     │
 │ comparable buildings in Crown Heights (North) │
 │ fewest ─────────────┼──────────────●── most    │
 │                   median        this building │
 │ 262nd of 2,955 · score 9.50 · median 2.10     │
 │                                               │
 │ Summary of the records          (boxed, one box)
 │ Open violations   23 C  84 B  14 A            │
 │ Complaints to HPD …                           │
 │ … sources and data-as-of dates                │
 └───────────────────────────────────────────────┘
```
(The middle dots above are wireframe shorthand only; the real lines are sentences, per the skill's rule against dot-joined meta strings.)
- Left aligned, one column up to 680 px; from 1000 px, the section index sits in a 180 px left column, as today.
- Sections separated by space and a short graphite rule, like sheets in a bound atlas. One box only: the summary, because it is the one part written by a model and must read as separate from the records.
- The strip: a 2 px graphite line, a short tick for the median, a brick dot for the building, labels below in 13 px. Its one motion: the dot slides from the left edge to its place once on first paint (500 ms), off under reduced motion.

## Logo
(Superseded with the name change: the lens-and-lot mark was for Home Holmes. Costfore needs a new mark; task 7.)

Was: a magnifying lens whose glass holds a single tax-lot outline (an irregular four-sided lot with a building footprint inside), drawn in ink with the footprint in brick. Solid fills, readable at 16 px. Lockup: the mark left of "Costfore" in Archivo semi-expanded 700. Files as today: `app/components/logo.tsx`, `app/icon.svg`, `app/apple-icon.png`, `app/opengraph-image.png`, `app/twitter-image.png`, rendered from `docs/brand/*.html`.
- Rejected: a deerstalker hat or pipe (costume, the same trap as the séance), a house with a magnifier (the default real-estate icon).

## Review against the brief (skill step 2)
Checked against the templated defaults the skill lists:
- Cream background with serif and terracotta: avoided. Paper is cool grey-green, one sans family, the red is brick and means class C.
- Black with one acid accent: avoided.
- Broadsheet hairlines and dense columns: one column, generous space, short rules only between sections. The first plan used full-width hairlines between every block; changed to short rules plus space, because full-width hairlines on a single column read as the newspaper default.
- Identical rounded cards: one box on the page (the summary).
- Template chrome (eyebrows, dot-joined meta, monospace labels, "→" links): none. The first plan had a monospace BBL; changed to tabular Archivo, because a monospace data label is one of the listed tells.
- One bold element: the strip. Everything else is quiet.

## Copy changes
| Now | New |
|---|---|
| How haunted is your next building? | Check a New York building before you rent or buy. |
| Among its neighbors | Compared with nearby buildings |
| 12th most haunted of 900 buildings in … | More violations per apartment than 91% of comparable buildings in … 262nd of 2,955. |
| The medium's reading / The medium is reading the records… | Summary of the records / Reading the city's records… |
| The most haunted buildings in … | Buildings with the most violations per apartment in … |
| Haunting level: Cursed (5 of 5) | (removed; the strip's text equivalent states percentile, rank and median) |
| Consulting the city's records… (section loading) | Loading the city's records… |

## Code changes
- `app/components/spirit-board.tsx` and `lib/haunting.ts` → `app/components/neighborhood-strip.tsx`, with a pure `stripPosition(moreHauntedThan)` and property tests (0 to 1 maps to the line's ends; monotonic).
- `globals.css` tokens and fonts: `@fontsource-variable/archivo` replaces the two current font packages (reason for the dependency: D5; the old ones are removed, so the count stays one font package).
- `layout.tsx` metadata, `reading.tsx`, `record-index.tsx`, `ranking-section.tsx`, `page.tsx`, neighborhood page, MCP tool descriptions.
- Summary prompt: the role line and any themed wording in `packages/core/src/summary`; the sentence check is unchanged.
- A test that renders the main pages and fetches the API JSON, and fails on any banned word (Requirement 1.2).
- A test that computes contrast ratios from the CSS tokens (Requirement 5.2).
