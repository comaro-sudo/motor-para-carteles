# TODO

## Phase 1 — Follow-ups (MVP is done, see done.md)
- [ ] Warn about unsaved changes when the window is closed (Tauri `onCloseRequested`)
- [ ] Manual zoom/pan (Ctrl+wheel, space-drag). The view is fit-to-window only for now.
- [ ] Edit text directly on the canvas (double-click → textarea overlay). Today editing happens in the inspector.
- [ ] Snapping + alignment guides (center, safe-area edges, other elements)
- [ ] Multi-select (shift-click, marquee)
- [ ] Store images as files next to the project instead of data URLs (keeps `.flyer` files small)
- [ ] `.ttc` collections: only face 0 is usable (FontFace API limitation). Consider extracting faces in Rust.
- [ ] App icon (replace the default Tauri icons)
- [ ] Unit tests for the store (undo merge, reorder) with Vitest

## Phase 2 — Lineup automation
- [ ] `show.json` schema + editor form
- [ ] Vault folders (`Documents\FlyerEngine\Vault\`) + band/venue lookup
- [ ] Auto-hierarchy layout engine (uses element `role`)
- [ ] Linked variant artboards (master → Story / Square / Print)

## Phase 3 — Shader and grit pipeline
- [ ] WebGL2 effect pipeline
- [ ] Halftone, xerox, duotone, grain, RGB split
- [ ] Dithering algorithms (Floyd-Steinberg, Atkinson, Bayer)
- [ ] Texture overlays + blend modes

## Phase 4 — Print and AI
- [ ] Evaluate background removal: ONNX in-process vs rembg sidecar
- [ ] CMYK export + ICC + bleed/crop marks + PDF/X validation
- [ ] QR code element
