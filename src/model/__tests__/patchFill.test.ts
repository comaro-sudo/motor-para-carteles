/** rust-ab-plan.md Track 5: the faster patch fill must give exactly the old result (and the same errors). */
import { describe, expect, it } from 'vitest';
import { patchFill } from '../imaging/repair';
import type { Crop } from '../types';
import { patchFillReference } from './patchFillReference';

/** Photo-like RGBA image: gradients, texture and noise (deterministic). */
function img(W: number, H: number, seed = 1, flat = false) {
  const data = new Uint8ClampedArray(W * H * 4);
  let s = seed;
  for (let i = 0; i < W * H; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const x = i % W, y = Math.floor(i / W);
    const n = flat ? 0 : (s >>> 24) & 31;
    data[i * 4] = (x * 3 + n + 40 * Math.sin(y * 0.11)) & 255;
    data[i * 4 + 1] = (y * 2 + (n >> 1) + 30 * Math.cos(x * 0.07)) & 255;
    data[i * 4 + 2] = (100 + ((x ^ y) & 63) + n) & 255;
    data[i * 4 + 3] = 255;
  }
  return { data, width: W, height: H };
}

const cases: { name: string; W: number; H: number; boxes: Crop[]; flat?: boolean }[] = [
  { name: 'small tag', W: 400, H: 300, boxes: [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }] },
  { name: 'tall strip', W: 320, H: 400, boxes: [{ x: 0.3, y: 0.2, w: 0.03, h: 0.4 }] },
  { name: 'two boxes', W: 400, H: 300, boxes: [{ x: 0.1, y: 0.1, w: 0.08, h: 0.08 }, { x: 0.6, y: 0.55, w: 0.12, h: 0.05 }] },
  { name: 'at the edge', W: 300, H: 300, boxes: [{ x: 0, y: 0.4, w: 0.07, h: 0.1 }] },
  { name: 'corner', W: 300, H: 240, boxes: [{ x: 0.9, y: 0.88, w: 0.1, h: 0.12 }] },
  { name: 'flat picture (many ties)', W: 300, H: 200, boxes: [{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }], flat: true },
];

describe('patch fill: faster, same pixels', () => {
  for (const c of cases)
    it(c.name, () => {
      const a = img(c.W, c.H, 7, c.flat);
      const b = img(c.W, c.H, 7, c.flat);
      patchFillReference(a, c.boxes);
      patchFill(b, c.boxes);
      expect(b.data).toEqual(a.data);
    }, 120000); // the old version is the slow one

  it('same errors', () => {
    const big = [{ x: 0, y: 0, w: 0.8, h: 0.8 }];
    expect(() => patchFill(img(100, 100), big)).toThrow(/smaller repair region/);
    expect(() => patchFillReference(img(100, 100), big)).toThrow(/smaller repair region/);
  });
});
