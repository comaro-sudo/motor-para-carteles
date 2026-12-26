# DONE

## 2026-11-15 — Setup
- [x] `git init`
- [x] Cloned the 12 reference repos (now in `reference/repos/`) (shallow, git-ignored). Fixed 2 wrong URLs from the spec: `danielepiccone/ditherjs`, `DitheringIdiot/dither-me-this`.
- [x] Created `plan.md`, `todo.md`, `done.md`
- [x] Spec review written to `spec-review.md` (errors, risks, licenses, decisions)

## 2026-11-15 — Phase 1: MVP canvas
- [x] Tauri v2 + React 19 + TS + Vite scaffold in the project root (the opener plugin was removed; the dialog plugin is used from Rust only)
- [x] konva, react-konva, zustand
- [x] 7 artboard presets with bleed and safe areas (`src/model/presets.ts`)
- [x] Document model with fractional geometry + `schemaVersion` (`src/model/types.ts`)
- [x] Zustand store with undo/redo (100 steps; quick edits to the same field merge into one step)
- [x] Konva stage: fit-to-view, artboard clipping, trim (red) and safe-area (cyan) guides
- [x] Text layers: content, font, weight, italic, size, line height, tracking, alignment, fill, outline
- [x] Image layers: file picker + drag-and-drop onto the canvas, aspect ratio locked
- [x] Transformer: move, resize, rotate. Side handles on text change the wrap width.
- [x] Layer panel (select, hide, lock, reorder, duplicate, delete) + inspector
- [x] Rust font scanner (`src-tauri/src/fonts.rs`): system + per-user fonts, ttf-parser names, memory-mapped files
- [x] Fonts loaded on demand through the FontFace API, by numeric id (the webview never sends paths)
- [x] PNG export at the artboard's true size (offscreen stage, guides excluded)
- [x] Save / Save As / Open `.flyer` (native dialogs opened in Rust, paths never cross the IPC boundary)
- [x] Shortcuts: Ctrl+N/O/S/Shift+S/E, Ctrl+Z/Y, T, Del, Ctrl+D, Ctrl+[ ], arrows (+Shift), Enter, Esc
- [x] Verified:
  - `npm run build` ✓, `cargo test` ✓ (font scan finds Arial)
  - `tauri build --debug --no-bundle` ✓
  - Headless Edge test: add/edit text, add image, undo/redo, drag, nudge, IG export 1080×1350, A5 export 1818×2550, save JSON
  - Desktop exe test over WebView2 remote debugging: 180 font families enumerated, Impact loaded via FontFace, no page errors

## 2026-11-15 — Show details + flyer research + restructure
- [x] Initial commit `0575d31` on `main`
- [x] **Show details dialog**: main photo (required), additional photos (optional), date, venue, main band, support acts. It opens on startup and on New ("Skip" gives a blank canvas), and from the toolbar.
- [x] Auto-layout from the show info (`src/model/showLayout.ts`). Generated layers are **bound** to show fields: editing the details updates their content but keeps position and styling; "Re-do layout" resets them. Each apply is one undo step.
- [x] Schema v2: `show` + shared `assets` (images by id, unused ones pruned on save); v1 files are migrated on open
- [x] Studied 8 reference flyers → `docs/flyer-research.md`. Applied:
  - 3:4 Instagram preset (1080×1440) is the default
  - headliner huge at the top
  - main photo B&W + contrast
  - support acts stacked
  - `27 . NOV . 2026` dates in the system locale
  - letter-spaced uppercase venue
  - condensed display fonts preferred
- [x] Per-image B&W toggle + contrast slider (Konva filters, also applied in the PNG export)
- [x] Vitest set up: 11 model tests (layout, merge, migration, pruning, dates)
- [x] Restructure:
  - docs → `docs/`
  - reference repos → `reference/repos/` (restore with `scripts/setup/clone-reference-repos.ps1`)
  - flyer screenshots → `reference/flyers/`
  - `uiStore` moved to `src/store/`
  - root `README.md`
  - `.gitignore` rewritten
- [x] Verified:
  - `npm run build` ✓, `npm test` 11/11 ✓, `cargo check` ✓
  - Headless Edge end-to-end test, 14/14 checks: dialog on startup, validation, generation, in-place edit, single-step undo, 1080×1440 export with B&W photo, schema v2 save, New → Skip

## 2026-11-15 — Full flyer research + optional show fields
- [x] Studied all 46 usable flyers in `reference/flyers/` (6 of the 52 files are blank). Rewrote `docs/flyer-research.md`:
  - 7 layout archetypes
  - field frequencies
  - date styles
  - typography by genre
  - colour/photo treatments
  - hierarchy rules
  - a prioritized list of what to build
- [x] Show details now asks for, all **optional**:
  - event/tour name, presenter
  - doors + show time, age limit
  - address, city, state
  - main band origin, support acts label, per-act origin
  - where to buy tickets, presale + door price
  - logo strip images
- [x] Auto-layout places each field the way the reference flyers do:
  - top: presenter → event name → HEADLINER → origin, with the age limit in the top-right
  - bottom: label → support → date → VENUE / TIME → address → tickets · prices → logo strip
- [x] Generated copy follows the system language (es: PRESENTA, PUERTAS, BOLETOS EN, PREVENTA/TAQUILLA, COVER; en otherwise). Times print as `8PM` / `9:30PM`.
- [x] Schema v3 (support acts are `{name, origin}`); v1 and v2 files migrate on open
- [x] Verified: `npm run build` ✓, `npm test` 18/18 ✓, headless Edge end-to-end 15/15 ✓ (all fields filled, 16 layers generated, schema v3 save with 5 assets)

## 2026-11-15 — Research expanded to 140 flyers + generator direction
- [x] Studied 94 more flyers, mostly from Paper Tiger in San Antonio, TX (English). Rewrote `docs/flyer-research.md` for 140 flyers across two scenes (MX / US):
  - 10 layout archetypes, including house template, tour admat and themed night
  - per-scene field frequencies
  - D/M vs M/D date conventions
  - typography by genre
  - colour/image treatments
  - gaps in the current engine
- [x] Set the product direction: the **Flyer Generator** (event info + a pool of main-band photos → a batch of flyer variants to pick from) is the main workflow. Documented in `docs/plan.md` ("Main workflow") and made Phase 2 in `docs/todo.md`.

## 2026-11-15 — Flyer Generator (steps 0–5)
- [x] **0.** Committed the previous work (`6608ab7`).
- [x] **1. Images stored as files.**
  - Photos are downscaled to 2560 px on import and analysed (dominant colours, brightness per third).
  - Pixels are held as Blobs, not in state or JSON.
  - The desktop save writes `<name>.assets/` next to the `.flyer`: only missing files, unused ones pruned. Open reads them back via a validated file name.
  - The browser fallback embeds data URLs.
  - New Rust commands: `choose_project_path`, `list_project_assets`, `write_project_asset`, `write_project`, `read_project_asset`, `pick_export_dir`, `write_export`.
- [x] **2. Photo pool.**
  - "Band photos" takes any number of files or a whole folder.
  - Required: ≥1 photo, date, venue, and **main band or event name** (themed nights).
- [x] **3. Generator core.**
  - Templates are pure functions.
  - Recipes (template × photo × style + seed) are deterministic.
  - Style axes: treatment (colour/B&W/duotone), font pair, palette-based background, alignment, **info density (minimal/full, independent of region)**.
  - Duplicate recipes are avoided.
  - Project model v4 (show + assets + variants); v1–v3 files migrate.
- [x] **4. Gallery.**
  - Thumbnail grid with All/Starred/Rejected tabs.
  - Star, reject, ⟳ more like this (8, inserted next to the card), generate more (12).
  - Click to edit; ← Gallery syncs back with an "edited" badge.
  - Show-detail changes rebuild untouched flyers and update only the bound text of edited ones.
  - Export starred → one folder.
- [x] **5. Templates:** `poster` (A), `house` (H, stretched edge-to-edge name), `editorial` (F).
- [x] Canvas: shared element→Konva attributes (editor = thumbnails = export), image crop, text stretch, text shadow, duotone filter. The offscreen renderer is used for thumbnails and export.
- [x] Fixed: gallery cards overlapping (thumbnail squashed by the flex column). Caught by a real-mouse-click end-to-end test.
- [x] Fixed: poster text over bright photo areas (separate text colour for the bottom block; brightness measured in the centre band).
- [x] Docs: `CLAUDE.md`, `docs/architecture.md`, `docs/generator.md`, `docs/templates.md`, `docs/file-format.md`, `docs/dev-guide.md`.
- [x] Release exe + `Flyer Engine.lnk` shortcut in the project root (`scripts/setup/make-shortcut.ps1`).
- [x] Verified:
  - `npm test` 37/37, `cargo test --lib` 4/4, `npm run build` ✓
  - Headless Edge end-to-end 17/17: 6 JPEG photos → 24 flyers + thumbnails in ~2 s, all 3 templates, star/reject, more like this, edit + back, show edit keeps edited layers, export 2 starred at 1080×1440, save v4 (32 variants), reopen

## 2026-11-15 — First real test show (BRAILLE) + band logos + e2e suite
- [x] Real test show `reference/test-shows/braille/` (git-ignored): event info, 6 photos, 4 Instagram screenshots, logo.
- [x] Cleaned the 4 screenshots by hand into `clean/`:
  - edge overlays cropped (bubbles, avatars, arrows)
  - the "braille.metal" tag rebuilt from the colour twin photo (aligned at correlation 0.97, tone-matched, feathered)
  - this manual workflow is now planned as an engine feature in `docs/plans/flyers/image-cleanup-plan.md`
- [x] **Band logo** field in Show details:
  - on import, the background (transparent/dark/light) and content box are detected
  - templates show the logo instead of the typed name on ~80% of variants (`style.useLogo`)
  - the logo is trimmed to its content and recoloured by a new `Tint` filter (white over dark photos, black on light backgrounds)
- [x] Editorial: long lineups stack one per line instead of shrinking.
- [x] **End-to-end suite in the repo** (`tests/e2e/`, puppeteer-core + Edge, fixtures included): `npm run test:e2e` (19 checks), `test:e2e:braille` (writes 24 flyers to `reference/test-shows/braille/output/`), `test:e2e:desktop`.
- [x] Restructure: `main band for test/` → `reference/test-shows/braille/{source,clean,output}`; empty `public/` removed; `.gitignore` covers `reference/test-shows/` and `tests/e2e/output/`.
- [x] Verified: `npm test` 42/42, `npm run test:e2e` all PASS, `npm run test:e2e:braille` PASS.

## 2026-11-16 — Text colour from the visible photo + photo ranking
- [x] Import now stores a 12×16 **brightness grid** plus **quality** (sharpness, blown highlights, crushed blacks, mean brightness) per photo.
- [x] Poster: top and bottom text colours come from the brightness of the **cropped area actually behind them**, after the treatment (duotone inks included). Fixes white text/logo on bright skies.
- [x] Generator ranks photos per template (`photoWeight`):
  - only blur is penalised (above a third of the sharpest counts as sharp, so clutter gets no bonus)
  - blown highlights penalised, crushed blacks not (stage photos)
  - fit to the template's frame shape (`template.photoAspect`)
  - photos are handed out by fair share of weight; in pools of 6+, photos below 45% of the template's best are skipped
- [x] Very dark photos (mean brightness < 0.2) never get the B&W treatment (they turned into near-black flyers).
- [x] Verified: `npm test` 49/49, `npm run test:e2e` PASS, BRAILLE re-run reviewed. The drummer clutter photo dropped from 3 flyers to 2, and the dark drum-kit shot now gets colour/duotone.

## 2026-11-16 — Two more templates: typographic lineup + themed night
- [x] Committed previous work (`5f3c7b9`).
- [x] `lineup` (C): every act on its own stretched line, alternating colours, photo strip, heavy stretched date/venue. Applies when there are support acts.
- [x] `night` (J): the event name as the stretched headline, tilted framed photo, band (or logo) + lineup below. Applies when there's an event name.
- [x] Templates declare `applies(show)`; the generator only rotates through templates that fit the show.
- [x] Shared helpers `fitStretch` and `balanceLines`; per-act binds `support:N`; `readableAccent` (accent colour with contrast ≥ 3.5).
- [x] Photo ranking: frame-shape fit softened (0.6–1.0); very dark photos keep their colours (no B&W/duotone).
- [x] Verified: `npm test` 62/62, BRAILLE re-run reviewed (5 layouts, the lineup and night ones read like real flyers).

