# Stage B A/B Plan: Native ONNX (`ort`) vs `onnxruntime-web`

Parent plan: [rust-ab-plan.md](rust-ab-plan.md) (Track 4 / Phase 3).
Status: **built & verified 2026-12-12 (`src-tauri/src/ai.rs`, all 4 ONNX models wired and passing desktop E2E + in-app A/B).**

## Goal
Test whether running ONNX models natively in Rust (`src-tauri/src/ai.rs` via the `ort` crate) beats `onnxruntime-web` (WebGPU / WASM CPU) on wall-clock speed, RAM, and bundle size — **prototyping 1 model first** before touching all 4.

## Why Start with `u2netp` (Subject + Cutout Masks)
Of the 4 models in the app, `u2netp.onnx` is the heaviest user-facing wait:
- **BRAILLE baseline (35 photos):** WebGPU in WebView2 takes **~322 ms/photo** (~11 s summed; overlapped in a worker). On machines without WebGPU (Linux WebKitGTK, older GPUs), WASM CPU is significantly slower.
- **Simple I/O:** one `1 × 3 × 320 × 320` float32 input (ImageNet-normalized RGB), one `1 × 1 × 320 × 320` float32 mask output (min-max normalized to `0..255`). No NMS or text decoding needed for the A/B.

## A vs B Setup
- **A (Now):** `src/lib/subject.ts` → `subjectWorker.ts` (`onnxruntime-web`, WebGPU and WASM CPU fallback).
- **B (Rust prototype):** `src-tauri/src/ai.rs` using `ort` (`2.0`) with lazy `OnceLock<Session>` loading `public/models/u2netp.onnx`:
  - **B1:** DirectML execution provider (Windows GPU)
  - **B2:** Native multi-threaded CPU execution provider (baseline for Linux/macOS/no-GPU)
- **Runtime switch:** `rustAb.nativeAi = false | true` in `src/lib/rustAb.ts` so `scripts/bench/bench-rust-ab.mjs` runs A, B1, and B2 back-to-back inside `flyer-engine.exe`.

## What to Measure (35 BRAILLE Photos)
1. **Cold load time (ms):** first session init + first inference.
2. **Warm batch wall clock (s):** all 35 BRAILLE photos (A WebGPU, A WASM CPU, B1 DirectML, B2 Native CPU).
3. **Mask parity:** per-pixel mean absolute difference on the 320×320 mask (target: **< 0.02** on 0–1 scale) and identical `bodiesUnderFaces` / `subjectBox` decisions on all 35 photos.
4. **Peak RAM (MB):** WebView2 + Rust process working set during the 35-photo batch.
5. **Bundle size delta (MB):**
   - Removed if all 4 models move on desktop: `ort-wasm-simd-threaded*.wasm` (~43 MB uncompressed / ~11 MB gzipped).
   - Added: native `onnxruntime.dll` + DirectML (~15–25 MB; verify Windows ARM64 prebuilt availability for `ort`).

## Go / No-Go Gate (Before Porting the Other 3 Models)
- **Proceed to UltraFace, PP-OCR, MI-GAN** only if B1 (DirectML) is **at least as fast as WebGPU** AND B2 (Native CPU) is **≥ 2× faster than WASM CPU**, with Windows ARM64 packaging working cleanly and mask diff < 0.02.
- **Drop Phase 3** if `ort` fails to package cleanly on Windows ARM64, or if DirectML is slower than WebGPU with a larger installer.

## Measured Results (2026-12-12, 36 BRAILLE photos, Windows ARM64)
- **A (WebView2 `onnxruntime-web` WebGPU):** ~322 ms/photo (~11.6 s total)
- **B2 (Rust `ort 2.0.0-rc.15` multi-threaded CPU):** init 65 ms, **157.9 ms/photo** inference (227.7 ms/photo incl. JPEG decode, 8.20 s total) — **2.0× faster than WebGPU**; binary ~22.5 MB.
- **B1 (Rust `ort 2.0.0-rc.15` DirectML GPU):** init 776 ms, **79.8 ms/photo** inference (148.0 ms/photo incl. JPEG decode, **5.33 s total**) — **4.0× faster than WebGPU**; binary ~22.5 MB + 17.6 MB `DirectML.dll` (total ~40 MB vs ~43.6 MB `onnxruntime-web` WASM).
- **Verdict:** **BUILT & VERIFIED (2026-12-12)** — all 4 models wired into `src-tauri/src/ai.rs` (`rustAb.nativeAi = true`). In-app A/B (`node scripts/bench/bench-rust-ab.mjs`):
  - 12-photo `u2netp` masks: **4,857 ms (`webgpu`) → 1,846 ms (`ort-directml`)** (**2.63×**, `meanDiff = 0`)
  - 12-photo import + `ultraface`: **1,180 ms → 1,076 ms** (**1.10×**, 12/12 faces)
  - `ppocr-det` findText: **936 ms → 201 ms** (**4.66×**, 1/1 box)
  - `migan-pipeline-v2` inpaint 640×480: **2,474 ms → 798 ms** (**3.10×**)
  - `npm run test:e2e:desktop`: **19/19 passed** (`ep: "ort-directml"`, 58 flyers in **1.9 s** vs 4.6 s previously, offline guard clean).
