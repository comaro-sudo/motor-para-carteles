# TODO

## Next up (suggested order)
**Decisions (user, 2026-11-21)**: logo outline subtler (0.6 trigger, 40%, white logos only); bundle ID `com.flyerengine.desktop`; no code signing for now (accept the SmartScreen warning); clean-VM tests skipped for now; subject-detection model up to ~50 MB; image clean-up safe fixes apply automatically with Revert; work through the list in a row, one commit per item.

**Suggested order** (all planned 2026-11-21; none built yet)
1. **Subtle black outline on white logos over light photos** (user request). Plan: `logo-outline-plan.md`.
2. **Batch size control**: version switches in the show dialog (BRAILLE is 588 flyers). Plan: `batch-plan.md` part A.
3. **Faster batches**: 34 s to build and render 588 flyers; import is only 3.4 s. Plan: `batch-plan.md` part B.
4. **"Don't use this photo" / "Remove photo"** on gallery cards (the cluttered drummer shot). Plan: `photo-pool-plan.md` part A.
5. **Low-resolution warning** for photos too small for print (Punkis, 720 px). Plan: `photo-pool-plan.md` part B.
6. **ARM64 installer + new bundle identifier** (one rebuild/reinstall cycle; needs the identifier decision). Plan: `installer-plan.md` §10, §12.
7. ~~Installer on clean W10/W11 VMs, code signing~~: skipped for now (user, 2026-11-21).
8. **Image clean-up M1**: screenshot UI removal, transparent logos, duplicates. Plan: `image-cleanup-plan.md` ("Update 2026-11-21").
9. **Grit effects M1**: grain, halftone, dither as a "Finish" variation. Plan: `grit-effects-plan.md`.
10. **Subject detection** (Phase 4): clutter, wall-poster faces in `_mirrors`, text placement. Plan: `subject-detection-plan.md`.
- On hold: faster face detection (`face-threads-plan.md`): only for 100+ photo imports or slow PCs.

## ★ Phase 2 — Flyer Generator (the main workflow)
Give the engine the event info once plus **many photos of the main band**; it produces **a batch of different flyers** to pick from. Design: `plan.md` → "Main workflow". Research basis: `flyer-research.md` (140 flyers).

