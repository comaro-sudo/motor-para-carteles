# Plan: find the faces at a mirrored edge before mirroring them

Status: **planned (2026-12-14), no code.**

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
1. Should an edge-found face also **count as a member** (the crop must keep it whole), or only be hidden in mirrors? Recommended: **only hidden**, because the lower score finds more false faces.
2. Safety net for an unexplained band at a mirrored seam: **(a)** don't mirror that side, **(b)** hide that strip, or **(c)** leave it? Recommended: **(c) for now**, then decide from the preview.
3. Edge search at import (+150–300 ms per photo) or only for photos that get mirrored (cheaper, but the first batch waits on it)? Recommended: **at import**, in the same worker pool.
