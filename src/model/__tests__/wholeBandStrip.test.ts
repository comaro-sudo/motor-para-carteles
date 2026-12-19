import { describe, expect, it } from 'vitest';
import { showsSideDoubles, wholeBandStrip } from '../wholeBandStrip';

const STRIP = (1440 * 0.4) / 1080;
const face = (x: number, y: number, w = 0.1, h = 0.08) => ({ x, y, w, h });

describe('set-times strip without doubled people', () => {
  it('sees copies at either side, not the real faces', () => {
    const f = [face(0.1, 0.3)];
    expect(showsSideDoubles({ x: 0, y: 0.2, w: 1, h: 0.4 }, f)).toBe(false);
    expect(showsSideDoubles({ x: -0.05, y: 0.2, w: 1.1, h: 0.4 }, f)).toBe(false); // wing too narrow to reach the copy
    expect(showsSideDoubles({ x: -0.3, y: 0.2, w: 1.3, h: 0.4 }, f)).toBe(true);
    expect(showsSideDoubles({ x: 0, y: 0.2, w: 1.3, h: 0.4 }, [face(0.8, 0.3)])).toBe(true);
    expect(showsSideDoubles({ x: -0.3, y: 0.6, w: 1.3, h: 0.4 }, f)).toBe(false); // above the crop
  });

  it('shows every member, inside the photo, undistorted, at any spread of heights', () => {
    for (const aspect of [0.67, 1, 1.333, 1.78])
      for (const low of [0.2, 0.45, 0.7, 0.9]) {
        const faces = [face(0.02, 0.1), face(0.85, low)];
        const r = wholeBandStrip(aspect, STRIP, faces);
        if (!r) continue;
        expect(r.width).toBeGreaterThan(0);
        expect(r.width).toBeLessThanOrEqual(1);
        expect(r.crop.y).toBeGreaterThanOrEqual(0);
        expect(r.crop.y + r.crop.h).toBeLessThanOrEqual(1 + 1e-9);
        for (const f of faces) {
          expect(f.y).toBeGreaterThanOrEqual(r.crop.y);
          expect(f.y + f.h).toBeLessThanOrEqual(r.crop.y + r.crop.h + 1e-9);
        }
        expect(showsSideDoubles(r.crop, faces)).toBe(false);
        expect((r.crop.h * aspect) / r.crop.w).toBeCloseTo(STRIP / r.width, 6); // photo pixels keep their shape
      }
  });

  it('fills the strip when the band fits, and has no answer without faces', () => {
    expect(wholeBandStrip(1.333, STRIP, [face(0.4, 0.3)])?.width).toBe(1);
    expect(wholeBandStrip(1.333, STRIP, [])).toBeUndefined();
  });
});
