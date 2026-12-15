# Handoff 2026-12-13: Rust Analysis Fix, Full A/B Benchmarks (Stages A/B/C), and Phase 3 Native ONNX (`ort`)

For Claude (next session). Read `CLAUDE.md` first. Everything below is **uncommitted** on top of `7bef308` (`origin/main`); commit only when the user asks, and **never add a `Co-Authored-By: Claude` trailer** (user preference).

---

## 1. What Was Completed Since `docs/handoffs/handoff-2026-12-12-analysis-parity.md`

### A. Fixed Rust Colour-Bucket Bug + Doc Corrections
- **Root cause in `src-tauri/src/imaging.rs`:** `d / (1.0 - (2.0 * l - 1.0).abs())` differed by **1 ULP** from `src/model/color.ts`'s `d / (2 - max - min)` right on the `s = 0.25` bucket threshold (e.g. `RGB(200, 222, 201)` in `WhatsApp 11.55.20` gave `0.25000000000000006` > 0.25 in TS vs `0.25` in Rust, dropping 21 green pixels from bucket 4).
- Updated `rgb_to_hsl` and `hsl_to_rgb` in `src-tauri/src/imaging.rs` to match `src/model/color.ts` operation-for-operation and added `imaging::tests::rgb_to_hsl_matches_typescript_bucket_edges`.
- **38-photo BRAILLE parity after fix:** palette match **30/38 → 36/38**, tie flags **35/38 → 36/38** (the only 2 remaining diffs are near-tied buckets within a few JPEG-decode pixels); `size`, `bg`, `content`, `palN`, `mean`, `blown` all **38/38**; sharpness max diff **0.247%**, grid ≤ **0.01**, levels ≤ **0.001**.
- Corrected the superseded "JPEG/YUV draw path" notes to the verified **GPU-backed canvas vs CPU source** explanation in `docs/plans/performance/analysis-parity-plan.md`, `docs/plans/performance/rust-port-plan.md`, and `src/lib/assets.ts`.

### B. Full A/B Plan & Benchmark Harness (Stages A, B, and C)
- Created 3 linked A/B plans:
  - `docs/plans/performance/rust-ab-plan.md` (master 7-track plan + all measured results)
  - `docs/plans/performance/rust-ab-stage-b-onnx.md` (Phase 3 ONNX `ort` plan + results)
  - `docs/plans/performance/rust-ab-stage-c-renderer.md` (parallel Rust thumbnail renderer plan + results)
- Added runtime A/B switches in `src/lib/rustAb.ts` (exposed on `window.__flyer.ab`) and an in-app desktop benchmark runner `scripts/bench/bench-rust-ab.mjs` (connects to release `flyer-engine.exe` over WebView2 CDP on all 38 BRAILLE photos).

#### Complete Measured A/B Scorecard (Windows ARM64, BRAILLE dataset)
| Stage / Track | Workload | A: Now (TS / WebView2) | B: Rust | Speedup | Status / Default |
|---|---|---:|---:|---:|---|
| **A · Track 1** | `grain` (1080×1440) | **13.4 ms** | 22.9 ms (WASM) | **0.59×** | Disabled (`wasmGrit: false`) |
| **A · Track 1** | `paper + folds` (1080×1440) | **93.0 ms** | 127.7 ms (WASM) | **0.73×** | Disabled (`wasmGrit: false`) |
| **A · Track 1** | `cutoutAlpha` + refine (1080×1440) | 115.0 ms | **61.6 ms** (WASM) | **1.87×** | **Enabled** (`wasm: true`, bit-exact) |
| **A · Track 1** | `cutoutAlpha` + refine (270×360) | 6.5 ms | **3.7 ms** (WASM) | **1.76×** | **Enabled** (`wasm: true`, bit-exact) |
| **A · Track 1** | `patchFill` 160×72 tag (1600×1200) | 1,076.5 ms | **662.6 ms** (WASM) | **1.62×** | **Enabled** (`wasm: true`, bit-exact) |
| **A · Track 2** | 38-photo BRAILLE folder import | **4.62 s** (3.32 s earlier) | 7.10 s (5.12 s earlier) | **0.65×** | Disabled (`nativeImport: false`) |
| **A · Track 2** | 6 `_mirrors` companions | **0.74 s** | 2.85 s | **0.26×** | Disabled (`nativeMirror: false`) |
| **A · Track 3** | A5 300 dpi RGB PDF | 0.1 ms | 9.8 ms *(incl. IPC+disk)* | ~1× | **Enabled** (`nativeRgbPdf: true`) |
| **B · Track 4** | 12-photo import + `ultraface` faces | 1,180 ms (12 faces) | **1,076 ms** (12 faces) | **1.10×** | **Built & Enabled** (`nativeAi: true`) |
| **B · Track 4** | 12-photo `u2netp` subject masks | 4,857 ms (`webgpu`) | **1,846 ms** (`ort-directml`) | **2.63×** | **Built & Enabled** (`meanDiff = 0`) |
| **B · Track 4** | `ppocr-det` Find text (`Clean…`) | 936 ms (1 box) | **201 ms** (1 box) | **4.66×** | **Built & Enabled** (1/1 box) |
| **B · Track 4** | `migan-pipeline-v2` inpaint 640×480 | 2,474 ms | **798 ms** | **3.10×** | **Built & Enabled** |
| **C · Track 6** | **802 thumbnails (270×360)** *(prototype)* | **17.7 s** (Konva) | **0.33 s PNG / 0.43 s JPEG** *(+0.60 s decode)* | **41×–53×** | **Prototype only** (scratch, not in repo) |

