# Plan: A/B Benchmarking All Rust Ports (Now / TS vs Rust)

Status (2026-12-13): **Stages A and B done; Stage C measured as a scratch prototype only; Track 5's algorithmic patch fill not started; Track 7 parked.** User decisions 2026-12-13: keep Phase 2 (`imaging.rs`) behind its switch for future A/B; ship `DirectML.dll` in the installers; commit what exists **before** building Stage C. Asked by the user: *"plan all ports to rust. so we can A/B now and rust, and really see if it's worth it"*.

## Goal
Measure every Rust port candidate — both the ones already built (Phases 1, 2, 4) and the remaining ones (Phase 3 ONNX, clean-up, offscreen renderer, generator) — **head-to-head against the current TypeScript / WebView2 path** on the real 38-photo BRAILLE show so we keep only what genuinely pays off.

---

## 1. Common A/B Harness & Scorecard
Every Rust subsystem has a runtime toggle (`window.__flyer.rustAb` in `src/lib/rustAb.ts`) so the **exact same app binary** runs **A (TypeScript / WebView2)** and **B (Rust)** back-to-back on the same inputs.

Every track is scored on 5 criteria:
1. **Wall-clock time** — median of 3 runs (cold + warm) on real user-sized workloads.
2. **Peak RAM** — WebView2 + Rust process RSS (MB).
3. **Output parity** — exact pixel FNV / max channel diff / visual side-by-side contact sheet.
4. **Bundle size delta** — `dist/` + desktop `.exe` / native DLLs (MB).
5. **Keep / drop rule:** keep a Rust port only if it achieves **≥ 2× speedup on a wait users feel (> 0.5 s)**, or **≥ 20% lower RAM or bundle size**, without visual drift.

---

## 2. All 7 Tracks (Ordered Cheapest → Largest)

| Track | Subsystem | Status | A (Now / TS) | B (Rust) | Real Workload to A/B (BRAILLE) |
|---|---|---|---|---|---|
| **1** | **Phase 1: Pixel effects & patch fill** (`grain`, `paper`, `folds`, `cutout`, `patchFill`) | **Done:** WASM kept for cut-out + patch fill (1.6–1.9×), off for grain / paper+folds (slower) | Pure TS in `src/model/` | WASM in `src/lib/imagingWasm.ts` | Full-res `grain`, `paper + folds`, `cutoutAlpha` + guided-filter refine, and `patchFill` on real 1080×1440 / 1600×1200 frames inside WebView2. *(Microbenchmarks already hint: keep WASM for `cutout` + `patchFill`, drop for `grain`/`paper_folds`.)* |
| **2** | **Phase 2: Folder import & `_mirrors`** (`decode`, `resize`, `analyze`, `_mirrors`) | **Done:** measured slower (0.65× import, 0.26× mirrors) → off by default; kept for A/B (user) | Browser `createImageBitmap` + `OffscreenCanvas` | Rust `image` + `rayon` | 38-photo BRAILLE folder import + `_mirrors` generation inside `flyer-engine.exe`: wall clock, peak RAM, and 38/38 analysis + flyer parity. |
| **3** | **Phase 4: RGB PDF export** | **Done:** on (`nativeRgbPdf`) | `src/model/pdf.ts` | `print.rs` (`export_rgb_pdf`) | A5 300 dpi RGB PDF export time, byte size, and structural check (MediaBox / BleedBox / TrimBox / crop marks). |
| **4** | **Phase 3: ONNX AI inference** (faces, subject masks, OCR, inpaint) | **Done (Stage B):** all 4 models native (`ai.rs`), on by default; DirectML.dll in installers | `onnxruntime-web` (WebGPU & WASM CPU) | Rust `ort` (DirectML & multi-threaded CPU) | **Prototype 1 model first (`u2netp` masks — ~11 s for 35 photos):** wall clock, cold load, peak RAM, mask diff (< 0.02), and installer delta (`−43 MB` ORT WASM vs `+15–25 MB` native ORT DLLs on Windows ARM64). Only port the other 3 models if `u2netp` clearly wins. |
| **5** | **Image clean-up (`clean.ts` / `repair.ts`)** | **Done (2026-12-13):** clean-up not worth porting; algorithmic `patchFill` (min-heaps + SAT + early exit + hint) 4.0–5.3× faster in TS, 11.7–15.5× in WASM, pixel-identical | Old TS `patchFill` (`patchFillReference.ts`) | New TS + Rust/WASM `patch_fill` | 160×72 tag: 5,050 ms → 1,253 ms TS (4.0×) → **431 ms WASM (11.7×)**; 320×180 area: 14,773 ms → 2,811 ms TS (5.3×) → **951 ms WASM (15.5×)** (quiet machine). |
| **6** | **Offscreen thumbnail / PNG renderer** *(~17.7 s of the 20 s BRAILLE batch)* | **Done (Stage C, 2026-12-13):** parallel Rust gallery thumbnails (`src-tauri/src/thumbs.rs`, `tiny-skia` + `cosmic-text` + `rayon`), on by default (`nativeThumbs: true`) | Konva `renderThumbnail` (single-threaded canvas) | Rust `tiny-skia` + `cosmic-text` + `rayon` | 60 real BRAILLE flyers (320 px JPEG, all templates, incl. IPC): Konva **3,033 ms** (50.5 ms/t) → Rust **474 ms** (7.9 ms/t, 60/60 native) — **6.40× faster**. |
| **7** | **Generator & 15 layouts (`src/model/`)** | Parked | Pure TS (~2.2 s for 802 flyers) | `crates/flyer-model` | Not a desktop speed win; only worthwhile if building a headless CLI (`flyer-cli`) or non-WebView app, and only after Track 6. |

