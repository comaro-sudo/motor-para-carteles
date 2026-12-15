# Handoff: cut-out body check + logos on textured backgrounds (2026-11-22)

Written for the next agent. Read `CLAUDE.md` first (rules, tests to run before finishing). Project: Flyer Engine (Tauri v2 + React + TS + Konva), Windows desktop app that generates gig flyers. Test show: BRAILLE in `reference/test-shows/braille/` (git-ignored).

## Goal & Current Status
The user asked for two items (verbatim summary of their request):
1. **Cut-out gap:** the background-removal model (u2netp) can drop a black shirt on a dark photo, leaving the singer's arms "floating" in the `cutout` layout. Fix: check every main face has a body under it in the mask; otherwise fall back to the plain photo. Then confirm with BRAILLE samples.
2. **Logos on textured or photo backgrounds:** clean-up handles logos on flat/gradient backgrounds, not a logo photographed on a wall or fabric. Needs real examples as a test set before choosing an approach. Per the user's framing, if their bands' logos all arrive as clean files it can wait.

**Status:**
- Item 1: **code written, unit tests pass (258/258), NOT committed, NOT yet confirmed with BRAILLE samples.**
- Item 2: **not started.**
- Last commit: `0a0df88` (docs). Everything before it is committed and verified (build, unit, e2e generator/features/braille/desktop, cargo all passed earlier today).

## Key Decisions & Constraints
- **Commit only when the user asks**; the user approved "one commit per item" for this work. End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never delete the user's files in `reference/test-shows/braille/output/` (tests only replace their own `NN-*.png`, `braille.flyer`).
- Paths never cross IPC; `reference/` is never imported; `src/model/` stays pure (no DOM).
- **The user rejected every texture effect except grain and folds / paper+folds** (halftone, dither, xerox, riso, plastic wrap). Don't propose new overlay textures. Memory file: `texture-effects-rejected.md`.
- Body-check rule as designed (verified on BRAILLE data, see below): main faces = face area ≥ 25% of the biggest AND face mostly in the mask (`subjectIn(grid, face) ≥ 0.5`, which excludes wall posters). Body area = from 1.1 face heights below the face top, 2 face heights tall, 1.6 face widths wide, clipped to photo and crop; skip if < 50% of it is visible; require mean mask ≥ 0.4.
- Measured on the saved BRAILLE project (24 × 32 subject grid): singer `734387686…` face 0.75 / body **0.28** (the floating-arms case, should be rejected); good group shots body 0.55–1.0; wall-poster faces have face score 0.03–0.29 (ignored); `762475506…` third (small, ~19% of biggest) face body 0.11 is ignored by the 25% size rule.
- **Gotcha found today:** `tests/e2e/braille.e2e.mjs` used to honour `FLYER_OUT` only together with `FLYER_PHOTOS`, so a `NO_SUBJECT=1 FLYER_OUT=x` run overwrote the main BRAILLE output with a mask-less `braille.flyer`. Fixed (uncommitted, see files). The main output was restored by a normal run at 13:58 (masks 25/25).
- `node tests/e2e/run.mjs template-samples` renders the sampled-batch layouts (incl. `cutout`) on BRAILLE into `output/new-layouts-2026-11-22/`; `FRESH_MASKS=1` ignores masks saved in the project. It needs `output/braille.flyer` **with** subject masks.

## Modified & Relevant Files
Uncommitted:
- `src/model/templates/extra.ts` — `cleanCutout()` now ends with `&& bodiesUnderFaces(photo, grid, crop)`; new exported `bodiesUnderFaces()` (rule above). The `cutout` template already falls back to a plain photo below the name when `cleanCutout` is false.
- `src/model/__tests__/generator.test.ts` — new describe "cut-out: every main face needs a body under it" (2 tests); import adds `bodiesUnderFaces`.
- `tests/e2e/braille.e2e.mjs` — only change: `FLYER_OUT` alone now redirects a full run to `output/<FLYER_OUT>/` and skips the finishes set. (The face-timing / upload wall-clock logging in the same file is already committed in `552f5be`.)

Relevant (committed):
- `src/model/effects/cutout.ts` — mask → alpha with guided-filter edge refine.
- `src/lib/actions.ts` `ensureCutouts()` — makes 320×320 mask assets (`asset.cutoutId` / `cutoutOf`).
- `src/lib/clean.ts`, `src/model/imaging/clean.ts` — logo clean-up today: `borderColour` + `keyFlatBackground` (flat), gradient logo key (M2, Clean… → "Preview gradient logo key"), `Tint` filter uses alpha. This is where item 2 would plug in.
- `src/lib/ai.ts`, `src/lib/aiWorker.ts` — lazy ONNX worker (MI-GAN fill, PP-OCR text det); a pattern for any new model.
- Docs: `docs/todo.md` (two open items at "Remaining, suggested order"), `docs/done.md`, `docs/plans/on-hold-plan.md`, `docs/plans/flyers/image-cleanup-plan.md` (M3 section), `docs/templates.md` (cutout section).

## Open Issues / Blockers
- Item 1 not yet visually confirmed: need BRAILLE samples showing the singer now falls back to a plain photo while the good group cut-outs stay cut out.
- Item 2 has **no test set**: there are no logos-on-texture examples in the repo or `reference/` that I know of (the BRAILLE logo is white on flat black). Ask the user for 3–5 real examples (photo of a logo on a wall/fabric/sticker) before building; or check `reference/flyers/` for candidates. Model note: u2netp is trained on people, not lettering.
- Unverified: whether `bodiesUnderFaces` changes any BRAILLE first-batch flyer (it shouldn't: `cutout` is sampled-batch only, `inFirstBatch: false`).
- Waiting on a print shop (not this task): Acrobat Preflight check of a CMYK PDF.

## Immediate Next Steps
1. `git diff` to review the three uncommitted files.
2. `npx tsc --noEmit -p .` and `npx vitest run` (expect 258 passed).
3. `node tests/e2e/run.mjs template-samples` → look at `reference/test-shows/braille/output/new-layouts-2026-11-22/cutout-*.png` (contact sheet via Pillow): the singer (`cutout-4-color.png` in earlier runs) should now be a plain photo; group shots that were clean cut-outs stay cut out. If the rule is too strict/loose, tune the 0.4 body threshold using the numbers above.
4. `npm run build`, `npm run test:e2e`, `npm run test:e2e:braille` (0 faces covered, 688 flyers), then update `docs/done.md` (move item 1 from `todo.md`), `docs/templates.md` (cutout: body check) and commit item 1.
5. Item 2: ask the user for real examples of logos on textured backgrounds (or search `reference/flyers/`), build a small labelled test set, then pick an approach (e.g. a lettering-aware matting/segmentation model ≤ ~50 MB, or colour-distance keying against a texture estimate) and present samples before wiring it into Clean….
6. Before finishing anything Rust-related: `cd src-tauri; cargo test --lib`; desktop e2e needs `npx tauri build --no-bundle` first.
