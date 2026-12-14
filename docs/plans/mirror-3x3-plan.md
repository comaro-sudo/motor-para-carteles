# Plan: 3×3 Seamless Mirroring (`mirror3x3`)

Status: **done (2026-12-13).** Virtual 3×3 mirroring (`mirrorPad: true` + `mirrorCrop3x3`) implemented in TS model, Konva/Canvas2D renderer, and Rust native renderer (`thumbs.rs`). Requested by user as the next evolution after vertical `_mirrors` (1×3) and horizontal `_mirrors_h` (3×1).

---

## 1. Why 3×3 Mirroring?
Right now the engine maintains two separate 1D mirror companions:
- **1×3 vertical (`_mirrors`)** — expands a square/wide photo up & down for tall frames (`poster`, `9:16`).
- **3×1 horizontal (`_mirrors_h`)** — expands a square/portrait photo left & right for wide strips (`lineup`, `house`).

A **3×3 mirror grid** places the original photo in the center tile `[1, 1]` and mirrors it seamlessly across all 8 neighbors:

```
┌───────────────┬───────────────┬───────────────┐
│  flip X + Y   │    flip Y     │  flip X + Y   │
│    [0, 0]     │    [1, 0]     │    [2, 0]     │
├───────────────┼───────────────┼───────────────┤
│    flip X     │   ORIGINAL    │    flip X     │
│    [0, 1]     │    [1, 1]     │    [2, 1]     │
├───────────────┼───────────────┼───────────────┤
│  flip X + Y   │    flip Y     │  flip X + Y   │
│    [0, 2]     │    [1, 2]     │    [2, 2]     │
└───────────────┴───────────────┴───────────────┘
```

