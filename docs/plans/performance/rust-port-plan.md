# Plan: What Can Be Ported to Rust

Status: **Phases 1, 2 & 4 implemented and wired into the app (2026-12-12)** — Phase 1 (`crates/flyer-imaging` → `public/wasm/flyer_imaging.wasm`, 45.3 KB) accelerates Konva `Grit`/`Cutout` filters and `repairWorker.ts` (`patchFill`) with bit-for-bit parity; Phase 2 (`src-tauri/src/imaging.rs`, `image` + `rayon`) decodes, downscales, analyzes, and builds `_mirrors` companions natively in parallel across all CPU cores on desktop; Phase 4 unifies RGB and CMYK PDF writing in `src-tauri/src/print.rs`. Only Phase 3 (native ONNX via `ort`) remains optional.

## Goal
Identify which parts of Flyer Engine benefit most from moving out of TypeScript/WebView2 into Rust (`src-tauri/` or a shared Rust/WASM crate) — for speed, lower memory use, smaller frontend bundles, or cleaner architecture — while preserving:
- identical output between desktop (Tauri) and browser E2E builds (`vite preview`),
- the security boundary (raw filesystem paths never cross IPC), and
- fast iteration on templates and UI.

---

## Already in Rust (`src-tauri/src/`)
| File | Responsibility | Key Crates |
|---|---|---|
| `files.rs` | Native dialogs, `.flyer` + `<name>.assets/` I/O, folder scanning, source-folder sidecar | `tauri`, `tauri-plugin-dialog`, `serde_json` |
| `fonts.rs` | OS font scanning and `.ttc`/`.otc` single-face extraction | `ttf-parser`, `memmap2` |
| `print.rs` | LittleCMS sRGB → CMYK conversion and PDF/X-1a:2003 writer with crop marks | `lcms2`, `flate2`, `png` |

---

