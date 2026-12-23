import type { MaskPixels } from '../model/effects/cutout';
import type { Rect } from '../model/faceLayout';
import type { Snapped } from '../model/snap';
import type { Crop } from '../model/types';
import { rustAb } from './rustAb';

export interface PixelsLike {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

interface ImagingWasmExports {
  memory: WebAssembly.Memory;
  wasm_alloc(len: number): number;
  wasm_free(ptr: number, len: number): void;
  wasm_alloc_f64(len: number): number;
  wasm_free_f64(ptr: number, len: number): void;
  wasm_grain(ptr: number, w: number, h: number, cellPx: number, strength: number, seed: number): void;
  wasm_paper(ptr: number, w: number, h: number, seed: number): void;
  wasm_folds(ptr: number, w: number, h: number, seed: number): void;
  wasm_cutout_alpha(
    framePtr: number,
    w: number,
    h: number,
    maskPtr: number,
    mw: number,
    mh: number,
    cx: number,
    cy: number,
    cw: number,
    ch: number,
    refine: number,
    lo: number,
    hi: number,
  ): void;
  wasm_patch_fill(ptr: number, w: number, h: number, boxesPtr: number, boxCount: number): number;
  wasm_undarken(ptr: number, w: number, h: number, hasKeep: number, kx: number, ky: number, kw: number, kh: number): void;
  wasm_key_flat_background(ptr: number, w: number, h: number, r: number, g: number, b: number, inner: number, outBox: number): void;
  wasm_key_gradient(ptr: number, w: number, h: number, softness: number): void;
  wasm_snap(buf: number, nOthers: number, threshold: number, out: number): void;
}

let wasm: ImagingWasmExports | null = null;
let loading: Promise<boolean> | null = null;

async function instantiateFromFetch(): Promise<WebAssembly.WebAssemblyInstantiatedSource> {
  const url = '/wasm/flyer_imaging.wasm';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  if (typeof WebAssembly.instantiateStreaming === 'function') {
    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('application/wasm')) {
      return WebAssembly.instantiateStreaming(res);
    }
  }
  return WebAssembly.instantiate(await res.arrayBuffer());
}

/**
 * Loads `flyer_imaging.wasm` once and caches its exports for synchronous filter calls.
 * Pass `bytes` directly in Node/Vitest; in the browser or Web Workers it fetches `/wasm/flyer_imaging.wasm`.
 * Returns `true` when WASM is ready, or `false` if unavailable (callers fall back to pure TypeScript).
 */
export function initImagingWasm(bytes?: Uint8Array | ArrayBuffer): Promise<boolean> {
  if (wasm) return Promise.resolve(true);
  if (bytes) {
    const src: BufferSource = bytes instanceof Uint8Array ? new Uint8Array(bytes) : bytes;
    return WebAssembly.instantiate(src)
      .then((res) => {
        const inst = 'instance' in res ? res.instance : res;
        wasm = inst.exports as unknown as ImagingWasmExports;
        return true;
      })
      .catch(() => false);
  }
  if (!loading) {
    loading = instantiateFromFetch()
      .then((res) => {
        wasm = res.instance.exports as unknown as ImagingWasmExports;
        return true;
      })
      .catch(() => {
        loading = null;
        return false;
      });
  }
  return loading;
}

export function isImagingWasmReady(): boolean {
  return wasm !== null;
}

function withPixelBuffer(img: PixelsLike, fn: (mod: ImagingWasmExports, ptr: number) => void): boolean {
  if (!rustAb.wasm || !rustAb.wasmGrit) return false;
  const mod = wasm;
  if (!mod) return false;
  const len = img.data.byteLength;
  if (len === 0) return true;
  const ptr = mod.wasm_alloc(len);
  try {
    new Uint8Array(mod.memory.buffer, ptr, len).set(img.data);
    fn(mod, ptr);
    // Re-read memory.buffer after the call in case Rust grew linear memory.
    img.data.set(new Uint8Array(mod.memory.buffer, ptr, len));
    return true;
  } finally {
    mod.wasm_free(ptr, len);
  }
}

