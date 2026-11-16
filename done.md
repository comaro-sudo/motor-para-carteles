# DONE

## 2026-11-15 — Setup
- [x] `git init`
- [x] Cloned the 12 reference repos into `vendor/` (shallow, git-ignored). Fixed 2 wrong URLs from the spec: `danielepiccone/ditherjs`, `DitheringIdiot/dither-me-this`.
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
