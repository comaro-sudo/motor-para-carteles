# TODO

## Next up (suggested order)
**Waiting for a user decision**
- **Code signing**: certificate or Azure Trusted Signing (§Installer).

**Suggested order**
1. **Dark palette twin** as an extra version (user decision, §2b).
2. **Gallery for big batches:** BRAILLE is 480 flyers. Filter/group by photo, layout, treatment, with/without band name; collapse colour/B&W twins (§2a).
3. **Installer:** rebuild it (`npm run release`; the one in `release/` predates `_mirrors`, the colour twins and the small-faces fix), test on clean W10/W11 VMs, then the app icon and code signing (§Installer).
4. **Black-and-white quality:** dark stage photos turn near-black in B&W; auto-levels for B&W photos (§2b).
5. **Ranking:** show the best flyers first in a 480-flyer batch (§2b).
6. **Poster text colour per text box** (new photos 37/38: white text over a half-bright sky) (§2b).
7. **Measure import time** (§Performance step 1); CPU threads only if face detection is a noticeable part of it.
8. Remaining P1/P3/P4 and `_mirrors` follow-ups.

## ★ Phase 2 — Flyer Generator (the main workflow)
Give the engine the event info once plus **many photos of the main band**; it produces **a batch of different flyers** to pick from. Design: `plan.md` → "Main workflow". Research basis: `flyer-research.md` (140 flyers).

