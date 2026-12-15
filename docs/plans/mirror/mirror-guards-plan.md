# Plan: Mirror guards (no duplicated or upside-down faces from `mirrorPad`)

Status: **built and wired into the engine (2026-12-13)**, after the user reviewed the sheets and said "yes" to skipping unsafe photos and to light VHS (plus medium VHS and soft blur as variations). The rules in force are summarised in `design-rules.md` §4.

**Zoom (user liked today, (a) and (c), judging with text on):**
- The guarded mirror is used first; that's today's zoomed-out look, kept when safe.
- With no safe mirror and a zoom, it zooms in less (rule c, `fittingZoom`).
- With no safe mirror and no zoom, the batch skips that photo in that layout.
- The preview-only switch `__flyerZoomPolicy` and the zoom preview tools were removed once this was wired (their images stay in `mirror-guards-preview/`).

**Wiring:**
- `photoBox` uses `cropCutsBand` → `safeMirrorCrop3x3(…, { blurFloor: true })` → `fittingZoom`.
- `ImageElement.mirrorFaces` holds `{ boxes, style, seed }`, and `Style.mirrorFaces` holds the ◐ choice.
- `src/model/effects/mirrorFaces.ts` (Konva, `canvas/attrs.ts`) and `crates/flyer-imaging` `mirror_faces` (Rust `thumbs.rs`) give **identical pixels**. Checked by the checksum tests in `imaging.perf.test.ts` and `cargo test` (`mirror_faces_same_as_typescript`).
- The ◐ menu shows "Mirrored faces: VHS / VHS+ / Blur" on flyers that have hidden floor faces.