*(Never port: React UI, Zustand stores, and the interactive Konva editor.)*

---

## 3. Execution Stages
1. **Stage A (~½ day, done 2026-12-12):** Runtime A/B toggles (`src/lib/rustAb.ts`) + benchmark runner (`scripts/bench/bench-rust-ab.mjs`) for **Tracks 1, 2, and 3** (already built). Results recorded in §4 below.
2. **Stage B (~1–2 days, optional):** Prototype **1 ONNX model (`u2netp`)** in `src-tauri` with `ort` (Track 4) → detailed plan in [rust-ab-stage-b-onnx.md](rust-ab-stage-b-onnx.md).
3. **Stage C (~1–2 days, optional):** Prototype **1 template (`poster`)** in Rust `tiny-skia` + `cosmic-text` (Track 6) → detailed plan in [rust-ab-stage-c-renderer.md](rust-ab-stage-c-renderer.md).

---

## 4. Measured A/B Results

### Stage A — Measured 2026-12-12 inside release `flyer-engine.exe` (WebView2 + Rust, Windows ARM64, 38 BRAILLE photos)
Command: `node scripts/bench/bench-rust-ab.mjs`

#### Track 1 — Phase 1: Pixel Effects & Patch Fill (WebView2 TS vs WASM)
| Operation | A: TS (WebView2) | B: Rust WASM | Speedup | Parity | Verdict |
|---|---:|---:|---:|:---:|---|
| `grain` (1080×1440) | **13.9 ms** | 23.1 ms | **0.60×** (slower) | exact | **Drop WASM** (keep TS) |
| `paper + folds` (1080×1440) | **97.3 ms** | 131.2 ms | **0.74×** (slower) | exact | **Drop WASM** (keep TS) |
| `cutoutAlpha + refine` (1080×1440) | 116.1 ms | **73.1 ms** | **1.59×** | exact | **Keep WASM** |
| `cutoutAlpha + refine` (270×360 thumb) | 7.7 ms | **4.6 ms** | **1.67×** | exact | **Keep WASM** |
| `patchFill` 160×72 tag (1600×1200) | 1,112.5 ms | **625.4 ms** | **1.78×** | exact | **Keep WASM** (or fix algorithm) |

#### Track 2 — Phase 2: 38-Photo BRAILLE Folder Import + 6 `_mirrors` (WebView2 TS vs Rust `imaging.rs`)
| Workload | A: TS (WebView2) | B: Rust (`imaging.rs`) | Speedup | Verdict |
|---|---:|---:|---:|---|
| 38-photo folder import (warm, incl. faces) | **3,319 ms** | 5,123 ms | **0.65×** (1.8 s slower) | **Drop Rust import** (TS overlaps GPU decode/resize with face workers) |
| 6 `_mirrors` companions (warm) | **809 ms** | 3,103 ms | **0.26×** (3.8× slower) | **Drop Rust mirrors** (GPU `OffscreenCanvas` crushes CPU + IPC) |

*(Run 1 cold-ish: TS import 4,516 ms / mirrors 789 ms vs Rust import 5,756 ms / mirrors 2,967 ms.)*

#### Track 3 — Phase 4: A5 300 dpi RGB PDF Export (143 KB JPEG)
| Path | Time | Output Size | Structure | Verdict |
|---|---:|---:|:---:|---|
| A: TS `printPdf` (in-memory) | 0.2 ms | 147,045 B | valid | Instant |
| B: Rust `export_rgb_pdf` (incl. IPC + disk) | 13.1 ms | 147,046 B | valid | Neutral (purely architectural consolidation with CMYK `print.rs`) |

