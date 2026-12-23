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
  - **Being revised (user 2026-12-14, `docs/plans/flyers/joined-lineup-plan.md`):** "now it's only a big column of bands; I think this worked better for some photos" (`old but gold`: 001, 007, 221, 327, 409, 519–522, 661 use the joined "•" line).
    - Prototype (uncommitted): joined lines are a poster layout option, chosen when the column would cover a face or clearly more of the band. In BRAILLE that's 16 of 168 posters, and posters covering a face went from 6 to 2.
    - **Rule (user 2026-12-14, built):** choose the big column or the 2 joined lines, **whichever doesn't hide a member's face**.
      - The column is the default; the joined lines are used only when they help (poster option `flow`, penalty 0.3).
      - The joined lines are **big** (fitted to the width, up to 2 lines, "•" between acts, cities smaller).
    - 483–488 work better joined; 511/512/708/709 work both ways.
    - Other layouts are unchanged for now.
  - On `house.ts`, `night.ts`, `editorial.ts`, and `extra.ts`: use `maxLines: 2` in `actsFlow` (never `maxLines: 1`) so 4–5 band lineups stay bold and readable across 2 lines instead of collapsing to `minPx`.
  - Cities (`origin`) on joined and stacked lineups stay smaller (~48% of the band name) in the lighter `note` font on the same baseline (user 2026-11-27).

## 3. Finishes, colour, and logos
- **Mixed dark + light photo backgrounds behind text (`poster.ts` `textPerBox`):** uses 6 horizontal slices; when `spread > 0.22` or a box spans both dark (`< 0.35`) and bright (`> 0.65`) areas (e.g. dark brick on one side, bright wall on the other — BRAILLE `493` → `511`), **white text with dark shadow + subtle black outline** always wins over black text.
- **Each line follows its own background, towards white only** (user 2026-12-13, BRAILLE `515`: "BRAILLE Y AMIGOS should be white").
  - A text line over mid-grey photo (average 0.4–0.5 behind that line, after B&W levels) gets **white + shadow**, even when the whole block's average (pulled up by a bright wall elsewhere) said black.
  - Never the other way: a lone black line inside a white block looks wrong (seen on BRAILLE `687` "NODRIZA ESTUDIO" during the change, then removed).
- **Liked as references (user 2026-12-13):**
  - `557`, `729` (lineup strips, narrow side mirror, all members);
  - `738`, `762` (WhatsApp 11.55.19 posters: zoomed-out mirror, lineup over the floor reflection, floor faces in light VHS).
- BRAILLE photo names here are the old ones; the new names are in `reference/test-shows/braille/photo-names.md` (renamed 2026-12-19).
- **Reference benchmark — BRAILLE `661` (`punkis 4 (4)`):** gold-standard poster look (top-left event name + logo clearing the subject, big stacked 5-band lineup + full-sized date/venue/address/tickets, natural colour + film grain, per-box contrast flipping bottom-most line to black over bright skin/cloth).
- **No editorial layout for a punk/metal show** (user 2026-12-14, BRAILLE: "looks too indie, this is a punk and metal show").
  - Show details → "Layouts in batches" leaves a layout out of every batch (`show.batch.skipLayouts`). A layout asked for on purpose (a lock, a dragged card) still works.
  - BRAILLE review runs untick editorial; `EDITORIAL=1` brings it back.
