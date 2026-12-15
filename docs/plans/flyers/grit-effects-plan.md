# Plan: grit effects (halftone, riso, dithering, textures)

Status: **M1 built 2026-11-21** (done.md): grain, halftone, dither as photo filters (`model/effects/grit.ts` + Konva `Grit` filter), "Finish" row in ◐ Variations, gallery Finish filter, review set `output/finishes-2026-11-21/`. In M1 grain is on the photo (not the whole flyer) so the editor shows exactly what exports. M2/M3 planned. This is Phase 3 in `todo.md`.

## Why
The 140 studied flyers (`flyer-research.md`) are rarely "clean digital". One-ink photocopy and duotone are the most common treatments, plus halftone dots, riso two-ink prints with misregistration, grain and paper or tape textures. The engine has colour, B&W, duotone and neon (Konva filters), but no grit.

## User verdict on the M1 review set (2026-11-22)
Not liked: **dither** and **halftone**, in colour and in B&W (`output/finishes-2026-11-21/`). **Removed** (user: "remove"): no menu entry, no filter, no code; a saved flyer naming them is drawn clean (`knownFinish`).
**Grain in every batch** (user chose option C): every poster, in each look (colour and B&W twins), also comes with grain — the "Grain version of posters" switch in Show details → Versions, on by default (`batch.grain`). BRAILLE: +100 flyers (688 in all).