### C. Built & Verified Phase 3 / Stage B: Native ONNX Inference (`src-tauri/src/ai.rs`)
- Added `ort = "2.0.0-rc.15"` to `src-tauri/Cargo.toml` (`features = ["directml"]` on Windows; default CPU on non-Windows).
- Implemented `src-tauri/src/ai.rs` (`AiState` managed by Tauri, lazy per-model `Mutex<Option<Session>>`, models loaded from Tauri's embedded `app.asset_resolver().get("models/<file>")` with disk fallback in dev/tests — 100% offline):
  - `ai_subject_mask` + `ai_subject_backend`: `u2netp.onnx` on DirectML GPU with automatic multi-threaded CPU fallback.
  - `ai_ultraface`: `ultraface-RFB-320.onnx` on multi-threaded CPU.
  - `ai_ppocr_det`: `ppocr-det.onnx` on multi-threaded CPU.
  - `ai_migan_inpaint`: `migan-pipeline-v2.onnx` on multi-threaded CPU.
- Wired desktop frontend (`src/lib/backend.ts`, `subject.ts`, `faceDetect.ts`, `faces.ts`, `ai.ts`, `rustAb.ts`, `main.tsx`) with `rustAb.nativeAi = true` and transparent fallback to `onnxruntime-web` workers in browser mode or on error.

---

## 2. Verification Status (All Green)
- `npx tsc --noEmit -p .` — **0 errors**
- `npx vitest run` — **292/292 passed** (27 files, 1 perf file skipped)
- `crates/flyer-imaging`: `cargo test --release` — **3/3 passed**
- `src-tauri`: `cargo test --lib` — **21/21 passed** (incl. `ai::tests::u2netp_and_ultraface_run_natively` and `imaging::tests::rgb_to_hsl_matches_typescript_bucket_edges`)
- `npm run test:e2e` (generator) — **passed**
- `npm run test:e2e:features` — **passed**
- `npm run test:e2e:braille` — **passed** (802 flyers, 0 cut members, 0 overlapping text blocks, 8 `-c2` second-colour versions visually checked)
- `npx tauri build --no-bundle` + `npm run test:e2e:desktop` — **19/19 passed** (`ep: "ort-directml"`, 58 flyers in **1.9 s** vs 4.6 s previously, offline guard clean with 212 local requests, 0 page errors)
- `node scripts/bench/bench-rust-ab.mjs` — **passed** (Tracks 1–4 measured inside release `flyer-engine.exe`)

---

## 3. Open Items & Things to Check Before Committing / Releasing
1. **NSIS installer packaging for `DirectML.dll`:** `ort-sys` copies `DirectML.dll` (17.59 MB) next to `src-tauri/target/release/flyer-engine.exe`, so `test:e2e:desktop` uses DirectML automatically. Before running `npm run release` / NSIS bundle, ensure `DirectML.dll` is included in `tauri.conf.json` (e.g. `bundle.resources` or `externalBin`) so installed builds also get DirectML (if missing, `ai.rs` falls back cleanly to `ort-cpu`, which is still ~2× faster than WebGPU).
2. **Decide whether to keep or remove Phase 2 (`src-tauri/src/imaging.rs`):** `nativeImport` and `nativeMirror` are currently `false` by default (0.65× and 0.26× vs WebView2 GPU). Ask the user if they want to keep `imaging.rs` behind `rustAb` for future A/B or delete it (and drop `browser_resize.rs` / `image` / `rayon` deps if not needed for Stage C) before committing.
3. **Optional — Stage C (Parallel Rust gallery thumbnails):** The standalone `tiny-skia` + `cosmic-text` + `rayon` prototype in scratch rendered **802 `poster` thumbnails at 270×360 in 0.33 s (PNG) / 0.43 s (JPEG)** vs Konva's **17.7 s** (**41×–53× faster**). Plan is in `docs/plans/performance/rust-ab-stage-c-renderer.md`; ask the user whether to build it or commit Phases 1, 3, and 4 first.
4. **Move finished handoffs:** Once committed, move `docs/handoffs/handoff-2026-12-12-rust-port.md` and `docs/handoffs/handoff-2026-12-12-analysis-parity.md` into `docs/handoffs/` per `docs/README.md`.

---

## 4. Reminders & User Constraints
- **No Claude co-author trailer** in any git commit.
- **No commit/push** until the user explicitly asks.
- **Never delete or overwrite** user files under `reference/test-shows/braille/output/`.
- **Keep `src/model/` pure TS** (no DOM, no WASM/Tauri imports); raw filesystem paths must never cross Tauri IPC.
- **Windows ARM64 / PowerShell 5.1:** use `; if ($LASTEXITCODE -eq 0) { ... }` instead of `&&`; `tsconfig.json` has no `@types/node`; `CLAUDE.md` is gitignored.