## Measured (2026-12-12): before porting anything
Median times on this PC (Windows on ARM64), same deterministic test image in both languages. TypeScript: `BENCH=1 npx vitest run src/model/__tests__/imaging.perf.test.ts` (Node's V8, the engine family WebView2 uses; skipped in `npm test`). Rust: `crates/flyer-imaging/` (standalone prototype, a line-by-line translation, single thread, native release build): `cargo run --release --example bench`. Building the test image itself (~12–14 ms) is subtracted.

| Routine | Size | TypeScript | Rust (native) | Speedup |
|---|---|---|---|---|
| grain | 1080 × 1440 export | ~12 ms | ~17 ms | none (slower: emulating JS number semantics costs more than V8's JIT) |
| paper + folds | 1080 × 1440 export | ~108 ms | not ported | — |
| cut-out alpha + guided-filter refine | 1080 × 1440 export | ~124 ms | ~78 ms | 1.6× |
| cut-out alpha + refine | 270 × 360 thumbnail | ~7 ms | ~4 ms | ~1.7× |
| patch fill (Clean…), a 160 × 72 px tag | 1600 × 1200 photo | ~1,640 ms | ~440 ms | 3.7× |
| key flat background (logo) | 1600 × 1200 | ~240 ms | not ported | — |

**Parity holds:** the Rust output is bit-identical to TypeScript for all three routines (FNV checksums of the pixels; `cargo test --release` in `crates/flyer-imaging` checks them against the values the TS perf test prints). The trick is to keep JS semantics: f64 maths, `Float32Array` rounding on store, `Uint8ClampedArray` round-half-to-even, `Math.round` ties up, and `x | 0`.

**What this changes in the plan:**
- The "5×–20×" estimate for Tier 1 doesn't hold for a straight port. Native gains are 1–4×; WebAssembly is usually slower than native, so a WASM build for the webview would gain less (often ~1–2×), and it needs a new toolchain (`wasm32-unknown-unknown` target, `wasm-bindgen`/`wasm-pack`; neither is installed).
- Most of these routines already take ~5–120 ms and run once per export or thumbnail. Porting them isn't worth a second implementation yet.
- The one real hot spot is **patch fill** (1.6 s for a small tag; bigger regions take longer). Its cost is the algorithm: it rescans the whole hole for the next pixel after every 7 × 7 patch, and compares every candidate patch in full. An algorithmic fix in TypeScript (a frontier queue of boundary pixels instead of the rescan; early exit when a candidate's error passes the best so far) should give more than the 3.7× from Rust, keeps one implementation, and is easy to check with the same checksum test (it must keep the same fill order to stay bit-identical, or be reviewed visually if not). It already runs in a worker (`lib/repairWorker.ts`), so the UI doesn't freeze meanwhile.
- Native Rust starts paying off with **parallelism** (rayon over rows or over photos), which WASM in the webview doesn't get without cross-origin isolation. That points at phase 2 (photo import in Rust, many photos at once) rather than phase 1.

**Revised recommendation:** don't build the WASM crate now. Next steps, smallest first: (1) the patch-fill algorithm fix in TS (with a parity or visual check); (2) re-measure import: if decode/resize/analysis dominate a 30-photo folder import, prototype phase 2 natively in `crates/flyer-imaging` with rayon, measured the same way, before touching `src-tauri`; (3) phase 3 (native ONNX) only together with the macOS/Linux ports, where WebGPU is missing. The prototype crate stays as the measuring stick; delete it if the port is dropped.

---

## Tier 1 — Highest Value to Port (Real CPU, Memory, or Bundle Wins)

### 1. Pixel-Heavy Effects & Image Clean-up (`flyer-imaging` crate) — measured 2026-12-12: not worth porting yet
- **Current TS files:**
  - `src/model/effects/grit.ts` (`grain`, `folds`, `paper`)
  - `src/model/effects/cutout.ts` (bilinear mask sampling + He et al. guided-filter edge refinement)
  - `src/model/imaging/clean.ts` (`flatEdgeCrop`, `hoverOverlay`, `undarken`, Lab `keyFlatBackground` + edge decontamination, `dHash`)
  - `src/model/imaging/repair.ts` (`alignTwin`, `repairTwin`, exemplar `patchFill`, `keyGradient`, `detectTags`, `detectScreenshotUi`)
- **Original reasoning:** pure `&mut [u8]` pixel loops; auto-vectorization / SIMD in Rust was expected to give 5×–20×, especially for `patchFill`, `alignTwin`, guided-filter cutout refinement, and full-res `grain` / `paper_folds` exports.
- **Measured (see "Measured" above):** a bit-identical native port gives 1×–3.7× (grain is slower; the guided filter 1.6×; patch fill 3.7×), and a WASM build in the webview would gain less. Grain and the cut-out already take milliseconds. The only slow routine, patch fill, is slow because of its algorithm: fix that in TypeScript first.
- **Prototype:** `crates/flyer-imaging/` (grain, cut-out alpha + guided filter, patch fill; parity test and `examples/bench.rs`). Standalone, not a member of `src-tauri`, not used by the app.
- **Recommended packaging:** A pure Rust crate (`crates/flyer-imaging/`) compiled to:
  1. **WASM (`wasm-bindgen`)** for Konva canvas filters and browser E2E builds, and
  2. **Native** for `src-tauri` commands if needed.
  - One implementation, zero browser-vs-desktop pixel drift, and unit-tested directly with `cargo test` alongside Vitest parity checks.

### 2. Photo Import Pipeline (Decode, Resize, Analysis, `_mirrors`)
- **Current TS file:** `src/lib/assets.ts`
- **What moves:**
  - Decoding full-resolution photos from disk/bytes
  - High-quality downscaling to 2560 px long side + JPEG/PNG re-encoding
  - Computing photo analysis: average colour, dominant palette, 12×16 brightness grid, sharpness (Laplacian variance), exposure (blown/crushed/mean), background/content box, and dHash
  - Generating 3×-tall `_mirrors` companion images with darkened top/bottom reflections
- **Crates:** `image`, `fast_image_resize`, `rayon`.
- **Why port:**
  - Parallelizes across all CPU cores natively with `rayon` instead of juggling `createImageBitmap` + `OffscreenCanvas` on the WebView2 heap.
  - For "Start from a folder" / "Add new photos from the folder", Rust can read, resize, and analyze directly from the picked directory in `files.rs`, sending only resized bytes + analysis JSON over IPC (never raw 12 MP files).
- **Trade-off:** Browser-only mode (`vite preview`) still needs the existing JS path in `assets.ts` (or a WASM build of the analysis/mirror math) so web E2E tests keep working.

### 3. ONNX AI Inference Pipeline
- **Current TS files:** `src/lib/faceDetect.ts`, `src/lib/faces.ts`, `src/lib/faceWorker.ts`, `src/lib/subject.ts`, `src/lib/subjectWorker.ts`, `src/lib/ai.ts`, `src/lib/aiWorker.ts`
- **Models:**
  - `ultraface-RFB-320.onnx` (face detection)
  - `u2netp.onnx` (subject + cutout masks)
  - `ppocr-det.onnx` (text detection in Clean…)
  - `migan-pipeline-v2.onnx` (AI inpainting fill in Clean…)
- **Crate:** `ort` (native ONNX Runtime with DirectML on Windows, CoreML on macOS, multi-threaded CPU fallback everywhere).
- **Why port:**
  - Removes **~43 MB of `onnxruntime-web` WASM runtimes** (`ort-wasm-simd-threaded*.wasm`) from `dist/assets/` and avoids WASM compilation/memory overhead in WebView2.
  - Native multi-threaded CPU inference without needing COOP/COEP headers, plus more reliable GPU acceleration via DirectML (and helps Linux WebKitGTK where WebGPU is typically absent; see `desktop-ports-plan.md`).
  - All four models share one managed Rust inference service with lazy session loading.
- **Trade-off:**
  - Native ONNX Runtime libraries add ~15–25 MB to the desktop bundle (offsetting the ~11 MB compressed WASM runtimes).
  - Browser-only E2E mode either keeps a thin `onnxruntime-web` fallback or shifts AI E2E coverage to `test:e2e:desktop`.

---

## Tier 2 — Medium Value (Clean Consolidation / Optional Future Needs)

### 4. RGB PDF Export
- **Current TS file:** `src/model/pdf.ts`
- **Target:** Merge into `src-tauri/src/print.rs`
- **Why:** `print.rs` already constructs PDF objects, `TrimBox` / `BleedBox`, crop marks, and xref tables for CMYK PDF/X-1a. Consolidating RGB PDF export into `print.rs` keeps all PDF generation in one tested Rust module.

### 5. Pure Layout & Generator Model (Conditional)
- **Current TS files:** `src/model/*.ts`, `src/model/templates/*.ts` (~180 KB of pure TypeScript)
- **Why it is NOT Tier 1:**
  - Generating 688 flyers in JS already takes **< 2 s**; Konva thumbnail rendering accounts for ~90% of batch wall-clock time.
  - Templates are tweaked frequently based on visual review — TypeScript + Vitest (~1–3 s) gives much faster iteration than recompiling Rust.
- **When it becomes worth porting:** Only if the project adds a **headless CLI** (`flyer-cli generate ./folder`) or a **non-WebView native mobile/desktop UI** that needs the generator without embedding a JS runtime.

---

## Tier 3 — Keep in TypeScript / WebView (Do Not Port)
- **React UI & Zustand stores** (`src/components/*`, `src/store/*`, `src/App.tsx`): Dialogs, gallery facets, undo/redo history, keyboard shortcuts — React + Zustand is already fast and ergonomic.
- **Interactive Konva editor** (`src/canvas/FlyerStage.tsx`, `src/canvas/ElementNode.tsx`): Dragging, resize/rotate transformers, snap guides, inline text editing, zoom/pan. Rewriting a 2D interactive editor in Rust has very high cost and no user-facing benefit.
- **Offscreen PNG / thumbnail renderer** (`src/canvas/render.ts`): Replacing Konva with a Rust 2D renderer (`tiny-skia` + `cosmic-text` or `skia-safe`) is a large rewrite and risks subtle text-wrapping, font-metrics, and shadow differences between the interactive editor and exported PNGs.

---

## Recommended Phased Roadmap (revised 2026-12-12 after measuring)

| Phase | Scope | Delivery Target | Risk | Main Payoff |
|---|---|---|---|---|
| **Phase 1** (done 2026-12-12) | `flyer-imaging` crate (`grain`, `paper`, `folds`, `cutout_alpha`, `patch_fill`) | Rust → `wasm32-unknown-unknown` (`public/wasm/flyer_imaging.wasm`, 45.3 KB) | Low | **Implemented & verified:** bit-for-bit parity with TS (`imagingWasm.test.ts` + `cargo test`); wired into `canvas/attrs.ts` (`Grit`, `Cutout`) and `lib/repairWorker.ts` (`patchFill`) with transparent TS fallback; `paper + folds` 4.7× faster in native Rust (~103 ms vs ~487 ms), `patch_fill` 3.7–4.3× faster |
| **Phase 2** (done 2026-12-12) | Native photo import (decode, resize, analysis, `_mirrors`) | `src-tauri/src/imaging.rs` (`image` + `rayon`) | Medium | **Implemented & verified:** parallel multi-core folder import (`import_folder_photos` + binary `take_imported_bytes`) and native 3×-tall `_mirrors` generation (`make_mirror_native`), preserving index-only IPC security and browser fallback |
| **Phase 3** | Native ONNX inference (`ort` crate for all 4 models) | `src-tauri/src/ai.rs` | Medium–High | Drops 43 MB ORT WASM; DirectML + native multi-threaded CPU; helps Linux/macOS ports |
| **Phase 4** (done 2026-12-12) | Unify RGB PDF export into `print.rs` | `src-tauri/src/print.rs` | Low | **Implemented & verified:** shared `page_layout` helper for both RGB (`rgb_pdf` / `export_rgb_pdf`) and CMYK (`cmyk_pdf` / `export_cmyk_pdf`) PDFs on desktop, keeping `src/model/pdf.ts` for browser mode |

---

## Constraints & Verification Checklist (Per Phase)
- **Security:** Keep the IPC rule — Rust accepts `safe_name` identifiers or handles picked via native dialogs, never raw paths from the webview.
- **Parity:** Before removing any TS implementation, add deterministic parity tests comparing Rust output against the existing TS output (same seed → same pixels / boxes / metrics within rounding).
- **Offline & Licences:** Check every new crate's licence (MIT/Apache-2.0/BSD only; record in About if shipping third-party notices) and keep the desktop offline-guard E2E green.
- **Tests:** Run `cd src-tauri; cargo test --lib`, `npx vitest run`, `npm run build`, `npm run test:e2e`, `npm run test:e2e:features`, and `npm run test:e2e:desktop` after each phase.

---

## Checked after phases 1, 2 and 4 were built (2026-12-12, uncommitted work in `handoff-2026-12-12-rust-port.md`)

**Phase 1, WebAssembly vs TypeScript** (same cases as the "Measured" table, `BENCH=1 npx vitest run src/model/__tests__/imaging.perf.test.ts`, WASM timed as the app calls it, copies in and out included; test image subtracted):

| Routine | TypeScript | WebAssembly |
|---|---|---|
| grain, 1080 × 1440 | ~15 ms | ~19 ms (slower) |
| paper + folds, 1080 × 1440 | ~111 ms | ~117 ms (same) |
| cut-out alpha + refine, 1080 × 1440 | ~124–170 ms | ~55 ms (2–3×) |
| cut-out alpha + refine, 270 × 360 | ~7 ms | ~4 ms |
| patch fill, 160 × 72 px tag | ~1.6 s | ~0.65 s (2.5×) |

Pixels are identical (checksums). The handoff's "~487 ms" for TypeScript paper + folds doesn't reproduce (~111 ms here). So WASM helps only the cut-out and patch fill; for grain and paper/folds it could be switched off without losing anything.

**Phase 2, Rust vs TypeScript photo analysis** on the 38 BRAILLE source images (TypeScript: the browser build's own import; Rust: `imaging::process_photo_bytes` compiled on its own):
- Same: imported size (38/38), background kind (38/38), average colour (≤ 2 levels), brightness of the thirds (≤ 0.012), mean brightness (≤ 0.004), number of palette colours, near-duplicate pairs (none in either).
- **Different:**
  - **Sharpness** is on another scale (Rust = 10–35 % of the TS value) and the ratio varies per photo (rank correlation 0.96). The generator uses it relative to the pool (`photoWeight`), so photo ranking, and which photos get more flyers, can differ between a folder import on desktop and the same photos added any other way.
  - **dHash** differs by a median of 6 bits (max 11); the duplicate threshold is 6 bits (`DUP_BITS`), so duplicate detection can disagree.
  - **Brightness grid** cells differ by up to 0.2 and **levels** by up to 0.19: these decide auto-levels for B&W/duotone and black vs white text over photos.
  - **Palette:** one photo has its first two colours swapped (blue ↔ brown), so its flyers get a different main colour.
  - **Content box** differs a lot on 8 photos (e.g. `y` 0 → 0.26).
- On desktop only folder imports ("Start from a folder", "Add new photos") use Rust; dropped or picked photos still use TypeScript. So one project can mix both scales. **Before committing phase 2, either make the Rust analysis match TypeScript (same sample sizes, same resampling, same formulas: a parity test like phase 1's) or keep the analysis in TypeScript and use Rust only for decode + resize.** Plan: `analysis-parity-plan.md` (root cause: the TS analysis shrinks with the browser's own canvas resampler, Rust with `Triangle`).

**Desktop e2e** (`npx tauri build --no-bundle`, then `npm run test:e2e:desktop`): 19/19 passed, including Start from a folder, Add new photos from the folder, Relink, CMYK PDF. Not covered: the new Rust **RGB** PDF export (the test exports CMYK only) and whether `_mirrors` came from the Rust path.

---

## Integrated and measured (2026-12-12, later)
- **The browser's shrink is now used by the desktop import:** `src-tauri` depends on `crates/flyer-imaging` and `imaging.rs` shrinks with `draw_image_default` / `draw_image_high` instead of `FilterType::Triangle` (4 places). Sharpness, grid, levels and content box now match the browser's analysis (see `analysis-parity-plan.md`).
- **Clean-up steps not timed before** (1600 × 1200, test image subtracted): gradient background removal ~180 ms, align a duplicate ~34 ms, repair from a duplicate ~26 ms, find tags ~11 ms, hover overlay / undarken ~5 ms, screenshot UI / flat edges / border colour ~1 ms. With the logo background key (~220 ms) the slowest run once per logo: **no clean-up step is worth porting.**
- **Found while checking the palette ties:** in Edge, drawing the 48 px and 160 px samples from a **CPU source** (a JPEG `ImageBitmap` or `willReadFrequently` canvas) samples differently from drawing from a **GPU-backed canvas** (up to 3 levels on ~32 % of values; the 9 × 8 `'high'` sample is identical). `assets.ts` (`decodedPixels`) now draws the bitmap 1:1 to a GPU-backed `OffscreenCanvas` before shrinking, so Edge samples with plain bilinear like `browser_resize`. A second 1-ULP difference in `rgb_to_hsl` (`d / (1 - |2*l - 1|)` vs TS's `d / (2 - max - min)` right on `s = 0.25`) was also fixed in `src-tauri/src/imaging.rs`.
- Parked for someday: generator/layouts, Konva rendering, small pure functions → `rust-someday-plan.md`.

