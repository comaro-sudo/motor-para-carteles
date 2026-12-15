# Plan: Rust A/B — Stage D (Clean-Up Kernels & Full-Res Parallel Batch PNG Export)

Status: **done (2026-12-13).** Follow-up to Stages A–C (`rust-ab-plan.md`, `rust-ab-stage-b-onnx.md`, `rust-ab-stage-c-renderer.md`). Follows the same A/B discipline: port behind runtime switches (`src/lib/rustAb.ts`), verify parity, benchmark head-to-head on real workloads, and default whichever path is actually faster.

---

## Track 1: Image clean-up pixel kernels in `crates/flyer-imaging` (WASM)
**Switch:** `rustAb.wasmClean` (default `true` only if faster than TS).

### Functions to port
All heavy per-pixel kernels from `src/model/imaging/clean.ts` and `src/model/imaging/repair.ts`:
1. **`key_flat_background`** (`clean.ts`): CIE Lab (`toLab`) per-pixel distance against `bg_rgb`, alpha ramp + edge decontamination + tight content bounding box. (Heaviest per-pixel logo operation: `cbrt` + `powf(2.4)` on every pixel!)
2. **`undarken`** (`clean.ts`): restores 70%-darkened Instagram hover screenshot pixels outside `keep` box.
3. **`gradient_key`** (`repair.ts`): bilinear border-colour estimation + Lab distance keying for gradient-background logos.

*(Note: `flatEdgeCrop`, `hoverOverlay`, `borderColour`, `detectTags`, `detectScreenshotUi` run on small downscaled probes or edge rows and take < 2 ms; `patchFill` is already in WASM and 11.7–15.5× faster.)*

### Parity & Benchmark
- **Parity:** bit-for-bit identical RGBA output (and identical bounding box within `1e-9`) verified in `src/lib/imagingWasm.test.ts` and `crates/flyer-imaging` `cargo test --release`.
- **Benchmark:** `1600×1200` and `2000×1500` RGBA buffers, TS vs WASM (median of 5 quiet runs).
- **Decision rule:** enable `rustAb.wasmClean = true` by default if WASM wins cleanly (≥ 1.2× faster) with identical pixels; otherwise keep `false`.

---

## Track 2: Full-resolution parallel batch PNG export in `src-tauri/src/thumbs.rs`
**Switch:** `rustAb.nativeExport` (default `true` only if faster than Konva with matching visuals).

### What changes
1. **Full-resolution asset cache (`full_assets` in `ThumbState`):** `thumbs.rs` currently downscales cached assets to `MAX_CACHE_SIDE = 720` for 320 px thumbnails. Add a separate on-demand full-resolution cache (or decode full-res assets per batch export, cleared immediately after export so RAM stays low).
2. **`render_doc_pixmap` at arbitrary scale (`scale = 1.0` for full 1080×1440 / 1818×2550 export):** reuse the exact `tiny-skia` + `cosmic-text` + `flyer-imaging` pipeline already proven in Stage C, encoding PNG via `png` crate (`Compression::Fast` — fast and lossless!).
3. **Batch export command (`export_batch_pngs`):** takes a list of `(file_name, ThumbDoc)` + already-chosen `export_dir` in `ProjectState` (paths still never cross IPC!), renders all supported flyers in parallel across all CPU cores with `rayon`, and writes PNG files directly to disk — returning the list of indices that need Konva fallback (e.g. flyers with `arc` text or `tape`).
4. **Frontend wiring (`src/lib/actions.ts` `exportStarred`):** when `inTauri && rustAb.nativeExport`, upload full-res assets used by the starred batch, call `export_batch_pngs`, clear full-res cache, and fall back to Konva only for any skipped flyers.

### Parity & Benchmark
- **Parity:** render a real batch of flyers (all templates: poster with grain, house, editorial, lineup, etc.) with both Konva and Rust full-res PNG; verify identical dimensions (`1080×1440`) and visually inspect side-by-side.
- **Benchmark:** time exporting 24 starred flyers (full 1080×1440 PNGs written to disk) via Konva (`rustAb.nativeExport = false`) vs Rust parallel (`rustAb.nativeExport = true`) inside the release desktop app (`scripts/bench/bench-rust-ab.mjs`).
- **Decision rule:** enable `rustAb.nativeExport = true` by default if Rust is substantially faster (expected 3–6×) with crisp, matching output; otherwise keep `false`.

---

## Results (measured 2026-12-13, quiet Windows ARM64 machine)

### Track 1: Clean-up pixel kernels (`crates/flyer-imaging` → `public/wasm/flyer_imaging.wasm`, 60.0 KB)
Median of 5 runs after warmup; all 3 verified **bit-for-bit identical** to TypeScript in `src/lib/imagingWasm.test.ts`:

| Kernel | Size | TypeScript | WASM | Speedup | Default |
|---|---|---:|---:|---:|---|
| `keyFlatBackground` | `1600×1200` | 1,398.5 ms | **154.8 ms** | **9.03×** | **WASM (`wasmClean: true`)** |
| `keyFlatBackground` | `2000×1500` | 2,020.3 ms | **203.7 ms** | **9.92×** | **WASM (`wasmClean: true`)** |
| `keyGradient` | `1600×1200` | 335.8 ms | **29.4 ms** | **11.40×** | **WASM (`wasmClean: true`)** |
| `keyGradient` | `2000×1500` | 513.0 ms | **40.2 ms** | **12.76×** | **WASM (`wasmClean: true`)** |
| `undarken` | `1600×1200` | **17.3 ms** | 19.7 ms | 0.88× | **TypeScript** (kept in `clean.ts`) |
| `undarken` | `2000×1500` | 25.6 ms | 24.7 ms | 1.04× | **TypeScript** (buffer copy negates loop gain) |

### Track 2: Full-resolution parallel batch PNG export (`src-tauri/src/thumbs.rs`)
Measured in release `flyer-engine.exe` on **24 × `1080×1440` flyers** across templates (`poster` with grain, `house`, `editorial`, `lineup`), visually inspected side-by-side:

| Path | 24 × `1080×1440` PNGs | Fallbacks | Speedup | Default |
|---|---:|---:|---:|---|
| Konva (`renderPng` only, sequential) | 1,553 ms | — | 1.00× | Fallback (SVGs, `arc`, `tape`) |
| **Rust (`export_batch_pngs`, full upload + decode + parallel render + PNG encode + disk write)** | **392 ms** | 0 / 24 | **3.96×** | **Rust (`nativeExport: true`)** |
