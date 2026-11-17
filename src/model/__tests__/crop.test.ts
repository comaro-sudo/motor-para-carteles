import { describe, expect, it } from 'vitest';
import { coverCrop } from '../templates/common';
import type { Crop } from '../types';

const centre = (c: Crop) => ({ x: c.x + c.w / 2, y: c.y + c.h / 2 });
const inside = (outer: Crop, inner: Crop) =>
  inner.x >= outer.x - 1e-9 && inner.y >= outer.y - 1e-9 && inner.x + inner.w <= outer.x + outer.w + 1e-9 && inner.y + inner.h <= outer.y + outer.h + 1e-9;

describe('coverCrop aims for faces', () => {
  it('portrait photo into a wide strip keeps the faces in view', () => {
    const face = { x: 0.4, y: 0.62, w: 0.12, h: 0.09 }; // a face low in the photo
    const c = coverCrop(1.33, 0.36, [face]);
    expect(inside(c, face)).toBe(true);
    expect(c.w).toBeCloseTo(1);
  });

  it('wide photo into a tall frame centres the face horizontally', () => {
    const face = { x: 0.78, y: 0.2, w: 0.1, h: 0.15 };
    const c = coverCrop(0.56, 1.33, [face]);
    expect(inside(c, face)).toBe(true);
    expect(Math.abs(centre(c).x - (face.x + face.w / 2))).toBeLessThan(0.2);
  });

  it('a band of three: the window holds all of them when it can', () => {
    const faces = [
      { x: 0.2, y: 0.3, w: 0.1, h: 0.08 },
      { x: 0.45, y: 0.28, w: 0.1, h: 0.08 },
      { x: 0.7, y: 0.32, w: 0.09, h: 0.07 },
    ];
    const c = coverCrop(1.33, 1.0, faces);
    for (const f of faces) expect(inside(c, f)).toBe(true);
  });

  it('ignores tiny background faces', () => {
    const main = { x: 0.1, y: 0.1, w: 0.2, h: 0.15 };
    const crowd = { x: 0.85, y: 0.8, w: 0.02, h: 0.02 };
    const c = coverCrop(1.33, 0.6, [main, crowd]);
    expect(inside(c, main)).toBe(true);
  });

  it('without faces: the old rule (upper-middle for tall photos)', () => {
    const c = coverCrop(1.5, 1.0);
    expect(c.x).toBe(0);
    expect(c.y).toBeCloseTo((1 - 1 / 1.5) * 0.35);
  });

  it('never leaves the image', () => {
    for (const face of [{ x: 0, y: 0, w: 0.05, h: 0.05 }, { x: 0.95, y: 0.95, w: 0.05, h: 0.05 }]) {
      for (const [s, f] of [[1.33, 0.4], [0.5, 1.33], [1, 1]] as const) {
        const c = coverCrop(s, f, [face]);
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.x + c.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(c.y + c.h).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });
});
