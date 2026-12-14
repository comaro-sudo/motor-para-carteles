# Learned Design Rules (Flyer Engine)

Persistent record of visual design decisions and layout preferences from real show reviews (BRAILLE and others). Keep these rules intact whenever touching templates (`src/model/templates/`), generator defaults (`src/model/generator.ts`), or layout tests (`src/model/__tests__/`).

---

## 1. Event name & presenter placement on photo posters (`poster.ts`)
- **Keep the event name (`eventName`) and `presenter` at the top whenever the top clears all faces** (user feedback 2026-12-13, BRAILLE `183`, `184`, `257`, `258`).
  - Even when faces near the top-middle force the big band headline/logo down (`headAtBottom: true`), the thin single-line event name stays at the top (trying full-width, then top-left, then top-right, then compact top-left/top-right corners) as long as it clears every face.
  - Only move `eventName` / `presenter` down above the bottom block if *every* top placement would cover a face.
- **Top-center `eventName` / `presenter` may graze hair, never the face** (user feedback 2026-12-13, BRAILLE `257`, `258`).
  - `faceLayout.ts` trims only the `+30%` top hair padding when testing a thin top-bar `eventName` / `presenter` (`y < 0.12`), and `poster.ts` prevents the subject-mask check (`subjectCovered`) from pushing a face-clear top-center `eventName` off-center just to avoid grazing hair. So when a vocalist's hair reaches near the top (`y ≈ 0.04..0.10`) while their actual face starts lower (`y ≥ 0.109`), `BRAILLE Y AMIGOS` stays proudly in the **top-center**.
- **Prefer top-left / top-right (including compact corner wrapping) over moving the event name to the bottom, and never let the corner event name shrink tiny** (user feedback 2026-12-13, BRAILLE `051`, `052`).
  - When faces occupy the top-right/top-middle and a corner has open sky/wall, `topCol: 'left'` has a lower penalty (`0.45`) than `headAtBottom: true` (`0.6`), and `tryTopLine` falls back to compact `32%` and `26%` top corners that wrap cleanly (`BRAILLE Y` / `AMIGOS`) with tighter tracking (`0.04`) and a minimum font size floor of `0.044 × fullSw` (~43–48 px on a 1080 px poster) so it stays bold and legible without touching any face.

## 2. Show-info text sizes on photo posters (`poster.ts`)
- **Never shrink show information just because it moved into a side column** (user feedback 2026-12-13, BRAILLE `028`, `548`, `659` vs `375`).
  - Side columns narrow the *wrap width* (`bf.sw = 0.56 × fullSw`) to stay clear of faces, but target font sizes (`maxPx` / `minPx`) must reference the **full safe width (`fullSw`)**, only shrinking a line if the text literally cannot fit the column width.
- **Support acts & hierarchy learned from `I-liked-these-the-best/`** (user feedback 2026-12-13, `01`, `16`, `51`, `22`, `24`, `75`):
  - On `poster.ts`: stack up to **5** support acts one per line (`actLines`) big and bold; only switch to flowing lines (`actsFlow`, `maxLines: 2`) for 6+ acts.
  - On `house.ts`, `night.ts`, `editorial.ts`, and `extra.ts`: use `maxLines: 2` in `actsFlow` (never `maxLines: 1`) so 4–5 band lineups stay bold and readable across 2 lines instead of collapsing to `minPx`.
  - Cities (`origin`) on joined and stacked lineups stay smaller (~48% of the band name) in the lighter `note` font on the same baseline (user 2026-11-27).

## 3. Finishes, colour, and logos
- **Mixed dark + light photo backgrounds behind text (`poster.ts` `textPerBox`):** uses 6 horizontal slices; when `spread > 0.22` or a box spans both dark (`< 0.35`) and bright (`> 0.65`) areas (e.g. dark brick on one side, bright wall on the other — BRAILLE `493` → `511`), **white text with dark shadow + subtle black outline** always wins over black text.
- **Reference benchmark — BRAILLE `661` (`punkis 4 (4)`):** gold-standard poster look (top-left event name + logo clearing the subject, big stacked 5-band lineup + full-sized date/venue/address/tickets, natural colour + film grain, per-box contrast flipping bottom-most line to black over bright skin/cloth).
- **First batches always use natural `color` + `bw`** (user 2026-12-13, BRAILLE `637` → `658`); `duotone` (like `neon`) stays in **Generate more** and **◐ Variations** so every photo × layout always gets a natural colour flyer and a B&W twin.
- **Film grain on posters by default** in both colour and B&W (user 2026-12-03, Option B); other layouts stay clean; no-grain remains an option in Show details, Variations, and Inspector.
- **Band logos:** bands deliver clean digital files (PNG/JPEG on black or white); flat/gradient keying handles them. White logos over light photos get a subtle black outline (0.5% of logo height, 1–3 px, 40% opacity; user 2026-11-21).
- **Faces & members:** never cover a face; skip layouts where a photo's crop would cut off a band member (`cutsFaces`); keep wall-poster faces filtered out via `memberFaces`. In `lineup.ts`, when 2+ faces span vertically, grow the photo strip from `0.27` up to `0.36` of safe height so both faces fit cleanly.
- **Horizontal mirroring (`_mirrors_h`) for wide frames (`lineup`, `house`):** when a square/portrait photo in a wide strip (`aspect < photo.aspect`) would chop off either detected faces OR the top of the band's `u2netp` subject mask (`crop.y > subjectTop + 0.05`, e.g. BRAILLE `409`–`412` → `419`–`422` `dependientes.jpg` where the guitarist's hair-covered head wasn't detected by UltraFace), `photoBox` automatically uses the symmetric 3×-wide `_mirrors_h` companion — **zoomed in vertically** to just the band's vertical span (and shifted horizontally away from edge faces, just like vertical `_mirrors` on `I-liked-these-the-best/old but gold/02-poster-color-full-logo(1).png`) so only a narrow slice of mirrored wall fills the edges and **no extra/duplicated faces** appear. In `lineup.ts`, the strip also grows up to `0.36` when `subjectTop` + a face span vertically, shrinking the mirror overhang to a few percent of plain background (user 2026-12-13).
- **Running order for bands (`ITINERARIO`):** bold typographic look (`02`-black and `08`-colour), never a corporate table; always Spanish; fan set-times (`HORARIOS`) uses start times only, band logo, and no venue/date/doors (user 2026-12-12).
