# Plan: find the faces at a mirrored edge before mirroring them

Status: **tile search on at import since 2026-12-18 (§6); and photos end where their edge cuts a face (§7).**

The user asked to plan this BRAILLE 225 (punkis 2, house) problem: the red-haired member at the bottom left stands at the photo's edge, her face was never detected, and the 3×3 mirror copies it unhidden, so it looks doubled.

Related: `hide-all-copies-plan.md` (hides copies of *detected* faces), `band-faces-plan.md` (the user picks faces by hand), `design-rules.md` §4.20 (this known limit).

## 1. Why it happens
- The mirror hides copies of the faces the detector found (`copyBoxes`). A face it missed is copied as is.
- The detector (UltraFace RFB-320, `src/lib/faceDetect.ts`) sees the **whole photo shrunk to 320×240**. A face at the edge, partly cut off, tilted, or in a collage (punkis 2 is torn-paper cut-outs) ends up tiny and scores under `MIN_SCORE = 0.75`.
- The band-outline mask doesn't help here either: in punkis 2 it doesn't cover her. A probe over BRAILLE found **10 other photos** whose outline touches an edge with no face near it (left/right/top). 4 of them are mirrored on a side today:
  - 732908822 (right)
  - 888312629 (right)
  - punkis 4 (5) (left)
  - punkis 4 (3)

  punkis 2 is **not** among them, so a mask-only rule would miss 225.

## 2. What to build
### 2.1 Second face search on the edges (the main fix)
- At import, after the normal detection, run UltraFace again on **4 edge strips**: left and right 30% of the width (full height), top and bottom 30% of the height (full width).
  - Each strip is scaled up to 320×240, so a face there is 2–3× bigger to the detector.
  - Lower score `EDGE_SCORE = 0.6`, since a false positive here costs little (§2.2).
- Faces found there that don't overlap a known face (IoU < 0.3) are stored as `analysis.edgeFaces?: Crop[]`. They are kept separate from `faces`, so crops, members and text placement don't change on their account.
- Cost: 4 extra detector runs per photo. Today one photo takes ~300 ms, so about +150–300 ms per photo, in the same worker pool (native ONNX on desktop).
- Old projects get edge faces computed when a batch is made, for photos without them (as subject masks are), so no re-import is needed.

### 2.2 Use them only to hide copies
- `copyBoxes` (and the floor version) take `faces ∪ edgeFaces`: a mirrored copy of an edge face is hidden with the flyer's style (light VHS / VHS+ / blur).
- The guards still decide the crop by member faces. A wrong edge face (a poster, a knee) just means a bit of hidden background in the mirrored wing, which is harmless.
- Question 1: should an edge face also count as a **member** (the crop must keep it)?

### 2.3 Safety net when there's still no face
For a mirrored side where the band outline touches the seam and **no** face (normal or edge) explains it, choose one (question 2):
- (a) **don't mirror that side**: shift the mirror to the other side, or the photo is skipped there (more skips);
- (b) **hide the whole mirrored band strip** near the seam (a band of VHS about one face tall where the outline crosses the seam);
- (c) leave it (rely on 2.1 and the Faces dialog).

### 2.4 Flag it for the user
- The "check faces" tag (`band-faces-plan.md` §3.3) also lights up for "band at a mirrored edge without a face". Then the user can mark it in the Faces dialog, and a marked face counts everywhere.

## 3. Tests and preview
- Unit tests:
  - an edge face's copy is hidden;
  - an edge face doesn't change the crop (unless question 1 says so);
  - a face in the centre is never in `edgeFaces`.
- A detector test on punkis 2 (BRAILLE source) through the e2e: the left-edge face is found by the edge pass.
- Preview first (`docs/` rule, user preference): BRAILLE before/after sheets of every mirrored flyer whose hidden boxes change (225–228 and the others), before wiring.

## 4. Questions for the user
All answered 2026-12-14 ("recommended"):
1. Should an edge-found face also **count as a member** (the crop must keep it whole), or only be hidden in mirrors? **User: only hidden** (the lower score finds more false faces).
2. Safety net for an unexplained band at a mirrored seam: **(a)** don't mirror that side, **(b)** hide that strip, or **(c)** leave it? **User: (c) for now**, then decide from the preview.
3. Edge search at import (+150–300 ms per photo) or only for photos that get mirrored? **User: at import**, in the same worker pool.

