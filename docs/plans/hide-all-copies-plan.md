# Plan: hide every mirrored face, not just the floor ones

Status: **done (2026-12-13).** Implemented in `src/model/mirror.ts` (`copyBoxes`, `MAX_SIDE_MIRROR = 0.35`, `safeMirrorCrop3x3(..., { hideCopies: 'all' })`), `src/model/templates/common.ts`, and `src/model/__tests__/mirrorGuards.test.ts`. Uses the flyer's existing `mirrorFaces` style (light VHS default; VHS+ / soft blur in ◐).

The user asked: "maybe blur every face that's not on the center photo of the 3x3 mirror, plan it, don't write code neither implement it".

This follows `mirror-guards-plan.md` (built) and `design-rules.md` §4.

## 1. Today
- The virtual 3×3 mirror (`mirrorPad`) borrows space from flipped copies of the photo around it.
- The guards (`safeMirrorCrop3x3`) treat a face copy differently depending on where it lands:

| Where the copy lands | Today |
|---|---|
| Below the photo (floor reflection) | Allowed, hidden with light VHS (◐: VHS+ / soft blur) |
| Above the heads | **Refused**: the mirror may only reach into the empty space over the heads |
| Left / right (sideways copy) | **Refused**: the mirror may only reach into face-free sides |
| Corners | **Refused** |

- When the mirror is refused, the photo is skipped in that layout, or a zoomed poster zooms in less.
- In BRAILLE this skips **88** photo × layout flyers. Examples:
  - lineup strips of punkis 4 (2) with 5 members (652);
  - the 732831580 lineups (041–044), where the third member can't fit;
  - very wide photos in 9:16.

## 2. The idea
Hide **every** face copy outside the centre tile, in every direction, the way the floor ones are hidden now. The mirror could then reach further up and sideways, so many of the 88 skipped flyers would come back with every member shown.

## 3. How it would work
1. **Guard:** add `safeMirrorCrop3x3(…, { hideCopies: 'all' })`. Copies above and at the sides no longer refuse a crop. These still do:
   - leaving the 3×3 grid (smeared pixels);
   - a member not fitting (`facesFit`).
2. **Which boxes:** `floorBlurBoxes` becomes `copyBoxes(crop, faces, tiles)`, covering every tile except the centre (today: only the tile below). Each box keeps the hair margin; above the heads the box is flipped, so the hair sits below the face.
3. **Effect:** the same `mirrorFaces` effect (TS + Rust, pixel-identical) already takes any box in photo coordinates, so **no renderer change** is needed. Only more boxes are passed.
4. **Limits, so it doesn't turn into a kaleidoscope:** detected faces are hidden, but **bodies** are still doubled. A sideways mirror shows a second, flipped guitarist without a face (as in the old 171). Proposed caps:
   - mirror at most **35% of the photo's width per side**, and at most one photo height above;
   - never for photos with no detected face (nothing to hide, bodies only), as today;
   - only for **member** faces. Crowd and poster faces join once the Faces dialog exists (`band-faces-plan.md`).
5. **Preview first** (as with every crop change): a `mirror-preview.py` run on BRAILLE showing the 88 skipped combinations and how each would look with all copies hidden. The user picks before anything is wired in.

## 4. Expected effect (to check in the preview)
- Lineup / house strips with members at the edges (punkis 4 (2), 732831580, 213 Quintas): sideways mirrors with hidden face copies, so all members show and the flyer returns.
- Very wide photos in 9:16 (13.51.03): a mirror above the heads, with the upside-down copies hidden.
- Risk: doubled bodies and instruments at the sides read as a mirror trick more than the floor reflection does. The caps in §3.4 limit this, and the user decides from the sheets.

## 5. Questions for the user
1. **Effect for the new copies (above / sides):**
   - (a) the same as the flyer's floor style (light VHS default; VHS+ / Blur in ◐);
   - (b) always the soft blur ("blur every face", as asked).
   - Recommended: (a), so one flyer uses one style.
2. **Side mirror cap:** 35% of the photo per side (recommended), a smaller cap, or none?
3. **Scope:** all layouts, or only lineup/house strips (where most skips are)? Recommended: all, with the caps.
4. **Should the flyers dropped today come back automatically** when they pass, or as an option in Show details ("Allow bigger mirrors")? Recommended: automatically, after you approve the preview.

## 6. Size
- Model: about 60 lines (`copyBoxes`, the guard option, caps).
- Tests: property test, "no visible unhidden copy".
- Preview: run the existing script with the new option.
- No renderer, Rust or file-format change: `ImageElement.mirrorFaces.boxes` already holds any boxes.
