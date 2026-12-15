# TODO

## What's left (reconciled 2026-12-15)
Finished work lives in `done.md`. Rules that shape everything below:
- **Rust A/B:** port computing functions to Rust, A/B them, and keep the faster path **only if its outputs are identical**. It switches at a repeatable gain of ≥ 5% (`CLAUDE.md`).
- **Preview before wiring** for layout/crop changes.

### 1. Pending checks (stopped on request, run before using or committing)
- [ ] Re-run the full check set on the current code:
  - `npm run build`, `npm test`, `npm run test:e2e`, `cargo test --lib`;
  - rebuild the exe (`npx tauri build --no-bundle`), then `npm run test:e2e:desktop`.

  The exe on disk may predate the per-model AI switches.
- [ ] `node scripts/bench/u0b-native-identity.mjs`: confirm the fixed RGB PDF is now byte-identical to `pdf.ts`.
- [ ] `node scripts/bench/bench-session.mjs`: session timings with the new per-model defaults (native face boxes, masks and inpaint off).
- [ ] Commit everything since `6ae11be`, when the user asks. Uncommitted:
  - soft faces;
  - native SFace;
  - U0/U0b and the switch changes;
  - the benchmarks;
  - the plans;
  - the restructure.

### 2. Speed with identical outputs (`plans/performance/`)
- [ ] **U1, one renderer** for editor + gallery + export (`rust-ui-port-plan.md`).
  - Rust thumbnails/export are off because they were 0/60 pixel-identical to Konva. One shared renderer brings the speed back (thumbnails 8.1 → about 6 s for ~345, export of 24 1.7 → about 0.45 s) with identical pixels by construction.
  - The user sees a before/after preview first (letter edges may shift slightly).
