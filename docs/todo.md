# TODO

## Next up (suggested order)
Last reconciled with the completion log and working tree: **2026-12-13**. Completed implementation details live in `done.md`.

**Decisions (user, 2026-11-21)**: logo outline subtler (0.6 trigger, 40%, white logos only); bundle ID `com.flyerengine.desktop`; no code signing for now (accept the SmartScreen warning); clean-VM tests skipped for now; subject-detection model up to ~50 MB; image clean-up safe fixes apply automatically with Revert; work through the list in a row, one commit per item.

**Done 2026-11-21/22** (details in done.md): logo outline, batch switches, faster batches, photo pool controls, low-res warning, ARM64 installer + bundle ID, image clean-up M1 & M2, grain & folds & paper+folds finishes (xerox/riso rejected by user decision), subject masks on by default, show-info extras (2d: room/stage, free-with-RSVP, release note, extras), editor follow-ups (store unit tests, inspector controls for duotone, crop/pan, stretch, shadow, re-fit font size, palette bg picker), smarter choices (2b: calibrated clutter signal penalizing busy backgrounds in photo weights/lineup, empty-space text placement using brightness grid calmness, wall-poster face filtering via memberFaces), cleanup review & calibration (tuned tag & screenshot UI detection, labelled fixture cases). Skipped by decision: clean-VM tests, code signing.

**Done later on 2026-11-22**: neon in sampled batches, gallery drag + lock chips, brand kits, labels/badges/arc text, tour dates, .ttc fonts, 6 new layouts (admat, grid, collage, promo, centerpiece, cutout), "for fans of", QR codes, print PDF, masking tape, background removal. WebGL2 measured and not built.

**Planned (2026-11-27):** Android port — `android-port-plan.md`; waiting for the user's answers to its 6 questions before the spike.

**Planned (2026-11-28):** macOS and Linux ports — `desktop-ports-plan.md`; user answered: **Linux first** (AppImage, built under WSL2), macOS later (no Mac yet; macOS 14+; signing question to confirm). Next: phase 1, the WebKit check with Playwright.

**Done (2026-12-12):** set-times image for fans (`set-times-plan.md`) and running-order image for the bands (`band-schedule-plan.md`, "ITINERARIO" + Copy as text) — both built and verified (`done.md` 2026-12-12).