**2a. Generator core** ✅ done (see done.md). Follow-ups:
- [ ] Gallery grouping/filter for big batches (BRAILLE: 480 flyers): by photo, by layout, by treatment, with/without band name; collapse each flyer with its colour/B&W twin
- [ ] Batch size control: the colour/B&W twins double the batch. Options: twins only for photos that suit both looks, or a "colour + B&W twins" toggle in the show dialog (default on; user rules 2026-11-17 and 2026-11-19)
- [ ] Consider Neon in random batches (changes existing seeds' results; announce first)
- [ ] Gallery: format picker (generate for Story / Square / Print as well as 3:4), select several cards for export
- [ ] Gallery: drag a card's photo onto another template; "lock" a style axis
- [ ] Inspector controls for the new properties: duotone colours, crop/pan inside the frame, text stretch, shadow

**Image clean-up** (plan: `image-cleanup-plan.md`, not built yet)
- [ ] M1: screenshot UI detection (Instagram layouts) + crop fix; flat-background logo → transparent PNG (edge decontamination, trim); duplicate grouping; photo quality score → generator ranking; badges + before/after + revert
- [ ] M2: interior tags/stickers; repair from a duplicate twin; patch inpainting; brush; gradient logo backgrounds
- [ ] M3: optional AI pack (ONNX inpainting, text detector, segmentation), shared with Phase 4 cutouts

**2b. Smarter choices**
- [ ] B&W photos: auto-levels / contrast lift for dark stage photos in B&W (the drum and singer shots go near-black); same for duotone's dark ink
- [ ] Clutter / "is the band the subject" detection: faces are detected now, but a sharp photo full of posters (BRAILLE drummer) still ranks well. Needs subject detection (Phase 4). Meanwhile, reject in the gallery or remove from the pool.
- [ ] "Remove photo from pool" action on gallery cards (today only via Show details)
- [ ] Text position from where the empty space is (beyond faces): the poster already avoids faces and picks text colour from the area behind it; use the brightness grid to prefer calm areas
- [ ] Let the user pick the background colour from the photo palette (house + editorial already use it)
- [ ] Rank variants (legibility, photo fit, faces clear, diversity) so the best show first
- [ ] Poster side column: the logo gets small in the 56% column (BRAILLE 011 logo version); allow a wider column or a minimum logo size when it still clears the faces
- [ ] House: a little more space between a 3-line lineup and the date line
- [ ] Poster text colour per text box, not per band: BRAILLE new photos 37/38 (2026-11-18) have white "BRAILLE Y AMIGOS" over a dark-left / bright-sky-right background, "AMIGOS" weak. Measure the luma behind the actual text box; on mixed backgrounds add a soft scrim
- [ ] **Dark palette twin as an extra version** (user decision 2026-11-21: add, don't replace; example: BRAILLE new-photos 57 in the colours of 65 → `57c`). For colour flyers with a light background: background = the photo's main colour very dark (as `night`/`lineup` pick it), white text, a vivid accent from the photo. The house template uses the accent too (support acts + venue, as in `57c`). The batch grows; scope to settle when building (e.g. only house/editorial)
- [ ] `_mirrors` follow-ups: faces printed on wall posters count as members, so the drummer photo (BRAILLE 323/325) switches to the mirror for no good reason. `facesFit` already ignores faces under a quarter of the biggest, so these poster faces are big enough to pass; needs "different plane" or subject detection. Very wide photos in near-square frames (383) show the whole band reflected below: consider a blurred or darker reflection, or a cap on the mirrored share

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
- [ ] Rebuild `release/` (`npm run release`): the current installer predates `_mirrors`, the colour twins and the small-faces fix. Then rerun the desktop e2e on the installed copy (`DESKTOP_EXE=…`)
- [ ] Source photos at low resolution (Punkis: 720 px wide) look soft in print presets: warn in the show dialog / on the card when a photo is too small for the chosen format
- [ ] Clean-VM checks: W10 22H2 x64 without updates (WebView2 missing → the installer downloads it), W11 x64; install online, then network off → full workflow → uninstall. Only tested on this dev PC so far (ARM64, x64 emulation)
- [ ] Code signing (SmartScreen warns "unknown publisher" until then): certificate or Azure Trusted Signing. Decision pending
- [ ] App icon (the installer and shortcut still use the default Tauri icon)
- [ ] Bundle identifier `com.flyerengine.app` ends in `.app` (Tauri warns; harmless on Windows). Changing it moves the app's data folder, so only before a first public release
- [ ] Milestone 2: ARM64 installer (`--target aarch64-pc-windows-msvc`). Meanwhile ARM PCs run the x64 one under emulation (verified on this PC)

## Performance: CPU threads now, GPU only for heavy models (planned 2026-11-21, not built)
Face detection (UltraFace-320, ~1 MB) runs on the CPU: onnxruntime-web WASM, 1 thread (`src/lib/faces.ts`). It runs once per photo at import; faces are stored in the project, so generating a batch never runs it again.

**Step 1 — Measure first.** Time the import of the BRAILLE source folder, per photo and in total, split into decode, analysis and the three detection passes. Do steps 2–3 only if detection is a noticeable part of import time.

**Step 2 — Multi-threaded CPU detection (cheap; the preferred speed-up).** Threads are off today because the webview isn't cross-origin isolated. With isolation, detection could use 4 threads, roughly 2–3× faster on import (estimate, not measured).
- [ ] Send `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` from the app: Tauri v2 `app.security.headers` in `tauri.conf.json`. Do the same in `vite.config.ts` (`server.headers`, `preview.headers`) so dev and the e2e tests match the desktop app
- [ ] Check that everything still loads under COEP: bundled fonts, `/ort/` wasm, the model, blob/data URLs of photos, project assets read through Rust. The offline guard e2e must stay green
- [ ] Ship the threaded ORT build (`ort-wasm-simd-threaded.*` + its worker) in `public/ort/`. Set `ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency)` only when `self.crossOriginIsolated` is true, otherwise keep 1 (automatic fallback, same code path)
- [ ] Tests: desktop e2e asserts `crossOriginIsolated === true`; the faces found with 1 and 4 threads match (same boxes within rounding); import-time benchmark before/after in the e2e log
- [ ] Optionally detect several photos in parallel (2 sessions) if a folder import is still slow

**Step 3 — GPU (WebGPU): not for face detection.** For a model this small, GPU setup and copies cost more than the work. It also needs drivers, which can be missing or buggy on a fresh W10, a VM, old Intel graphics or ARM emulation. Supporting the GPU would mean writing a CPU fallback anyway, so it adds a second code path to test.
- [ ] Revisit only with the heavy models: background removal/segmentation (Phase 4) and AI inpainting (image clean-up M3), where the GPU can be several times faster. Plan for then: onnxruntime-web `webgpu` execution provider when `navigator.gpu` gives an adapter, else WASM (threaded); one result-parity test (GPU vs CPU within tolerance); the CPU path stays the default the tests cover. Test on a VM without a GPU
- [ ] Rendering already uses the GPU where WebView2 can (Konva/canvas 2D); nothing to do there

## Follow-ups from P1–P4 (see done.md)
- [ ] P1: on desktop open of an embedded (web-saved) `.flyer`, offer to convert it to the `<name>.assets/` layout on next save
- [ ] P3: remember the source folder in the project, so **Relink…** and **Add new photos from the folder** can re-scan it later
- [ ] P3: logo fallback heuristic (flat background + small content box) when no file is named `logo.*`; ask before using it
- [ ] P4: in sampled batches ("Generate more", "More like this"), pick another layout/crop for a photo when the poster can't clear its faces
- [ ] P4: random-face property test across all templates and crops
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
- [ ] App icon (replace the default Tauri icons)
- [ ] Unit tests for the store (undo merge, reorder)

## Phase 3 — Shader and grit pipeline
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