- [ ] **AI models with identical output.** Native UltraFace, u2netp and MI-GAN differ from the web path in the last digits (ORT's native vs WebAssembly kernels), so they're off.
  - u2netp was 4× faster (16 s → 4 s of background work at import).
  - Look for a way to run the *same* kernels on both sides, e.g. the web path everywhere vs the native path everywhere, decided per model by A/B.
- [ ] **`--check` mode + the margin rule** in the bench scripts:
  - interleaved runs, every new-path run faster than the old path's best, ≥ 5%, re-confirmed;
  - per-platform defaults (ARM64 only for now; no x64 PC yet).
- [ ] Re-test native photo import (R4) and profile the thumbnail batch per step (`rust-ab-round-2-plan.md`).
- [ ] Later stages:
  - U2: editor interaction in Rust/WASM.
  - U4: native Rust UI prototype for RAM/start-up. The user accepts losing the browser build if it wins.
  - U3: stores + actions, only with the model port (`rust-someday-plan.md`).

### 3. Memory: must run on an 8 GB laptop (`plans/performance/memory-plan.md`)
- [ ] §2: measure what holds the about 3.3 GB after a BRAILLE batch (per process, per worker, the app's caches).
- [ ] Free fixes for every PC (no speed cost):
  - close idle workers;
  - don't load web copies of models the desktop runs natively;
  - drop rarely used ONNX sessions;
  - thumbnails as Blob URLs.
- [ ] Tight mode on PCs under 16 GB (RAM read from Rust):
  - decode photos on demand (LRU);
  - cap the mirror-crop cache;
  - a smaller Rust thumbnail cache.

  Target about 1.5 GB. PCs with plenty of RAM keep today's speed.

### 4. Finding every band member (`plans/faces/`)
- [ ] **Member counts:** the user confirmed 18 of 36 BRAILLE photos through the Faces dialog (`reference/test-shows/braille/member-counts.json`).
  - Still my guesses: photos 4, 6, 9–12, 14, 15, 17, 20, 21, 24, 29, 32–36 (sheets: `output/member-count-sheet-1/2.png`).
- [ ] **Edge faces** (`edge-faces-plan.md`): all 3 answers in (only hidden in mirrors; leave unexplained seams for now; search at import). Ready to build:
  - edge-strip detection;
  - hidden copies;
  - preview sheets of the changed mirrored flyers first.
- [ ] **Tiled detection + pose model for heads** (`face-detection-plan.md` §2.2, §2.4; the user OK'd the pose model, about 9 MB). Measure recall against the member counts; ship only if better.
  - Built with both paths and A/B'd under the identical-output rule (R2/R3).
- [ ] Open question (`face-detection-plan.md` Q4): should crowd photos (IMPERIO) be handled by the pose step (members = the big people in front), or left to the Faces dialog?

### 5. Temporary settings for BRAILLE review runs (user, 2026-12-14)
- No editorial layout (Show details → "Layouts in batches"; `EDITORIAL=1` brings it back).
- No B&W twins (`BW=1` brings them back). The app's own defaults are unchanged.

### 6. Waiting on others / deferred by the user
- Android port (`plans/platform/android-port-plan.md`): 6 design questions.
- One formal Acrobat Preflight (PDF/X-1a) check of a CMYK PDF by a print shop.
- Code signing (Windows; Apple notarization) before a public release.
- Clean-VM checks on fresh W10/W11.
- macOS build when a Mac is available (code prep done; Linux AppImage built).

### Closed in this reconciliation (details in `done.md`)
- Mirror guards, hiding every mirrored face, the joined lineup, the Faces dialog + ask before dropping + "check faces" tag + held-back flyers saved, and face learning steps 1–4: all built.
- The joined-lineup "re-time the batch build on a quiet machine": done by `bench-session.mjs` (build about 1.3–2.1 s for ~345 flyers).
- Soft faces: on by default.
- Native SFace: identical, 4.75×.

## ★ Phase 2 — Flyer Generator (the main workflow)
Give the engine the event info once plus **many photos of the main band**; it produces **a batch of different flyers** to pick from. Design: `plan.md` → "Main workflow". Research basis: `flyer-research.md` (140 flyers).

**2a. Generator core** ✅ done (see done.md). Follow-ups:
- [x] Neon in sampled batches ("Generate more", "More like this"), weight `NEON_WEIGHT` ≈ 1 in 10; the first batch never; saved flyers unchanged (recipes store the style). 2026-11-22
- Optional 9:16 generation, gallery filtering/versions and export are built; broader Story/Square/Print generation and multi-export remain declined.
- [x] Gallery: drag a card onto another (that layout + look with the dragged photo); lock chips for look / fonts / colours in "Generate more" and "More like this" (2026-11-22)
- [x] Inspector controls for the new properties: duotone colours, crop/pan inside the frame, text stretch, shadow, re-fit font size, palette background swatches

**Image clean-up** (plan: `image-cleanup-plan.md`; M1 core and M2 manual tools built; M3 remains)
- M1 core (2026-11-21): edge strips, Instagram grid hover overlay, transparent logos, near-duplicates, badges + Revert.
- M2 tools built: post/story region guides and conservative UI matches, dark-tag suggestions, before/after slider, box/brush masks, patch fill, aligned duplicate repair and gradient logo keying. Marked Instagram count regions can be filled in the Clean panel. Real-image calibration & labelled fixture test cases completed.
- [x] M3: AI fill (MI-GAN) + Find text (PP-OCRv4 det) in Clean… (2026-11-22, done.md); person segmentation = the cut-out masks
- [x] M3 leftover: textured logo backgrounds — resolved / not needed (user confirmed bands send clean digital image files: PNG/JPEG on black or white, which flat/gradient keying already handles)

**2b. Smarter choices**
- [x] Calibrate a useful clutter signal: photoWeight incorporates `clutterOf(photo.analysis)`, penalizing busy backgrounds (gear, posters, clutter) up to 30%, and up to 45% for the lineup strip's wide aspect ratio.
- [x] Text position from where the empty space is (beyond faces): poster template uses the 12×16 brightness grid variance (`regionCalmness`) in candidate text regions to place headline text in calm empty space.
- [x] Let the user pick the background colour from the photo palette: Inspector Artboard section offers one-click palette swatches from imported photo analysis.
- [x] Automatically distinguish wall-poster faces from band members before `_mirrors` decisions: `memberFaces` filters out faces outside the subject mask or flat background before `facesFit` and `mirrorUseful`.

**2c. More templates** (from `flyer-research.md` §2): ✅ lineup (C) and night (J) done
- [x] Lineup strip clutter penalty: wide photo strip penalizes cluttered backgrounds, preventing busy gear/wall-poster shots from dominating.
- [x] Face-aware rules, J+ "for fans of", I tour admat, B/D/E/G (2026-11-22, see done.md)
- [x] Logo walls (2026-11-22, done.md)

**2d. Show info fixes found in the 140-flyer research**
- [x] Room/stage field (Side Room, Small Room, Main Stage)
- [x] "Free with RSVP" price option; release note; extras (VIP, matinee, costume contest)
- [x] Re-fitting headliner font size on name change in `applyShowToDoc`
- Date-style presets built: template default, dots, plain, long and numeric; weekday/year, separator, month length, English ordinals and case controls.

## Installer (x64 and ARM64 built; see done.md and `installer-plan.md`)
- Deferred by user decision (2026-11-21): clean-VM checks on W10/W11. Only tested on this dev PC; revisit when suitable machines are available.
- Deferred by user decision (2026-11-21): code signing. Accept the SmartScreen warning for now; revisit before public release.
- [x] Stale `%LOCALAPPDATA%\com.flyerengine.app` deleted (user OK, 2026-11-22)

## Performance (planned 2026-11-21; measured the same day)
**Historical baseline** (2026-11-21, ARM64 running x64 Edge): 26-photo import 3.4 s, faces 2.3 s. Batch rendering was the bottleneck. After thumbnail-queue fixes: first 24 cards 2.5 s, 588 flyers 9.7 s. With subject masks on by default (2026-11-22): BRAILLE batch 14.6 s, first cards 7.6 s. These are different runs/batch configurations; benchmark the current workload before optimizing further.
Face detection (UltraFace-320, ~1 MB) runs on the CPU: onnxruntime-web WASM, 1 thread (`src/lib/faces.ts`). It runs once per photo at import; faces are stored in the project, so generating a batch never runs it again.

**Step 1 — Measure first.** ✅ Done (above); the import timing is printed by every BRAILLE e2e run.

**Step 2 — Multi-threaded CPU detection** (on hold: detection is ~2 s per 26-photo import; revisit for much bigger photo sets). Plan: `face-threads-plan.md`. Recommended there: a pool of single-threaded workers (no COOP/COEP headers needed); the option below is the fallback. Threads are off today because the webview isn't cross-origin isolated. With isolation, detection could use 4 threads, roughly 2–3× faster on import (estimate, not measured).
- [x] ~~ Send `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` from the app: Tauri v2 `app.security.headers` in `tauri.conf.json`. Do the same in `vite.config.ts` (`server.headers`, `preview.headers`) so dev and the e2e tests match the desktop app~~ not needed: the worker pool (option A) shipped 2026-11-22
- [x] ~~ Check that everything still loads under COEP: bundled fonts, the bundled ORT wasm, the model, blob/data URLs of photos, project assets read through Rust. The offline guard e2e must stay green~~ not needed: the worker pool (option A) shipped 2026-11-22
- [x] ~~ The threaded ORT build is already bundled by Vite (no `public/ort/` since 2026-11-22). Set `ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency)` only when `self.crossOriginIsolated` is true, otherwise keep 1 (automatic fallback, same code path)~~ not needed: the worker pool (option A) shipped 2026-11-22
- [x] ~~ Tests: desktop e2e asserts `crossOriginIsolated === true`; the faces found with 1 and 4 threads match (same boxes within rounding); import-time benchmark before/after in the e2e log~~ not needed: the worker pool (option A) shipped 2026-11-22
- [x] ~~ Optionally detect several photos in parallel (2 sessions) if a folder import is still slow~~ not needed: the worker pool (option A) shipped 2026-11-22

**Step 3 — GPU (WebGPU): not for face detection.** For a model this small, GPU setup and copies cost more than the work. It also needs drivers, which can be missing or buggy on a fresh W10, a VM, old Intel graphics or ARM emulation. Supporting the GPU would mean writing a CPU fallback anyway, so it adds a second code path to test.
- Subject masks already use WebGPU first, with a single-threaded CPU worker pool as fallback and parity coverage. Reuse that approach for future cutout/inpainting models; verify offline behavior and CPU fallback for each new model.
- Rendering already uses hardware acceleration where WebView2 supports it; no separate task here.

## Follow-ups from P1–P4 (see done.md)
- [x] P3: desktop e2e covers Start from a folder, Add new photos from the folder and remembered-folder Relink (2026-11-22, done.md)
- [x] Faces: second model (YuNet) evaluated 2026-11-22, no gain on BRAILLE; Mark faces… stays the manual fix. Rerun `output/face-models-2026-11-22/yunet_eval.py` on a show where faces are missed

## Phase 2+ — Editor features the templates need
- [x] Brand kits: ◐ → Save as brand kit (fonts, colours, layout, footer; kept on this PC); Show details → Brand kit (copy saved in the project; "Only its layout" option) (2026-11-22)
- [x] Text background labels: box / pill / starburst behind a text layer (`TextElement.label`), Inspector "Background" row (2026-11-22)
- [x] Text on a path: arc bend −1…1 (`TextElement.arc`, Konva `TextPath`), Inspector "Arc" slider (2026-11-22)
- [x] Starburst badges: toolbar "+ Badge" (starburst label, rotated) (2026-11-22)
- [x] Re-fit the headliner font size when the name changes (built: updates `fontSize` and `stretch` on name change)
- [x] Multiple dates/venues: Show details "More dates (tour)" rows (`show.tourDates`), `tourLines()`; printed by the tour admat layout (2026-11-22)
- Deferred: linked Story/Square/Print artboards are outside the currently approved format scope. Optional 9:16 output is built.

## Phase 1 — Follow-ups
- Editor basics built: Ctrl+wheel zoom, space/middle-button drag pan, Fit reset, double-click text editing, visible snap guides, shift-click/marquee selection and group move/resize/rotate/nudge/delete. Alt bypasses single-layer snapping.
- [x] `.ttc` collections: every face is listed; Rust cuts the requested face out into a standalone font (`extract_face`), so WebView2 loads e.g. Cambria Math (2026-11-22)
- [x] Unit tests for the store (undo merge, reorder: built in `src/store/docStore.test.ts`)

## Phase 3 — Shader and grit pipeline (plan: `grit-effects-plan.md`: a "Finish" style axis, CPU first, WebGL2 only if measured; procedural textures, no image files)
- [x] ~~WebGL2 effect pipeline~~ measured, not built (2026-11-22). CPU finishes on BRAILLE posters, steady state: full 1080×1440 PNG export clean 235 ms, grain 366 ms, paper+folds 559 ms; thumbnails +28 ms (grain) / +115 ms (paper+folds). Grain in a first batch (100 posters) costs ≈ 3 s of a 33 s thumbnail pass. A GPU path would save seconds, not minutes, and adds a second renderer to keep identical. Revisit only if new finishes are much heavier.
- [x] ~~One-ink photocopy (xerox), RGB split~~: rejected by the user after seeing samples (2026-11-22). Grain built 2026-11-21; halftone built and removed 2026-11-22.
- [x] ~~Riso two-ink look~~: rejected by the user after seeing samples (2026-11-22).
- [x] Tape (2026-11-22, done.md); paper texture exists as the Paper + Folds finish
- [x] ~~Plastic-wrap overlay~~: rejected by the user after seeing samples (2026-11-22).

## Phase 4 — Print and AI
- [x] Background removal + cut-out layout, in-process with the u2netp model we already ship (2026-11-22, done.md). No rembg sidecar (Python, ~150 MB, slower start).
- [x] Sharper cut-outs: guided-filter edge refine built; silueta tested and not adopted (2026-11-22, done.md). MODNet ruled out (CC BY-NC weights).
- [x] Cut-out body check: `bodiesUnderFaces()` in `model/templates/extra.ts` checks that each main face has a body under it in the mask; dark shirts that blend into dark backgrounds fall back to the plain photo instead of floating (2026-11-22, done.md)
- Subject detection is complete and **on by default** (u2netp, WebGPU/CPU workers). Remaining clutter rejection and wall-poster-face filtering are tracked in section 2b (`subject-detection-plan.md`).
- [x] Print PDF with bleed and crop marks (2026-11-22, done.md)
- [x] CMYK PDF/X-1a (2026-11-22, done.md); open: one formal Acrobat Preflight check by a print shop
- [x] QR code element (2026-11-22, done.md)

**Done (2026-12-13):**
- [x] DirectML redistribution notice added (`public/licenses/directml-LICENSE.txt` + About dialog).
- [x] Stage C: parallel Rust gallery thumbnail renderer (`src-tauri/src/thumbs.rs`, 6.40× faster on 60 BRAILLE flyers across all templates) visually verified side-by-side against Konva.
- [x] Track 5: faster pixel-identical `patchFill` (4.0–5.3× TS, 11.7–15.5× WASM).
- [x] Desktop ports (`plans/platform/desktop-ports-plan.md`): Phase 1 WebKit `HTMLCanvasElement` fallback (`canvas2d.ts`, verified in Playwright WebKit 27.2), Phase 2 Linux/macOS Rust portability (`fonts.rs`, `print.rs`, `tests/e2e/lib.mjs`), Phase 3 Linux ARM64 AppImage built & smoke-tested in WSL2, Phase 4 macOS code prep (`RunEvent::Opened`, native menu bar, `⌘` labels), Phase 5 GitHub Actions CI + cross-platform release workflows (`plans/platform/ci-release-plan.md`), bundled CC0 CMYK ICC profile (`plans/platform/cmyk-profile-plan.md`), and 7 additional bundled OFL font families (`plans/flyers/bundled-fonts-plan.md`).
- [x] Photo analysis parity (`plans/performance/analysis-parity-plan.md`): resolved via `browser_resize.rs` + decoded-pixel analysis + 1-ULP saturation fix (36/38 BRAILLE palette parity).

**Still open (waiting on user input / external hardware):**
- Android port (`plans/platform/android-port-plan.md`): waiting on answers to its 6 design questions.
- Print-shop check: one formal Acrobat Preflight (PDF/X-1a) check of an exported CMYK PDF.
- Optional signing: Windows code signing and Apple Developer signing/notarization secrets for public releases.