## 2026-11-16 — Editing a generated flyer + learning from the user's edit
- [x] BRAILLE test uses a fixed seed and also saves `output/braille.flyer`, so `NN-*.png` = card NN when the project is opened in the app (File → Open). New test `npm run test:e2e:braille-open` opens it and opens card 8 in the editor.
- [x] **Learned from the user's own edit (BRAILLE v3):** support acts are now name + city pairs. The city is in a lighter note font at about half size, lowercase in parentheses, on the same baseline, the pair centred (`actLines`, binds `support:N` / `origin:N`). Font pairs gained a `note` face. Documented in `flyer-research.md` §7b.
- [x] BRAILLE test data corrected from the user's edit: 213 Quintas, Imperio (Monclova), Funeral Hymn (Altamira). The user's v3 is kept as `reference/test-shows/braille/user-v3.png`.
- [x] **Fixed a data-loss risk:** the BRAILLE test used to empty `output/` before writing. Now it only replaces its own `NN-*.png` and `braille.flyer`. (A run before the fix may have deleted other user files saved in `output/`; v3 was copied first and restored.)
- [x] Verified: `npm test` 65/65, BRAILLE re-run reviewed against the user's v3.

## 2026-11-16 — Variations, Neon, and every photo in every layout
- [x] Lineup fix from the user: **Imperio** (not Imperios). The BRAILLE test show uses the updated `event info.txt` (+ Punkis) and the user's 19 original photos.
- [x] **◐ Variations** menu on gallery cards: same layout/photo/seed with another treatment and/or logo on/off (`deriveRecipe`, `actions.deriveVariant`).
- [x] New **Neon** treatment: the photo's own colours, bright and saturated (Konva HSL + contrast). Offered through Variations only, so seeds keep producing the same flyers.
- [x] Made the user's requested versions: #06 without logo (same duotone / neon / B&W) and #16 without logo (B&W / colour) → `reference/test-shows/braille/output/variations/` (+ `variations.flyer`). Script: `npm run test:e2e:braille-variations`.
- [x] **The first batch is now every photo in every layout that fits the show** (`mode: 'every'`), as the user asked. BRAILLE: 95 flyers = 19 photos × 5 layouts, in ~18 s incl. build. "Generate more" / "more like this" still add sampled extras.
- [x] Low-resolution photos rank lower in sampled batches (short side < 900 px).
- [x] Verified: `npm test` 68/68, main e2e PASS, BRAILLE 95 flyers PASS.
- [x] **White text gets a very thin black outline** (user request): about 2.5% of the letter size, at least ~1.2 px (`withSubtleOutline` in `templates/common.ts`). All templates; invisible on dark backgrounds.
- [x] Variations re-rendered with the outline (`tests/e2e/braille-variations-refresh.e2e.mjs`, which finds versions by recipe, not position, and skips files open in another program).
- [x] **"Without the logo" = no band name at all** (user clarification): new Variations choice **Band name: Logo / Text / None** (`style.hideBandName`, `showForBandName`). With None, the event name carries the band ("BRAILLE Y AMIGOS"): poster keeps it as the small top line with no big headline (like the user's v3), and other layouts promote it to the headline. Ignored when there is no event name.
- [x] Redid the user's 5 versions with no band name: `output/variations/` + `variations.flyer` (`npm run test:e2e:braille-variations`, which identifies flyers by recipe, never by position).

## 2026-11-16 (late) — Faces, the engine's own variations, learned preferences
- [x] **Crops aim for faces.** Local face detector (Ultra-Light-Fast RFB-320, 1.2 MB, MIT) via ONNX Runtime Web (WASM), run once at import; faces stored in `analysis.faces`. `coverCrop` centres every crop on the faces (group if it fits, else the biggest face; tiny background faces ignored). BRAILLE: faces found in all group/portrait shots; most dark live shots have none and keep the old rule. Model in `public/models/` (+ licence); runtime copied by `scripts/build/copy-ort.mjs`; CSP allows WASM.
- [x] **The engine makes variations itself:** starring a flyer adds its other treatments (Colour/Neon/B&W/Duotone) and band-name alternatives next to it (`autoVariations`). Gallery checkbox "Variations when starring" (on by default).
- [x] **Learned from the user's 25 favourites of 95** (`output/I-liked-these-the-best/`): poster 14, house 6, lineup 4, night 1, editorial 0; colour 18; logo 18. Templates now carry a `preference` that weights sampled batches ("generate more", "more like this"). The first batch stays every photo × every layout.
- [x] New batch: `reference/test-shows/braille/output/batch-91506/` (95 flyers + `braille.flyer`). The user's `I-liked-these-the-best/` and other files untouched.
- [x] Plans written (no code, as asked): P1 `.flyer` opens without photos (cause confirmed: CSP blocks `fetch(data:)`), P2 white outline for non-white text, P3 new project from a folder (event info + photos + logo.png; also no-band-name flyers when the band is in the event name). See `todo.md`.
- [x] Verified: `npm test` 84/84, main e2e PASS (incl. auto-variations), BRAILLE PASS.

## 2026-11-16 — Plans P1–P4
- [x] **P2 Subtle outlines:** white text gets a thin black outline (2.5% of the letter size, min 1.2 px); every other text gets an even thinner **white** outline (1.2%, min 0.7 px; made subtler at the user's request). `withSubtleOutline` in `templates/common.ts`.
- [x] **P1 Photos missing on open:** embedded `data:` images are decoded straight from base64 (`decodeDataUrl` in `lib/assets.ts`); the desktop CSP blocked `fetch(data:)`. A banner names the missing photos and offers **Relink…** (pick a folder; match by file name, else by a unique aspect ratio). Verified in the desktop exe: `braille.flyer` opens with 0 missing. Tests: `dataUrl` unit, `relink.e2e`, `desktop.e2e`.
- [x] **P3 New project from a folder:** **Start from a folder…** in the show dialog (native Rust picker: `pick_source_folder`, `read_folder_text`). Imports every photo, skips screenshots, uses `logo.*` / `*logo*` as the band logo, parses `event info.txt` (date, venue, event name, "Nos acompañan:" acts with `(city)`, price; known venues fill address/city) into the fields. If the band name is in the event name (case/accent-insensitive), the first batch also makes every flyer without the band name. `model/eventInfo.ts` + unit tests, `from-folder.e2e` with a fixture folder, Rust tests.
- [x] **P4 Never cover a face:** `model/faceLayout.ts` maps faces onto the flyer (margin +15% sides, +30% above, clipped to the visible photo, tiny faces ignored) and measures each text/logo box. The poster tries 54 layouts in order of least change (crop zoom and face position, whole top block moved above the lineup, smaller headline/logo) and keeps the first that covers no face. The gallery marks "⚠ covers a face"; the inspector has a **Faces** guide toggle and a warning on a layer placed over a face. BRAILLE: covering flyers went from 15 to 5 of 190 (all small bottom-block overlaps).


## 2026-11-17 — Feedback on the BRAILLE batch
- [x] Faces missed on dark, colour-lit stage photos (flyers 147/148: the singer's head was cropped off). `detectFaces` now runs two downscales (direct, and halved step by step with high smoothing: a CPU canvas aliases big downscales and hides dim faces) and merges their faces; if both find nothing it retries on a grayscale, contrast-stretched copy (score ≥ 0.8). On BRAILLE: the singer is found, no face lost, no false faces. Diagnostic: `FACE_PHOTO=<file> node tests/e2e/run.mjs faces-one`.
- [x] White outlines made subtler again: 0.6% of the letter size, min 0.4 px.
- [x] White outlines subtler again (same day): 0.3% of the letter size, min 0.3 px.
- [x] **Black and white = the whole flyer** (`monoStyle` in `generator.ts`): background white or black, text black/white, accent a readable grey. Before, only the photo turned grey (094 kept its orange background).
- [x] **Poster side columns** (faces, 021/022/091/092: the crouching member's face under the lineup): the poster also tries the top and/or bottom block in a 56%-wide column on the left or right, over a shirt or wall instead of a face. BRAILLE: 0 of 190 flyers cover a face (was 5).
- [x] **Overlapping text blocks** (023/024: the lineup ran into the date): line counts now follow Konva's word wrapping (`model/wrap.ts`), not width ÷ box width. `blockOverlaps` checks every pair of text/logo blocks; the BRAILLE test fails on any overlap.
- [x] **The first batch makes the asked-for versions by itself** (user: "requests shouldn't be requests"): with a band logo, every flyer that shows the band name uses the **logo** (typed name = a variation); and every flyer that isn't black and white gets a **B&W twin** (`alsoBlackAndWhite` in `planRecipes`). Dark stage photos, which only came in colour, now get B&W too. BRAILLE: 362 flyers = 19 photos × 5 layouts × {band name, none} + 172 B&W twins. The BRAILLE, generator, from-folder and desktop e2e check both rules.
- [x] TODO clean-up: closed "band logos in place of typed names" (the logo is now the default) and "fit-to-width text with horizontal stretch" (`stretch` is rendered; the Inspector control stays open in todo.md). The P4 "5 of 190 posters still cover a face" item is solved (0 of 362).

## 2026-11-17 — x64 installer (installer-plan.md milestone 1)
- [x] `npm run release` → `release/Flyer-Engine_0.1.0_x64-setup.exe` (7.7 MB, NSIS, per-user, no admin). WebView2 downloaded while installing only when missing (`embedBootstrapper`); no fully-offline variant (user decision). x64 only, no 32-bit (user decision).
- [x] C runtime linked in (`src-tauri/.cargo/config.toml`, `+crt-static`): `dumpbin /dependents` shows no `VCRUNTIME140.dll`, only Windows DLLs and the universal C runtime that ships with Windows 10/11.
- [x] **Fonts shipped with the app** (user approved): Bebas Neue, Archivo Black (for Franklin Gothic), Zilla Slab (for Rockwell), all SIL OFL, in `public/fonts/` + `fonts.json`. Loaded from the app itself and preferred over installed fonts of the same name; all have the Spanish accents. **About** dialog lists them with their licences (plus UltraFace, ONNX Runtime).
- [x] `.flyer` file association: double-clicking a project starts the app with it (`startup_project`, Rust reads the file; no path crosses to the webview).
- [x] Desktop e2e: offline guard (fails on any request that leaves the app), shipped fonts used, About, start-with-a-.flyer. `DESKTOP_EXE=<path>` tests an installed copy. Passed on the installed app on this PC (ARM64, x64 emulation): 536 requests, all local.

- [x] (2026-11-18) Flyers for the 4 new BRAILLE photos only (WhatsApp images): `FLYER_PHOTOS=WhatsApp FLYER_OUT=new-photos-2026-11-18 npm run test:e2e:braille` → 70 flyers in `output/new-photos-2026-11-18/` (4 photos × 5 layouts × 2 + 30 B&W twins), 0 covering a face, no overlaps. Lineup order updated from `event info.txt` (Punkis, 213 Quintas, Imperio, Funeral Hymn).

## 2026-11-19 — `_mirrors` photos (the user's trick, now in the engine)
- [x] Square/landscape photos get a `<name>_mirrors` companion (original + flipped copies above and below, like the user's hand-made 213 Quintas file). Tall frames use it at full width only when the faces don't fit a normal crop, so every member shows. Extra height goes below (a reflection) unless there is empty space over the heads. `model/mirror.ts` + unit tests; rebuilt automatically when its file is missing; saved like any asset.
- [x] BRAILLE: 442 flyers (24 photos), 25 use a `_mirrors` companion (213 Quintas, the WhatsApp group shots, one older photo); 0 cover a face, no overlaps. 213 Quintas poster now shows all four members (before: one cut off).
- [x] Flyers for the 213 Quintas photo alone: `output/photo-213quintas-2026-11-19/` (before) and `output/photo-213quintas-mirrors-2026-11-19/` (with mirrors).
- [x] **Colour twin of every B&W flyer** (user: "additional color versions … on default, without replacing the B&W versions"; their examples: 213 Quintas posters 01/02, BRAILLE 425/426). The first batch now pairs every flyer with the other look: colour/duotone → B&W twin, B&W → colour twin (`alsoBlackAndWhite` in `planRecipes`). BRAILLE: 480 flyers = 24 photos × 5 layouts × 2 × 2; 0 cover a face, no overlaps. e2e checks updated (count = base × 2, every flyer has its twin).


## 2026-11-21 — Small faces count; recolour request; performance plan
- [x] Flyers for the Punkis photo alone: `output/photo-punkis-2026-11-21/` (20 flyers, 5 faces, 0 covered).
- [x] **Logo over faces in full-body shots** (BRAILLE 421/422: the logo sat on all four members' faces). The faces (~45 px on the flyer) were below the "tiny face" limit meant for crowds and wall posters, so neither the layout search nor the check saw them. Now a small face still counts when it is at least a quarter of the photo's biggest face (`MAIN_FACE_SHARE` in `faceLayout.ts`); a much lower floor (`MIN_FACE`) drops detector noise. 422 now zooms in on the members (no mirror needed) with the logo below their faces.
- [x] User request: BRAILLE new-photos 57 (house, yellow) in the colours of 65 (lineup, dark teal + white + cyan): `57b` (same colours, the house layout has no accent) and `57c` (support acts + venue in the cyan accent, as in 65). Proposed as a default in todo.md (§2b, dark palette twin).
- [x] Plan: CPU threads for face detection, GPU only for heavy models (todo.md §Performance).
- [x] Decision (user, 2026-11-21): the Punkis results are good as they are (`output/photo-punkis-2026-11-21/`, kept: posters 01–04). The lineup strip cutting off the front row of a deep group photo needs no fix: no sideways extension, no taller strip, no skipping the layout.
- [x] **Dark-palette twin as an extra version** (user decisions 2026-11-21: extra, not a replacement; only house and editorial flyers with a light background). Background = the photo's main colour very dark, white text, the photo's most vivid colour as the accent; the house layout now puts the accent on the support acts and venue (unchanged for light flyers, whose accent is the text colour). `darkTwin()` / `alsoDarkTwin` in `generator.ts`, `style.darkTwin`, PNG names end in `-dark`. BRAILLE: 588 flyers = 25 photos × 5 layouts × 2 × 2 + 88 dark twins; 0 cover a face, no overlaps. Unit test + every e2e count updated.

## 2026-11-21 — Next-up items 1–7 (user: "Do 1 through 7, don't stop")
- [x] **Gallery for big batches** (`model/gallery.ts` + facet bar): filter by photo, layout, look (colour/B&W/duotone/neon/dark), band name; "One card per flyer" collapses each flyer with its twins (Colour / B&W / Dark buttons on the card); group by photo or layout. Unit tests + generator e2e (24 cards for 57 flyers, filters, groups, reset).
- [x] **Best first** ranking: photo fit × faces clear × members in view × text legibility × look; varied order (small penalty per repeat of a photo/layout). Unit tests + e2e.
- [x] **B&W / duotone auto-levels**: 2nd/98th percentile measured at import, stretched + gamma towards mid-grey, `Levels` Konva filter, lower contrast boost on top. BRAILLE drum and singer shots no longer near-black.
- [x] **Poster text colour per text box**: mixed backgrounds → white + soft shadow; clearly wrong colours flip. Unit test (dark-left/bright-right photo).
- [x] **App icon** (original, drawn by `assets-src/app-icon.png` script → `npx tauri icon`), favicon.
- [x] **Import timing** in the BRAILLE e2e log (decode, resize, analyse, faces per photo; see Performance in todo.md).
- [x] Follow-ups: P1 message when a desktop open has embedded photos (Save already writes `<name>.assets/`); P3 remembered source folder (Rust sidecar `.source-folder`, never sent to the webview) used by Relink… first, plus **Add new photos from the folder** in Show details; P3 logo guess ("looks like a logo — use it?") when no `logo.*` file; P4 sampled batches swap a face-covering flyer (`avoidCoveredFaces`); P4 random-face property test across every layout; `_mirrors` reflections fade darker away from the original.
- [x] Installer rebuilt with all of the above and the new icon: `release/Flyer-Engine_0.1.0_x64-setup.exe` (7.7 MB, sha256 3bbc1ef9…a9c2). Desktop e2e on the rebuilt exe: 60 flyers (incl. dark twins), shipped fonts, About, face detection, offline (787 requests, all local), start with a .flyer (588 flyers). Not yet installed and tested on clean W10/W11 VMs.

## 2026-11-21 — Next-up list, in a row (user decisions recorded in todo.md)
- [x] **White logo over a light photo → very subtle black outline** (`logo-outline-plan.md`; user chose "subtler": trigger 0.6, black at 40%, white logos only). `ImageElement.outline`, `logoOutlineFor` + `behindSlices` (shared with the per-box text colour), Konva `Outline` filter (alpha dilation + 1 px soft edge, under the logo), cached with padding. Unit tests (light/dark/half, black logo, plain layouts, 1–3 px clamp) + render e2e (white logo on white: grey edges only with the outline; a thick one is not clipped). BRAILLE: 8 of 184 white logos outlined (walls and light stage backgrounds), 0 faces covered.
- [x] **Batch size control** (`batch-plan.md` part A): "Versions" switches in the show dialog (colour + B&W twin, dark version, also without the band name), all on by default, saved as `show.batch`; live "≈ N flyers" count from the same `firstBatch()` the app uses. Unit test (each switch's effect) + from-folder e2e (defaults, live count, without-band-name halves it).
- [x] **Faster batches** (`batch-plan.md` part B). Measured: building 588 layouts 0.3 s, thumbnails 21.5 s; the cost was every card re-rendering (and re-checking faces) on each new thumbnail. Now: each card subscribes only to its own thumbnail and memoises its face check; thumbnails render in a background queue (gallery usable at once, stale renders dropped); `_mirrors` companions made 4 at a time and only when usable (`mirrorUseful`). BRAILLE: first 24 cards 2.5 s, whole batch 9.7 s (was 23.7 s); 0 faces covered. Timings printed by the BRAILLE e2e.
- [x] **Photo pool controls** (`photo-pool-plan.md` part A): card menu ▣ → "Don't use this photo" (no new flyers from it in any mode, its flyers dimmed with "photo not used", × 0.5 in Best first, "(not used)" in the photo filter) / "Use this photo again", and "Remove photo and its flyers" (confirm; untouched flyers rejected, starred/edited kept). Show details: used / not used toggle per photo. Unit test + generator e2e.
- [x] **Low-resolution warning** (`photo-pool-plan.md` part B): `photoResolution(doc)` (photo px shown ÷ frame px); cards show "⚠ low-res" below 0.75 with a tooltip, Show details marks small photos (short side < 900 px), PNG export notes soft photos. BRAILLE: Punkis (720 px) 12 flyers, a 443×590 photo 21 flyers. Unit test + BRAILLE e2e.
- [x] **ARM64 installer + bundle identifier** (`installer-plan.md` §10, §12): `npm run release` builds x64 and ARM64 NSIS installers + `release/README.txt` (which one, SHA-256); identifier `com.flyerengine.desktop` (user decision). Installed the ARM64 one silently over the old copy on this PC: one Apps entry (keyed by the product name), `.flyer` association kept, native ARM64, no VC++ runtime; desktop e2e on the installed copy passes.
- [x] **Image clean-up M1 core** (`image-cleanup-plan.md` "M1 as built"; automatic with Revert, user decision): screen-made edge strips cropped; Instagram grid hover darkening undone (counts recorded for M2); flat-background logos keyed to trimmed transparent PNGs (BRAILLE logo); near-duplicates (dHash + shape + grid correlation) set to "not used" once with a badge. Pure maths in `model/imaging/clean.ts` (unit tests incl. sky/wall never cut), browser side `lib/clean.ts`, badges in Show details, screenshots imported when cleanable. Checked on 146 real screenshots (14 hover tiles, all correct) and BRAILLE (no photo touched, logo transparent). Generator e2e: screenshot fixture, duplicate fixture, logo.
- [x] **Grit effects M1** (`grit-effects-plan.md`): `style.finish` grain / halftone / dither, pure maths in `model/effects/grit.ts` (unit tests: zero-mean grain, halftone coverage ≈ tone, 2-level dithering keeps tone, same pattern at thumbnail and full size), Konva `Grit` filter sized in artboard px, ◐ Variations "Finish" row, gallery Finish filter and card labels. Generator e2e: a Dither variation's photo is 100% two-level. Review set: `output/finishes-2026-11-21/` (colour and B&W poster × 4 finishes).
- [x] **Subject detection** (`subject-detection-plan.md`): spike of 3 offline models on BRAILLE → u2netp (4.6 MB, Apache-2.0, licence in About). In the app it takes ~2 s per photo (WASM, 1 thread), so it is an opt-in Show-details option, run while generating. Poster prefers face-safe layouts that keep text/logo off the band (BRAILLE new photos: 8 of 16 posters improved, 0 faces covered). Clutter score didn't calibrate (not applied); wall-poster faces not solved by saliency. Unit tests + from-folder e2e (masks for every photo when asked) + `FIND_SUBJECT=1` BRAILLE run in `output/subject-2026-11-21/`.

## 2026-11-22
- [x] **Date-style presets**: Show details offers template default/dots/plain/long/numeric, weekday and year toggles, separator, month length, English ordinals and natural/uppercase case, with a live preview. Optional saved settings reach all five templates; older projects keep template defaults.
- [x] **Optional 9:16 output** (off by default): Versions checkbox adds 1080×1920 copies with matching seeds/looks. Text safe area preserves the centre crop and avoids lower/right overlays. Gallery format filter and labelled twin buttons; per-card format variations; `-9x16` export names; mirror preparation considers tall frames. House layout respects the taller preset's safe area.
- [x] **Editor basics**: completed the existing selection/snapping work with visible guides, multi-node movement, shift-click in canvas/layer panel, marquee selection from empty space, group resize/rotation/nudge/delete, Ctrl+wheel zoom at the pointer, space/middle-button pan and Fit reset. Double-click text opens an overlay: blur or Ctrl+Enter saves, Escape cancels. Group movement and transforms commit atomically to undo history; locked layers are excluded from geometry edits.
- [x] **Image-cleanup M2 manual tools**: Clean panel on photos and band logo, before/after slider, box/brush region masks, post/story guide marks, conservative screenshot UI matches and dark-tag suggestions, worker-based exemplar patch fill, aligned/tone-matched duplicate repair, and gradient background keying. Suggestions require review before repair. Every applied preview creates a PNG with a retained source chain and Revert. Patch search runs at up to 900 px and copies only repaired regions back to full-size pixels. Duplicate search rejects correlation below 0.8 and uncovered donor areas. Gradient keying estimates a smooth background from corner patches, so the preview must be checked. Broad real-screenshot calibration remains a follow-up.
- [x] **Flyer language override**: Show details can now keep the system language or force Spanish or English. The choice is saved with the project and controls only date order and printed copy; minimal/full density remains a separate style axis. Model and browser end-to-end tests cover the override.
- [x] **Venue presets in Show details**: a saved-venue picker fills the canonical venue name, address, city and state for Nodriza Estudio or Paper Tiger. It shares the parser's `VENUES` data, keeps custom venues editable, and has model and browser end-to-end coverage.
- [x] **Subject detection on by default, faster** (user: "on by default, do the 3 options together"): Web Worker pool (`lib/subjectWorker.ts`), WebGPU first with a CPU-worker fallback (same mask: difference 0), started as photos are added in Show details. ~160–175 ms per photo on WebGPU (was ~2 s), in Edge and in the desktop app. BRAILLE batch 14.6 s with masks. ONNX Runtime files now bundled by Vite (no duplicate `public/ort/` copy). e2e: from-folder (on by default, every photo masked, CPU parity), BRAILLE, desktop (WebGPU in WebView2, offline guard).
- [x] Grit review: user didn't like dither or halftone (colour and B&W) → not batch defaults (`grit-effects-plan.md`).
- [x] **Halftone and dither removed** (user: didn't like them, colour or B&W; "remove"): menu, filter, code and tests; old saved values draw clean.
- [x] **Grain version of every poster** in the first batch (user chose option C): each look (colour, B&W twins), "Grain version of posters" switch in Show details → Versions (on by default). Unit test + every e2e count; grain keeps the photo's brightness (e2e: mean difference < 4 of 255).
- [x] **Unsaved changes on close**: the desktop window asks before closing with unsaved changes (Tauri `onCloseRequested`; `core:window:allow-destroy`/`allow-close`), the browser build uses `beforeunload`. Desktop e2e: No keeps the window, Yes closes the app.
- [x] **Bug fix: confirmations on the desktop** — the dialog plugin makes `window.confirm` return a Promise (always "yes"), so "Remove photo and its flyers" and "Discard unsaved changes?" never asked. New `ask()` awaits the answer.
- [x] **Poster polish**: in a side-column layout the logo uses the full width when that still clears every face (BRAILLE: logos narrower than 60% of the flyer 48 → 36; the rest are the deliberately smaller headline options); the house layout leaves more air between a 3+ line lineup and the date. Unit test for the house gap; 0 faces covered, no overlaps.
- [x] **Mark faces by hand** (editor → Inspector → "Mark faces…"): drag a box over a missed face; ✕ on a green box removes a wrong one (e.g. a face on a wall poster, which also stops the `_mirrors` switch for it). The photo's face list is replaced and marked `facesManual`, its `_mirrors` companion follows, untouched flyers are laid out again. Pure `boxToFace` / `faceBoxes` (crop and mirror aware, unit tests); generator e2e drags a real mouse box.
- [x] **Show-info extras** (room/stage, free-with-RSVP, release note, extras): Show details now includes room/stage (with common suggestions like Side Room, Small Room, Main Stage), a "Free with RSVP" price checkbox (formats as "FREE W/ RSVP" or "ENTRADA LIBRE C/ RSVP", with optional door price), a release note field (e.g. "presentando su nuevo álbum", placed under the headline / event name), and an extras field (e.g. "+ VIP meet & greet", "costume contest", integrated into tickets / metadata footer). `parseEventInfo` automatically detects rooms, free with RSVP, release notes, and extras from imported text. All templates format the venue with the room (`venueName`), and minimal info density strips optional extras while preserving the room and venue. Unit tests, generator e2e, from-folder e2e, and features e2e pass.
- [x] **Grit finishes: folds and paper+folds** (user verdict 2026-11-22: "I only liked folds and maybe paper+folds"): `folds` and `paper_folds` integrated into pure `Finish` procedural generation, Konva `Grit` canvas filter, and gallery variations; `xerox` and `riso` rejected.
- [x] **Store history unit tests**: comprehensive tests in `src/store/docStore.test.ts` for rapid edit merging with `mergeKey` vs distinct steps, layer reordering (`moveElement` up/down/top/bottom) with undo/redo.
- [x] **Inspector controls**:
  - Image layers: duotone dark and light hex color pickers with toggle, finish picker dropdown (`clean`, `grain`, `folds`, `paper_folds`), and crop/pan within frame (zoom, pan X, pan Y, and reset crop).
  - Text layers: horizontal stretch slider (50%–200%), soft drop shadow toggle, and "Re-fit font size" button.
  - Artboard: clickable color swatches from photo palette analysis to set artboard background.
  - Headliner font size auto-refit: `applyShowToDoc` automatically updates `fontSize` and `stretch` on name change so longer or shorter band names fit cleanly.
- [x] **Smarter choices (2b)**:
  - Calibrated clutter signal: `photoWeight` incorporates `clutterOf(photo.analysis)`, penalizing busy background clutter outside the subject mask (up to 30%, and up to 45% for the lineup strip's wide aspect ratio).
  - Empty-space text placement: `posterTemplate` measures local variance using the 12×16 brightness grid (`regionCalmness`) in candidate text regions to place headline text in calm empty space.
  - Wall-poster face filtering: `memberFaces` filters out faces outside the subject mask or flat background before `facesFit` and `mirrorUseful`, preventing unnecessary `_mirrors` generation.
- [x] **Cleanup review & calibration**:
  - Tuned `detectTags` and `detectScreenshotUi` thresholds for reliable social post/story UI matching without false positives on clothing or stage lighting.
  - Added labelled screenshot fixture test cases in `src/model/__tests__/repair.test.ts`.
- [x] **Neon in sampled batches** (user, 2026-11-22): "Generate more" and "More like this" pick Neon about 1 in 10 (`NEON_WEIGHT`); the first batch never does, and saved flyers don't change (each recipe stores its style). Unit test.
- [x] **Gallery interactions**: drag a card onto another card → a new flyer with the target's layout, seed and style and the dragged photo, next to the target (`photoOnLayout`); ◐ menu "Lock for Generate more" (Look / Fonts / Colours) → lock chips in the gallery with ✕; "Generate more" and "More like this" apply them (`applyLocks`). Unit tests + generator e2e (real drag, lock round trip).
- [x] **Labels, badges, text on an arc** (editor extras): `TextElement.label` = box / pill / starburst behind the text (fitted to the real lines, rotates with it; `model/label.ts`), `TextElement.arc` bends text along a curve (Konva `TextPath`). Inspector "Background" (shape, colour, padding) and "Arc"; toolbar "+ Badge". Unit tests (geometry) + generator e2e (badge pixels, arc render).
- [x] **Brand kits**: ◐ menu → "Save as brand kit" stores the flyer's fonts, colours, layout and the show's footer line on this PC (`lib/brandKits.ts`, localStorage); Show details → "Brand kit" picks one (a copy is saved in the project, `show.brandKit`), optional "Only its layout"; the first batch and sampled batches use its fonts/colours (`kitLocks`), no dark twins; an empty ticket line takes its footer. Unit test + generator e2e.
- [x] **Tour dates**: Show details "More dates (tour)" (`show.tourDates`); `tourLines()` lists every stop in date order (localized month). Unit test.
- [x] Gallery menus (◐, ▣) open downward over the cards below instead of being clipped inside the card (they had grown taller than a card).
- [x] **Font collections (.ttc/.otc)**: the font scan lists every face, not only the first; `font_bytes` cuts the requested face out into a standalone font (`extract_face` in `fonts.rs`: its table directory + tables, new offsets), since the browser FontFace API only loads face 0 of a collection. Rust tests (every Cambria face round-trips; Cambria Math listed) + desktop e2e (Cambria Math loads in WebView2).
- [x] **More layouts** (templates.md): tour admat (I, every stop on its own line; in the first batch when the show has tour dates), photo grid (D, 2×2), photo collage (E, staggered tilted prints), promo badge (G, starburst with free/price/age in the corner that covers no face), logo centerpiece (B). Grid/collage/promo/centerpiece are in sampled batches only (`Template.inFirstBatch: false`, filtered before seeds are drawn so existing shows don't change). **For fans of**: Show details field, printed as "FOR FANS OF A · B" by night and the new layouts. Face property test now covers every layout; unit tests per layout; review samples via `template-samples` e2e (20 BRAILLE flyers, 0 faces covered, 0 overlaps).
- [x] **QR codes**: editor toolbar "+ QR" → a small field pre-filled with the link found in the show's ticket line (`linkIn`) → a QR code (UTF-8, error correction M, 4-module quiet zone) as an SVG image at the bottom right of the safe area, saved with the project like any logo (`model/qr.ts`, encoder `qrcode-generator`, MIT). Unit test decodes it with `jsqr` (dev only); generator e2e decodes it from the rendered flyer.
- [x] **Print PDF**: editor "Export PDF" → one page, the flyer as a 300 dpi JPEG (quality 0.95), `TrimBox` / `BleedBox` set, and on print sizes (bleed > 0) crop marks at the trim corners in a 3/8″ slug outside the bleed (`model/pdf.ts`, pure writer, no dependency). RGB (CMYK left to the print shop; see todo.md). Unit tests (boxes, xref offsets, no marks without bleed) + generator e2e (A5 → 148×210 mm trim, marks, JPEG); checked in PyMuPDF.
- [x] **Masking tape** (Phase 3 texture, procedural): `ImageElement.tape` = strips with torn ends over two photo corners, drawn in the photo's frame so they rotate with it (`model/tape.ts`, `tapeAttrs`). `tapeFor` picks the top pair, else a diagonal, else any free corner, and never puts tape over a face (none when every corner has one). Inspector "Tape" switch on images; the collage layout tapes its prints. Unit tests.
- [x] **Background removal + cut-out layout**: the u2netp worker now also returns its full 320 × 320 mask; each photo gets a small grey PNG mask asset (`asset.cutoutId` / `cutoutOf`, saved with the project, kept by `usedAssetIds`; older projects make it on the next "Generate more"). `ImageElement.cutout` turns the mask into the photo's alpha (`Cutout` filter last in the chain; `model/effects/cutout.ts`: bilinear through the crop, smoothstep edge). New `cutout` layout (sampled batches only): the name huge at the top, the band cut out in front of its lower part (at most a third hidden), details below. Only when the cut looks clean (`cleanCutout`: no head cut flat along the top edge, a confident mask); otherwise the plain photo below the name. Face rule now follows stacking order (text under a photo can't cover its faces). Unit tests + template-samples e2e (BRAILLE: 2 of 4 sample photos cut out, 2 fall back) + desktop e2e (WebGPU masks).
- [x] **Sharper cut-outs**: the soft 320 × 320 mask is refined against the full-resolution photo with a guided filter (He et al.; radius ≈ 2.5 mask pixels at the frame's size, eps 0.004) before the smoothstep, so hair strands, cables and arm edges follow the photo. Unit test (the edge moves to the photo's edge). **Compared on BRAILLE** (`template-samples` with the new `FRESH_MASKS=1`; images in `reference/test-shows/braille/output/cutout-models-2026-11-22/`): `silueta` (44 MB, MIT, same I/O as u2netp) kept a black shirt u2netp drops, but also kept an amp and the guitarist behind; hair about equal after the refine. Not adopted: +40 MB installer for a mixed result. MODNet ruled out (non-commercial licence).
- [x] **Logo walls**: each support act can have a logo (Show details → Support acts → "+ Logo", cleaned like the band logo; `Act.logoId`, kept by `usedAssetIds`). New `logowall` layout (sampled batches; applies with 2+ act logos): photo, main band, the support label, then every act in a centred grid — its logo (tinted, bind `support:N`) or its name in the same cell — then date/venue/tickets. Unit tests + generator e2e (upload two act logos, wall draws both) + BRAILLE sample (band logo standing in).
- [x] **Image clean-up M3 (AI pack)**: Clean… → "Find text (AI)" (PP-OCRv4 detector, marks for review) and "Preview AI fill" (MI-GAN inpainting, masked pixels only, up to 45%), in a lazy worker; models bundled offline (+33 MB), listed in About. Tried in Python first on a BRAILLE photo (removed the "DISOLVE" graffiti cleanly; the detector also flags shirt prints, hence review-only). Unit test (text boxes) + features e2e (finds drawn text, fill erases all 10,244 text pixels; panel flow Find text → AI fill → Apply).
- [x] **Desktop e2e: folder flows**: the folder pickers (`pick_folder` in `files.rs`) use `FLYER_E2E_PICK_DIR` when the app's environment sets it (tests only; nothing crosses IPC), so the desktop e2e now runs Start from a folder (photos, logo, event info), Add new photos from the folder (a photo copied in later) and Relink from the remembered folder, on a temp copy of `fixtures/show-folder`. Also checks the clean-up AI pack inside WebView2.
- [x] **Installers rebuilt** (`npm run release`, 2026-11-22): x64 46.4 MB, ARM64 46.2 MB (were 17 MB). The growth is the clean-up AI pack models (MI-GAN 28 MB + text detector 4.7 MB), which compress poorly.
- [x] **Faster face detection**: step 0 ruled out the subject masks (faces 4.7–5.2 s with masks off too); the detector is ~60 ms a photo and the slow "photo" was the BRAILLE logo waiting behind main-thread work. UltraFace now runs in a pool of 1–3 workers (`faces.ts` → `faceWorker.ts` → `faceDetect.ts`, main-thread fallback), and imports run a few photos at once (`mapLimit`, order kept; unit test). BRAILLE 25-photo upload: 4.9 / 4.7 s → 3.0 s wall clock. The e2e log now prints the upload's wall clock and labels the summed face time as including queue time.
- [x] **Second face model evaluated** (not adopted): YuNet vs UltraFace on the 26 BRAILLE photos — 0 extra faces at score 0.6; at 0.4, 2 tiny real faces and 1 false one. Script + contact sheets in `reference/test-shows/braille/output/face-models-2026-11-22/` for a future show.
- [x] **CMYK PDF/X-1a** (desktop): Export PDF ▾ → "CMYK PDF" and "Print profile…". Rust `print.rs`: LittleCMS sRGB → CMYK through the shop's profile (else Windows' `RSWOP.icm`), PDF/X-1a:2003 with the profile as OutputIntent, boxes, K-only crop marks; reports total ink. 4 Rust tests + desktop e2e (`FLYER_E2E_SAVE_DIR`); checked in PyMuPDF. Not checked in Acrobat Preflight.
- [x] **Plastic-wrap samples** (review only, not in the app): `wrap()` in `model/effects/experimental.ts`, rendered by `WRAP=1 … grit-samples` into `output/wrap-samples-2026-11-22/` (4 flyers × light/medium/strong). **Rejected by the user** ("didn't like any wrap"); `wrap()` and the `WRAP=1` option removed.
- [x] Deleted the stale `%LOCALAPPDATA%\com.flyerengine.app` folder (user OK 2026-11-22; it held only a 74.7 MB WebView2 cache from before the identifier change).
- [x] **Cut-out body check** (`bodiesUnderFaces` in `model/templates/extra.ts`): checks that every main face (area ≥ 25% of biggest, mostly in mask `≥ 0.5`) has a body under it in the subject mask (area from 1.1 face heights below face top, 2 face heights tall, 1.6 face widths wide, mean mask `≥ 0.4`), so photos where u2netp dropped a dark shirt on a dark background (such as the BRAILLE singer photo `734387686…`, body 0.28) fall back to the plain photo instead of showing floating arms. Clean group shots (body 0.55–1.0) stay cut out. Unit tests (2 tests in `generator.test.ts`) + verified on BRAILLE (`template-samples` e2e).
- [x] **Logos on textured backgrounds reviewed** (user decision 2026-11-22): user confirmed bands deliver clean digital image files (PNG/JPEG on black or white). The existing flat and gradient keyers fully handle these; AI-based textured logo extraction is not needed and closed.

## 2026-11-24
- [x] **Missed band members on busy walls**: `memberFaces` dropped faces outside the subject mask as wall posters; on BRAILLE's 213 Quintas photo (graffiti wall) the mask held only 2 of 4 members, so no `_mirrors` companion was made and tall crops cut a member off (user report). Faces outside the mask now stay when they line up with a member (½–2× the area, centres within 1.5 face heights). Unit test with that photo's numbers; all 28 flyers of it now show every member (8 via the mirrored companion).
- [x] **Photos that can't show every member in a layout are skipped there** (user decision): `cropCutsFaces` / `cutsFaces` (pure); batches (first batch, Generate more, More like this) drop such flyers; variations, auto-variations and dragged photos are kept. Mostly tall photos with people at different heights in the house band and the lineup strip. BRAILLE main set: 979 flyers, 42 skipped, 0 cutting a member, 0 covering a face. Unit test + BRAILLE check "no flyer cuts off a band member".
- [x] BRAILLE test follows the source folder: logo found by "logo" in the file name (`BRAILLE logo.jpg`), Dependientes added to the lineup; old 4-digit output files are cleaned; `FLYER_OUT` alone redirects a run.
- [x] E2E harness survives Edge updates: newest Edge version folder, self-started headless Edge with puppeteer's default flags + a debugging port (an updating Edge relaunches itself and puppeteer.launch fails or crashes on cleanup), language forced per page. `EDGE_PATH` / `EDGE_LAUNCH=puppeteer` overrides.
- [x] `docs/make-new-flyers.md`: PowerShell commands to make new flyers.

## 2026-11-27
- [x] **Cities smaller on joined lineups** (user: in the latest BRAILLE batch the band's city was as big as the name): joined lineups were one text box, which can't mix sizes. New `actsFlow()` in `templates/common.ts` lays a lineup out as pieces on a flowing line — name (with the separator in front) + its city in the note font at about half size, same baseline, breaks only between acts, optional inline label. Used by poster (5+ acts), house, night, editorial (short lineups) and the newer layouts' details block / tour admat. Unit tests (city its own smaller text, no overlaps, in poster/house/night/grid); house "air above the date" test measures the pieces. BRAILLE main set regenerated: 906 flyers, 0 overlaps, 0 cut members.
- [x] **`output/All/0.png` remade** with the current show info (5 acts incl. Dependientes), same design (big centred white logo, stacked lineup with small cities, photo tone matched to the original: wall 210 vs 211), plain and with grain: `output/All/0-2026-11-27.png`, `0-2026-11-27-grain.png`. One-off render; the original is untouched.

## 2026-12-03
- [x] **Film grain on posters by default (Option B)** (user decision): posters now default to `finish: 'grain'` in both colour and B&W (in first batches and sampled batches) without generating duplicate no-grain copies; other layouts (`house`, `editorial`, `lineup`, `night`, etc.) stay clean. No-grain remains an option via Show details → Versions (`Film grain on posters`, checked by default; unchecking generates clean posters), Gallery `◐ Variations → Finish → Clean`, and Editor Inspector → Image → Finish. Unit tests (`generator.test.ts`) + E2E (`generator`, `from-folder`, `features`) pass.

## 2026-12-12
- [x] **Set-times image for fans** (`set-times-plan.md`; user's answers: start times only, main band as its logo and bigger, cities, no date/venue/doors since it follows the flyer in a carousel, 3:4 + optional 9:16, all three backdrops). Start time per act in Show details → Lineup, or **paste the running order** (glued table cells OK): stage changes, closing, soundcheck… are left out, unknown acts added. Gallery **🕗 Set times** (3 photos × photo/plain/split) and ◐ → **Set times in this look** (the flyer's photo, fonts, colours, format; next to it). Model `setTimes.ts`, template `settimes`, `setTimesRecipes()`. Unit tests (the user's pasted itinerary → 6 acts in order, 6 crew rows dropped, layout in the safe area, no overlaps, no faces covered, 3:4 and 9:16); e2e `npm run test:e2e:settimes` (BRAILLE: paste, 9 + 3 images, review set in `output/set-times-2026-12-12/`). First review fix: plain backdrops use a shade of their own colour for title and times (red on bright green clashed).
- [x] **Running-order image for the bands ("ITINERARIO")** (`band-schedule-plan.md`; user's answers: 3:4, with header + footer info, Copy as text, paste or hand-typed start/end times, always Spanish, styled like `02`-black and `08`-colour instead of a corporate table). `ShowInfo.runningOrder` stores all parsed rows (acts + stage changes, closing, etc.); Show details → Lineup adds optional `Set ends` (`headlinerEnd`, `Act.end`) and `Notas para bandas` (`show.bandNotes` for load-in/backline/soundcheck); gaps between hand-typed end/start times automatically become `Cambio de escenario N` rows. Special template `runsheet` (never in flyer batches): two styles (`black` solid black + white condensed, `color` bold photo-palette colour + dark ink), centered `ITINERARIO` + event + date/span, centered 2-column list (band sets big condensed caps + duration, crew rows smaller and muted), and footer with venue, address, doors (`PUERTAS …`), and band notes. Gallery **🕗 Set times ▾** menu offers "Para fans (Instagram)" (`plain` + `split` backdrops) and "Itinerario para las bandas" (`Black` + `Colour` cards), with **Copy as text** (`📋`) for WhatsApp. Card `▣` Photo menu includes 1-click **Try another photo** (`actions.swapPhoto`). Export slug: `-itinerario`. Unit tests (`setTimes.test.ts`, 14 tests) + E2E (`test:e2e:settimes`, visually verified in `output/itinerario-v2-2026-12-12/` without touching earlier samples).
- [x] **Rust imaging port — Phase 1 (`flyer-imaging` → WebAssembly)** (`rust-port-plan.md`): ported `grain`, `paper`, `folds`, `cutout_alpha` (with He et al. guided-filter edge refinement), and `patch_fill` in `crates/flyer-imaging` (zero external dependencies) with C-ABI exports (`wasm_alloc`, `wasm_free`, `wasm_alloc_f64`, `wasm_free_f64`, `wasm_grain`, `wasm_paper`, `wasm_folds`, `wasm_cutout_alpha`, `wasm_patch_fill`) compiled to `public/wasm/flyer_imaging.wasm` (45.3 KB) via `npm run build:wasm` (`scripts/build/build-wasm.mjs`). Added `src/lib/imagingWasm.ts` (async init at startup in `src/main.tsx` and on-demand in `src/lib/repairWorker.ts`, synchronous pixel calls for Konva `Grit` / `Cutout` filters in `src/canvas/attrs.ts`, transparent fallback to pure TS in `src/model/`). Verified bit-for-bit pixel parity with TS (`src/lib/imagingWasm.test.ts`, 6 tests + `crates/flyer-imaging` `cargo test`), all 284 Vitest tests, 13 Tauri Rust tests, production build, and `test:e2e` + `test:e2e:features`.
- [x] **Rust photo import port — Phase 2 (`src-tauri/src/imaging.rs`)** (`rust-port-plan.md`): added native multi-core photo decode (with EXIF orientation), ≤2560 px downscale, full `PhotoAnalysis` (48×48 avg/palette/thirds, 160×160 background/content box, 12×16 brightness grid, Laplacian sharpness/exposure/levels, 9×8 dHash), and 3×-tall faded `_mirrors` generation using `image` + `rayon`. Exposes index-only IPC (`import_folder_photos`, `take_imported_bytes`, `make_mirror_native` — raw paths never cross IPC), wired into `src/lib/backend.ts`, `src/lib/assets.ts` (`importFolderImages`, `makeMirrorAsset`, `rebuildMirrorPixels`), and `src/components/ShowDialog.tsx` with automatic browser fallback. Verified with 16/16 `src-tauri` Rust tests, 284/284 Vitest tests, production build, and `test:e2e:from-folder`.
- [x] **Rust RGB PDF consolidation — Phase 4 (`src-tauri/src/print.rs`)** (`rust-port-plan.md`): factored shared `page_layout` (MediaBox, BleedBox, TrimBox, crop marks) for both `rgb_pdf` (`/DeviceRGB`, `/DCTDecode`) and `cmyk_pdf` (PDF/X-1a), added `export_rgb_pdf` command, wired `actions.exportPdf` to Rust on desktop (`backend.exportRgbPdf`) while keeping `src/model/pdf.ts` for browser mode. Verified with `rgb_pdf_structure` Rust unit test (17/17 `src-tauri` tests), `tsc`, 284/284 Vitest tests, and production build.
- [x] **Rust A/B benchmarking & Phase 3 native ONNX (`src-tauri/src/ai.rs`)** (`rust-ab-plan.md`, `rust-ab-stage-b-onnx.md`): added runtime A/B switches (`src/lib/rustAb.ts`) and desktop benchmark runner (`scripts/bench/bench-rust-ab.mjs`). Stage A A/B showed `cutoutAlpha` (1.6–1.9×) and `patchFill` (1.6–1.8×) win in WASM while `grain` (0.59×), `paper+folds` (0.73×), and Phase 2 folder import (0.65×) / `_mirrors` (0.26×) are faster in WebView2 GPU — defaulted `wasmGrit`, `nativeImport`, and `nativeMirror` to `false`. Built Phase 3 native ONNX inference in `src-tauri/src/ai.rs` (`ort 2.0.0-rc.15`, DirectML GPU + multi-threaded CPU fallback, loading models lazily from Tauri's embedded asset resolver) for all 4 models (`u2netp`, `ultraface`, `ppocr-det`, `migan-pipeline-v2`), wired into `subject.ts`, `faceDetect.ts`, `faces.ts`, and `ai.ts` behind `rustAb.nativeAi = true`. In-app A/B: `u2netp` **2.63× faster** (4,857 → 1,846 ms, `meanDiff = 0`), `ppocr-det` **4.66× faster** (936 → 201 ms), `migan` **3.10× faster** (2,474 → 798 ms), `ultraface` **1.10× faster** (12/12 faces). Verified with 21/21 `src-tauri` Rust tests, 292/292 Vitest tests, release `flyer-engine.exe` build, and 19/19 `test:e2e:desktop` (58 flyers in 1.9 s, `ep: "ort-directml"`, offline guard clean).
- [x] **Desktop import shrinks like the browser** (rust-port step 1): `src-tauri` uses `crates/flyer-imaging/src/browser_resize.rs` (Edge's `drawImage` bilinear / mipmap method, reverse-engineered and tested against Edge 159) for the photo analysis instead of `FilterType::Triangle`. Sharpness, grid, levels, content box now match the browser's.
- [x] **Clean-up steps timed** (rust-port step 2): none worth porting (slowest ~180–220 ms, once per logo). `imaging.perf.test.ts`.
- [x] **Reliable-bit duplicate fingerprints and both colour versions for tied photos** (`plans/performance/hash-and-palette-ties-plan.md`; user: on by default with a Versions checkbox, also Generate more / More like this, one card with a colour 2 switch, top two colours only).
- [x] **Parked for someday:** Rust generator/layouts, Konva rendering, small pure functions (`plans/performance/rust-someday-plan.md`).

## 2026-12-13
- [x] **Rust A/B, Stages A and B** (Gemini; `plans/performance/rust-ab-plan.md`): Rust analysis colour bug fixed (1-ULP saturation edge; palettes 36/38 match); runtime switches `src/lib/rustAb.ts`; native ONNX for all 4 models (`src-tauri/src/ai.rs`, DirectML + CPU fallback): masks 2.6×, text finder 4.7×, AI fill 3.1× faster.
- [x] **DirectML.dll in the installers** (user OK): `scripts/build/release.mjs` compiles first, then bundles `target/<triple>/release/DirectML.dll` beside the exe. Verified with `npm run release -- arm64` (57.04 MiB, `File /a "/oname=DirectML.dll"` in `installer.nsi`).
- [x] **Faster `patchFill` (Track 5, pixel-identical)** (`src/model/imaging/repair.ts`, `crates/flyer-imaging/src/lib.rs`, `public/wasm/flyer_imaging.wasm` 47.6 KB): per-count min-heaps, summed-area table, early-exit SSD, and +1-bounded search hint. Quiet-machine timings (`1600×1200`): `160×72` tag **5,050 ms → 1,253 ms TS (4.0×) → 431 ms WASM (11.7×)**; `320×180` area **14,773 ms → 2,811 ms TS (5.3×) → 951 ms WASM (15.5×)**. Verified bit-identical across 7 cases in `patchFill.test.ts`, `imagingWasm.test.ts`, and crate `cargo test --release`.
- [x] **User decisions:** keep the Rust folder import behind its switch (off by default, slower); commit before building the Stage C thumbnail renderer.
- [x] **Docs brought up to date:** dev guide (new commands, native AI build note), architecture (new modules, crate, docs layout), installer plan (DirectML), README links, A/B plan status.
- [x] **Stage C — Parallel Rust gallery thumbnail renderer (`src-tauri/src/thumbs.rs`)** (`plans/performance/rust-ab-stage-c-renderer.md`): renders batches of 24 gallery thumbnails (320 px JPEG q=85) across all CPU cores with `tiny-skia`, `cosmic-text`, `rayon`, and `flyer-imaging` (`grain`, `paper`, `folds`, `cutout_alpha`), with once-per-asset pixel caching (`thumb_cache_asset` / `thumb_clear_cache`), shipped + `FontState` system font loading, and automatic Konva fallback for `arc` text and tape. Controlled by `rustAb.nativeThumbs = true`. In-app A/B on 60 real BRAILLE flyers across all templates (`scripts/bench/bench-rust-ab.mjs`): **3,033 ms (Konva) → 474 ms (Rust, 60/60 native) — 6.40× faster**. Verified with 22/22 `src-tauri` tests, 299/299 Vitest tests, release `flyer-engine.exe` build, and 19/19 `test:e2e:desktop`.
- [x] **Desktop ports — Phase 1 (WebKit check) & Phase 2 (Linux Rust portability)** (`plans/platform/desktop-ports-plan.md`): cross-platform recursive `font_dirs()` and OS-aware tests in `src-tauri/src/fonts.rs`, `#[cfg(windows)]` `windows_swop()` + LittleCMS built-in sRGB test in `src-tauri/src/print.rs`, and Linux/macOS Chrome/Chromium lookup in `tests/e2e/lib.mjs` (`271fe09`). Playwright WebKit 27.2 check caught `OffscreenCanvas` missing on WebKit builds without it; added `src/lib/canvas2d.ts` (`HTMLCanvasElement` fallback) across `assets.ts`, `clean.ts`, `actions.ts`, `faceDetect.ts`, `ai.ts`, `faces.ts`, and `subject.ts` (`12d2d96`). Verified in WebKit 27.2: `flyer_imaging.wasm` loads, 46 flyers generated & visually crisp in 3.6 s, 0 text overlaps, 1080×1440 PNG export, 0 page/console errors.
- [x] **Desktop ports — Phase 3 (Linux AppImage build in WSL2)** (`plans/platform/desktop-ports-plan.md`): installed Tauri/WebKitGTK 4.1 dev packages + Node 22 (`arm64`) in WSL2 Ubuntu 24.04 (`aarch64-unknown-linux-gnu`); all **22/22** `src-tauri` Rust unit tests pass natively on Linux (fonts, print PDF/X, thumbnails, native ONNX `u2netp` + `ultraface`). Built `Flyer Engine_0.1.0_aarch64.AppImage` (125.34 MiB, copied to `release/`) via `npx tauri build --bundles appimage` and smoke-tested startup under WSLg cleanly.
- [x] **Bundled redistributable CMYK ICC profile** (`plans/platform/cmyk-profile-plan.md`): embedded CC0 1.0 `CGATS001Compat-v2-micro.icc` (`src-tauri/profiles/`, 8.4 KB, US Web Coated SWOP / CGATS TR 001 compatible ICC v2) as fallback in `src-tauri/src/print.rs` (`custom -> windows_swop -> bundled`), added `bundled_profile_is_valid_cmyk` test, and added CC0 licence notice in `public/licenses/compact-icc-LICENSE.txt` and `AboutDialog.tsx`.
- [x] **7 additional bundled OFL font families** (`plans/flyers/bundled-fonts-plan.md`): bundled `Anton`, `Oswald`, `Barlow Condensed`, `Space Grotesk`, `Playfair Display`, `JetBrains Mono`, and `Inter` (16 total faces in `public/fonts/fonts.json` with `*-OFL.txt` licences) and wired them into `src/model/fontPairs.ts` so every font pairing and `note` face resolves cleanly on Linux, macOS, and Android.
- [x] **macOS Phase 4 code prep & GitHub Actions CI/Release workflows** (`plans/platform/ci-release-plan.md`): added macOS `RunEvent::Opened` `.flyer` open-file queue + `flyer://open-file` listener (`files.rs`, `lib.rs`, `App.tsx`), native macOS menu bar (`Menu::default`), `⌘` shortcut labels (`src/lib/platform.ts`, `Toolbar.tsx`, `LayerPanel.tsx`), `.github/workflows/ci.yml` (frontend + `flyer-imaging` + Windows/Linux/macOS `src-tauri` tests), and `.github/workflows/release.yml` (Windows `x64`, Linux `x86_64`/`aarch64` AppImages, macOS universal `.dmg`, draft GitHub Release on `v*` tags).
- [x] **Stage D — Clean-up WASM kernels & full-res parallel batch PNG export** (`plans/performance/rust-ab-stage-d-plan.md`):
  - Ported `keyFlatBackground`, `keyGradient`, and `undarken` to `crates/flyer-imaging` (`public/wasm/flyer_imaging.wasm`, 60.0 KB), verified bit-for-bit identical in `imagingWasm.test.ts` (9/9). Quiet-machine A/B (`1600×1200` / `2000×1500`): `keyFlatBackground` **9.03–9.92× faster** (1,399–2,020 ms → 155–204 ms) and `keyGradient` **11.40–12.76× faster** (336–513 ms → 29–40 ms) → enabled by default (`rustAb.wasmClean = true`); `undarken` was 0.88–1.04× (tie) → kept on TypeScript.
  - Extended `src-tauri/src/thumbs.rs` with full-resolution parallel batch PNG export (`export_cache_asset`, `export_batch_pngs`, `export_clear_cache`, plus all 16 bundled OFL fonts), wired into `actions.exportStarred` behind `rustAb.nativeExport = true` with automatic Konva fallback for SVGs/`arc`/`tape`. In-app A/B on 24 × `1080×1440` flyers: **1,553 ms (Konva render only) → 392 ms (Rust full upload+decode+render+PNG+disk, 0/24 fallback) — 3.96× faster**, visually verified side-by-side.
- [x] **3×3 mirror review and guard code (not switched on yet)** (`plans/mirror/mirror-guards-plan.md`):
  - Found 4 ways `mirrorCrop3x3` shows a copy of a face, plus a crop that leaves the 3×3 grid.
  - Built `safeMirrorCrop3x3`, `mirrorShowsCopies`, `floorBlurBoxes` and `cropCutsBand`. Face copies in the floor reflection are blurred (user's choice); any other copy refuses, and the batch then skips that photo for that layout (user: yes).
  - 20 unit tests (`mirrorGuards.test.ts`, including a 4,000-case random test).
  - Preview tooling: `mirrorGuards.preview.test.ts` plus `scripts/preview/mirror-preview.py`.
  - BRAILLE: 17 of 36 mirrored frames show a copy today. With the guards: 4 blurred, 12 refused, 1 needs no mirror; 196 unchanged.
  - Not in `photoBox` yet: waiting for the user's look at the sheets, the zoom question, and the renderer blur.
- [x] **Mirror guards wired into the engine** (user: "yes" to skipping unsafe photos and to light VHS, plus VHS+ and soft blur as variations; zoom: today's look when safe, else zoom in less). The rules are in `design-rules.md` §4.
  - `photoBox` uses `cropCutsBand`, then `safeMirrorCrop3x3`, then `fittingZoom`. The trigger fix catches cut members in photos almost as tall as the frame (dependientes 2).
  - `ImageElement.mirrorFaces` and `Style.mirrorFaces`; "Mirrored faces" row in the ◐ menu.
  - `effects/mirrorFaces.ts` and the Rust `mirror_faces` give identical pixels (checksums in `imaging.perf.test.ts` and `cargo test`).
  - Tests: 333 unit tests (6 new for the wiring), `cargo test` (crate 4/4, src-tauri 23/23), `npm run build`, `npm run test:e2e`, and `npm run test:e2e:braille` all pass.
  - BRAILLE: 828 flyers, 84 mirrored, 16 with VHS floor faces, 32 combinations skipped, no member cut, no text overlaps.
- [x] **BRAILLE review fixes (user, 2026-12-13)**; the rules are in `design-rules.md` §3–4.
  - Faces counted as members down to 15% of the biggest (029–034 now mirror the third member in; 041–044 dropped).
  - No sideways mirror without detected faces (171–174, 291–294, 433–436, 631–634: plain crop from just above the band).
  - A poster zoom never cuts the band's outline (395/396 keep the guitarist; 691 zooms less); the zoomed-out mirror still comes first (738/762 unchanged).
  - Per-line white text over mid-grey (515).
  - 607 can't be fixed automatically (face not detected).
  - Before/after pairs: `reference/test-shows/braille/output/review-2026-12-13-after/` (the originals are in `…-before/`).
  - BRAILLE: 824 flyers, no member cut, no overlaps, 6 still cover a face (IMPERIO crowd, punkis 4 (4)). 337 unit tests, build and `test:e2e` pass.
- [x] **BRAILLE review fixes, round 2 (user, 2026-12-13)**; the rules are in `design-rules.md` §4.11–17.
  - `memberFaces` trusts similar-size faces when the mask missed the band (639/642 fixed, 652 dropped).
  - No narrow strip for no-face photos with a wide, tall outline (429, 629 dropped).
  - No narrow strip when most of the band has no face (603 dropped).
  - Close-ups need room for the mouth (689 dropped; 706/707 unchanged).
  - New "zoomed in" poster versions (`Style.zoomIn`, 28 in BRAILLE; 736 → #695, 760 → #723).
  - Pairs: `reference/test-shows/braille/output/review-2026-12-13b-after/`.
  - BRAILLE: 795 flyers, no member cut, no overlaps, 10 still cover a face.
  - Tests: 343 unit, `test:e2e`, `test:e2e:braille`, build. The BRAILLE count check now counts zoomed-in posters.
- [x] **Zoomed-in posters that cover a face are dropped** (user: 461/463). The 4 IMPERIO zoomed-in posters are gone: 24 zoomed-in posters, 791 flyers, 6 still covering a face (was 10). Unit tests, `test:e2e` and `test:e2e:braille` pass.
- [x] **Big column or 2 joined lines on photo posters (user, 2026-12-14)**: whichever doesn't hide a member's face. The column is the default; the joined lines are big, up to 2 lines (`poster.ts` option `flow`).
  - User review: 483–488 work better joined; 511/512/708/709 work both ways.
  - Plan: `plans/flyers/joined-lineup-plan.md`. Test in `faceLayout.test.ts`.
- [x] **"Layouts in batches" in Show details** (user, 2026-12-14: no editorial for a punk/metal show).
  - `show.batch.skipLayouts`, honoured by `planRecipes` in every batch mode; locked layouts are still allowed.
  - Unit test in `mirrorGuards.test.ts`.
  - BRAILLE run without editorial: 325 flyers (posters 84, house 121, night 74, lineup 46), 1 covering a face. `test:e2e` passes (one flaky "file not found" page error on the first try, clean on the re-run).
- [x] **Faces dialog + ask before dropping** (user, 2026-12-14: "ask the user to select band member faces before dropping photos or flyers"; `plans/faces/band-faces-plan.md`).
  - The whole photo with member / other faces.
  - The first batch holds back face-related drops and asks with a bar; saving a photo's faces rebuilds its held-back flyers.
  - Manual faces are trusted (no guessing rules); mirrors hide crowd copies.
  - BRAILLE: 48 flyers of 13 photos held back. The e2e covers bar → dialog → save (4 flyers came back).
  - 353 unit tests, both e2e, build pass.
- [x] **"Check faces" tag + held-back flyers saved in the project** (`plans/faces/band-faces-plan.md` §3.3; user said yes to the tag).
  - `facesUnsure` flags 13 of 36 BRAILLE photos (crowd, faceless band, mixed sizes).
  - The gallery chip "Check faces (N)"; the dialog says why.
  - `ProjectFile.heldBack` keeps held-back flyers across save / open.
  - 368 unit tests and both e2e pass.
- [x] **Face learning, step 4: the same people across a show's photos** (user: small int8 SFace + YuNet alignment).
  - Models are added with their licences.
  - Fingerprints are computed in the face workers in the background after a batch (one YuNet run per photo).
  - The Faces dialog pre-marks faces that look like someone marked in another photo, labelled "= …photo". After 5 kept guesses, `memberFaces` applies matches by itself.
  - BRAILLE: all 12 WhatsApp faces matched across the 3 photos; background job about 25 s.
  - 366 unit tests, build, both e2e pass.
- [x] **Face learning, step 3: detector sensitivity.**
  - Near misses (scores 0.5–0.75) are kept at import; labels carry scores.
  - The threshold is learned from the user's drawn and removed faces (0.6–0.85, after 5 corrections) and used for new imports.
  - BRAILLE faces unchanged on all 38 photos. The near misses include two missing punkis 3 members and the dark guitarist.
  - 361 unit tests and the BRAILLE e2e pass.
- [x] **Face learning, step 2: the learned member guess** (`model/memberModel.ts`).
  - Logistic regression on the user's labels, checked photo by photo against the built-in rules.
  - Used by `memberFaces` only once it's better, with ≥ 5 photos and ≥ 30 faces; status in About.
  - 360 unit tests, build, both e2e pass. Waiting for real labels from the user's Faces-dialog saves.
- [x] **Face learning, step 1: every Faces-dialog save is recorded as labelled examples** (`plans/faces/face-learning-plan.md`; user said yes to all 4 questions).
  - Stored in the project (`detectedFaces`, `faceLabels`) and on this PC (local storage, box numbers only).
  - About shows what was learned, with Reset.
  - 356 unit tests and both e2e pass.
- [x] **Planned: the engine learns from the user's face picks** (`plans/faces/face-learning-plan.md`).
- [x] **Review fixes (user, 2026-12-14)**:
  - hidden copies are clipped to their tile, so the real face is never scrambled (017–020, 227/228, 231/232);
  - full-bleed posters of photos with undetected members are dropped (233–236, punkis 3; IMPERIO's posters too).
  - BRAILLE: 326 flyers, 1 covering a face; 351 unit tests and both e2e pass.
  - Known limit: an undetected face at the photo's edge is still mirrored unhidden (punkis 2, 225).
- [x] **Without B&W twins, every flyer is colour** (user, 2026-12-14: "where are the colour versions of 196 to 199… you are still rendering B&W").
  - Before: the style picker sometimes picks B&W as a flyer's base look (59 of 325 in BRAILLE). Its colour twin was then never made, and second-colour versions re-picked B&W.
  - Now: with twins off, `planRecipes` turns those picks to colour, and `secondColourOf` keeps the base flyer's look.
  - BRAILLE: 332 colour, 0 B&W. The finishes review set shows the colour poster only while twins are off.
- [x] **BRAILLE review runs without B&W twins for now** (user: "to make things quicker"). `BW=1 npm run test:e2e:braille` brings them back.
  - BRAILLE: 463 flyers, 1 covering a face, no member cut, no overlaps. 347 unit tests and `test:e2e` pass.
- [x] **Hide every mirrored face, built (2026-12-14, finished from another session).**
  - Every face copy outside the centre tile is hidden with the flyer's style (light VHS default), not only the floor ones.
  - Side mirrors are capped at 35% per side (`MAX_SIDE_MIRROR`).
  - `copyBoxes(…, 'all')` and `safeMirrorCrop3x3(…, { hideCopies: 'all' })` are used by `photoBox`.
  - Brings back 24 skipped flyers, including punkis 4 (2)'s 5-member lineup (652): 819 flyers, 64 skipped.
  - Verified: type check, 346 unit tests, crate 4/4 and src-tauri 23/23 Rust tests, build, `test:e2e`, `test:e2e:braille` (no member cut, no overlaps, 6 still covering a face).
- [x] **Planned: hide every mirrored face** (`plans/mirror/hide-all-copies-plan.md`, 4 questions).
- [x] **Rule: always talk to the user in English** (CLAUDE.md, memory).
- [x] **Planned: pick the band's real faces** (`plans/faces/band-faces-plan.md`). User answers:
  - a Faces dialog in the Photos panel plus the editor;
  - the mirror guards crowd faces too;
  - text ignores crowd faces;
  - a "check faces" tag.
- [x] **Docs:** `generator.md` now describes the virtual 3×3 mirror (the `_mirrors` section is marked as older projects only); new command in `dev-guide.md`; script in `architecture.md`.


## 2026-12-15 — Soft faces (face-detection-plan.md §2.5)
- [x] Posters no longer dropped just because most of the band has no face found. Instead, each faceless part of the band outline gets a head box about one face in size (`softFaces` / `posterSoftFaces`, `mirror.ts`), and the poster's text avoids it after the real faces (`poster.ts`, `coveredBoxArea` in `faceLayout.ts`).
- [x] Only for photos whose posters would otherwise be dropped (2+ member faces, `facelessShare` ≥ 0.5). A first try on every photo moved text on 9 one-person posters (a guitar or drums in the outline).
- [x] Preview first (`output/soft-faces-before-after-1.png`): 6 held-back BRAILLE posters kept (punkis 3 233–236, IMPERIO 191/192), nothing else changed. On by default after the user's OK; `NO_SOFT=1` turns it off in the BRAILLE run.
- [x] Member-count contact sheets (`scripts/preview/member-count-sheet.py`); the user's Faces-dialog picks on 18 BRAILLE photos are the answer key (`member-counts.json`).

## 2026-12-15 — Rust A/B round 2: R0 and R1 (`plans/performance/rust-ab-round-2-plan.md`)
- [x] R0: `scripts/bench/bench-session.mjs` times a full BRAILLE session in the release exe (import, first batch, fingerprints, Generate more, export, RAM). Faces were the longest wait (fingerprints 15–18 s after the batch).
- [x] R1: face fingerprints with SFace on native `ort` (`ai_sface`), YuNet + alignment still in the face worker: **4.75× faster (29.1 s → 6.1 s for 85 faces), 85/85 fingerprints byte-identical** (`scripts/bench/bench-face-ids.mjs`). Default on (`rustAb.nativeFaceIds`).
- [x] Native YuNet tried first: 3.4× but only 7/85 identical (ORT's native CPU kernels differ from WebAssembly in the last digits, whatever the threads or optimization level; `scripts/bench/diag-face-ids.mjs`). User rule: A/B winners must give the same outputs.
- [x] Memory plan written (`plans/performance/memory-plan.md`, about 3 GB after a BRAILLE batch).
- [x] U0 (`plans/performance/rust-ui-port-plan.md`): native full-size export vs Konva on 60 BRAILLE flyers: **0/60 pixel-identical** (text placed differently, one wrap differs, photo resampling/grain). Per the user's rule, `nativeThumbs` and `nativeExport` are off until one shared renderer (U1) makes them identical (`scripts/bench/u0-render-identity.mjs`).
- [x] Desktop e2e: the "embedded .flyer" check now picks a BRAILLE output that really embeds its photos (`output/braille.flyer` is the user's own desktop save now).
- [x] Restructured (2026-12-15).
  - `scripts/` is split into `bench/`, `build/`, `setup/` and `preview/`.
  - `docs/plans/` is split by topic (`faces/`, `mirror/`, `flyers/`, `performance/`, `platform/`; `on-hold-plan.md` stays at the top).
  - The BRAILLE review moved to `docs/reviews/`.
  - Every path reference was rewritten: code comments, docs, `package.json`, `CLAUDE.md`.
  - `.gitignore`: tool caches (Vite, ESLint, pytest/mypy/ruff), Tauri's WixTools, `bench/tmp/`, more OS files. `bench/results/` stays tracked as A/B evidence.

## 2026-12-15 — TODO items 1–3 (user: "do 1 then 2 then 3")
- [x] 1: every check passed; the RGB PDF is byte-identical to `pdf.ts`; committed as `2b7552e` + `c7e370e`.
- [x] 2: `scripts/bench/check.mjs`.
  - It re-runs the A/B benchmarks and decides each switch by the rule: identical output, interleaved runs, every Rust run under the web/TS path's best, ≥ 5%.
  - Result: **every default is the winner** (`bench/results/2026-12-15-arm64-check.json`).
- [x] 2: U1 option B prototype (`rust-ui-port-plan.md` §4d), not wired.
  - The editor's own Konva code in render workers (`draw.ts`, `renderWorker.ts`, `renderPool.ts`, `workerShim.ts`).
  - **60/60 PNG and thumbnail JPEG byte-identical** to the page, once both use software canvases and the same bitmap copy of each image.
  - Thumbnails 2.7–3.3 s vs 5.2 s today (warm); round 1 is 7.6 s (cold).
- [x] 3: memory measured (`scripts/bench/memory-report.mjs`). Free fixes built: idle workers close after 20 s; canvases freed right after use.
  - Idle memory 1.5–1.8 GB → **0.67 GB**, speed unchanged. The peak during import/batch stays about 2.4–2.5 GB (`memory-plan.md` §5b).

## 2026-12-18 — Face search on tiles and at mirrored edges, measured (not wired)
- [x] `model/edgeFaces.ts` (tested), `searchEdges` (`faceDetect.ts`), report `tests/e2e/edge-faces-report.e2e.mjs`, sheets `scripts/preview/edge-faces-sheet.py`. Tiles find 9 of 19 missed faces; the mirrored search finds punkis 2's cut-off member (`plans/faces/edge-faces-plan.md` §5).
- [x] Extra face search on at import (user OK'd the before/after flyers) (`addTileFaces`; BRAILLE 332 → 340 flyers, held back 42 → 34).
- [x] `memberFaces`: a smaller member outside the band outline counts from 40 % size when the outline holds half the faces or fewer (dependientes' drummer was cut out of the posters).
- [x] Band outlines run in Rust by default (user exception to the identical-output rule); the model is released after 20 s idle (`ai_release_subject`). Not yet measured in a rebuilt exe.
- [x] **New BRAILLE running order** (user): Punkis 8:00 PM, Funeral Hymn 8:50, Dependientes 9:40, BRAILLE 10:30, 213 Quintas 11:15, Imperio 12:05; doors 8:00 PM. Set lengths and changeovers unchanged. The user's three picked designs re-rendered in `output/schedules-2026-12-18/` (`horarios-foto-bn`, `horarios-negro`, `itinerario-negro`) with `tests/e2e/schedule-remake.e2e.mjs`; with the old order it reproduces the originals (two identical, the photo one within 2 levels).
- [x] Photos end where their edge cuts a face, instead of mirroring half a face (`cutSides`, `edge-faces-plan.md` §7); on, the user OK'd the pictures.
- [x] **Thumbnails, PNG exports and PDF pictures drawn in background workers** (`rust-ui-port-plan.md` §4e): whole BRAILLE batch 9.5 → 5.7 s, 24 exports 1.7 → 0.8 s, memory peak about 2.5 GB. Workers match the page's software render exactly (40/40).
- [x] Speed of the Rust outlines confirmed on full power: first 24 flyers 13.5 → 3.4 s, whole batch 19.5 → 9.5 s.
- [x] **Relink… no longer counts the app's own cut-out masks as missing photos**: they are made again from their photo in the background (`restoreCutouts`). Before, the banner stayed after every photo was found, and a square photo in the folder could be taken for a mask (match by shape).
- [x] **Idle memory down to about 0.6 GB** (2026-12-19; was 1.2 GB after 30 s): face fingerprints and the face search free their decoded photos and canvases right after use (`memory-plan.md`).
- [x] **Build, release and setup scripts ported to Rust** (2026-12-19, `crates/flyer-tools`): wasm build, installers, shortcut, study repos. Same output, 1.1–2.8× as fast, originals deleted (`ab-results.md`). New: `npm run shortcut`, `npm run clone-repos`.
- [x] **Picture sheets ported to Rust** (2026-12-19, `crates/flyer-sheets`, `npm run sheet`): same pixels as the Python ones, 1.3–4.9× as fast (`ab-results.md`). `copy-ort.mjs`, `mirror-preview.py`, `mirror-face-styles.py`, `mirrorGuards.preview.test.ts`, `diag-face-ids.mjs`, `diag-worker-render.mjs` and `u1-worker-render.mjs` deleted (user OK).
- [x] **Full installer build with the Rust tool** (2026-12-19): x64 69.2 MB, ARM64 68.1 MB, 16 min 46 s. Version, processor types, README checksums and the installers' file lists (app + `DirectML.dll`) are right, and the desktop test passes on the new ARM64 app. The installers themselves were not run, and the x64 app was not tested.
- [x] **The script port is finished** (2026-12-19): 7 scripts in Rust, 6 deleted, and the 7 benchmark scripts stay in JavaScript (user; `plans/performance/scripts-port-plan.md`).
- [x] **Memory check in `scripts/bench/check.mjs`** (2026-12-19): fails when memory after the first BRAILLE batch is over 20% above 2175 MB; alone with `ONLY=memory` (about 1.5 minutes), another build with `DESKTOP_EXE`. Passes on the new ARM64 app: 2370, 2384 and 2485 MB (+9 to +14%). The earlier app gave 2430 and 2434 MB the same day, so the app didn't grow. Both are above the runs behind the 2175 MB (1994–2211 MB); the cause isn't known. The photos were renamed in between, which changes their order and so the batch.
- [x] **BRAILLE source photos renamed by what they show** (2026-12-19, user; list in `reference/test-shows/braille/photo-names.md`). Tests and docs follow. The set-times and 9:16 tests now name their photos and stop when one is missing: after the rename, the first passed with 3 of its 7 photos and the second picked another photo.
- [x] **`check.mjs`: 5 rounds for every track, after a warm-up round that doesn't count** (2026-12-19, user). The first 5-round check, without warm-up, failed on `nativeText`: Rust won every round, but its first run (18.5 s) was slower than the web path's best (17.8 s). With the warm-up it passes: text 10.6–12.6 s against 19.4–22.9 s, face ids 4.34×, memory 2027 MB; every default is the winner (`bench/results/2026-12-19-arm64-check.json`).
- [x] **Set-times images no longer show anyone twice** (2026-12-19, user's pick): a photo whose band doesn't fit the strip at the top is shown once, narrower, with the background colour at its sides; ◐ → Photo sides → Blurred puts the blurred photo there instead. 3 of 37 BRAILLE photos change (`plans/mirror/set-times-doubles-plan.md`).
- [x] **Bigger lineup on posters without the band name** (2026-12-19, user's OK): its limit came from a headline that isn't drawn. 32 of 43 BRAILLE posters change, 29 bigger (up to +59%), 3 go from stacked to joined.
- [x] **Member counts for the 18 unchecked BRAILLE photos** (2026-12-22): counted by eye at full size, in `reference/test-shows/braille/member-counts.json` (`checkedByClaude`). 47 members; the detector finds 42. Only old 12 changed (1 → 2), sent to the user to confirm. Results in `plans/faces/face-detection-plan.md`.
- [x] **Pose model for members' heads, built in behind a switch** (2026-12-22, user: "build in the 8-bit RTMO-s"): tested RTMO-s / MoveNet outside the app (84 of 86 members), shipped `rtmo-s-int8.onnx` (10.5 MB), heads found in web workers (native path behind `rustAb.nativeHeads`, A/B pending) and saved as `analysis.heads`; layouts use them only with the switch on. Before/after on BRAILLE: switch off changes nothing; on, 50 flyers change and 10 are added, from 8 photos. `plans/faces/face-detection-plan.md` §2.4a–c.
- [x] **Member heads on by default** (2026-12-22, user's OK after the before/after sheets); lineup strips of photos where only heads were found are skipped again (user: "drop the faceless lineup strips"). BRAILLE: 341 flyers.
- [x] **Instrument finder for crowd photos, built in behind a switch** (2026-12-23, user: "build in the 8-bit instrument detector"): D-FINE small Objects365 8-bit (`dfine-s-obj365-int8.onnx`, 11 MB, Apache-2.0) in the pose workers (native path behind `rustAb.nativeInstruments`, A/B pending), only on photos with ≥ 6 people (about 2 s a photo in a web worker). Heads now keep their wrists, so a player is the head with a hand on the guitar. Crowd rule (`model/instruments.ts`, off): people under half the players' size aren't members. BRAILLE: 2 photos searched; with the rule on, IMPERIO crowd goes from 11 to 4 members and 2 of 341 flyers change. `plans/faces/face-detection-plan.md` §2.4d–e.
- [x] **Crowd rule on by default** (2026-12-23, user's OK after the before/after sheets): on BRAILLE only the IMPERIO crowd photo changes (11 → 4 members, 2 posters).
- [x] **Fewer "check faces" questions** (2026-12-23, user's OK): the questions know about member heads, the crowd rule and found instruments; faceless lineup strips of photos the engine is sure about are dropped without asking. BRAILLE: held back 33 → 20 flyers, photos in the tag 11 → 6, 3 photos asked about; 2 IMPERIO crowd lineup strips come back. `plans/faces/face-detection-plan.md` §2.4f.
- [x] **Running-order image checked against its plan; two columns for long schedules** (2026-12-23, user's OK): everything else was built. Festivals of 16+ bands go to two columns (20 bands: times 14 → 22 px); 6-band nights unchanged. Fixed a gallery freeze when making it in a project with no photos (React error 185). e2e `runsheet-long`. `plans/flyers/band-schedule-plan.md` "Compared with the app".
- [x] **Native A/B for the head finder and the instrument finder** (2026-12-23, release exe, on the charger, 5 rounds after a warm-up; `bench/results/2026-12-23-arm64-check.json`): both **stay on the web path**, outputs differ. Heads: native about 4× faster (39 photos 4.0–4.2 s vs 15.1–21.9 s), identical on 4 of 39 photos; instruments: about 8× faster (5.2–5.9 s vs 42–52 s), identical on 24 of 39. Same input pixels and the same decoding, so the 8-bit model run itself differs between native ONNX Runtime and WASM (boxes about 0.002–0.003, scores 0.01–0.02). Every other default is still the winner; memory after the first batch 2448 MB (+12.6%, limit +20%).
- [x] **Rust UI stage U2: editor snapping in Rust/WASM** (2026-12-23, user): `crates/flyer-imaging/src/snap.rs` behind `rustAb.wasmSnap`. Identical on all 20 000 random and 30 760 BRAILLE drag frames, but slower in the release exe (1.19 vs 0.87 µs a frame, every round), so **TypeScript stays**. Hit-testing and handles are Konva's (U4); the end-of-resize math isn't worth a call. Bench `scripts/bench/u2-snap.mjs` (rule check moved to `scripts/bench/verdict.mjs`), `bench/results/2026-12-23-arm64-u2-snap.json`, `plans/performance/rust-ui-port-plan.md` U2.
- [x] **Rust UI stage U4: native gallery prototype measured** (2026-12-23, user): `crates/flyer-gallery-native` (egui, OpenGL) shows the app's 343 BRAILLE thumbnails in the same grid. On the charger, 5 interleaved rounds against the release exe: first paint 0.16 s vs 0.45 s, empty window 105 vs 195 MB, gallery 143 vs 662 MB (the app's figure also holds the open project), scrolling 60 Hz in both (the app steadier: 0 vs 1–3 late frames). Bench `scripts/bench/u4-native-gallery.mjs` (refuses to run on battery), `bench/results/2026-12-23-arm64-u4-native-gallery.json`, `plans/performance/rust-ui-port-plan.md` §4f. User: not now, keep the prototype.
- [x] **Rust UI stage U3, phase 1: the model starts in Rust** (2026-12-23, user): `crates/flyer-model` (native + WebAssembly) with JSON, numbers and Math exactly like JavaScript (ryu digits; the browser's own Math imported, since `libm` differs from V8 in the last bit), colour, palette, wrap, presets and `.flyer` open/save, behind `rustAb.wasmModel` (off). Identical on random JSON, 20,000 Math inputs, 5,000 colour pairs and all 30 BRAILLE projects; but open/save are 14–20× slower than V8's JSON in the release exe (open 0.20 s vs 0.01 s, save 0.22 s vs 0.015 s), so TypeScript stays. `npm run build:wasm` builds both modules. User: stop here, keep phase 1 off. Bench `scripts/bench/u3-model.mjs`, `bench/results/2026-12-23-arm64-u3-model.json`, `plans/performance/rust-ui-port-plan.md` §4g.
- [x] **Native UI N1: Skia built like Chromium draws what WebView2 draws** (2026-12-23/24, user: "start now"; `plans/platform/native-ui-plan.md` §6–§7). Skia m159 from source with Chromium's settings and SkShaper patches (`crates/flyer-render/skia-patches/`); a replayer (`flyer-skia-replay`) draws recorded canvas call traces. Results: 60/60 BRAILLE flyers pixel-identical at 320 and 1080 px with 0 failed per-call checks; photo decoding 74/74; **S1–S4** repeatability, recording and fresh-replay checks pass; **S5** 92/92 coverage flyers (every layout in 3:4 and 9:16, treatments, finishes, font pairs, odd text) after three font fixes (variable system fonts, Blink-style fallback, no simulated bold); **S6** print size 3375 × 5175 px 4/4; **S7** the generator's widths for the 343-flyer batch bit-equal (plus 12,742 + 21,217 + 842 render-time widths); **S8** 156 flyers 3× in one process, same pixels, memory flat; **S10** golden hashes for 156 flyers (`bench/results/n1-golden.json`, `n1-stability.mjs s10`). Commits `8e04a01`, `2824bcc`, `b647d3b`, `32031af`.
- [x] **Comunicado images (band statements)** (2026-12-24, user: "include a feature to render comunicados", "wire comunicados into the app"; `plans/flyers/comunicado-plan.md`). Model `src/model/comunicado.ts` (`parseComunicado` keeps the band's words, `fitComunicado` shrinks then splits into 2–3 slides); template `comunicado` (plain letter with logo / photo behind / split; 3:4 + 9:16; no date or venue); `comunicadoRecipes`, `comunicadoSlideCount`, `resyncComunicadoSlides` (carousels follow Show details edits). In the app: Show details → Comunicado box with a preview line, `comunicado.md` / `statement.md` from a source folder, gallery 📣 Comunicado, ◐ → Comunicado in this look, export names `-comunicado` / `-statement`. 24 unit tests, `npm run test:e2e:comunicado`, BRAILLE samples `comunicado-samples` (18 images, `output/comunicado-2026-12-24/`).
- [x] **Comunicados in the N1 coverage set** (2026-12-25, user: "add comunicados to the N1 coverage set"): 10 flyers at the end of `buildCoverSet` (plain / photo / split, 3:4 and 9:16, a 2-slide carousel). First recording 101/102: a group with a shadow **and** an opacity below 1 (a comunicado's slide number: opacity 0.7 + text shadow) was 181 bytes off by 1 level; Blink applies the global alpha to the image inside the DropShadow layer, Skia's filter-on-paint applies it after. The replayer now draws it that way (`canvas.rs` `draw_with_shadow`; the old way stays as `N1_SHADOW_MODE=filter-paint`). Then every recorded flyer identical on Skia (60 + 102 + 4), S10 156/156 on the old hashes, golden file saved with 166 (`bench/results/n1-golden.json`). `.gitattributes` keeps `*.diff`/`*.patch` LF so `npm run skia` can check its patches on a Windows checkout.
- [x] **How the native renderer gets the Skia build** (user, 2026-12-24): a scripted source build first; prebuilt libraries may come later, built by the same command, to save the hour on new machines.
- [x] **The source build is one command** (2026-12-24): `npm run skia` (`crates/flyer-tools/src/skia.rs`): tool checks, clone + sync, pinned-commit checks, patches, a ninja rebuild of every Skia library after a tree change, the cargo build. From nothing: 23 min on this PC. Its replayer matches the golden hashes (S10).
- [x] **flyer-render R1: the program and the call-stream check** (2026-12-25, user: "continue with flyer-render R1"; `plans/platform/flyer-render-plan.md` §6). `flyer-render` draws from a saved document (`--against <trace>` names the first differing call), `--check` runs every recorded flyer. All 166 have complete inputs: each trace replays pixel-identical from its decoded assets alone (`bench/results/2026-12-25-arm64-render-r1-check.json`). The drawing port itself (R2–R4) isn't written yet, so the renderer differs at call 0 everywhere. `npm run skia -- --test` runs the crate's unit tests.
- [x] **flyer-render R2: the Konva core** (2026-12-25, user: "continue with flyer-render R2"; `plans/platform/flyer-render-plan.md` §6). `konva.rs` + `scene.rs` port the stage, layer, background rect, plain photos (crop, position, rotation, opacity), `stage.toCanvas` and the clean-up call for call. A new recorded set of 11 photo-only flyers (`SET=core`) is call- and pixel-identical drawn from the documents. On the 166 recorded flyers every call before the first unported part (text 37, filters 104, mirrored crops 25) matches. The check leaves out Konva's hit canvases and the previous render's stray clears; `--check --quick` runs the 166 in 15 s (`bench/results/2026-12-25-arm64-render-r2-check.json`).
- [x] **flyer-render R3: text, labels, text on an arc** (2026-12-25, user: "continue with flyer-render R3"; `plans/platform/flyer-render-plan.md` §6). Konva `Text` (`text.rs`), labels (`label.rs`) and `TextPath` (`textpath.rs`) ported call for call, with shadows and buffer canvases. `Math.sin/cos/atan2` are now correctly rounded (`jsmath.rs`), as V8 takes them from LLVM libc; fdlibm was one unit off on a starburst point. Engine fixes: `arcTo`, `textBaseline` middle, font bounding box, float32 matrix tracking. Core set (31 flyers, 20 new) 31/31 call- and pixel-identical; 27 of the 166 recorded flyers complete and identical, the rest stop at R4 parts with no earlier difference (`bench/results/2026-12-25-arm64-render-r3-check.json`).
- [x] **flyer-render R4: photos** (2026-12-25, user: "continue"; `plans/platform/flyer-render-plan.md` §6). Soft fill, mirrored crops with hidden face copies, Konva's node cache and filter canvas, every filter and tape (`photo.rs`), reusing flyer-imaging's kernels; correctly rounded `Math.exp`/`Math.pow`; each `putImageData` now compared with the browser's bytes. Engine fix: high-quality shrinking uses linear mipmaps like Chromium. All 166 recorded flyers and 36 core flyers (5 new: soft fill, folds, paper + folds) call- and pixel-identical from their documents (`bench/results/2026-12-25-arm64-render-r4-check.json`).
- [x] **flyer-render R5: time against WebView2** (2026-12-25, user: "commit and push and continue"; `plans/platform/flyer-render-plan.md` §6). Three speed-ups with the same pixels: shadow layers bounded to the image (a poster 1325 → 254 ms), NEON JPEG decoding on Windows ARM64 in the Skia patch, no pixel hash outside checks. One flyer at a time Rust is still about 2× slower (78 against 40 ms); a batch of 60 on 8 threads is 2.7–3.5× faster (1080: 1.29 against 4.51 s; 320: 1.08 against 2.96 s; `bench/results/2026-12-25-arm64-render-r5-time.json`). New: `TIME=1` in `n1-replay.mjs`, `flyer-render --time` and `--batch`, `FLYER_RENDER_PROFILE=1`.
- [x] **flyer-render R6: the API and JPEG/PNG output** (2026-12-25, user: "continue"; `plans/platform/flyer-render-plan.md` §6). `crates/flyer-render/src/api.rs`: `Engine` (shared fonts, `Send + Sync`), assets decoded once, `render` with no call log, `jpeg`/`png` giving WebView2's exact bytes (JPEG 60/60 at 320 and 1080, PNG 60/60; PNG through `png` 0.18.1 like Chromium's Rust encoder). 60 thumbnails: Rust 8 threads 0.94 s against 1.79 s for the app's 3 workers (`bench/results/2026-12-25-arm64-render-r6-batch.json`). R5's batch figure compared with one-at-a-time drawing; corrected in the plan. New: `BATCH=1` and `ENCODED=1` in `n1-replay.mjs`, `--encode`/`--out` in `flyer-render`, `thumbOf` on `window.__flyer`.
