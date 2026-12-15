# Handoff — Rust Port (Phases 1, 2 & 4) — 2026-12-12

## 1. Current Git State
- **Branch:** `main` at `7bef308` (`origin/main`, pushed to `https://github.com/comaro-sudo/motor-para-carteles`).
- **Uncommitted changes in working tree** (Phases 1, 2, and 4 of `docs/plans/performance/rust-port-plan.md` — ready to review and commit once the user asks):
  - **Modified:**
    - `crates/flyer-imaging/Cargo.toml`
    - `crates/flyer-imaging/src/lib.rs`
    - `crates/flyer-imaging/examples/bench.rs`
    - `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`
    - `src-tauri/src/files.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/print.rs`
    - `src/main.tsx`, `src/canvas/attrs.ts`, `src/lib/repairWorker.ts`
    - `src/lib/backend.ts`, `src/lib/assets.ts`, `src/lib/actions.ts`, `src/components/ShowDialog.tsx`
    - `package.json`, `docs/plans/performance/rust-port-plan.md`, `docs/done.md`
  - **Untracked:**
    - `public/wasm/flyer_imaging.wasm` (45.3 KB built binary)
    - `scripts/build/build-wasm.mjs`
    - `src/lib/imagingWasm.ts`
    - `src/lib/imagingWasm.test.ts`
    - `src-tauri/src/imaging.rs`

---

## 2. What Was Completed

