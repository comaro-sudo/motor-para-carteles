# Plan: Horizontal Mirroring (`_mirrors_h`) for Wide Frames (`lineup` / `house`)

Status: **done (2026-12-13).** Requested by user after reviewing BRAILLE `409`–`412` (`dependientes.jpg` in `lineup`, where the wide strip showed only the drummer's face and cut off the guitarist's head).

## Problem
- Vertical `_mirrors` (3× tall) solves square/wide photos in tall frames (`poster`).
- Wide frames like `lineup` (strip aspect `~0.37`) do the opposite: cropping a square (`1:1`) or portrait (`3:4`) photo vertically throws away 60%+ of the height, chopping off band members who stand higher in the frame — especially when a tilted/hair-covered face wasn't detected by UltraFace (like the guitarist in `dependientes.jpg`, while `u2netp` subject detection *does* see his head and body).

## Solution
Symmetric horizontal companion **`<name>_mirrors_h`** (3× as wide: original in the middle third, horizontally flipped copies on the left and right fading darker away from the joins):
1. **Model (`src/model/types.ts`, `src/model/mirror.ts`):**
   - `Asset.mirrorHId?: string`, `Asset.mirrorAxis?: 'v' | 'h'` (default `'v'` for backward compatibility).
   - `subjectTop(a)`: finds the topmost row of the band in `a.analysis.subject` (`24×32` mask, `SUBJECT_W × SUBJECT_H`).
   - `wideMirrorUseful(a, frameAspect = 0.37)`: true for non-mirror raster photos with `aspect > 0.65` when a wide crop either cuts off a detected face (`!facesFit`) **or** cuts off the top of the band's subject mask (`crop.y > subjectTop + 0.05`).
   - `mirrorCropH(photoAspect, frameAspect, faces?, subTop?)`: zooms in vertically to just the band's vertical span (`faces` + `subTop` with margin) rather than full height, and shifts horizontally away from faces near the left/right edges so only narrow mirrored wall/background fills the edges and **no duplicated faces** appear (matching the vertical `_mirrors` zoom style in `I-liked-these-the-best/old but gold/02-poster-color-full-logo(1).png`).
   - `lineup.ts`: grows the photo strip up to `0.36` of safe height when 2+ faces OR `subjectTop` + a face span vertically (`> 0.30`), minimizing horizontal mirror overhang.
2. **Pixels (`src/lib/assets.ts`):**
   - `mirrorBlobH(original)`: draws `3w × h` canvas with original at `x = w`, horizontally flipped copies at `0..w` and `2w..3w`, and horizontal dark fade gradients (`0 → 0.5` alpha) away from the joins.
3. **Wiring (`src/lib/actions.ts`, `src/model/templates/common.ts`, `src/model/faceLayout.ts`):**
   - `ensureMirrors()` creates `_mirrors_h` when `wideMirrorUseful(photo, 0.37)` (after subject masks finish so `subjectTop` is available).
   - `photoBox()` picks `photo.mirrorHId` + `mirrorCropH` when a wide frame (`frameAspect < photo.aspect`) would cut off faces or the top of the subject mask.
   - `faceLayout.ts` and `cropCutsFaces()` map faces horizontally when `mirrorAxis === 'h'`.

## Verification
- Unit tests in `src/model/__tests__/mirror.test.ts`.
- Visual E2E check on `dependientes.jpg` (`lineup`): both the guitarist's face and the drummer's face appear cleanly in `409`–`412`.
