# Plan: faster face detection on the CPU

Status: **done 2026-11-22 (option A, worker pool)**; see `on-hold-plan.md` §1 for the measurements. The text below is the original plan.

## Where things stand
- Face detection: UltraFace-320 (~1 MB) on onnxruntime-web, WASM, **1 thread**, on the main thread (`src/lib/faces.ts`). It runs once per photo at import (three passes: direct, stepped downscale, and a contrast-stretch retry only if both find nothing). Results are saved in the project.
- **Measured** 2026-11-21 (BRAILLE e2e, this dev PC: ARM64 running WebView2/Edge): 26 photos import in 3.4 s, of which faces take 2.3 s (≈ 90 ms per photo, slowest 0.7 s). Building and rendering the 588-flyer batch takes 34 s.
- So threads would save ~1.5 s per 26-photo import. **On hold** until imports get much bigger (100+ photos) or slower PCs show a problem. Batch rendering comes first (`batch-plan.md` part B).

## Two ways to use more cores

### Option A (recommended when needed): a pool of workers, one photo each
- Run 2–4 **Web Workers**, each with its own **single-threaded** ONNX session. Import detects several photos at once.
- **No cross-origin isolation needed**, because each worker is single-threaded. So no COOP/COEP headers, and no risk to fonts, blob URLs, project assets or the offline guard.
- The UI stays responsive: detection leaves the main thread.
- Changes:
  - `src/lib/faceWorker.ts`: loads `onnxruntime-web/wasm`, creates the session, answers `{ bitmap, w, h } → faces`. ImageBitmap is transferable.
  - `faces.ts`: `detectFaces` sends work to a small pool (size `min(4, navigator.hardwareConcurrency - 1)`, at least 1) and keeps the same results. Pre-processing (downscale, stretch) moves into the worker with the same code.
  - `importImageFiles` / the folder import: import photos **concurrently** (`Promise.all` with a limit equal to the pool size) instead of one by one. Asset order stays the file order.
  - CSP already allows `worker-src 'self' blob:`.
- Memory: about 10–20 MB per session. 4 workers is fine.
- Expected: about 2.5–3.5× faster detection on a 4+ core PC. Decode and analysis parallelise too, because they run per photo.

### Option B: one session with 4 threads (needs cross-origin isolation)
- Set `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`:
  - Tauri v2 `app.security.headers` in `tauri.conf.json`;
  - `vite.config.ts` `server.headers` / `preview.headers` for dev and e2e.
- `ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency)` only when `self.crossOriginIsolated`, else 1.
- The threaded build `ort-wasm-simd-threaded.*` is **already shipped** in `public/ort/`.
- Risks: everything the page loads must be same-origin or CORP-marked (fonts, `/ort/`, model, blob URLs, assets read through Rust). One missed resource breaks silently. Smaller images gain less, because thread overhead is per inference.
- Only better than A for a single photo (for example the editor's "re-detect faces"). Not worth the header risk now.

## Checks for either option
- **Same faces:** the BRAILLE e2e compares the faces found against the saved ones (same boxes within 1%). Fail on any difference.
- **Timing:** the "import timing" line in the BRAILLE e2e log, before and after. Keep only if detection gets ≥ 2× faster.
- **Offline guard:** the desktop e2e (all requests local) still passes.
- **Desktop:** run the desktop e2e on the installed x64 build and on native ARM64.

## When to do it
Any of these: imports of 100+ photos, a user reporting a slow import, or a slower test PC (clean-VM checks in `installer-plan.md`) showing more than ~5 s for 26 photos.
