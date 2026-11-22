import { describe, expect, it } from 'vitest';
import { cutoutAlpha } from '../effects/cutout';

const frame = (w: number, h: number, grey = (_x: number) => 255) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = grey(x);
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
};
// 4 × 4 mask: left half band (255), right half background (0).
const mask = { width: 4, height: 4, data: new Uint8Array([255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0]) };
const alpha = (f: ReturnType<typeof frame>, x: number, y: number) => f.data[(y * f.width + x) * 4 + 3];

describe('cut-out', () => {
  it('keeps the band, clears the background, soft only at the edge', () => {
    const f = frame(40, 10);
    cutoutAlpha(f, mask, { x: 0, y: 0, w: 1, h: 1 }, { refine: false });
    expect(alpha(f, 2, 5)).toBe(255);
    expect(alpha(f, 37, 5)).toBe(0);
    const edge = alpha(f, 20, 5);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
  });

  it('follows the crop: the right half of the photo is all background', () => {
    const f = frame(20, 10);
    cutoutAlpha(f, mask, { x: 0.6, y: 0, w: 0.4, h: 1 }, { refine: false });
    expect(Math.max(...Array.from({ length: 20 }, (_, x) => alpha(f, x, 5)))).toBe(0);
  });

  it('the refined edge moves to the photo’s own edge (dark band, light wall from x = 34)', () => {
    // The mask says the band ends at x = 40 (of 80); the photo says it ends at x = 34.
    const grey = (x: number) => (x < 34 ? 30 : 220);
    const plain = frame(80, 40, grey);
    const refined = frame(80, 40, grey);
    cutoutAlpha(plain, mask, { x: 0, y: 0, w: 1, h: 1 }, { refine: false });
    cutoutAlpha(refined, mask, { x: 0, y: 0, w: 1, h: 1 });
    expect(alpha(refined, 37, 20)).toBeLessThan(alpha(plain, 37, 20) - 60); // wall pixels drop out
    expect(alpha(refined, 20, 20)).toBe(255); // inside the band stays solid
    expect(alpha(refined, 70, 20)).toBe(0);
  });
});