## 5. Measured (2026-12-18)
`node tests/e2e/run.mjs edge-faces-report` (about 50 s), on the 36 BRAILLE photos. The truth is the faces the user marked on 18 of them; the detector had missed 19. Sheets: `output/face-search-tiles-2026-12-18.png`, `output/face-search-mirrored-2026-12-18.png`.

**§2.1's strips were wrong.** A full-height side strip of a portrait photo is limited by its height, so the detector sees it no larger than in the whole photo. Built instead (`model/edgeFaces.ts`, `searchEdges` in `faceDetect.ts`): overlapping windows shown twice as large ("tiles"), and the photo extended with its own mirror image ("mirrored"), which turns a half face into a whole one.

| Search, score ≥ 0.75 | Missed faces found | False finds | Per photo |
|---|---:|---|---:|
| Tiles | **9 of 19** (punkis 3: all 3 missing, so 5 of 5) | 1: a jacket logo (35) | 309 ms |
| Mirrored | 1 of 19: **punkis 2's cut-off member** | 2: a lamp (19), a blurred passer-by's corner (24) | 65 ms |

- Also found, real people but not members: the crowd in IMPERIO (22) and two background figures (30).
- Zoom 3 and YuNet on the mirrored photo found fewer, or added more false finds.
- Not findable by any face search: hair over the whole face (1, 8), turned away in smoke (19). That needs the pose model.
- Small sample: one cut-off face. Treat the mirrored result as promising, not proven.
- So: **mirrored finds only hide mirrored copies** (a false one just blurs a bit of mirrored background). **Tile finds could become real faces**, which moves crops and text: the user decides, with flyer sheets first.

## 6. Tiles at import: on (user OK'd the flyers, 2026-12-18)
The user said yes to the search. `addTileFaces` (`model/edgeFaces.ts`) adds new finds to the detector's own, whose boxes stay exactly as they were. It skips photos with more than 6 faces already (crowds) and finds under a quarter of the smallest known face. Switch: `setTileSearch` (`faces.ts`), `TILES=1` in the BRAILLE run. Sheets: `output/face-search-flyers-1…5.png`, `output/face-search-dependientes-fixed.png` (`scripts/preview/batch-before-after.py`).

- Full BRAILLE run: 332 → 340 flyers, held back 42 → 34, 46 changed, 8 new, none lost. Faces: punkis 3 2 → 5, punkis 4 (1) 0 → 2, punkis 4 (5) 4 → 5, dependientes 1 → 2, two stage photos 0 → 1, punkis 4 (3) 4 → 7 (background people, no flyer changed). The jacket logo was not picked up in this run.
- **Fixed on the way:** the dependientes posters lost the drummer. `memberFaces` dropped him as "outside the outline and under half the guitarist's size" (46 %). When the outline holds half the faces or fewer, 40 % is now enough. No other BRAILLE photo changes; the wall-poster test (28 %) still passes. One real photo supports the 40 %.
- Weak spots left: in stage photo 7 the poster now shows the singer but cuts the guitarist (only the singer's face is found); punkis 3 posters 234 and 236 get a very small lineup to keep all 5 faces clear.
- Photo import in the browser run: 9.6 s → 13.8 s for 36 photos (two runs at once, so only indicative).

## 7. Faces cut by the edge: end the photo there (2026-12-18)
- **First try, rejected:** hide the mirrored copy of the cut face (§2.2). It found and blurred punkis 2's member, but half a face joined to its reflection still reads as one symmetrical "alien" face.
- **Built instead** (user: yes): `cutSides` / `noMirror` in `mirror.ts`. Where the edge cuts a face (`analysis.edgeFaces`, found at import on the photo extended with its mirror image), that side isn't mirrored. All the extra width comes from the other side, within the 35 % per side limit, with slightly less height if needed. If the members still don't fit, the layout is skipped for that photo.
- Punkis 2, house layout: crop x −0.19…1.19 → 0…1.35. Trade-off: the blurred copy on the other side is now a whole face. Sheet: `output/edge-fix-punkis2.png`.
- **On since 2026-12-18** (user OK'd the pictures). Switch: `setEdgeSearch` (`faces.ts`), `EDGES=1` in the BRAILLE run.
- Only cut faces the crop actually shows count (`safeCropAtEdges`). In the full batch a passer-by cut in the top corner had shifted the strips 217/218, where that corner isn't even visible; they are unchanged now.
- Full BRAILLE run: 342 → 340 flyers; only punkis 2 changes. Its two house flyers with the band logo can't fit everyone without mirroring that side, so they wait behind "Check faces".