- **With "Colour + B&W twin" off, the first batch is all colour** (user 2026-12-14). A B&W pick is turned to colour, never left as a lone B&W flyer.
- **First batches always use natural `color` + `bw`** (user 2026-12-13, BRAILLE `637` → `658`); `duotone` (like `neon`) stays in **Generate more** and **◐ Variations** so every photo × layout always gets a natural colour flyer and a B&W twin.
- **Film grain on posters by default** in both colour and B&W (user 2026-12-03, Option B); other layouts stay clean; no-grain remains an option in Show details, Variations, and Inspector.
- **Band logos:** bands deliver clean digital files (PNG/JPEG on black or white); flat/gradient keying handles them. White logos over light photos get a subtle black outline (0.5% of logo height, 1–3 px, 40% opacity; user 2026-11-21).
- **Band order:** the playing order belongs only on the schedules. Flyers list the bands in whatever order fits the layout best (user, 2026-12-18).
- **Faces & members:** never cover a face; skip layouts where a photo's crop would cut off a band member (`cutsFaces`); keep wall-poster faces filtered out via `memberFaces`. In `lineup.ts`, when 2+ faces span vertically, grow the photo strip from `0.27` up to `0.36` of safe height so both faces fit cleanly.
- **Virtual 3×3 seamless mirroring (`mirrorPad`):** unified replacement for baked 1×3 (`_mirrors`) and 3×1 (`_mirrors_h`) companions across both tall (`poster`, `9:16`) and wide (`lineup`, `house`) frames (see `docs/plans/mirror/mirror-3x3-plan.md`). Renders mirrored neighbor tiles directly from the original full-resolution photo at render time (Canvas2D + Rust `thumbs.rs`), with **0 s prep time** and **100% native resolution** (matching `I-liked-these-the-best/old but gold/02-poster-color-full-logo(1).png` and BRAILLE `419`–`422` `dependientes.jpg`). In `lineup.ts`, the strip also grows up to `0.36` when `subjectTop` + a face span vertically, shrinking edge overhang to a few percent of plain background (user 2026-12-13).

## 4. Mirror guards: no copies of faces (user, 2026-12-13; `docs/plans/mirror/mirror-guards-plan.md`)
`photoBox` (`templates/common.ts`) applies these in order when the normal cover crop would cut a member off (`cropCutsBand`):

1. **When the mirror triggers:** a cut member face in **any** frame shape. The subject-mask top ("head the face detector missed") only counts in frames clearly wider than the photo (8% tolerance).
   - Before, a photo almost as tall as the frame slipped through with a member cut off (BRAILLE `dependientes 2` at zoom 1.3).
2. **Guarded mirror** (`safeMirrorCrop3x3`):
   - The mirror **never shows a copy of a face above the heads or at the sides**.
   - Above the photo it reaches only into the space over the heads, with 0.6 face-height of hair margin.
   - At the sides it reaches only into face-free room.
   - It never leaves the 3×3 grid (no smeared edge pixels).
   - **Today's zoomed-out look is kept** when it's safe: the band sits in the upper part and the lineup reads over the floor reflection. The user preferred it once text was on (BRAILLE WhatsApp 11.55.19 posters).
3. **Floor reflection faces are hidden, not refused.** Upside-down face copies in the mirror *below* the photo get **light VHS scanlines by default**.
   - ◐ Variations → "Mirrored faces": **VHS+** (medium VHS) or **Blur** (a soft blur, option B: radius 0.035 × box width, oval feathered 0.2).
   - Rejected (user, 2026-12-13): glitch slices, pixel sort, water ripple, mosaic; stronger blurs.
   - Code: `effects/mirrorFaces.ts`, and the identical Rust `mirror_faces` in `crates/flyer-imaging`.
4. **No safe mirror but the photo was zoomed** (the poster tries 1 / 1.15 / 1.3 to clear faces): **zoom in only as far as every member still fits** (`fittingZoom`). The zoom is not dropped and the try is not skipped.
5. **No safe mirror, no zoom:** keep the normal crop; batches **skip that photo in that layout** (`cutsFaces`; user: yes).
   - BRAILLE: 32 combinations skipped (wide strips with edge members, very wide photos in 9:16).
6. **A member further back still counts** (user review 2026-12-13, BRAILLE 029–034, 041–044).
   - A face counts as a member down to **15%** of the biggest face's area (was 25%): `MAIN_FACE_SHARE` in `mirror.ts`, the same value `faceLayout.ts` uses.
   - If the crop would cut them off, the guarded mirror brings them in. House 029–034: the third member, sitting further back, is now in frame.
   - If the mirror can't, the flyer is dropped (lineup 041–044).
