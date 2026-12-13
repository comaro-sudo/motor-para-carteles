/**
 * Runtime A/B switches for comparing TypeScript/WebView2 vs Rust implementations
 * (docs/plans/rust-ab-plan.md) inside the same app binary. All default to `true`.
 */
export interface RustAbFlags {
  /** Phase 1: WebAssembly pixel kernels (`cutoutAlpha` 1.6–1.7×, `patchFill` 1.8×). */
  wasm: boolean;
  /** Phase 1: WebAssembly grit filters (`grain` 0.60×, `paper+folds` 0.74× — off by default after Stage A A/B). */
  wasmGrit: boolean;
  /** Phase 2: Native Rust folder photo import (0.65× vs GPU WebView2 — off by default after Stage A A/B). */
  nativeImport: boolean;
  /** Phase 2: Native Rust 3×-tall `_mirrors` (0.26× vs GPU WebView2 — off by default after Stage A A/B). */
  nativeMirror: boolean;
  /** Phase 4: Native Rust RGB PDF writer in `print.rs`. */
  nativeRgbPdf: boolean;
  /** Phase 3: Native Rust ONNX inference via `ort` (DirectML + multi-threaded CPU) in `ai.rs`. */
  nativeAi: boolean;
  /** Stage C: Parallel Rust gallery thumbnail renderer (`tiny-skia` + `cosmic-text` + `rayon`) in `thumbs.rs`. */
  nativeThumbs: boolean;
  /** Stage D Track 1: WebAssembly clean-up kernels (`keyFlatBackground`, `undarken`, `keyGradient`). */
  wasmClean: boolean;
  /** Stage D Track 2: Parallel Rust full-resolution batch PNG export in `thumbs.rs`. */
  nativeExport: boolean;
}

export const rustAb: RustAbFlags = {
  wasm: true,
  wasmGrit: false,
  nativeImport: false,
  nativeMirror: false,
  nativeRgbPdf: true,
  nativeAi: true,
  nativeThumbs: true,
  wasmClean: true,
  nativeExport: true,
};

export function setRustAb(patch: Partial<RustAbFlags>): RustAbFlags {
  Object.assign(rustAb, patch);
  return { ...rustAb };
}