### Phase 1 — Pixel-Heavy Imaging Kernels (`crates/flyer-imaging` → WebAssembly)
- **Rust crate (`crates/flyer-imaging/`):**
  - Ported `value_noise`, `paper`, and `folds` alongside existing `grain`, `cutout_alpha` (with He et al. guided-filter edge refinement), and `patch_fill`.
  - Added zero-dependency C-ABI WASM exports (`wasm32-unknown-unknown` target installed via `rustup`):
    - `wasm_alloc`, `wasm_free`, `wasm_alloc_f64`, `wasm_free_f64` (8-byte aligned for `Float64Array` box slices)
    - `wasm_grain`, `wasm_paper`, `wasm_folds`, `wasm_cutout_alpha`, `wasm_patch_fill` (returns `0` = Ok, `1` = >30% mask, `2` = no surrounding texture, `3` = no nearby patch)
  - Release profile in `Cargo.toml` (`opt-level = 3`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`, `crate-type = ["rlib", "cdylib"]`).
- **Build script:** `scripts/build/build-wasm.mjs` (`npm run build:wasm`) compiles `crates/flyer-imaging` for `wasm32-unknown-unknown` and copies to `public/wasm/flyer_imaging.wasm` (**45.3 KB**, no `wasm-pack` needed).
- **Frontend loader & wiring:**
  - `src/lib/imagingWasm.ts`: `initImagingWasm(bytes?)` loads `/wasm/flyer_imaging.wasm` once asynchronously (or accepts raw bytes in Node/Vitest) and exposes synchronous wrappers (`runWasmGrain`, `runWasmPaper`, `runWasmFolds`, `runWasmCutoutAlpha`, `runWasmPatchFill`). Always re-reads `memory.buffer` after `wasm_alloc` / kernel calls in case WASM linear memory grows, frees buffers in `finally`, and maps `wasm_patch_fill` error codes to the exact TS error messages.
  - `src/main.tsx`: kicks off `void initImagingWasm()` at startup and exposes `isImagingWasmReady` on `window.__flyer`.
  - `src/canvas/attrs.ts`: Konva `Grit` (`grain`, `folds`, `paper_folds`) and `Cutout` filters call WASM synchronously when ready and fall back transparently to pure TypeScript in `src/model/`.
  - `src/lib/repairWorker.ts`: `onmessage` is `async`, awaits `initImagingWasm()` on `'patch'` mode, and runs `runWasmPatchFill` with fallback to `patchFill`.
- **Parity & benchmarks:**
  - `src/lib/imagingWasm.test.ts` (6 tests): asserts **exact bit-for-bit equality** between WASM and TS for `grain`, `paper`, `folds`, `paper + folds`, `cutoutAlpha` (refined & unrefined with non-trivial crop), and `patchFill` (plus >30% error message).
  - Native Rust `paper + folds` (1080×1440): ~103 ms vs ~487 ms in TS (**4.7× faster**); `patch_fill`: **3.7–4.3× faster**.

### Phase 2 — Native Multi-Core Photo Import & `_mirrors` (`src-tauri/src/imaging.rs`)
- **Dependencies added to `src-tauri/Cargo.toml`:** `image = { version = "0.25", default-features = false, features = ["jpeg", "png", "webp", "gif"] }` and `rayon = "1"` (both MIT/Apache-2.0).
- **Rust module (`src-tauri/src/imaging.rs`):**
  - `process_photo_bytes`: decodes image, applies EXIF orientation (`ImageDecoder::orientation` + `DynamicImage::apply_orientation`), downscales to `MAX_SIDE = 2560` (`FilterType::CatmullRom`, PNG or JPEG q=92; leaves already-small unrotated images' bytes untouched), and computes full `PhotoAnalysis` (48×48 avg/palette/thirds, 160×160 background & content box, 12×16 brightness grid, Laplacian sharpness/blown/crushed/mean/levels, 9×8 dHash with deadZone=3).
  - `build_mirror_bytes`: builds 3×-tall mirrored image (flipped top + original middle + flipped bottom, with 0→50% black linear fade away from the joins) + computes its `PhotoAnalysis`.
  - **Security-preserving IPC commands** (registered in `src-tauri/src/lib.rs`, with `ProjectState::relink_path` helper in `src-tauri/src/files.rs`):
    - `import_folder_photos(indices: Vec<usize>)`: reads picked-folder photos by index in parallel via `rayon` (`spawn_blocking`), caches resized bytes in `ImportCache`, returns metadata + numeric tokens. Raw paths never cross IPC.
    - `take_imported_bytes(token: u64)`: pops and streams binary image bytes via `tauri::ipc::Response`.
    - `make_mirror_native(request)`: accepts raw image bytes + `x-mime` header, returns mirror metadata + token.
- **Desktop frontend integration (browser fallback preserved):**
  - `src/lib/backend.ts`: added `index?: number` on `FolderImage`, plus `importFolderPhotosNative`, `takeImportedBytes`, `makeMirrorNative`.
  - `src/lib/assets.ts`: added `importFolderImages(files)` (batch-imports raster photos via Rust when `inTauri`, then runs face detection in the worker pool; falls back to `importImageFile` in browser or for SVGs) and wired `makeMirrorAsset` / `rebuildMirrorPixels` to `makeMirrorNative` when `inTauri`.
  - `src/components/ShowDialog.tsx`: `fromFolder` and `addNewFromFolder` now call `importFolderImages`.

### Phase 4 — Unified RGB & CMYK PDF Export (`src-tauri/src/print.rs`)
- Factored shared `page_layout` helper (`MediaBox`, `BleedBox`, `TrimBox`, crop marks) used by both `rgb_pdf` (`0 0 0 RG` marks, `/DeviceRGB`, `/DCTDecode`) and `cmyk_pdf` (`0 0 0 1 K` marks, PDF/X-1a).
- Added `export_rgb_pdf` Tauri command (`src-tauri/src/print.rs`, registered in `src-tauri/src/lib.rs`), `backend.exportRgbPdf` (`src/lib/backend.ts`), and wired `actions.exportPdf` (`src/lib/actions.ts`) to use Rust on desktop while keeping `src/model/pdf.ts` for browser mode.

---

## 3. Verification Status
All of the following passed after the final edit:
- `crates/flyer-imaging`: `cargo test` — **2/2 passed**; `node scripts/build/build-wasm.mjs` — **45.3 KB** built cleanly.
- `src-tauri`: `cargo test --lib` — **17/17 passed** (2.60 s), including 3 new `imaging::tests` and `print::tests::rgb_pdf_structure`.
- TypeScript: `npx tsc --noEmit -p .` — **0 errors**.
- Unit tests: `npx vitest run` — **284/284 passed** (26 test files, 1 perf file skipped), including `src/lib/imagingWasm.test.ts` (6/6 bit-for-bit parity).
- Production build: `npm run build` — **passed** (1.05 s).
- Browser E2E:
  - `npm run test:e2e` (generator) — **passed**
  - `npm run test:e2e:features` (covers `repairWorker` patch fill + cutout/grain) — **passed**
  - `npm run test:e2e:from-folder` — **passed**
- **Not yet run:** `npm run test:e2e:desktop` (Tauri desktop E2E, which exercises `import_folder_photos`, `make_mirror_native`, and `export_rgb_pdf` end-to-end inside WebView2). Run this before tagging a desktop release.

---

## 4. What's Next / Open Items
1. **Commit & push Phases 1, 2, and 4** when the user asks (also run `npm run test:e2e:desktop` first if verifying the full Tauri binary).
2. **Phase 3 (optional, in `docs/plans/performance/rust-port-plan.md`):** Native ONNX inference via the `ort` crate for the 4 models (`ultraface-RFB-320.onnx`, `u2netp.onnx`, `ppocr-det.onnx`, `migan-pipeline-v2.onnx`). Medium–High risk because it requires native ONNX Runtime libraries (~15–25 MB) and Windows ARM64 / DirectML verification; mainly valuable when targeting Linux/macOS without WebGPU. Confirm with the user before starting.
3. **Optional perf follow-up:** If `patchFill` on very large repair regions still feels slow, apply the algorithmic improvement noted in `docs/plans/performance/rust-port-plan.md` (frontier priority queue + early-exit SSD) in both TS and `crates/flyer-imaging`.

---

## 5. Project Rules & User Preferences to Keep
- **No Claude contributor trailers:** Never add `Co-Authored-By: Claude ...` to commit messages (the user explicitly stripped Claude from git history).
- **No unrequested commits:** Wait for the user to ask before running `git commit` or `git push`.
- **Keep `src/model/` pure TS:** No DOM, no `fetch`, no WASM imports in `src/model/`; it stays fast to unit-test and serves as the deterministic fallback.
- **IPC security boundary:** Raw filesystem paths must never cross Tauri IPC (use numeric indices or validated `safe_name`s only).
- **Preserve user output samples:** Never delete or overwrite existing files under `reference/test-shows/braille/output/`.
- **Environment notes:** Windows on ARM64, PowerShell 5.1 (use `; if ($LASTEXITCODE -eq 0) { ... }` instead of `&&`), `tsconfig.json` has no `@types/node`, and `CLAUDE.md` is gitignored.