export function runWasmGrain(imageData: PixelsLike, cellPx: number, strength: number, seed: number): boolean {
  return withPixelBuffer(imageData, (mod, ptr) => {
    mod.wasm_grain(ptr, imageData.width, imageData.height, cellPx, strength, seed >>> 0);
  });
}

export function runWasmPaper(imageData: PixelsLike, seed: number): boolean {
  return withPixelBuffer(imageData, (mod, ptr) => {
    mod.wasm_paper(ptr, imageData.width, imageData.height, seed >>> 0);
  });
}

export function runWasmFolds(imageData: PixelsLike, seed: number): boolean {
  return withPixelBuffer(imageData, (mod, ptr) => {
    mod.wasm_folds(ptr, imageData.width, imageData.height, seed >>> 0);
  });
}

export function runWasmCutoutAlpha(
  frame: PixelsLike,
  mask: MaskPixels,
  crop: Crop,
  refine = true,
  lo = 0.3,
  hi = 0.7,
): boolean {
  if (!rustAb.wasm) return false;
  const mod = wasm;
  if (!mod) return false;
  const flen = frame.data.byteLength;
  const mlen = mask.data.byteLength;
  if (flen === 0 || mlen === 0) return true;
  const fptr = mod.wasm_alloc(flen);
  const mptr = mod.wasm_alloc(mlen);
  try {
    new Uint8Array(mod.memory.buffer, fptr, flen).set(frame.data);
    new Uint8Array(mod.memory.buffer, mptr, mlen).set(mask.data);
    mod.wasm_cutout_alpha(
      fptr,
      frame.width,
      frame.height,
      mptr,
      mask.width,
      mask.height,
      crop.x,
      crop.y,
      crop.w,
      crop.h,
      refine ? 1 : 0,
      lo,
      hi,
    );
    frame.data.set(new Uint8Array(mod.memory.buffer, fptr, flen));
    return true;
  } finally {
    mod.wasm_free(mptr, mlen);
    mod.wasm_free(fptr, flen);
  }
}

export function runWasmPatchFill(image: PixelsLike, boxes: Crop[]): boolean {
  if (!rustAb.wasm) return false;
  const mod = wasm;
  if (!mod) return false;
  if (boxes.length === 0) return true;
  const len = image.data.byteLength;
  if (len === 0) return true;
  const ptr = mod.wasm_alloc(len);
  const f64Count = boxes.length * 4;
  const bptr = mod.wasm_alloc_f64(f64Count);
  try {
    new Uint8Array(mod.memory.buffer, ptr, len).set(image.data);
    const boxView = new Float64Array(mod.memory.buffer, bptr, f64Count);
    for (let i = 0; i < boxes.length; i++) {
      boxView[i * 4] = boxes[i].x;
      boxView[i * 4 + 1] = boxes[i].y;
      boxView[i * 4 + 2] = boxes[i].w;
      boxView[i * 4 + 3] = boxes[i].h;
    }
    const code = mod.wasm_patch_fill(ptr, image.width, image.height, bptr, boxes.length);
    if (code === 1) throw new Error('Select a smaller repair region (under 30% of the image).');
    if (code === 2) throw new Error('The mask needs some unselected surrounding texture.');
    if (code !== 0) throw new Error('No clean nearby patch found. Reduce the selection or use a duplicate.');
    image.data.set(new Uint8Array(mod.memory.buffer, ptr, len));
    return true;
  } finally {
    mod.wasm_free_f64(bptr, f64Count);
    mod.wasm_free(ptr, len);
  }
}

export function runWasmUndarken(image: PixelsLike, keep?: Crop): boolean {
  if (!rustAb.wasm || !rustAb.wasmClean) return false;
  const mod = wasm;
  if (!mod) return false;
  const len = image.data.byteLength;
  if (len === 0) return true;
  const ptr = mod.wasm_alloc(len);
  try {
    new Uint8Array(mod.memory.buffer, ptr, len).set(image.data);
    mod.wasm_undarken(ptr, image.width, image.height, keep ? 1 : 0, keep?.x ?? 0, keep?.y ?? 0, keep?.w ?? 0, keep?.h ?? 0);
    image.data.set(new Uint8Array(mod.memory.buffer, ptr, len));
    return true;
  } finally {
    mod.wasm_free(ptr, len);
  }
}

