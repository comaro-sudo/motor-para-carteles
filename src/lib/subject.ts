/**
 * Subject mask at import (subject-detection-plan.md): U²-Net small (u2netp, 4.6 MB, Apache-2.0) on
 * ONNX Runtime Web (WASM, CPU), like the face detector. Output: a SUBJECT_W × SUBJECT_H grid of 0–1
 * "how much this cell is the band" (people + instruments), stored in `analysis.subject`.
 * Best effort: when the model can't run, the photo simply has no mask.
 */
import type { InferenceSession } from 'onnxruntime-web/wasm';
import { SUBJECT_H, SUBJECT_W } from '../model/subject';

const SIZE = 320;
let session: Promise<InferenceSession | null> | null = null;
let ortModule: typeof import('onnxruntime-web/wasm') | null = null;

async function getSession(): Promise<InferenceSession | null> {
  session ??= (async () => {
    try {
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = '/ort/';
      ort.env.wasm.numThreads = 1; // no cross-origin isolation in the webview (face-threads-plan.md)
      ort.env.logLevel = 'error';
      ortModule = ort;
      return await ort.InferenceSession.create('/models/u2netp.onnx', { executionProviders: ['wasm'], logSeverityLevel: 3 });
    } catch (e) {
      console.warn('Subject detection unavailable:', e);
      return null;
    }
  })();
  return session;
}

/** The subject grid of an image (row-major, SUBJECT_W × SUBJECT_H, 0–1, 2 decimals), or undefined. */
export async function detectSubject(src: CanvasImageSource, w: number, h: number): Promise<number[] | undefined> {
  const s = await getSession();
  if (!s || !ortModule) return undefined;
  const c = new OffscreenCanvas(SIZE, SIZE);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  // U²-Net input: RGB / max, then ImageNet mean/std, CHW.
  let max = 1;
  for (let i = 0; i < data.length; i += 4) max = Math.max(max, data[i], data[i + 1], data[i + 2]);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const x = new Float32Array(3 * SIZE * SIZE);
  for (let p = 0; p < SIZE * SIZE; p++) for (let ch = 0; ch < 3; ch++) x[ch * SIZE * SIZE + p] = (data[p * 4 + ch] / max - mean[ch]) / std[ch];
  const out = await s.run({ [s.inputNames[0]]: new ortModule.Tensor('float32', x, [1, 3, SIZE, SIZE]) });
  const y = out[s.outputNames[0]].data as Float32Array;
  let mn = Infinity;
  let mx = -Infinity;
  for (const v of y) (mn = Math.min(mn, v)), (mx = Math.max(mx, v));
  const span = Math.max(1e-6, mx - mn);
  // Average into the grid (the 320×320 map is the whole image, stretched).
  const grid: number[] = [];
  for (let gy = 0; gy < SUBJECT_H; gy++)
    for (let gx = 0; gx < SUBJECT_W; gx++) {
      const x0 = Math.floor((gx * SIZE) / SUBJECT_W);
      const x1 = Math.floor(((gx + 1) * SIZE) / SUBJECT_W);
      const y0 = Math.floor((gy * SIZE) / SUBJECT_H);
      const y1 = Math.floor(((gy + 1) * SIZE) / SUBJECT_H);
      let sum = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) (sum += (y[yy * SIZE + xx] - mn) / span), n++;
      grid.push(Math.round((sum / Math.max(1, n)) * 100) / 100);
    }
  return grid;
}