7. **No detected faces → no sideways mirror** (user: "don't love" BRAILLE 171–174, 291–294, 433–436, 631–634).
   - When only the band's outline is known (heads turned, hair over faces), nothing can guard a mirror, and a wide mirror fills a lineup strip with doubled bodies.
   - Instead the strip shows a normal crop starting just above the band's top (`subjectTop − 0.04`), at the strip's own height.
8. **"Don't zoom in that much"** (user: BRAILLE 395/396; 691 "not sure").
   - A poster zoom (1.15 / 1.3, tried to keep text off faces) may never cut into the band's outline at the sides (`subjectSpanX`). It is reduced (`fittingZoom`) until the whole band is in.
   - This catches members whose face wasn't detected: in dependientes the guitarist's hair covers his face.
   - The zoomed-out **mirror still comes first** when a zoom cuts detected members (BRAILLE 738/762, "great", unchanged).
9. **Members whose face isn't detected can't be protected automatically.**
   - Example: BRAILLE punkis 3 (607 → now 603). Only 2 of its 5 faces were detected; the bottom member looks down.
   - Mark the face once (editor → Inspector → Mark faces…, or the planned Faces dialog in `band-faces-plan.md`). The rules above then include that member or drop the flyer.
10. **Known limit:** crowd or wall-poster faces still count as members until the user can pick the band's faces (`docs/plans/faces/band-faces-plan.md`).

### Second review, same day (BRAILLE numbers of that run)
11. **A mask that missed the band doesn't overrule the faces** (639, 642, 652: punkis 4 (2), "half face", "headless member").
    - When the subject mask holds fewer than half the detected faces, it missed the band (dark photo).
    - Then every face of similar size (0.5–2×) is a member wherever it is, not only at the same height (`memberFaces`).
    - The top member is now in frame (639, 642); the 5-member lineup (652) is dropped.