**2a. Generator core** ✅ done (see done.md). Follow-ups:
- [ ] Batch size control: the colour/B&W twins double the batch, the dark twins add ~18% (BRAILLE 480 → 588). Options: twins only for photos that suit both looks, or a "colour + B&W twins" toggle in the show dialog (default on; user rules 2026-11-17 and 2026-11-19)
- [ ] Consider Neon in random batches (changes existing seeds' results; announce first)
- [ ] Gallery: format picker (generate for Story / Square / Print as well as 3:4), select several cards for export
- [ ] Gallery: drag a card's photo onto another template; "lock" a style axis
- [ ] Inspector controls for the new properties: duotone colours, crop/pan inside the frame, text stretch, shadow

**Image clean-up** (plan: `image-cleanup-plan.md`, not built yet; M1 detailed step by step 2026-11-21, including the Punkis story caption)
- [ ] M1: screenshot UI detection (Instagram layouts) + crop fix; flat-background logo → transparent PNG (edge decontamination, trim); duplicate grouping; photo quality score → generator ranking; badges + before/after + revert
- [ ] M2: interior tags/stickers; repair from a duplicate twin; patch inpainting; brush; gradient logo backgrounds
- [ ] M3: optional AI pack (ONNX inpainting, text detector, segmentation), shared with Phase 4 cutouts

**2b. Smarter choices**
- [ ] Clutter / "is the band the subject" detection: faces are detected now, but a sharp photo full of posters (BRAILLE drummer) still ranks well. Needs subject detection (Phase 4). Meanwhile, reject in the gallery or remove from the pool.
- [ ] "Remove photo from pool" action on gallery cards (today only via Show details)
- [ ] Text position from where the empty space is (beyond faces): the poster already avoids faces and picks text colour from the area behind it; use the brightness grid to prefer calm areas
- [ ] Let the user pick the background colour from the photo palette (house + editorial already use it)
- [ ] Poster side column: the logo gets small in the 56% column (BRAILLE 011 logo version); allow a wider column or a minimum logo size when it still clears the faces
- [ ] House: a little more space between a 3-line lineup and the date line
- [ ] `_mirrors` follow-ups: faces printed on wall posters count as members, so the drummer photo (BRAILLE 323/325) switches to the mirror for no good reason. `facesFit` already ignores faces under a quarter of the biggest, so these poster faces are big enough to pass; needs "different plane" or subject detection. (The reflection now fades darker; if 383-style flyers still look odd, cap the mirrored share.)

**2c. More templates** (from `flyer-research.md` §2): ✅ lineup (C) and night (J) done
- [ ] Lineup strip still often picks the one wide photo (BRAILLE: the cluttered drummer shot). Needs subject detection, or a per-photo "don't use" toggle
- [ ] Face-aware rules for future full-bleed layouts (only the poster has text over the photo today)
- [ ] J+ — "for fans of" artist lists / logo walls on themed nights
- [ ] I — tour admat (finished artwork + date/venue block, tour date list)
- [ ] B, D, E, G — illustration centerpiece, modular grid, portrait collage, promo badge

**2d. Show info fixes found in the 140-flyer research**
- [ ] Language override (today it follows the system language): date order, ordinals, printed words. **Not** tied to info density; density is already a separate generator axis (minimal/full).
- [ ] Room/stage field (Side Room, Small Room, Main Stage)
- [ ] "Free with RSVP" price option; release note; extras (VIP, matinee, costume contest)
- [ ] Venue presets in the show dialog (pick Nodriza Estudio / Paper Tiger → address, city, state). The data exists (`VENUES` in `eventInfo.ts`, used by the event-info parser); the dialog has no picker yet.
- [ ] Date style presets (weekday/year on-off, separator, long/short month, ordinals, case)

## Installer (x64 built 2026-11-17, see done.md and `installer-plan.md`)
- [ ] Source photos at low resolution (Punkis: 720 px wide) look soft in print presets: warn in the show dialog / on the card when a photo is too small for the chosen format
- [ ] Clean-VM checks: W10 22H2 x64 without updates (WebView2 missing → the installer downloads it), W11 x64; install online, then network off → full workflow → uninstall. Only tested on this dev PC so far (ARM64, x64 emulation)
- [ ] Code signing (SmartScreen warns "unknown publisher" until then): certificate or Azure Trusted Signing. Decision pending
- [ ] Bundle identifier `com.flyerengine.app` ends in `.app` (Tauri warns; harmless on Windows). Plan: `installer-plan.md` §12 (only a WebView2 cache lives in the data folder today, so changing it now costs nothing; do it with milestone 2)
- [ ] Milestone 2: ARM64 installer. Plan: `installer-plan.md` §10 (the native ARM64 exe already builds and passes the desktop e2e on this PC; missing: release-script target, install checks). Meanwhile ARM PCs run the x64 one under emulation (verified on this PC)

## Performance (planned 2026-11-21; measured the same day)
**Measured** (BRAILLE e2e, this dev PC, ARM64 running x64 Edge): importing 26 photos takes 3.4 s, of which face detection is 2.3 s (≈ 90 ms per photo, slowest 0.7 s; decode 0.6 s, resize 0.3 s, analysis 0.1 s). Building + rendering the 588-flyer batch takes **34 s**. Decision: **no CPU threads for now** (would save ~1.5 s per import, with COOP/COEP risk); the batch render is the real cost.
- [ ] Faster batches: render thumbnails lazily (only cards on screen), smaller thumbnail pixel ratio, or render in a worker (OffscreenCanvas). Measure the split between `buildFlyer` and `renderPng` first
Face detection (UltraFace-320, ~1 MB) runs on the CPU: onnxruntime-web WASM, 1 thread (`src/lib/faces.ts`). It runs once per photo at import; faces are stored in the project, so generating a batch never runs it again.

**Step 1 — Measure first.** ✅ Done (above); the import timing is printed by every BRAILLE e2e run.

**Step 2 — Multi-threaded CPU detection** (on hold: detection is ~2 s per 26-photo import; revisit for much bigger photo sets). Plan: `face-threads-plan.md`. Recommended there: a pool of single-threaded workers (no COOP/COEP headers needed); the option below is the fallback. Threads are off today because the webview isn't cross-origin isolated. With isolation, detection could use 4 threads, roughly 2–3× faster on import (estimate, not measured).
- [ ] Send `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` from the app: Tauri v2 `app.security.headers` in `tauri.conf.json`. Do the same in `vite.config.ts` (`server.headers`, `preview.headers`) so dev and the e2e tests match the desktop app
- [ ] Check that everything still loads under COEP: bundled fonts, `/ort/` wasm, the model, blob/data URLs of photos, project assets read through Rust. The offline guard e2e must stay green
- [ ] Ship the threaded ORT build (`ort-wasm-simd-threaded.*` + its worker) in `public/ort/`. Set `ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency)` only when `self.crossOriginIsolated` is true, otherwise keep 1 (automatic fallback, same code path)
- [ ] Tests: desktop e2e asserts `crossOriginIsolated === true`; the faces found with 1 and 4 threads match (same boxes within rounding); import-time benchmark before/after in the e2e log
- [ ] Optionally detect several photos in parallel (2 sessions) if a folder import is still slow

**Step 3 — GPU (WebGPU): not for face detection.** For a model this small, GPU setup and copies cost more than the work. It also needs drivers, which can be missing or buggy on a fresh W10, a VM, old Intel graphics or ARM emulation. Supporting the GPU would mean writing a CPU fallback anyway, so it adds a second code path to test.
- [ ] Revisit only with the heavy models: background removal/segmentation (Phase 4) and AI inpainting (image clean-up M3), where the GPU can be several times faster. Plan for then: onnxruntime-web `webgpu` execution provider when `navigator.gpu` gives an adapter, else WASM (threaded); one result-parity test (GPU vs CPU within tolerance); the CPU path stays the default the tests cover. Test on a VM without a GPU
- [ ] Rendering already uses the GPU where WebView2 can (Konva/canvas 2D); nothing to do there

## Follow-ups from P1–P4 (see done.md)
- [ ] P3: test "Add new photos from the folder" and the remembered-folder relink in the desktop e2e (needs a scripted folder dialog; the Rust sidecar has a unit test)
- [ ] Faces: the detector can still miss faces (dim light, hands over the face, profiles). Consider a second model or a manual "mark face" tool in the editor.

## Phase 2+ — Editor features the templates need
- [ ] House templates / brand kits: save a layout + fonts + colours + footer and reuse it per show
- [ ] Text background labels (fill + padding behind text) for sticker/box styles
- [ ] Text on a path (Konva `TextPath`)
- [ ] Starburst badges (FREE W/ RSVP, 18+, 2x1, countdown)
- [ ] Re-fit the headliner font size when the name changes (today it keeps the user's size unless "Re-do layout" is checked)
- [ ] Multiple dates/venues on one flyer (tour list)
- [ ] Linked variant artboards (master → Story / Square / Print)

## Phase 1 — Follow-ups
- [ ] Warn about unsaved changes when the window is closed (Tauri `onCloseRequested`)
- [ ] Manual zoom/pan (Ctrl+wheel, space-drag). The view is fit-to-window only for now.
- [ ] Edit text directly on the canvas (double-click → textarea overlay)
- [ ] Snapping + alignment guides (center, safe-area edges, other elements)
- [ ] Multi-select (shift-click, marquee)
- [ ] `.ttc` collections: only face 0 is usable (FontFace API limitation). Consider extracting faces in Rust.
- [ ] Unit tests for the store (undo merge, reorder)

## Phase 3 — Shader and grit pipeline (plan: `grit-effects-plan.md`: a "Finish" style axis, CPU first, WebGL2 only if measured; procedural textures, no image files)
- [ ] WebGL2 effect pipeline
- [ ] Duotone / one-ink photocopy (the most common treatment in both sets), halftone, xerox, grain, RGB split
- [ ] Riso two-ink look with misregistration (as in De La Montaña)
- [ ] Dithering algorithms (Floyd-Steinberg, Atkinson, Bayer)
- [ ] Texture overlays + blend modes (paper, tape, plastic wrap)

## Phase 4 — Print and AI
- [ ] Evaluate background removal: ONNX in-process vs rembg sidecar. Feeds the generator: cutout templates and "text behind the subject".
- [ ] Subject detection (face detection is done: UltraFace at import) for clutter rejection and text placement
- [ ] CMYK export + ICC + bleed/crop marks + PDF/X validation
- [ ] QR code element
