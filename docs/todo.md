# TODO

## What's left (updated 2026-12-24, after the N1 stability tests)
Finished work lives in `done.md`. Rules: a Rust path is the default only if its output is **identical** and repeatably ≥ 5% faster; layout/crop changes get a **preview before wiring** (`CLAUDE.md`).

### 1. Waiting for the user's decision
- Nothing right now.

### 2. Next: the full native Rust UI (user, 2026-12-23: "start now"; plan `plans/platform/native-ui-plan.md`)
Outputs must stay identical to today's. Toolkit: try both egui and Slint with real tests, then pick. The Tauri app stays the shipped app until N5 is accepted. Everything visible gets before/after pictures first.

**N1, the deciding experiment: can Skia set up like Chromium draw exactly what WebView2 draws?** **Yes, on everything checked on this PC** (details in `done.md`, plan §6–§7): 156 recorded flyers (BRAILLE batch, a coverage set of every layout/style/font/odd text, print size) pixel-identical, every text width bit-equal, stable over long runs, guarded by golden hashes. Skia m159 is built from source (`C:\proyectos\skia-m159`; patches in `crates/flyer-render/skia-patches/`). What's left before N1 is closed:
- [x] **How the native renderer gets the Skia build** (user, 2026-12-24): a scripted source build first; prebuilt libraries may come later, built by the same command, to save the hour on new machines.
- [x] **The source build is one command** (2026-12-24): `npm run skia` (`crates/flyer-tools/src/skia.rs`): tool checks, clone + sync, pinned-commit checks, patches, a ninja rebuild of every Skia library after a tree change, the cargo build. From nothing: 23 min on this PC. Its replayer matches the golden hashes (S10).
- [ ] Later: keep the built Skia libraries as a download (a release asset per architecture), so a new machine skips the hour. Only once N1 proper needs it on more than this PC.
- [ ] **S9 machine drift:** S1–S4 and S10 on an x64 PC (Skia's CPU code differs from ARM64; needs one); record the WebView2 version with each result; rerun S10 (record again, then check) when WebView2 moves to a new Skia milestone.
- [ ] **Why `CHECKS=1` recording runs sometimes lose the WebView2 page** (twice at flyer 14 at 320 px; a third run passed, peak 2.5 GB in one WebView2 process). Probably the test harness's per-call pixel reads, not the renderer. Low priority: plain recordings and the 1080 px checked runs pass.
- [ ] Small: S8 takes its last memory sample after the replayer has exited (the replayer could wait for the script before exiting); keep the PC awake during long runs (it went to standby in pass 3 on 2026-12-24).

**After N1 (plan §3), each with checks and sheets:**
- [ ] **N1 proper, the renderer** (`plans/platform/flyer-render-plan.md`, started 2026-12-24): `crates/flyer-render` draws a `FlyerDoc` itself by porting `draw.ts`/`attrs.ts`/Konva call for call. R0 done (crate, canvas engine moved, replayer `flyer-render-replay`; S10 156/156). R1 started: documents and assets saved next to all 156 traces. Next: R1 the `flyer-render` program and the call-stream check, then R2–R6.
- [ ] **N2:** the model and generator in Rust (U3 phases 2–5), byte for byte against the TypeScript, first with the browser's measurer, then with the native one.
- [ ] **N3:** the native shell (egui vs Slint test first): open/save, Show details, photo import, gallery, export.
- [ ] **N4:** the native editor (selection, move/resize/rotate, snapping, text editing, layers, inspector, undo).
- [ ] **N5:** parity with every dialog, e2e tests for the native app, installer, the start/RAM/scroll A/B, and the user's yes.

### 2b. Comunicado images (user, 2026-12-24: "include a feature to render comunicados"; plan `plans/flyers/comunicado-plan.md`)
- [x] Model (2026-12-24): `src/model/comunicado.ts`, `parseComunicado` + `fitComunicado`, 13 unit tests (BRAILLE text, one line, long → 2 slides, too long, no title, glued chat text, emphasis/quotes).
- [x] Template `comunicado` (letter / photo behind / split; 3:4 + 9:16), `comunicadoRecipes`, 23 unit tests, samples (`node tests/e2e/run.mjs comunicado-samples` → `output/comunicado-2026-12-24/`, 2026-12-24).
- [ ] **User review of the samples** before wiring.
- [ ] Wire in after the OK: Show details box, `comunicado.md` in a source folder, the button, gallery facet, e2e test; add to the N1 coverage set.
- [x] Decisions (user, 2026-12-24): shrink then 2–3 slides; all three backdrops; no date/venue line; Show details box + `comunicado.md` in a source folder.

### 3. Later (each waits for its trigger)
- [ ] Rust UI U3 phases 2–5 (the rest of the model and the generator in Rust, about 2–3 weeks): **stopped after phase 1** (user, 2026-12-23; phase 1 kept, `wasmModel` off). Look again if the batch build (1.3–2.1 s for ~345 flyers) becomes a felt wait (`plans/performance/rust-ui-port-plan.md` §4g).
- [ ] Rust round 2 leftovers (`plans/performance/rust-ab-round-2-plan.md`): **R2** batched edge-strip/tile face runs in Rust (if import gets slow on big folders); **R5** generator hot spots (if the batch build, now 1.3–2.1 s for ~345 flyers, grows); **R7** `mirrorFaces` in WASM for the editor (if redraws feel slow). R6 is moot (native thumbnails are off).
- [ ] Native UI U4 prototype `crates/flyer-gallery-native`: kept for reference (the native UI work is in §2 now).
- [ ] Native import re-test (R4): low value, its analysis isn't identical (36/38).
- [ ] The instrument model is slow in the web workers (2–4.6 s a photo with WASM; native is about 8× faster but not identical, check 2026-12-23). Only photos with ≥ 6 people run it, so it rarely matters. Ideas if it does: the full-precision model in the web path (42 MB), or ask the user for an exception like `nativeMasks` (native heads/instruments are about 4× / 8× faster, with slightly different boxes).
- [ ] Zoomed-in poster of `braille-live-full-stage-purple` cuts the guitarist at the right edge (seen 2026-12-22; the user didn't object).
- [ ] Face plan §2.3 (a second face model, YuNet) only if misses remain: with the pose model 84 of 86 BRAILLE members are found, so not needed now.

### 4. Temporary settings for BRAILLE review runs (user, 2026-12-14)
- No editorial layout (Show details → "Layouts in batches"; `EDITORIAL=1` brings it back).
- No B&W twins (`BW=1` brings them back). The app's own defaults are unchanged.

### 5. Waiting on others / deferred by the user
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
- Rust UI port (`plans/performance/rust-ui-port-plan.md`): U0, U0b, U1 (render workers), U2 (snapping: identical, TypeScript faster), U4 prototype (full native UI not now), U3 phase 1 (model in Rust: identical, TypeScript faster; the rest stopped). The editor stays React + Konva on TypeScript.
- Memory: the peak of about 2.4–2.5 GB during import and the first batch is OK (user, 2026-12-18), so the lean mode for PCs under 16 GB is not built. Idle is about 0.6 GB after a minute.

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