export function runWasmKeyFlatBackground(image: PixelsLike, bg: [number, number, number], inner = 8): Crop | null {
  if (!rustAb.wasm || !rustAb.wasmClean) return null;
  const mod = wasm;
  if (!mod) return null;
  const len = image.data.byteLength;
  if (len === 0) return { x: 0, y: 0, w: 1, h: 1 };
  const ptr = mod.wasm_alloc(len);
  const outPtr = mod.wasm_alloc_f64(4);
  try {
    new Uint8Array(mod.memory.buffer, ptr, len).set(image.data);
    mod.wasm_key_flat_background(ptr, image.width, image.height, bg[0], bg[1], bg[2], inner, outPtr);
    image.data.set(new Uint8Array(mod.memory.buffer, ptr, len));
    const box = new Float64Array(mod.memory.buffer, outPtr, 4);
    return { x: box[0], y: box[1], w: box[2], h: box[3] };
  } finally {
    mod.wasm_free_f64(outPtr, 4);
    mod.wasm_free(ptr, len);
  }
}

export function runWasmKeyGradient(image: PixelsLike, softness = 35): boolean {
  if (!rustAb.wasm || !rustAb.wasmClean) return false;
  const mod = wasm;
  if (!mod) return false;
  const len = image.data.byteLength;
  if (len === 0) return true;
  const ptr = mod.wasm_alloc(len);
  try {
    new Uint8Array(mod.memory.buffer, ptr, len).set(image.data);
    mod.wasm_key_gradient(ptr, image.width, image.height, softness);
    image.data.set(new Uint8Array(mod.memory.buffer, ptr, len));
    return true;
  } finally {
    mod.wasm_free(ptr, len);
  }
}

/** One scratch buffer kept between drag frames (input boxes + 6 result numbers), grown when needed. */
let snapBuf = { ptr: 0, len: 0 };

/** Artboard fields `snapTargets` reads. */
export interface SnapBoard {
  width: number;
  height: number;
  bleed: number;
  safe: { left: number; right: number; top: number; bottom: number };
}

/**
 * `snap(moving, snapTargets(ab, others), threshold)` in WebAssembly (Rust UI stage U2). Same numbers bit for bit;
 * returns null when the switch is off or the module isn't loaded, so the caller uses the TypeScript one.
 */
export function runWasmSnap(ab: SnapBoard, moving: Rect, others: Rect[], threshold: number, force = false): Snapped | null {
  if (!force && (!rustAb.wasm || !rustAb.wasmSnap)) return null;
  const mod = wasm;
  if (!mod) return null;
  const need = 11 + others.length * 4 + 6;
  if (snapBuf.len < need) {
    if (snapBuf.len) mod.wasm_free_f64(snapBuf.ptr, snapBuf.len);
    const len = Math.max(need, 256);
    snapBuf = { ptr: mod.wasm_alloc_f64(len), len };
  }
  const v = new Float64Array(mod.memory.buffer, snapBuf.ptr, need);
  v[0] = ab.width;
  v[1] = ab.height;
  v[2] = ab.bleed;
  v[3] = ab.safe.left;
  v[4] = ab.safe.right;
  v[5] = ab.safe.top;
  v[6] = ab.safe.bottom;
  v[7] = moving.x;
  v[8] = moving.y;
  v[9] = moving.w;
  v[10] = moving.h;
  let i = 11;
  for (const r of others) {
    v[i++] = r.x;
    v[i++] = r.y;
    v[i++] = r.w;
    v[i++] = r.h;
  }
  const outPtr = snapBuf.ptr + i * 8;
  mod.wasm_snap(snapBuf.ptr, others.length, threshold, outPtr);
  const o = new Float64Array(mod.memory.buffer, outPtr, 6);
  return { dx: o[0], dy: o[1], guidesX: o[2] ? [o[3]] : [], guidesY: o[4] ? [o[5]] : [] };
}