## M2 samples for the user to judge (2026-11-22)
`output/grit-samples-2026-11-22/`: four BRAILLE flyers (colour poster, B&W poster, house, editorial) × original / **xerox** / **riso** / **paper** / **folds** / **paper+folds** (24 PNGs; `npm`: `node tests/e2e/run.mjs grit-samples`). Whole-flyer effects in `src/model/effects/experimental.ts`, **not** in the app: nothing ships until the user picks.
- xerox: one-ink photocopy, cut-off from the picture's median blended with the local average (dark stage photos keep some detail), toner specks, a faint drum streak, off-white paper.
- riso: two inks (blue #0078bf for shadows/text, fluorescent pink #ff48b0 for colour/mid tones) multiplied on cream paper, grainy coverage, the pink 0.4% out of register.
- paper: soft mottling and fibres (5–8%). folds: one horizontal and one vertical crease (highlight + shadow).

## What the user gets
- A new style axis, **Finish**: `clean` (today) · `grain` · `xerox` · `halftone` · `dither` · `riso`, plus optional **texture** overlays (`paper`, `folds`, `tape`).
- **Variations menu (◐):** a "Finish" row next to Colour/B&W/Duotone/Neon, to make the same flyer with any finish.
- **Gallery:** a "Finish" filter, and finishes shown in the card label.
- **First batch:** finishes are **not** added as extra versions by default (the batch is already 588 flyers; see `batch-plan.md`). After review, the user decides which finishes become defaults (for example riso for duotone flyers), following "requests become engine defaults". Sampled batches ("Generate more") may pick a finish at random with low weight. Like Neon, this changes existing seeds' results, so announce it first.
- **Editor:** finish and texture controls in the Inspector (document level). Effects show live in the editor, or with a "Preview finish" toggle if live is too slow (see Performance).

## The effects
All are deterministic (seeded by the recipe) and sized in **artboard units**, so a thumbnail and the full-size export look the same, just smaller.

| Finish | Applies to | Method |
|---|---|---|
| **grain** | whole flyer | Seeded noise (film-like: luminance noise, slightly bigger on dark areas), 3–6% strength |
| **xerox** | photo (+ text edges) | High-contrast threshold with a soft knee, toner speckle (seeded noise below a threshold), slight blur-then-sharpen to thicken shapes, optional black edge streaks |
| **halftone** | photo | Round dots on a rotated grid (45° for one ink; 15/75/0/45° per channel for colour), dot area = ink coverage; dot pitch ≈ 0.8% of the artboard width (≈ 9 px at 1080) |
| **dither** | photo | Error diffusion: Floyd–Steinberg and Atkinson, or ordered Bayer 4×4/8×8; to 2 levels (B&W) or the duotone's two inks. Run at a fixed "print resolution" (artboard px / 2) so the pattern size doesn't depend on export size |
| **riso** | whole flyer | Separate the flattened flyer into **two inks** (the duotone pair, or the style's fg/accent): ink A = dark parts, ink B = mid-tones/accent-coloured parts. Each ink is halftoned or grained, printed with **multiply**, with a seeded **misregistration** offset of 0.2–0.5% of the width and a tiny rotation. Paper colour is the background |
| **texture: paper** | whole flyer | Procedural: low-frequency mottling + fibres (seeded noise), multiply at 5–10% |
| **texture: folds** | whole flyer | 1–2 straight crease lines (light highlight + dark shadow gradient), seeded position |
| **texture: tape** | corners or top edge | Semi-transparent pale rectangles with torn ends (noise-displaced edges) and a slight shadow, seeded placement, never over faces or text blocks |

**Textures are procedural** (generated from seeded noise), so there are no image files to license and nothing to download. If scanned textures are wanted later, only CC0 ones, listed in About.

## Data model (`src/model/types.ts`)
- `Style.finish?: Finish` and `Style.texture?: Texture[]`, both optional (older recipes = `clean`, none).
- `ImageElement.effects?: Effect[]`: per-photo effects (halftone, dither, xerox) with their parameters, set by the templates through `treatmentAttrs` (like `levels`).
- `FlyerDoc.post?: PostEffect[]`: whole-flyer effects (grain, riso, textures), with parameters and seed. Applied after the flyer is drawn.
- Optional fields only, so there is no migration. Add them to `docs/file-format.md`.

## Rendering (`src/canvas/`)
- **Per-photo effects** become Konva filters, like `Levels`, `Duotone` and `Tint` today: `Halftone`, `Dither`, `Xerox`. The pure pixel algorithms live in `src/model/effects/` (array in, array out), so they can be unit-tested without a browser. The Konva filter is a thin wrapper.
- **Whole-flyer effects:** `renderCanvas` draws the stage as today, then runs `applyPost(canvas, doc.post)`. It is pure pixel code too (riso separation, grain, procedural textures). The editor shows them through an overlay image rendered the same way, so the editor and the export match.
- **CPU first.** At 1080×1440, error diffusion and halftone in JS take roughly 20–80 ms per flyer; riso (two separations) about 100–150 ms. That's fine for export and the editor. For the 588-flyer batch, thumbnails at ~300 px are about 10× cheaper. **WebGL2** is a later step, only if measurements say so: halftone, grain, textures and riso compositing map well to shaders; error diffusion doesn't (it is sequential), so it stays on the CPU.

## Generator
- Templates declare which finishes suit them (like `treatments`). For example, the poster suits grain/xerox/halftone/riso, and lineup/night suit grain/riso.
- `pickStyle` leaves `finish: 'clean'` in the first batch. The Variations menu and sampled batches use `deriveRecipe(r, { finish })`.
- Riso picks its two inks from the duotone pair or the photo palette, with readable contrast (`contrast()` ≥ 3 between the inks and the paper).
- Faces: effects never move layout, so the face rules are unaffected. The tape texture avoids faces and text (it uses `blockBoxes` and `facesOnFlyer`).

## Tests
- **Unit (`src/model/effects/`):**
  - dithering yields only the allowed levels and keeps the average brightness (±3%);
  - halftone dot coverage follows the input (a flat 30% grey gives ≈ 30% ink);
  - riso separation plus multiply recovers the input closely without misregistration;
  - every effect is deterministic for a seed;
  - effects scale with artboard size (the same look at two sizes, by pattern frequency).
- **e2e:** render one flyer in each finish. Check pixel statistics (for example, the dithered photo area has only 2 levels per channel) and no page errors. The BRAILLE e2e makes a review set `output/finishes-<date>/` (one photo × all finishes) for a contact sheet.
- **Performance:** log the ms per effect at 1080×1440 and at thumbnail size.

## Milestones
1. **M1:** effects core in `src/model/effects/` + `grain`, `halftone`, `dither` (FS, Atkinson, Bayer) as photo filters; Finish row in Variations; gallery filter; tests.
2. **M2:** `xerox`, `riso` (whole-flyer post pass, two inks, misregistration); procedural `paper` and `folds` textures; Inspector controls.
3. **M3:** `tape` texture (face- and text-aware placement); WebGL2 path if measurements need it; the user picks which finishes become batch defaults.

## Open questions
- Which finishes, if any, should join the first batch by default? Decide after seeing M1 and M2 output.
- Halftone dot size and riso misregistration strength: start subtle, then tune on BRAILLE contact sheets with you.

## WebGL2: measured, not built (2026-11-22)
Steady-state cost of the CPU finishes on four BRAILLE posters (browser build, this PC): full-size PNG export clean 235 ms → grain 366 ms → paper+folds 559 ms; thumbnails +28 ms / +115 ms. The PNG encode dominates exports. Not worth a second (GPU) renderer; revisit if a new finish costs > 1 s per export.

## Plastic wrap: rejected (2026-11-22)
Samples at light / medium / strong on four BRAILLE flyers (`output/wrap-samples-2026-11-22/`); the user didn't like any. Code removed. With halftone, dither, xerox and riso, that makes every whole-flyer texture tried so far except paper + folds rejected: don't propose more overlay textures without a new reason.
