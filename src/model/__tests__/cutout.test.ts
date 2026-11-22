import { describe, expect, it } from 'vitest';
import { cutoutAlpha } from '../effects/cutout';

const frame = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) });
// 4 × 4 mask: left half band (255), right half background (0).
const mask = { width: 4, height: 4, data: new Uint8Array([255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0]) };
const alpha = (f: ReturnType<typeof frame>, x: number, y: number) => f.data[(y * f.width + x) * 4 + 3];

describe('cut-out', () => {
  it('keeps the band, clears the background, soft only at the edge', () => {
    const f = frame(40, 10);
    cutoutAlpha(f, mask, { x: 0, y: 0, w: 1, h: 1 });
    expect(alpha(f, 2, 5)).toBe(255);
    expect(alpha(f, 37, 5)).toBe(0);
    const edge = alpha(f, 20, 5);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
  });

  it('follows the crop: the right half of the photo is all background', () => {
    const f = frame(20, 10);
    cutoutAlpha(f, mask, { x: 0.6, y: 0, w: 0.4, h: 1 });
    expect(Math.max(...Array.from({ length: 20 }, (_, x) => alpha(f, x, 5)))).toBe(0);
  });
});
