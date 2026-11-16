# Spec Review — Band Show Flyer Engine

Review of `architecture-spec.md` (2026-11-15). Each finding has a decision that `plan.md` follows.

## 1. Factual errors in the spec

| # | Spec says | Problem | Decision |
|---|---|---|---|
| 1.1 | Repo `lavrton/konva`, `lavrton/react-konva` | They moved to `konvajs/*` (GitHub redirects). | Use `konvajs/konva`, `konvajs/react-konva`. |
| 1.2 | Repo `ytiurin/ditherjs` | Does not exist. The real one is `danielepiccone/ditherjs`. | Cloned the real one. **Reference only**: it is CC-BY-SA-4.0 (copyleft). Don't copy its code. |
| 1.3 | Repo `cyril-m/dither-me-this` | Does not exist. The real one is `DitheringIdiot/dither-me-this` (MIT). | Cloned the real one. |
| 1.4 | "`pixelRatio: 4` for 300 DPI print" | DPI depends on physical size, not on a fixed multiplier. Export pixel ratio = target px ÷ artboard px. A 1080-wide master exported as A5 (1748 px) needs ratio about 1.62, not 4. | Each artboard is defined at its real pixel size, so `pixelRatio` is 1 for its own size and is computed for any scaled export. |
| 1.5 | "A5 / Half-Letter 1748×2480 @ 300 DPI + 3 mm bleed" | A5 (148×210 mm) and Half-Letter (5.5×8.5 in) are different sizes. 1748×2480 is A5 **without** bleed. With 3 mm (35 px) bleed on each side it is **1818×2550**. | Separate presets for A5 and Half-Letter. Bleed is added to the canvas, outside the trim box. |
| 1.6 | "0.125″ (3 mm) bleed" | 0.125″ = 3.175 mm. Close, but not the same value. | Bleed is a setting: 3 mm by default for ISO sizes, 0.125″ for US sizes. |
| 1.7 | "Facebook Event Banner (16:9) 1920×1005" | 1920×1005 is about 1.91:1, not 16:9. | Keep 1920×1005 and label it 1.91:1. |
| 1.8 | "PDF/X-1a via ReportLab" | ReportLab can't produce a valid PDF/X-1a by itself (it doesn't handle the OutputIntent or flattening). | Phase 4: Pillow/LittleCMS for the CMYK conversion, then Ghostscript (`-dPDFX`) or a print-shop-friendly CMYK TIFF/PDF. Validate the output with veraPDF. |
| 1.9 | "CMYK (SWOP v2)" via Pillow | Pillow has no bundled CMYK ICC profile. | The user supplies a profile (or we ship one whose license allows it, e.g. a FOGRA39 profile from ECI). |
| 1.10 | "Vector text preserved where possible" | This conflicts with a raster canvas + WebGL grit pipeline. | v1 print export is raster at 300 DPI. Vector text is out of scope. |

## 2. Architecture risks

### 2.1 Konva *or* Fabric, not both
Running both stages means two scene models. **Decision: Konva + react-konva.** It fits React/zustand, has `Transformer`, `TextPath` (text on a path) and filters, and exports at high DPI. Fabric.js stays in `reference/repos/` as a reference for SVG import and curved text.

### 2.2 Multi-format reflow (§5.2) shapes the Phase 1 data model
Free x/y pixel positions can't be reflowed to other aspect ratios later without a rewrite. **Decision:** from Phase 1, store element geometry in **artboard-relative units** (0–1 of the safe area), with an optional `role` (`headliner`, `support`, `opener`, `meta`, `free`). Phase 2's auto-layout then works on roles, and the variant artboards re-run layout instead of scaling pixels.

### 2.3 Python sidecar packaging (§4, Phase 4)
Shipping Python + onnxruntime + rembg with a Tauri installer adds around 300–600 MB (PyInstaller) and contradicts the "~10 MB installer" goal. rembg also downloads its models on first run, which breaks "offline". **Decision:** keep the Python worker optional and out of Phases 1–3. Before Phase 4, evaluate running background removal **in-process** (ONNX Runtime Web/WebGPU in the frontend, or the Rust `ort` crate) with a bundled model. Check each model's license (U²-Net Apache-2.0, BiRefNet MIT).

### 2.4 glfx.js is abandoned (last commit 2022, WebGL1)
**Decision:** write a small WebGL2 pipeline of our own (halftone, threshold/xerox, duotone, grain, RGB split), using glfx as a reference only. Use Konva's built-in CPU filters for previews where they are enough.

### 2.5 System fonts
WebView2's `queryLocalFonts()` asks for permission and works differently across WebView2 versions. **Decision:** Rust enumerates `C:\Windows\Fonts` and `%LOCALAPPDATA%\Microsoft\Windows\Fonts`, reads family and style names with `ttf-parser`, and sends the font bytes on demand. The frontend registers them with the `FontFace` API. No opentype.js parsing for every font at startup (too slow with 500+ fonts). opentype.js is used only when converting text to vector paths (later phase).

**Font licensing:** raster exports are fine. Embedding system fonts into PDFs or vector output may violate font EULAs, so show a warning in that case.

### 2.6 Cloning vs installing
The `reference/repos/` repos are **reference material only**: git-ignored and not imported by the app. The app gets its runtime libraries from npm/crates.io. Cloning them as submodules would add about 360 MB.

### 2.7 Tauri security
Use Tauri v2 capabilities. Allow filesystem access only to the font directories, the Vault (`Documents\FlyerEngine\`), and paths the user picks in dialogs. Don't grant a blanket `fs:*` permission.

## 3. Unnecessary or unclear items

- **WSL2:** not needed. The whole stack builds natively on Windows.
- **"DirectX 12 GPU" requirement:** WebGL2 in WebView2 runs on any Win11-capable GPU. WebGPU stays optional.
- **The spec has no file format version.** `.flyer` files need `schemaVersion` from day one so old files can be migrated.
- **The spec mentions an undo/redo requirement nowhere.** It's essential for an editor, so it's added to Phase 1.
- **Story safe zones of 250 px top/bottom:** a reasonable default. Make it configurable.
- **The location** is `C:\proyectos\Motor-para-Carteles`, not `C:\Dev\band-flyer-engine`.

## 4. Repo licenses (reference/repos/)

| Repo | License | Use |
|---|---|---|
| konva, react-konva | MIT | npm dependency |
| fabric.js | MIT | reference |
| suika | MIT | reference (editor UX, shortcuts) |
| ditherjs | **CC-BY-SA-4.0** | reference only. Don't copy its code. |
| dither-me-this | MIT | reference, may adapt the algorithms |
| glfx.js | MIT | reference for shaders |
| paper.js | MIT | possible dependency for procedural vectors |
| opentype.js | MIT | npm dependency (later phase) |
| rembg | MIT (models vary) | Phase 4 evaluation |
| Pillow | MIT-CMU | Phase 4 worker |
| tauri | Apache-2.0 / MIT | framework |
