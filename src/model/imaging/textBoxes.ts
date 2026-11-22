/**
 * Text detection post-processing (image clean-up M3): the PP-OCR "DB" detector outputs a probability
 * map (1 = text) at its input size. Pixels over `thresh` form text kernels (shrunk text lines); each
 * connected kernel becomes a box grown back by 0.8 × its height (a little past the letters: an
 * inpainting model continues any edge left on the mask's border) ("unclip") and returned as fractions
 * of the image. Pure, unit-tested.
 */
import type { Crop } from '../types';

export function textBoxes(prob: Float32Array, w: number, h: number, thresh = 0.3, minPixels = 20): Crop[] {
  const seen = new Uint8Array(w * h);
  const out: Crop[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || prob[start] <= thresh) continue;
    seen[start] = 1;
    stack.push(start);
    let n = 0;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    let score = 0;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      n++;
      score += prob[i];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) if (j >= 0 && !seen[j] && prob[j] > thresh) (seen[j] = 1), stack.push(j);
    }
    // Small specks and weak blobs are noise.
    if (n < minPixels || score / n < 0.5) continue;
    const g = (y1 - y0 + 1) * 0.8;
    const bx0 = Math.max(0, x0 - g);
    const by0 = Math.max(0, y0 - g);
    const bx1 = Math.min(w, x1 + 1 + g);
    const by1 = Math.min(h, y1 + 1 + g);
    out.push({ x: bx0 / w, y: by0 / h, w: (bx1 - bx0) / w, h: (by1 - by0) / h });
  }
  // Biggest first (headlines and captions before small print).
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}

/** Detector input size: longest side `max` (default 960), both sides multiples of 32. */
export function detectorSize(width: number, height: number, max = 960): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(width, height));
  return { w: Math.max(32, Math.round((width * s) / 32) * 32), h: Math.max(32, Math.round((height * s) / 32) * 32) };
}
