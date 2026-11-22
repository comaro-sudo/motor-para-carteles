import { describe, expect, it } from 'vitest';
import { newDoc } from '../doc';
import { snap, snapTargets } from '../snap';

const ab = newDoc().artboard; // 1080 × 1440, safe 54

describe('snapping', () => {
  it('a box near the centre snaps its centre to the artboard centre, with a guide', () => {
    const s = snap({ x: 437, y: 600, w: 200, h: 100 }, snapTargets(ab, []), 6);
    expect(s.dx).toBe(3); // centre 537 → 540
    expect(s.guidesX).toEqual([540]);
    expect(s.dy).toBe(0); // nothing within 6 px vertically
    expect(s.guidesY).toEqual([]);
  });

  it('edges snap to the safe area and to other layers', () => {
    const t = snapTargets(ab, [{ x: 300, y: 900, w: 400, h: 80 }]);
    const s = snap({ x: 58, y: 984, w: 100, h: 50 }, t, 6);
    expect(s.dx).toBe(-4); // left 58 → safe 54
    expect(s.dy).toBe(-4); // top 984 → other layer's bottom 980
  });

  it('nothing within the threshold → no move', () => {
    const s = snap({ x: 100, y: 100, w: 37, h: 23 }, snapTargets(ab, []), 2);
    expect(s).toEqual({ dx: 0, dy: 0, guidesX: [], guidesY: [] });
  });
});