### What 3×3 unlocks that 1×3 and 3×1 cannot do
1. **Simultaneous horizontal + vertical breathing room:** a tightly framed group shot in a `poster`, `lineup`, `house`, or `9:16` frame can zoom out slightly in **both** axes at once (e.g. a little extra sky above for `BRAILLE Y AMIGOS` + a little extra wall on the left/right so edge members aren't cropped).
2. **Always zoomed in — never showing duplicated faces:** just like `I-liked-these-the-best/old but gold/02-poster-color-full-logo(1).png` and `mirrorCropH` (BRAILLE `419`–`422`), the crop window stays tightly around the original tile `[1, 1]` and only borrows **narrow edge slices** (`5%–25%`) from the adjacent mirrored tiles where no face/body sits.
3. **One unified model instead of separate `mirrorId` + `mirrorHId` + `mirrorAxis`.**

---

## 2. Two Implementation Architectures (Comparison)

| Aspect | Option A: Baked 3×3 PNG/JPEG companion (`_mirrors_3x3`) | Option B: Virtual 3×3 at Render Time (**Recommended**) |
|---|---|---|
| **Resolution / Print DPI** | Must cap total canvas (e.g. `≤ 2400px`), shrinking center tile to `≤ 800px` — softer on `1080×1440` and 300 DPI print | **100% native original resolution** at every zoom level & 300 DPI print |
| **Prep speed (36 photos)** | Slower (~6–10 s encoding 9× pixel area) | **0.0 s** (eliminates the `3.3 s` mirror prep step completely!) |
| **Memory & `.flyer` file size** | +30–80 MB extra blobs in RAM & `.flyer` zip | **0 bytes** extra RAM or disk |
| **Renderer changes** | None (treated as a normal image asset) | Small draw helper in Canvas2D (`canvas.ts`), SVG (`svg.ts`), and Rust (`thumbs.rs` / `print.rs`) |
| **Backward compatibility** | Needs `mirror3x3Id` on `Asset` | `crop` can extend outside `[0, 1]` (e.g. `x: -0.08, y: -0.10, w: 1.16, h: 1.20`) with `mirrorPad?: boolean` on `ImageElement`; old `.flyer` files with `_mirrors` / `_mirrors_h` still open untouched |

### Recommendation: **Option B (Virtual 3×3 at Render Time)**
Because `crop` in `ImageElement` is already `{ x, y, w, h }` in normalized photo coordinates:
- When `el.mirrorPad === true`, any portion of `crop` outside `[0, 1] × [0, 1]` (clamped to `[-1, 2] × [-1, 2]`, i.e. the 3×3 grid) is rendered by drawing the overlapping tiles from the **original full-res photo** using `scale(±1, ±1)` and applying a subtle edge-darkening gradient (`0 → 0.5` alpha) starting at the `0` and `1` seams!
- **Zero extra assets, zero prep time, 100% full resolution, and cleaner `.flyer` files.**

---

## 3. Core Crop Math (`src/model/mirror3x3.ts` — pure TypeScript)

All coordinates are in **original photo space** (`[0, 1] × [0, 1]`), where `[-1, 0]` is the left/top mirrored tile and `[1, 2]` is the right/bottom mirrored tile:

1. **Compute the safe vertical & horizontal band of the band/faces:**
   - Vertical: `[yTop, yBot]` covering all `mainFaces` + `subjectTop(photo)` (with small headroom `0.04–0.06` above and `0.08` below).
   - Horizontal: `[xLeft, xRight]` covering all `mainFaces` (with small side margin `0.04`).
2. **Compute face-free mirror room in all 4 directions** (so no duplicated face ever enters the frame):
   - `topRoom = max(0, minFaceY - faceH * 0.6)` (same rule as vertical `mirrorCrop`: never show upside-down heads above).
   - `botRoom = 0.55` (floor/stage reflection below looks natural, like `02-poster-color-full-logo(1).png`).
   - `leftRoom = max(0, minFaceX - 0.02)` (stops before mirrored leftmost face).
   - `rightRoom = max(0, 1 - maxFaceRight - 0.02)` (stops before mirrored rightmost face).
3. **Fit `frameAspect` around `[xLeft..xRight] × [yTop..yBot]`:**
   - Expand the shorter axis to match `frameAspect`, distributing the overhang into `(leftRoom, rightRoom)` or `(topRoom, botRoom)` so:
     - The original band stays **zoomed in** (never zoomed out to show 3–5 copies of the band).
     - Overhangs stay inside the face-free rooms whenever possible.
     - If `crop` ends up entirely inside `[0, 1] × [0, 1]`, `mirrorPad` is `false` (no mirroring needed!).

---

## 4. Phased Implementation Plan

### Phase 1 — Pure Model & Unit Tests (`src/model/`)
1. Add optional `mirrorPad?: boolean` to `ImageElement` in `src/model/types.ts`.
2. Add `mirrorCrop3x3(photo, frameAspect, opts)` in `src/model/mirror.ts`:
   - Replaces both `mirrorCrop` (1×3) and `mirrorCropH` (3×1) with unified 3×3 original-space crops (`x, y` may be `< 0`, `x + w, y + h` may be `> 1`).
   - Keeps `facesFit`, `cropCutsFaces`, and `faceLayout.ts` (`boxToFace`) working directly with original-space coordinates — **no more `mirroredFaces` / `mirroredFacesH` coordinate remapping!**
3. Unit tests in `src/model/__tests__/mirror.test.ts`:
   - Square photo in `lineup` (`dependientes.jpg`): shows both faces, zero duplicated faces, `x < 0` or `x + w > 1` within `leftRoom`/`rightRoom`.
   - Wide photo in `poster` / `9:16` (`213quintas`): keeps `topRoom` face-free, extends into bottom floor reflection (`y + h > 1`).
   - Tightly framed group photo needing both X and Y margin: borrows narrow slices from all 4 sides + corners seamlessly.

### Phase 2 — Virtual 3×3 Renderers (TS + Rust)
1. **Canvas2D (`src/render/canvas.ts`):**
   - Add `drawMirrored3x3(ctx, img, crop, destW, destH)`: loops over tiles `tx ∈ {-1, 0, 1}`, `ty ∈ {-1, 0, 1}` that intersect `crop`, draws each intersecting sub-rect with `ctx.scale(tx === 0 ? 1 : -1, ty === 0 ? 1 : -1)`, and applies the subtle dark fade gradient (`0 → 0.5` alpha) outside `[0, 1] × [0, 1]`.
2. **SVG export (`src/render/svg.ts`):**
   - Emit clipped `<g>` with only the intersecting neighbor `<image>` transforms + gradient overlays.
3. **Rust native thumbnails & print export (`src-tauri/src/thumbs.rs`, `src-tauri/src/print.rs`):**
   - Mirror-index sampling `(mirror_coord(u), mirror_coord(v))` where `mirror_coord(t) = t < 0 ? -t : t > 1 ? 2 - t : t`, plus the exact same edge-fade alpha curve — literally ~15 lines of Rust, zero extra image allocations, and 300 DPI print sharpness!

### Phase 3 — Template Wiring & Legacy Cleanup
1. Update `photoBox()` in `src/model/templates/common.ts` to use `mirrorCrop3x3` + `mirrorPad: true` whenever `coverCrop` would cut a face or `subjectTop` (for both tall frames and wide frames).
2. Remove the need to pre-bake `_mirrors` and `_mirrors_h` in `ensureMirrors()` for new batches (saving ~3.3 s of batch prep time and tens of MBs of memory/zip size!), while keeping `repairMirrors()` and `mirrorAxis` support so older `.flyer` projects continue to open cleanly.
3. Add Inspector toggle ("Edge mirror fill: Auto / Off") so the user can toggle virtual 3×3 mirroring on any photo element in the editor.

### Phase 4 — Verification
1. `npx tsc --noEmit -p .` + `npx vitest run` + `cargo test --lib`.
2. Visual E2E check on BRAILLE (`dependientes.jpg` in `lineup`, `213quintas` in `poster` & `9:16`, plus `443` teal drummer) confirming:
   - Zero duplicated faces across all 860 flyers.
   - Faster batch prep (`mirrors: 0.0s`).
   - Crisp full-resolution output at 1080×1440 and 300 DPI print export.
