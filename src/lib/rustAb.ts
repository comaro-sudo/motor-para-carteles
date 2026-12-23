/**
 * Runtime A/B switches for comparing TypeScript/WebView2 vs Rust implementations
 * (docs/plans/performance/rust-ab-plan.md) inside the same app binary. All default to `true`.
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
  /** Round 2 R1: face fingerprints with SFace on native `ort` (YuNet + alignment stay in the face worker): 4.75×, bit-identical (rust-ab-round-2-plan.md). */
  nativeFaceIds: boolean;
  /**
   * Per model under `nativeAi` (U0b, rust-ui-port-plan.md, 2026-12-15: native only where its output is identical
   * to the web path): find text (PP-OCR) 39/39 identical, 1.6× → on. Faces (UltraFace) 25/39 and not faster,
   * band masks (u2netp) 37/39 (values off by 1), inpaint (MI-GAN) 0/4 (pixels off by 1) → off.
   */
  nativeFaces: boolean;
  nativeMasks: boolean;
  nativeText: boolean;
  nativeInpaint: boolean;
  /** Pose model (RTMO-s, member heads) on native `ort` instead of the web worker: off until the A/B shows identical heads. */
  nativeHeads: boolean;
  /** Instrument model (D-FINE small, crowd photos) on native `ort` instead of the web worker: off until the A/B shows identical instruments. */
  nativeInstruments: boolean;
  /**
   * Thumbnails, PNG exports and PDF pictures drawn by the editor's own code in several workers, on CPU canvases
   * (rust-ui-port-plan.md §4e). Pixels differ slightly from the GPU ones drawn before 2026-12-18.
   */
  workerRender: boolean;
  /** Rust UI stage U2: editor snapping per drag frame in WebAssembly (`snap.rs`) instead of `src/model/snap.ts`. */
  wasmSnap: boolean;
  /** Rust UI stage U3: the model in WebAssembly (`crates/flyer-model`); phase 1 = opening and saving `.flyer` projects. */
  wasmModel: boolean;
}

export const rustAb: RustAbFlags = {
  wasm: true,
  wasmGrit: false,
  nativeImport: false,
  nativeMirror: false,
  nativeRgbPdf: false, // off 2026-12-15 (U0b): TS is faster (1 ms vs 14 ms); bytes now identical after the endstream fix
  nativeAi: true,
  nativeThumbs: false, // off 2026-12-15: 0/60 pixel-identical to Konva (U0, rust-ui-port-plan.md); back on when one renderer (U1) makes them identical
  wasmClean: true,
  nativeExport: false, // off 2026-12-15: same reason (user rule: A/B winners need identical outputs)
  nativeFaceIds: true,
  nativeFaces: false,
  nativeMasks: true, // user exception 2026-12-18: 37/39 identical (2 differ by one level), first batch about twice as fast
  nativeText: true,
  nativeInpaint: false,
  nativeHeads: false,
  nativeInstruments: false,
  workerRender: true, // user OK'd the comparison 2026-12-18
  wasmSnap: false,
  wasmModel: false,
};

export function setRustAb(patch: Partial<RustAbFlags>): RustAbFlags {
  Object.assign(rustAb, patch);
  return { ...rustAb };
}
