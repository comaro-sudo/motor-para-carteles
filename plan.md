# Plan — Band Show Flyer Engine

Source spec: `band_show_flyer_engine_architecture_spec.md`. Corrections and decisions: `spec-review.md`.
Task tracking: `todo.md` (open), `done.md` (finished).

## Stack (decided)
- **Shell:** Tauri v2 (Rust), WebView2, Windows 11.
- **Frontend:** React + TypeScript + Vite, `konva` + `react-konva`, `zustand` for state.
- **Fonts:** Rust font scanner (`ttf-parser`), fonts registered in the frontend with the `FontFace` API.
- **Effects (Phase 3):** our own WebGL2 shader pipeline.
- **Print/AI (Phase 4):** optional. Python worker or in-process ONNX, decided after evaluation.
- `vendor/` = cloned reference repos, git-ignored, never imported.

## Core data model (from Phase 1)
```ts
FlyerDoc { schemaVersion, artboard: { presetId, width, height, bleedPx, background }, elements: Element[] }
Element  { id, type: 'text'|'image', role, x, y, w, h, rotation, opacity, ...typeProps }
// x/y/w/h are fractions (0–1) of the artboard, so variants can be reflowed later.
```

## Phases

### Phase 1 — MVP canvas
Tauri window. Konva stage with artboard presets. Windows system font loader. Text and image layers (drag and drop, transform, reorder, delete). Inspector. Undo/redo. Save/load `.flyer` JSON. PNG export at the artboard's real size.

### Phase 2 — Lineup automation
`show.json` schema (headliner, support, openers, metadata). Vault at `Documents\FlyerEngine\Vault\` (bands, venues, textures). Typing a band name pulls in its logo. Auto-hierarchy layout (headliner at 80–90% of safe width, support at 55–65% of its visual weight, openers in balanced rows with a separator glyph). Multi-artboard variants re-run the layout.

### Phase 3 — Shader and grit pipeline
WebGL2 effects: halftone, xerox threshold + toner dust, duotone/riso mapping, grain, RGB split. Non-destructive per layer and for the composite. Texture overlays with multiply/screen blending. Dithering (Floyd-Steinberg, Atkinson, Bayer).

### Phase 4 — Print and AI
Background removal (evaluate in-process ONNX vs the rembg sidecar). 300 DPI CMYK export with bleed and crop marks, using an ICC profile and a PDF/X path validated with veraPDF. QR codes.

## Running
- `npm install` (first time)
- `npm run tauri dev` → desktop app with hot reload
- `npm run dev` → browser only, at http://localhost:1420 (no system fonts; save/export become downloads)
- `npm run tauri build` → release installer
- `cd src-tauri; cargo test` → Rust tests

## Code map
- `src/model/`: document types, presets, parse/serialize
- `src/store/docStore.ts`: document state + undo/redo
- `src/canvas/`: Konva stage, element nodes, PNG exporter
- `src/components/`: toolbar, layer panel, inspector, font picker
- `src/lib/`: Tauri command wrappers, fonts, images, app actions
- `src-tauri/src/fonts.rs`: font scan + bytes. `files.rs`: dialogs + project/PNG I/O.

## Conventions
- Docs in English. Every finished task moves from `todo.md` to `done.md` with the date.
- Before any phase is called done: `npm run build` and `cargo check` must pass.
