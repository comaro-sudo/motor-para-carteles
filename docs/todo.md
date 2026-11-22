# TODO

## Next up (suggested order)
Last reconciled with the completion log and working tree: **2026-11-22**. Completed implementation details live in `done.md`.

**Decisions (user, 2026-11-21)**: logo outline subtler (0.6 trigger, 40%, white logos only); bundle ID `com.flyerengine.desktop`; no code signing for now (accept the SmartScreen warning); clean-VM tests skipped for now; subject-detection model up to ~50 MB; image clean-up safe fixes apply automatically with Revert; work through the list in a row, one commit per item.

**Done 2026-11-21/22** (details in done.md): logo outline, batch switches, faster batches, photo pool controls, low-res warning, ARM64 installer + bundle ID, image clean-up M1 & M2, grain & folds & paper+folds finishes (xerox/riso rejected by user decision), subject masks on by default, show-info extras (2d: room/stage, free-with-RSVP, release note, extras), editor follow-ups (store unit tests, inspector controls for duotone, crop/pan, stretch, shadow, re-fit font size, palette bg picker), smarter choices (2b: calibrated clutter signal penalizing busy backgrounds in photo weights/lineup, empty-space text placement using brightness grid calmness, wall-poster face filtering via memberFaces), cleanup review & calibration (tuned tag & screenshot UI detection, labelled fixture cases). Skipped by decision: clean-VM tests, code signing.

**Done later on 2026-11-22**: neon in sampled batches, gallery drag + lock chips, brand kits, labels/badges/arc text, tour dates, .ttc fonts, 6 new layouts (admat, grid, collage, promo, centerpiece, cutout), "for fans of", QR codes, print PDF, masking tape, background removal. WebGL2 measured and not built.

**Remaining, suggested order**
1. Rebuild the installers (`npm run release`): the ones in `release/` predate everything above.
2. Sharper cut-outs (Phase 4): test `silueta` / MODNet / an edge refine on BRAILLE.
3. Logo walls: needs a logo per support act (Show details) before a layout can use it.
4. Image clean-up M3: optional AI pack (inpainting, text detector), shares the model setup with cut-outs.
5. Small test gaps: folder add/relink in the desktop e2e (needs a scripted dialog).
- Waiting on the user: OK to delete the stale `%LOCALAPPDATA%\com.flyerengine.app` folder.
- On hold: faster face detection (`face-threads-plan.md`), only for 100+ photo imports or slow PCs. Second face model, only if missed faces keep coming up (Mark faces… is the manual fix).
- Only if needed: CMYK PDF (if a print shop rejects RGB); plastic-wrap overlay (low value).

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
- [ ] M3: optional AI pack (ONNX inpainting, text detector, segmentation), shared with Phase 4 cutouts

**2b. Smarter choices**
- [x] Calibrate a useful clutter signal: photoWeight incorporates `clutterOf(photo.analysis)`, penalizing busy backgrounds (gear, posters, clutter) up to 30%, and up to 45% for the lineup strip's wide aspect ratio.
- [x] Text position from where the empty space is (beyond faces): poster template uses the 12×16 brightness grid variance (`regionCalmness`) in candidate text regions to place headline text in calm empty space.
- [x] Let the user pick the background colour from the photo palette: Inspector Artboard section offers one-click palette swatches from imported photo analysis.
- [x] Automatically distinguish wall-poster faces from band members before `_mirrors` decisions: `memberFaces` filters out faces outside the subject mask or flat background before `facesFit` and `mirrorUseful`.