12. **No face found + a wide, tall outline → no narrow strip** (429 "not showing any face", 629 "only one face of 3").
    - Applies when the outline is taller than the strip shows (crop under 60% of the photo's height) and spread over more than half the width (several people, or lights the mask took for the band).
    - That photo is skipped in lineup/house strips. A lone figure stays: the strip starts at its head.
13. **2+ faces found but most of the band faceless → no narrow strip** (603: punkis 3, 2 of 5 faces found).
    - When over half of the outline has no face over it (`facelessShare` ≥ 0.5), there are more members than faces, and a strip would cut the unseen ones.
14. **Close-ups need room for the mouth** (689 "no nose or mouth").
    - A face wider than 35% of the photo must show 45% of its height below its detected box: with the eyes hidden (beanie) the box ends above the nose.
    - Otherwise the flyer is dropped. The night layout 706/707 ("okay") still fits.
15. **"Zoomed in" poster version, in addition to the original** (asked for 736, 760; made a default).
    - Posters of a photo flatter than the frame with 2+ members also come zoomed in (`Style.zoomIn`, `zoomedInCrop`): the tightest window around the members, with about a face width of shoulder room.
    - When it needs more height it mirrors above the heads only into empty space; the floor reflection takes the rest (faces in light VHS).
    - Labelled "· zoomed in". BRAILLE: 24 of them.
    - **A zoomed-in version that still puts text over a face is dropped** (user: 461/463 "hide faces with text", IMPERIO). It's an extra, the original stays, and bigger faces leave less room for text (`extraCoversFace` in `generator.ts`, applied in batches).
16. **Hide every mirrored face copy, not just the floor ones** (user 2026-12-13, BRAILLE `652` `punkis 4 (2)` in `lineup`; `docs/plans/mirror/hide-all-copies-plan.md`):
    - `safeMirrorCrop3x3(..., { hideCopies: 'all' })` prefers face-free headroom and face-free sides first, but when a photo with detected faces still needs extra width (up to **`MAX_SIDE_MIRROR = 0.35`** of photo width per side) or extra top headroom (after using the full floor reflection), it allows the 3×3 mirror and passes **every** visible mirrored face box (`copyBoxes(crop, faces, 'all')`) to `mirrorFaces` (same light VHS / VHS+ / soft blur style as the floor reflection).
    - Photos with **no** detected faces still never get sideways mirrors (rule 7), and extreme kaleidoscope strips exceeding 35% per side are still refused.
16. **Liked:** 706/707 (night, punkis 4 (4)).
17. **Hide every mirrored face** (built; `docs/plans/mirror/hide-all-copies-plan.md`).

### Third review (2026-12-14)
17b. **Where the photo's edge cuts a face, the photo ends there** (user, 2026-12-18, punkis 2): no mirror on that side, the extra width comes from the other one. Blurring the copy isn't enough, half a face plus its reflection reads as an "alien". On since the user OK'd the pictures.
18. **A hidden copy never touches the real photo** (017–020, 227/228, 231/232 "wrong face blurred").
    - The box around a mirrored face is clipped to its own tile. For a face at the photo's top edge, the hair margin used to reach across the seam and scramble the real face.
19. **No full-bleed poster when most of the band has no detected face** (233–236, punkis 3: "covering a band member face").
    - The rule: 2+ faces found and over half the band outline faceless (`posterHidesUnseenMembers`). Its text can't avoid faces nobody detected. Framed layouts keep the photo.
    - IMPERIO's stage photo (crowd faces outside the mask) falls under it too, so its posters are gone; the user had judged them bad anyway.
    - **User (2026-12-14): "don't drop those that easily".** To be replaced by better member detection (`docs/plans/faces/face-detection-plan.md`): first, text avoids the faceless parts of the band instead of dropping the poster.
    - **Replaced 2026-12-15 by soft faces** (user OK'd the preview; `face-detection-plan.md` §2.5).
      - For exactly these photos, each faceless part of the band outline gets a head box about one face in size (`posterSoftFaces`), and the poster's text avoids it after the real faces.
      - The poster is dropped (held back) only when no layout clears them.
      - Other photos don't get soft faces: a guitar or drum kit in the outline would move text for nothing.
      - BRAILLE: punkis 3 233–236 and IMPERIO 191/192 kept.
20b. **Ask before dropping** (user 2026-12-14, **built**: `docs/plans/faces/band-faces-plan.md` §3.3b). No flyer of the first batch is dropped for a face reason without first offering the user to mark the band members' faces.
    - A bar → the Faces dialog; held-back flyers are rebuilt with the user's faces.
    - Photos the user checked are trusted: only a real cut of a marked member drops a flyer.
    - Next: the engine learns from these picks (`docs/plans/faces/face-learning-plan.md`).
20. **Known limit:** a member whose face isn't detected, standing at the photo's edge, gets mirrored without being hidden. Example: BRAILLE punkis 2 house 225, the red-haired member at the bottom left looks doubled. Fix: mark the face (Mark faces…, or the planned Faces dialog). Planned automatic fix: a second face search on the photo's edges (`docs/plans/faces/edge-faces-plan.md`).
   - IMPERIO's posters cover a member face in every zoom option because about 15 crowd faces leave no clean layout. The user judged them all bad.
- **Set-times photo strip: nobody twice** (user 2026-12-19). When the strip's mirrored sides would repeat a member, the photo is shown once, narrower, with plain sides; blurred sides are a ◐ Variation (`docs/plans/mirror/set-times-doubles-plan.md`). Hiding only the copy's face isn't enough there.
- **Running order for bands (`ITINERARIO`):** bold typographic look (`02`-black and `08`-colour), never a corporate table; always Spanish; fan set-times (`HORARIOS`) uses start times only, band logo, and no venue/date/doors (user 2026-12-12).

## 5. Members whose face isn't visible (user, 2026-12-22; `docs/plans/faces/face-detection-plan.md` §2.4)
- A member found by the pose model (hair over the face, head back, dark light) is treated like a face: crops keep them, text and logos stay off their head, mirrored copies are hidden.
- Only sure heads of about member size count; the crowd and people behind the band don't.
- A photo where no face was found gets no narrow lineup strip, even when heads were found: the strip would show hair or a back.