### Stage A Takeaway
**A/B testing paid off immediately:**
- **Keep:** `cutoutAlpha` + `patchFill` in WASM (1.6–1.8× faster, bit-exact), and optionally `print.rs` RGB PDF (clean consolidation with CMYK).
- **Disabled by default (2026-12-12):** WASM for `grain` and `paper + folds` (`wasmGrit: false`, 0.60–0.74× — slower than V8!), and **Phase 2 (`src-tauri/src/imaging.rs`)** for folder import (`nativeImport: false`, 0.65×) and `_mirrors` (`nativeMirror: false`, 0.26×), where WebView2's GPU canvas + overlapping face workers clearly win.

### Stage B — Measured 2026-12-12 (`u2netp.onnx` on 36 BRAILLE photos, Windows ARM64)
Standalone prototype (`ort v2.0.0-rc.15`, compiled cleanly on `aarch64-pc-windows-msvc` with prebuilt binaries):

| Backend | Init | Inference / photo | Total 36 photos (incl. decode) | Speedup vs WebGPU | Binary delta |
|---|---:|---:|---:|---:|---|
| **A: WebView2 `onnxruntime-web` (WebGPU)** | — | ~322 ms | ~11.6 s | 1.0× | +43.6 MB ORT WASM |
| **B2: Rust `ort` (multi-threaded CPU)** | 65 ms | **157.9 ms** | 8.20 s (227.7 ms/photo) | **2.0×** (infer) | ~22.5 MB static |
| **B1: Rust `ort` (DirectML GPU)** | 776 ms | **79.8 ms** | **5.33 s** (148.0 ms/photo) | **4.0×** (infer) | ~22.5 MB + 17.6 MB `DirectML.dll` |

**Stage B Verdict: CLEAR WIN (Built & Verified 2026-12-12).** Wired all 4 ONNX models into `src-tauri/src/ai.rs` (`u2netp` on DirectML with CPU fallback; `ultraface`, `ppocr-det`, `migan-pipeline-v2` on multi-threaded CPU) behind `rustAb.nativeAi` (default `true`).

#### Track 4 — In-App A/B (`flyer-engine.exe`, `node scripts/bench/bench-rust-ab.mjs`, 2026-12-12)
| Workload | A: WebView2 (`onnxruntime-web`) | B: Rust (`ort`) | Speedup | Parity |
|---|---:|---:|---:|---|
| 12-photo import + `ultraface` faces | 1,180 ms (12 faces) | **1,076 ms** (12 faces) | **1.10×** | 12/12 faces |
| 12-photo `u2netp` subject masks | 4,857 ms (`webgpu`) | **1,846 ms** (`ort-directml`) | **2.63×** | **`meanDiff = 0`** |
| `ppocr-det` Find text (Clean…) | 936 ms (1 box) | **201 ms** (1 box) | **4.66×** | 1/1 box |
| `migan-pipeline-v2` AI inpaint 640×480 | 2,474 ms | **798 ms** | **3.10×** | identical |

### Stage C — Measured 2026-12-12 (`poster` 270×360 thumbnails on 36 BRAILLE photos, Windows ARM64)
Standalone prototype (`tiny-skia 0.11` + `cosmic-text 0.12` + `rayon` + `flyer-imaging` `grain`, per-thread `FontSystem` with shipped fonts):

| Workload | A: Konva (WebView2) | B: Rust (`tiny-skia` + `rayon`) | Speedup |
|---|---:|---:|---:|
| 138 `poster` thumbnails (PNG) | ~3.0 s *(est. from 17.7 s / 802)* | **82 ms** (0.6 ms/thumb; single-thread 248 ms) | **~36×** |
| **802 thumbnails (PNG)** | **17.7 s** | **331 ms (0.33 s)** *(+ 602 ms pre-decode = 0.93 s)* | **53×** (19× incl. decode) |
| **802 thumbnails (JPEG q=85, 33 KB avg)** | **17.7 s** | **427 ms (0.43 s)** | **41×** |

**Stage C Verdict: MASSIVE SPEED WIN (Go for gallery thumbnails if willing to match Konva styling).** Cuts the single biggest user wait in the app from **17.7 s → < 1 s**. Trade-off: medium–high implementation effort to match all Konva styling details (duotone, outline, arc text, starburst, tape, exact line wrapping) across all 15 templates; keeping Konva for the interactive editor and full-res export limits drift risk to gallery thumbnails only.
