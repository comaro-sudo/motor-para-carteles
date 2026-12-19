# Plan — Band Show Flyer Engine

Source spec: `architecture-spec.md`. Corrections and decisions: `spec-review.md`. Design references: `flyer-research.md`.
Task tracking: `todo.md` (open), `done.md` (finished). All of these live in `docs/`.

## Stack (decided)
- **Shell:** Tauri v2 (Rust), WebView2, Windows 11.
- **Frontend:** React + TypeScript + Vite, `konva` + `react-konva`, `zustand` for state, Vitest for unit tests.
- **Fonts:** Rust font scanner (`ttf-parser`), fonts registered in the frontend with the `FontFace` API.
- **Effects (Phase 3):** our own WebGL2 shader pipeline.
- **Print/AI (Phase 4):** optional. Python worker or in-process ONNX, decided after evaluation.
- `reference/` = study material (cloned repos, flyer screenshots), git-ignored, never imported.

## Main workflow: the Flyer Generator ★
**This is how the engine is meant to be used.** The canvas editor is for finishing touches, not for building flyers from scratch.

1. **Enter the event once.** The Show details dialog: date, venue, lineup, times, tickets, and so on.
2. **Drop in many photos of the main band** (10, 30, a whole folder). They form a **photo pool**.
3. **Generate.** The engine builds a **batch of different flyers** (for example 24 at a time) by combining:
   - **template**: the layout archetypes from `flyer-research.md` §2 (photo poster, house template, minimal editorial, typographic lineup, themed night…)
   - **photo** from the pool, chosen to suit each template (portrait vs landscape, where the empty space is)
   - **style**: image treatment (colour / B&W / duotone), placement (full bleed / inset frame), palette (sampled from the photo), font pairing, text position and alignment
4. **Pick.** A gallery of thumbnails: star the good ones, reject the bad ones, "more like this" (same template or photo, new style), "generate more".
5. **Finish and export.** Open any variant in the canvas editor to tweak it, then export the starred ones (PNG now; other formats later).

Design rules:
- **Variants are recipes.** A variant is `{templateId, photoId, style, seed}` plus the FlyerDoc it produced. It can be regenerated deterministically, and if the show info changes, every variant is regenerated with the new text.
- **Templates are pure functions:** `(show, photo, style, fonts, measure) → elements`. Today's `buildShowElements` becomes template A. Templates must be unit-testable without a browser (text measurement is injected).
- **Legibility first.** The text colour and position come from analysing the area behind the text; a variant whose text would be unreadable is not shown.
- **Diversity.** A batch avoids repeating the same template + photo pair and spreads across templates.
- **Edits stay local.** Opening a variant in the editor detaches it ("edited" badge). Regenerating the batch doesn't overwrite edited variants.

## Core data model (schema v4)
```ts
FlyerDoc { schemaVersion: 3, artboard, show: ShowInfo, assets: Record<id, Asset>, elements: Element[] }
ShowInfo { eventName, presenter, date, doorsTime, showTime, ageLimit, venue, address, city, state,
           headliner, headlinerOrigin, supportLabel, support: {name, origin}[],
           tickets, pricePresale, priceDoor, mainPhotoId, photoIds[], logoIds[] }
Element  { id, type: 'text'|'image', role, bind?, x, y, w, rotation, opacity, ...typeProps }
// x/y/w are fractions (0–1) of the artboard, so variants can be reflowed later.
// bind links an element to a line generated from ShowInfo; the Show details dialog refreshes bound elements.
// Images reference an Asset by id; unused assets are pruned on save. v1/v2 files are migrated on open.

// v4 (generator):
Project  { schemaVersion: 4, show, assets, photoPool: assetId[], variants: Variant[] }
Variant  { id, templateId, photoId, style: Style, seed, starred, rejected, edited, doc: FlyerDoc }
```

## Phases

### Phase 1 — MVP canvas ✅
Tauri window. Konva stage with artboard presets. Windows system font loader. Text and image layers (drag and drop, transform, reorder, delete). Inspector. Undo/redo. Save/load `.flyer` JSON. PNG export at the artboard's real size.

### Phase 2 — Flyer Generator ★ (core done)
- ✅ Photo pool, templates as pure functions (poster, house, editorial), recipes + style axes (incl. info density), gallery (star/reject/more like this/generate more), editor round-trip, export starred, images stored as files. See `generator.md`.
- Next (see `todo.md`):
  1. smarter legibility and photo analysis (2b)
  2. more templates (C, J, I…)
  3. gallery follow-ups (format picker, multi-select)
  4. language override, venue presets

### Image clean-up (planned)
Clean photo pools (app UI overlays, tags, duplicates, weak photos) and make logos transparent. Non-destructive and previewed. ML is optional. Full plan: `image-cleanup-plan.md`.

### Phase 2+ — Editor features the templates need
House templates / brand kits, fit-to-width stretched text, text labels, text on a path, badges, band logos (Vault at `Documents\FlyerEngine\Vault\`), multi-artboard variants (Story / Square / Print).

### Phase 3 — Shader and grit pipeline
WebGL2 effects: halftone, xerox threshold + toner dust, duotone/riso mapping, grain, RGB split. Non-destructive per layer and for the composite. Texture overlays with multiply/screen blending. Dithering (Floyd-Steinberg, Atkinson, Bayer).

### Phase 4 — Print and AI
Background removal (evaluate in-process ONNX vs the rembg sidecar). This also enables "text behind the subject". 300 DPI CMYK export with bleed and crop marks, using an ICC profile and a PDF/X path validated with veraPDF. QR codes.

## Project layout
```
docs/          spec, review, plan, todo, done, research, architecture, generator, templates, file format, dev guide, image clean-up plan
reference/     study + test material (git-ignored contents): repos/, flyers/, test-shows/<band>/
scripts/       dev helpers (benchmarks); build, setup and sheets: crates/flyer-tools, crates/flyer-sheets
tests/e2e/     end-to-end tests (puppeteer-core + Edge) + small fixtures
src/           React frontend
  model/       document types, presets, show layout, parse/migrate/serialize (+ __tests__)
  store/       docStore (document + undo/redo), uiStore (dialogs)
  canvas/      Konva stage, element nodes, PNG exporter
  components/  toolbar, layer panel, inspector, show dialog, font picker, fields
  lib/         Tauri command wrappers, fonts, images, text measuring, app actions
src-tauri/     Rust shell: fonts.rs (font scan + bytes), files.rs (dialogs + project/PNG I/O)
```

## Running
- `npm install` (first time)
- `npm run tauri dev` → desktop app with hot reload
- `npm run dev` → browser only, at http://localhost:1420 (no system fonts; save/export become downloads)
- `npm test` → unit tests (Vitest)
- `npm run tauri build` → release installer
- `cd src-tauri; cargo test` → Rust tests
- `npm run clone-repos` → restore `reference/repos/`

## Conventions
- Docs in English. Every finished task moves from `todo.md` to `done.md` with the date.
- Before any phase is called done: `npm run build`, `npm test` and `cargo check` must pass.
