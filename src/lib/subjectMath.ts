/** u2netp pre/post-processing, shared by the worker and tests (no DOM). */
import { SUBJECT_H, SUBJECT_W } from '../model/subject';

export const SIZE = 320;

/** RGBA 320×320 → U²-Net input: RGB / max, then ImageNet mean/std, CHW float32. */
export function preprocess(data: Uint8ClampedArray): Float32Array {
  let max = 1;
  for (let i = 0; i < data.length; i += 4) max = Math.max(max, data[i], data[i + 1], data[i + 2]);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const x = new Float32Array(3 * SIZE * SIZE);
  for (let p = 0; p < SIZE * SIZE; p++) for (let ch = 0; ch < 3; ch++) x[ch * SIZE * SIZE + p] = (data[p * 4 + ch] / max - mean[ch]) / std[ch];
  return x;
}

/** The 320×320 output map → min-max normalised, averaged into the SUBJECT_W × SUBJECT_H grid (2 decimals). */
export function maskToGrid(y: Float32Array): number[] {
  let mn = Infinity;
  let mx = -Infinity;
  for (const v of y) (mn = Math.min(mn, v)), (mx = Math.max(mx, v));
  const span = Math.max(1e-6, mx - mn);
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

/** The full mask as bytes (SIZE × SIZE, 0–255, min–max normalised), for the cut-out (background removal). */
export function maskToBytes(y: Float32Array): Uint8Array {
  let mn = Infinity;
  let mx = -Infinity;
  for (const v of y) (mn = Math.min(mn, v)), (mx = Math.max(mx, v));
  const span = Math.max(1e-6, mx - mn);
  const out = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(((y[i] - mn) / span) * 255);
  return out;
}