**2c. More templates** (from `flyer-research.md` §2): ✅ lineup (C) and night (J) done
- [x] Lineup strip clutter penalty: wide photo strip penalizes cluttered backgrounds, preventing busy gear/wall-poster shots from dominating.
- [x] Face-aware rules, J+ "for fans of", I tour admat, B/D/E/G (2026-11-22, see done.md)
- [ ] Logo walls (support acts' logos in a grid): needs a logo field per act

**2d. Show info fixes found in the 140-flyer research**
- [x] Room/stage field (Side Room, Small Room, Main Stage)
- [x] "Free with RSVP" price option; release note; extras (VIP, matinee, costume contest)
- [x] Re-fitting headliner font size on name change in `applyShowToDoc`
- Date-style presets built: template default, dots, plain, long and numeric; weekday/year, separator, month length, English ordinals and case controls.

## Installer (x64 and ARM64 built; see done.md and `installer-plan.md`)
- Deferred by user decision (2026-11-21): clean-VM checks on W10/W11. Only tested on this dev PC; revisit when suitable machines are available.
- Deferred by user decision (2026-11-21): code signing. Accept the SmartScreen warning for now; revisit before public release.
- [ ] Ask the user before deleting the stale `%LOCALAPPDATA%\com.flyerengine.app` folder (only an old WebView2 cache, left over from the identifier change)

## Performance (planned 2026-11-21; measured the same day)
**Historical baseline** (2026-11-21, ARM64 running x64 Edge): 26-photo import 3.4 s, faces 2.3 s. Batch rendering was the bottleneck. After thumbnail-queue fixes: first 24 cards 2.5 s, 588 flyers 9.7 s. With subject masks on by default (2026-11-22): BRAILLE batch 14.6 s, first cards 7.6 s. These are different runs/batch configurations; benchmark the current workload before optimizing further.
Face detection (UltraFace-320, ~1 MB) runs on the CPU: onnxruntime-web WASM, 1 thread (`src/lib/faces.ts`). It runs once per photo at import; faces are stored in the project, so generating a batch never runs it again.

**Step 1 — Measure first.** ✅ Done (above); the import timing is printed by every BRAILLE e2e run.

**Step 2 — Multi-threaded CPU detection** (on hold: detection is ~2 s per 26-photo import; revisit for much bigger photo sets). Plan: `face-threads-plan.md`. Recommended there: a pool of single-threaded workers (no COOP/COEP headers needed); the option below is the fallback. Threads are off today because the webview isn't cross-origin isolated. With isolation, detection could use 4 threads, roughly 2–3× faster on import (estimate, not measured).
- [ ] Send `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` from the app: Tauri v2 `app.security.headers` in `tauri.conf.json`. Do the same in `vite.config.ts` (`server.headers`, `preview.headers`) so dev and the e2e tests match the desktop app
- [ ] Check that everything still loads under COEP: bundled fonts, the bundled ORT wasm, the model, blob/data URLs of photos, project assets read through Rust. The offline guard e2e must stay green
- [ ] The threaded ORT build is already bundled by Vite (no `public/ort/` since 2026-11-22). Set `ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency)` only when `self.crossOriginIsolated` is true, otherwise keep 1 (automatic fallback, same code path)
- [ ] Tests: desktop e2e asserts `crossOriginIsolated === true`; the faces found with 1 and 4 threads match (same boxes within rounding); import-time benchmark before/after in the e2e log
- [ ] Optionally detect several photos in parallel (2 sessions) if a folder import is still slow

**Step 3 — GPU (WebGPU): not for face detection.** For a model this small, GPU setup and copies cost more than the work. It also needs drivers, which can be missing or buggy on a fresh W10, a VM, old Intel graphics or ARM emulation. Supporting the GPU would mean writing a CPU fallback anyway, so it adds a second code path to test.
- Subject masks already use WebGPU first, with a single-threaded CPU worker pool as fallback and parity coverage. Reuse that approach for future cutout/inpainting models; verify offline behavior and CPU fallback for each new model.
- Rendering already uses hardware acceleration where WebView2 supports it; no separate task here.

## Follow-ups from P1–P4 (see done.md)
- [ ] P3: test "Add new photos from the folder" and the remembered-folder relink in the desktop e2e (needs a scripted folder dialog; the Rust sidecar has a unit test)
- [ ] Faces: the detector can still miss faces (dim light, hands over the face, profiles). Manual fix exists since 2026-11-22 (editor → Mark faces…); a second model is still an option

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
- [ ] Plastic-wrap overlay (not started; low value)

## Phase 4 — Print and AI
- [x] Background removal + cut-out layout, in-process with the u2netp model we already ship (2026-11-22, done.md). No rembg sidecar (Python, ~150 MB, slower start).
- [ ] Sharper cut-outs: u2netp's 320 × 320 mask is soft on hair and fingers. Options within the ~50 MB model budget: `silueta` (43 MB, u2net distilled) or MODNet (25 MB, people only), and/or a guided-filter edge refine on the full photo. Measure on BRAILLE before choosing.
- Subject detection is complete and **on by default** (u2netp, WebGPU/CPU workers). Remaining clutter rejection and wall-poster-face filtering are tracked in section 2b (`subject-detection-plan.md`).
- [x] Print PDF with bleed and crop marks (2026-11-22, done.md)
- [ ] CMYK: not built. A browser canvas is RGB only; a real CMYK PDF needs an ICC transform (e.g. FOGRA39/GRACoL via LittleCMS in Rust) and PDF/X-1a/X-4 output. Today the PDF is RGB and the export message tells the user to ask the print shop to convert (most shops' RIPs do). Build only if a shop rejects RGB.
- [x] QR code element (2026-11-22, done.md)