**Planned (2026-12-14):** the engine learns from the faces the user picks (`plans/face-learning-plan.md`).
- Recognise the same members across a show's photos (local face fingerprints).
- A member/other guess model refitted from the user's labels.
- Detector sensitivity tuned to what the user draws or removes.
- User answered yes to all 4 (fingerprints local per show; learning across shows with Reset; auto after 5 confirmations; BRAILLE marks as the first examples).
- **Step 1 built** (labels recorded, About → what was learned + Reset).
- **Step 2 built** (the learned member guess; switches on by itself once it beats the rules with ≥ 5 checked photos / 30 faces).
- To feed it: the user marks a few BRAILLE photos in "Band faces…".
- **Step 3 built** (near misses kept; detector threshold learned from drawn and removed faces; new imports use it).
- Step 4 feasibility done: SFace (Apache-2.0, int8 9.9 MB) recognises most BRAILLE members across photos, even without alignment. There are some mix-ups (glasses, stage light).
- **Step 4 built** (same people across a show's photos; small int8 SFace + YuNet; background fingerprints; pre-marks in the dialog; automatic after 5 kept guesses).
- Open: the desktop native ONNX path for YuNet / SFace (web workers work meanwhile); the installer grows by about 10 MB.

**Built (2026-12-14): Faces dialog + ask before dropping + the "check faces" tag + held-back flyers saved in the project** (see `done.md`). Was planned: (`plans/band-faces-plan.md` §3.3b; user: "ask the user to select band member faces before dropping photos or flyers").
- Face-related drops are held back.
- A "Check faces" bar after the first batch opens the Faces dialog photo by photo; held-back flyers are rebuilt with the user's faces.
- "Skip them" drops them as today.

**Planned (2026-12-14):** find every band member, so flyers aren't dropped so easily (`plans/face-detection-plan.md`; user: "don't drop those that easily").
- Planned layers:
  - stop dropping; keep text off the faceless parts of the band;
  - a member-count ground truth;
  - tiled detection;
  - a pose model for heads (members looking down);
  - YuNet only if needed.
- Waiting for 4 answers.

**Planned (2026-12-14):** find faces at a mirrored edge before mirroring them (`plans/edge-faces-plan.md`; BRAILLE 225 punkis 2, an undetected face copied by the mirror).
- A second face search on the photo's edge strips; its faces are only hidden in mirrors.
- Waiting for 3 answers.

**For a while (user, 2026-12-14): no editorial layout for BRAILLE** ("too indie for a punk/metal show").
- Show details → "Layouts in batches" (`show.batch.skipLayouts`).
- The review run unticks it; `EDITORIAL=1` brings it back.

**For a while (user, 2026-12-14): no B&W renders in BRAILLE review runs.**
- `npm run test:e2e:braille` unticks "Colour + B&W twin"; `BW=1` brings them back.
- The app's own default is unchanged.

**Done (2026-12-14):** the 2-line joined lineup on photo posters (see `done.md`). Open: re-time the batch build on a quiet machine.

**Was planned (2026-12-14):** bring back the 2-line joined lineup on photo posters (`plans/joined-lineup-plan.md`).
- A prototype is uncommitted in `poster.ts`: 16 of 168 BRAILLE posters switch.
- Sheets are in `review-2026-12-14-lineup-after/`.
- User answered:
  - the column or the joined lines, whichever doesn't hide a member's face, only when it helps;
  - small fine-print joined lines;
  - other layouts unchanged;
  - keep the prototype.
- Next, after the go-ahead: build the small size (plan §0 "Remaining work").

**Was planned, now built (2026-12-13/14):** hide every mirrored face, not just the floor ones: `plans/hide-all-copies-plan.md`. Waiting for answers to 4 questions; preview sheets come before any wiring.

**Done and wired (2026-12-13):** mirror guards (see `done.md`, `design-rules.md` §4). The notes below are kept for the record.

**Was: built, not wired (2026-12-13):** mirror guards — `plans/mirror-guards-plan.md`.
- Today 17 of the 36 mirrored BRAILLE frames show a copy of a face.
- `safeMirrorCrop3x3` and its tests are done. Before/after sheets are in `reference/test-shows/braille/output/mirror-guards-preview/`.
- User: face copies in the floor reflection get blurred instead of refused (`blurFloor`). With that, 4 frames keep a blurred mirror and 12 are refused.
- The user asked for "artsy" options. There are style × strength samples (blur, glitch, pixel sort, ripple, mosaic, VHS) in `mirror-guards-preview/styles-*`; User decided:
- **light VHS is the default**;
- medium VHS and blur are ◐ Variations;
- the blur should be even softer than light. User picked option B (radius 0.035, feather 0.2).

Only the zoom question is still open. Pictures are in `mirror-guards-preview/zoom-*.png` (9 cases). Found: dependientes 2 at zoom 1.3 today keeps a crop that cuts a member.
- Waiting for the user to review the sheets and answer the zoom question. Then wire it into `photoBox` and add the blur to the Canvas2D and Rust renderers.

**Planned (2026-12-13):** pick the band's real faces in the interface — `plans/band-faces-plan.md`. A Faces dialog on the whole photo (members vs other faces), `memberFaces` trusts the user's choice, and a "check faces" badge. User answers:
- the dialog goes in the Photos panel plus the editor;
- the mirror also guards crowd faces;
- text ignores crowd faces;
- yes to the "check faces" tag.

Ready to build when asked.

**Remaining, suggested order**
- All active roadmap features completed and verified.
- Declined / not needed (user decision 2026-11-22): textured logo background extraction (bands deliver clean digital files: PNG/JPEG on black or white, which flat/gradient keying already handles).
- Waiting on others: one Acrobat Preflight (PDF/X-1a) check of a CMYK PDF by a print shop.
- Done or decided 2026-11-22 (`on-hold-plan.md`): faster face detection (worker pool), second face model (not adopted), CMYK PDF (built), plastic wrap (rejected), cut-out body check (built).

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
- [x] Desktop ports (`plans/desktop-ports-plan.md`): Phase 1 WebKit `HTMLCanvasElement` fallback (`canvas2d.ts`, verified in Playwright WebKit 27.2), Phase 2 Linux/macOS Rust portability (`fonts.rs`, `print.rs`, `tests/e2e/lib.mjs`), Phase 3 Linux ARM64 AppImage built & smoke-tested in WSL2, Phase 4 macOS code prep (`RunEvent::Opened`, native menu bar, `⌘` labels), Phase 5 GitHub Actions CI + cross-platform release workflows (`plans/ci-release-plan.md`), bundled CC0 CMYK ICC profile (`plans/cmyk-profile-plan.md`), and 7 additional bundled OFL font families (`plans/bundled-fonts-plan.md`).
- [x] Photo analysis parity (`plans/analysis-parity-plan.md`): resolved via `browser_resize.rs` + decoded-pixel analysis + 1-ULP saturation fix (36/38 BRAILLE palette parity).

**Still open (waiting on user input / external hardware):**
- Android port (`plans/android-port-plan.md`): waiting on answers to its 6 design questions.
- Print-shop check: one formal Acrobat Preflight (PDF/X-1a) check of an exported CMYK PDF.
- Optional signing: Windows code signing and Apple Developer signing/notarization secrets for public releases.