**BRAILLE after wiring:** 828 flyers (32 photo × layout combinations skipped), 84 mirrored, 16 with hidden floor faces (WhatsApp 11.55.19, IMPERIO). No member cut off, no text overlaps. 4 posters still cover a face (IMPERIO's crowd: `band-faces-plan.md`). A follow-up to `mirror-3x3-plan.md` (done). It comes from a review of `mirrorCrop3x3` (`src/model/mirror.ts`) and `photoBox` (`src/model/templates/common.ts`).

User answers (2026-12-13):
1. **Yes:** when no safe mirror exists, skip that photo for that layout.
2. Zoom fix (2.5): the user asked what it means; this is explained in §7. Still open.
3. **Yes:** mirrored text stays parked.

4. **User (2026-12-13): "blur faces of bottom mirrors".** In a tall frame, the floor reflection below the photo may now go past the reflected faces, and those face copies are **blurred** instead of the photo being refused.
   - Copies above the heads or at the sides still refuse.
   - Code: `safeMirrorCrop3x3(…, { blurFloor: true })` and `floorBlurBoxes(crop, faces)`, which returns the areas to blur (photo coordinates, hair margin included).

5. **User (2026-12-13): "can the blurred faces look more 'artsy', perhaps like a glitch"**, then "different blur strengths and styles for me to judge".
   - Samples were made with `scripts/preview/mirror-face-styles.py`: 6 styles × 3 strengths, preview only.
     - Styles: blur (current), glitch slices (shifted bands plus a red/blue split), pixel sort (columns sorted by brightness into drips), water ripple, mosaic, VHS scanlines.
     - Strengths: light 0.5×, medium 1×, strong 1.8×.
   - For each of the 4 frames with floor faces there are two sheets in `mirror-guards-preview/`:
     - `styles-NN-<photo>.png`: the whole flyer per style at medium, with a close-up underneath;
     - `styles-NN-grid-<photo>.png`: floor close-ups, styles down and strengths across.
   - Notes for judging:
     - At **light**, glitch, ripple and VHS still show recognisable upside-down faces.
     - Light pixel sort leaves hard rectangular steps at the segment edges.
     - Mosaic is close to the censor look.
   - **User's pick (2026-12-13): light blur, light VHS and medium VHS.** Glitch slices, pixel sort, water ripple and mosaic are dropped. **How they are used (user, 2026-12-13): option (a).** **Light VHS is the default** on every new flyer with floor faces. **Medium VHS** and **blur** are ◐ Variations. The blur must be **"even softer" than light**.
     - Candidates are in `mirror-guards-preview/picked-NN-<photo>.png`:
       - A: radius 0.05 × box width, feather 0.16;
       - B: 0.035, feather 0.2;
       - C: 0.025, feather 0.26.
     - At C the upside-down faces are almost readable.
     - **User picked B (2026-12-13):** Gaussian radius **0.035 × box width** over an oval mask (inset 10%) feathered by **0.2 × box width**. The box is the floor-copy box grown to 1.7 × width and 1.5 × height (`apply` in `scripts/preview/mirror-face-styles.py`).

     The engine and renderers get only these three.
     - Light blur: Gaussian radius 0.075 × box width, soft oval.
     - Light VHS: row jitter σ 0.02 × width, alternate rows at 72%, red shift 0.02 × width, blur 0.0075 × width.
     - Medium VHS: jitter 0.04, alternate rows at 45%, red shift 0.04, blur 0.015.
     - At light strength the upside-down faces are still recognisable, but softened; the user accepted that. Every style here is a per-box pixel effect, so the Rust version is a small kernel in `crates/flyer-imaging`.
   - Note: texture finishes (halftone, dither, xerox, riso) were rejected before. These effects are small and local to the hidden faces, not a whole-flyer finish.

Related: `band-faces-plan.md` (let the user pick which faces are band members). Many of the copies below come from wrong face lists (a crowd, collage faces).

## 7. What was built and what the preview shows

**Code (not used by `photoBox` yet):**
- `src/model/mirror.ts`:
  - `mirrorCopies`, `mirrorShowsCopies`, `mirrorCoordSafe`;
  - `safeMirrorCrop3x3`, which returns `undefined` when no safe crop shows every member;
  - `cropCutsBand`, the single trigger for both frame directions.
- `src/model/__tests__/mirrorGuards.test.ts`, 20 tests (4 of them for the floor blur):
  - the copy detector;
  - today's good cases unchanged (213 Quintas poster within 0.006, dependientes lineup and the two-edge-member poster identical);
  - cases A–D refused;
  - a 4,000-case random test: every returned crop shows every face, shows no copies and stays in the grid;
  - `cropCutsBand`.
- `src/model/__tests__/mirrorGuards.preview.test.ts`: skipped unless `MIRROR_PREVIEW` is set. It reads a saved project and compares each photo frame's current crop with the guarded one, then writes `cases.json` and `summary.json`.
- `scripts/preview/mirror-preview.py`: Pillow before/after sheets. The left half shows today's crop, the right half the guarded one.
  - **Green boxes:** faces.
  - **Red boxes:** their mirrored copies, with margins.
  - **Magenta:** area outside the 3×3 grid, where today's renderer smears the edge pixels.

**How to run the preview:**
```powershell
$env:MIRROR_PREVIEW='reference/test-shows/braille/output/braille.flyer'; npx vitest run mirrorGuards.preview; Remove-Item Env:MIRROR_PREVIEW
python scripts/preview/mirror-preview.py reference/test-shows/braille/output/braille.flyer
```
The output goes to `reference/test-shows/braille/output/mirror-guards-preview/` (17 PNG sheets plus the two JSON files).

**BRAILLE results** (project saved 2026-12-13 20:38: 864 flyers, 213 distinct photo frames). First run without the blur, second run (current) with the floor blur:

| | Without blur | **With floor blur** |
|---|---:|---:|
| Mirrored today | 36 | 36 |
| …showing a mirrored copy of a face today | **17** (about 53 flyers) | 17 |
| …leaving the 3×3 grid today (smeared strip) | 1 (WhatsApp 13.51.03, 3:4 poster) | 1 |
| Guarded: unchanged | 196 | 196 |
| Guarded: same crop, floor faces blurred | – | **2** (WhatsApp 11.55.19 (1), 11.55.20) |
| Guarded: crop moved (blurred floor faces) | – | **2** (IMPERIO, WhatsApp 11.55.19) |
| Guarded: refused → normal crop that cuts a member → the batch skips it | 14 | **12** (punkis 1/2/4, 732908822 on wide strips; 13.51.03, which needs more than 2 photo heights of mirror) |
| Guarded: no mirror needed (a normal crop fits) | 3 | 1 |

Each sheet now has three panels:
1. today's crop, with boxes;
2. the guarded crop, with boxes and the blur applied;
3. the guarded crop **as it would print** (no boxes).

The preview's blur is a soft oval Gaussian (radius about 0.22 × face width) over each floor-copy box. The look is still to be confirmed with the user.

The refusals that remain are all **sideways** copies in wide strips (lineup and house), where blurring doesn't apply, and 13.51.03. Several of them (punkis 1 is a collage, IMPERIO counts the crowd as members) are really wrong face lists, which `band-faces-plan.md` fixes.

Notable sheets:
- `17-WhatsApp…13.51.03`: five upside-down faces in the floor reflection, plus the smeared strip.
- `06-punkis 1`: a doubled face beside the original.
- `05-IMPERIO`: crowd faces counted as members; today it mirrors a whole stage photo.

The 3 "no mirror needed" frames are poster variants with `zoom > 1`, where the zoom made the faces not fit (case F). That's question 2 in short: should zoomed poster variants drop their zoom, or not be made at all, when the zoom would cut a member?

**Zoom pictures (2026-12-13, the user asked for pictures to decide).**
- Correction: zoom is not a separate version. The poster tries zoom 1 / 1.15 / 1.3 (with other options) while it searches for a layout whose text clears every face (`CANDIDATES` in `poster.ts`), and keeps the first clean one.
- The question only matters when zoom 1 shows every member but the zoom cuts one off.
- Tooling: `src/model/__tests__/zoomOptions.preview.test.ts` (with `MIRROR_PREVIEW` set) writes `zoom-cases.json`; `scripts/zoom-preview.py` draws `mirror-guards-preview/zoom-NN-<photo>-<zoom>.png`. Each sheet has five panels:
  1. the requested zoom (red box = cut-off member);
  2. today;
  3. (a) drop the zoom;
  4. (b) skip that try;
  5. (c) the largest zoom that still fits, found by binary search.
- BRAILLE: 9 cases on 6 photos.
  - Today, 8 of them switch to the mirror, which zooms **out** with flipped copies (IMPERIO: an upside-down venue on top).
  - In 1 (dependientes 2 at 1.3) today **keeps the cut crop**: the photo is about as tall as the frame, so the wide-frame trigger's 8% tolerance skips it.
  - Option (c) gives zoom 1.24 (732908822), 1.17 (dependientes 2), 1.21 (IMPERIO), 1.11 (punkis 1) and 1.01 (punkis 2, WhatsApp 11.55.19), so about the same as (a) for the last two.
- The user liked today, (a) and (c) and asked "what about when the show info enters?". Real posters with text:
  - `node tests/e2e/run.mjs zoom-samples`, then `python scripts/zoom-flyers-sheet.py`, writes `mirror-guards-preview/zoom-flyers/sheet-*.png`.
  - The e2e rebuilds every BRAILLE poster with the preview-only switch `globalThis.__flyerZoomPolicy` (`'drop'` = a, `'less'` = c) in `photoBox`. It is unset in the app and the tests, so behaviour there is unchanged.
  - Of 144 posters, **6 change** (IMPERIO, punkis 2, WhatsApp 11.55.19; colour and B&W).
  - **Today's mirror zooms out and leaves the lower half for the lineup**, so the text sits on the reflection. That's why it reads well: on WhatsApp 11.55.19 the band stays clear of the text.
  - (a) and (c) make the band big, and the lineup then sits over their bodies. IMPERIO covers 2 faces today, 4 with (a), 3 with (c); those counts include crowd faces until `band-faces-plan.md` is built.
- Waiting for the user's pick. Possible answer: keep today's zoom-out mirror where the guards allow it (light VHS floor faces), otherwise (c).

**Borderline:** 213 Quintas in 9:16 needs 0.78 photo heights of mirror but has 0.76 of safe room (head room 0.15, floor room 0.61, using face boxes estimated by eye in the test). Today's crop just touches the reflected chins. It is refused unless the margins are relaxed. Check this on its sheet when 9:16 is on.

**Before wiring it in** (after the user approves):
1. Swap `mirrorCrop3x3` for `safeMirrorCrop3x3(…, { blurFloor: true })` in `photoBox`, falling back to `coverCrop`.
   - The renderers then need the blur:
     - store `mirrorBlur?: Crop[]` on the `ImageElement` (from `floorBlurBoxes`), or work it out again when drawing;
     - **Canvas2D** (`src/canvas/attrs.ts` / render): clip an oval and draw the floor tile again with `ctx.filter = 'blur(…)'`;
     - **Rust** `thumbs.rs` / `print.rs`: tiny-skia has no blur, so it needs a small box blur (three passes ≈ Gaussian) over those boxes. A kernel could go in `crates/flyer-imaging`.
   - The `.flyer` field is optional, so no migration is needed. Add it to `file-format.md`.
2. Use `cropCutsBand` as the trigger.
3. Remove `wideCropCutsBand`'s duplicate logic.
4. Run the full checks in §4.

## 1. The problem

The virtual 3×3 mirror (`mirrorPad`) is meant to borrow only narrow, face-free slices from the flipped tiles around the photo. Most of the time it does. In some cases, though, it can still show a copy of a band member or stretched pixels, and nothing checks the result afterwards. The old `_mirrors` companion (for example `213quintas…_mirrors.png`) shows what such a copy looks like: upside-down faces right next to the real ones.

| # | Case | Where | What goes wrong |
|---|---|---|---|
| A | **Tall frame, bottom reflection too deep.** Example: a square photo with faces low in the frame, used in 9:16. | `mirrorCrop3x3`, tall branch | The bottom overhang has no limit. The reflection of a face at `y` lands at `2 − y`, so for faces at y ≈ 0.45, upside-down chins show up near the bottom of a 9:16 story. The old plan promised a `botRoom` limit, but the code has none. |
| B | **Tall frame, needed height between 2 + headroom and 3.** | same | The crop's `y + h` goes past 2. `mirrorCoord` then clamps the pixel position to 0, so the photo's top row is repeated and smeared across the bottom. |
| C | **Tall frame, needed height ≥ 3.** Example: a panorama wider than 1.7:1 in 9:16. | `mirrorCrop3x3`, `h >= 3` branch | It cover-crops the 3×-tall strip with the faces placed at `faceY`, which drags the flipped tiles into view: the upside-down faces you see in the `_mirrors.png` example. |
| D | **Wide frame, not enough face-free room at the sides.** | `mirrorCrop3x3`, wide branch | The side overhang is shifted towards whichever side has room, but if `extraX > leftRoom + rightRoom` it mirrors anyway, so a sideways copy of the edge member appears. |
| E | **Different trigger rules for tall and wide frames.** | `photoBox` / `wideCropCutsBand` | The tall side triggers on 1 or more faces, with no tolerance and no subject-mask check. The wide side needs 2 or more faces, has an 8% tolerance and also checks the mask. Minor, but inconsistent. |
| F | **Mirroring ignores zoom.** | `photoBox` | Poster recipes with `zoom > 1` lose their zoom when they switch to the mirror crop, so "zoomed" and "normal" variants can come out identical. Minor. |

## 2. The fix: one rule, checked twice

### 2.1 A pure "copy-free" test, `mirrorShowsCopies(crop, faces)` in `mirror.ts`
- For each main face, find where its mirrored copies sit in the 3×3 grid: flipped across `x = 0`, `x = 1`, `y = 0` and `y = 1`, plus the corners.
  - Each copy gets a small margin: 0.6 face heights on the hair side (the same rule as the current headroom) and 0.02 elsewhere.
- Return true when any copy overlaps `crop`.
- Add `mirrorCoordSafe(crop)`: true when `crop` stays inside `[−1, 2] × [−1, 2]`, which rules out case B.

This one test replaces the separate room calculations as the source of truth. The room calculations stay, but only to choose the crop.

### 2.2 Choose the crop inside the safe rooms (`mirrorCrop3x3`)
1. **Tall frame:**
   - `topRoom = top − 0.6·faceH` (unchanged).
   - New: `botRoom = 1 − maxFaceBottom − 0.02`, the distance from the lowest face to its own reflection.
   - Place the overhang above first, up to `topRoom`, and then below, up to `botRoom`.
   - If the frame needs more height than `1 + topRoom + botRoom`, the photo **can't be mirrored safely**. Go to 2.3.
   - This removes cases A, B and C. The `h >= 3` branch goes away, because at that height the photo can never be safe.
2. **Wide frame:** keep the current shifting. If `extraX > leftRoom + rightRoom`, it **can't be mirrored safely**. Go to 2.3. This removes case D.
3. As a last check, run `mirrorShowsCopies` and `mirrorCoordSafe` on the result. If either fails, go to 2.3.

### 2.3 Fallback when no safe mirror exists
- `mirrorCrop3x3` returns `undefined`.
- `photoBox` keeps the normal `coverCrop`, which cuts a member.
- The generator's existing `cutsFaces` check (`generator.ts:505`) already drops main photos that cut a member from batches, so **a different photo is picked for that layout**. No new mechanism is needed.
- In the editor, when the user puts that photo in that frame themselves, they get the cut crop and can pan it, as they could before the mirror existed.

Alternatives I considered and don't recommend:
- A blurred or solid fill in the gap: this is a new visual style, and similar texture-style additions were rejected before.
- Narrowing the crop so it cuts the outer members anyway: the batch already skips those.

### 2.4 Same trigger for tall and wide frames (case E)
- Use a single `cropCutsBand(photo, frameAspect, crop)` for both directions: member faces (1 or more) plus the subject-mask top, with the same 8% aspect tolerance.
- `wideCropCutsBand` becomes a thin wrapper around it, or is removed.

### 2.5 Keep zoom (case F), optional
- Pass `cropOpts.zoom` into `mirrorCrop3x3`. For tall frames, shrink the window by the zoom factor around the faces, within the same safe rooms.
- If zoom makes it unsafe, drop the zoom rather than the mirror.
- Low priority. It's worth doing only if identical poster variants actually show up in BRAILLE.

### 2.6 Text in the mirrored slice: later, not in this pass
Mirrored graffiti or banners (such as "DISOLVE" upside-down at the top) are the most visible sign of a mirror. Fixing this would need text boxes stored on `PhotoAnalysis`, but today only the clean-up/repair step runs the ppocr text detector, and it doesn't save its boxes. If the user wants it later: store the text boxes at import, treat them as extra "faces" in `mirrorShowsCopies` (a reversed copy of the text inside the crop counts as a copy), and shrink the slice. This is parked until the user decides it's worth the import time.

## 3. Tests (`src/model/__tests__/mirror.test.ts`)
- Case A: a square photo with faces at y = 0.45 in 9:16 → either no visible copies or `undefined`; never a crop whose bottom covers `2 − faceBottom`.
- Case B: a crop with `y + h > 2` is never returned.
- Case C: a 2:1 panorama in 9:16 → `undefined`, and `photoBox` falls back to `coverCrop`.
- Case D: four faces spanning x = 0.03–0.97 in a 0.2 strip with a band taller than the strip → `undefined`.
- **Property test (fast-check, already used in `faceLayout.test.ts`):**
  - Input: a random photo aspect, frame aspect and 1–5 faces.
  - Check: every crop `mirrorCrop3x3` returns passes `!mirrorShowsCopies && mirrorCoordSafe`.
  - This is the main safety net.
- Regression: the existing `213quintas` (poster) and `dependientes` (lineup) expectations still mirror exactly as today.

## 4. Verification
1. `npm test`, `npm run build`, `npm run test:e2e`, and `cd src-tauri; cargo test --lib`.
   - No Rust change is expected: `thumbs.rs` only samples the crop it is given.
2. `npm run test:e2e:braille`, then:
   - Count the `mirrorPad` flyers before and after. The count should drop only in cases A–D.
   - Look at every flyer that changed in `reference/test-shows/braille/output/`: no copies of any face, and the 213 Quintas poster and 9:16 versions unchanged.
3. Move this plan to done in `todo.md` / `done.md`.

## 5. Size
About 120 lines in `mirror.ts` and `common.ts`, plus about 80 lines of tests. Pure model only: no renderer, Rust or file-format change, and old `.flyer` files open unchanged because the stored crops are kept.

## 6. Questions for the user
1. When no safe mirror exists, is "skip that photo for that layout" the right behaviour (2.3)? The other choice is a cut crop that loses an edge member.
2. Should the zoom fix (2.5) be done now or only if it shows up?
3. Should mirrored text (2.6) stay parked?
