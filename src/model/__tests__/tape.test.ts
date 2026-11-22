import { describe, expect, it } from 'vitest';
import { makeAsset, makeImage } from '../doc';
import { boundsOf, facesInFrame, tapeFor, tapeStrips } from '../tape';

const W = 1080;
const photo = (faces: { x: number; y: number; w: number; h: number }[]) => ({
  ...makeAsset({ width: 1000, height: 1000, analysis: { avg: '#000000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0, faces } }),
  id: 'p',
});
const el = (a: ReturnType<typeof photo>) => ({ ...makeImage(a, { x: 0.2, y: 0.2, w: 0.5, aspect: 1 }), assetId: 'p' });

describe('masking tape', () => {
  it('one strip per corner, across the corner, the same every time', () => {
    const e = { ...el(photo([])), tape: { corners: ['tl' as const, 'br' as const], seed: 7 } };
    const s = tapeStrips(e, W);
    expect(s).toHaveLength(2);
    const fw = 0.5 * W;
    const [a, b] = s.map(boundsOf);
    // Each strip straddles its corner.
    expect(a.x).toBeLessThan(0);
    expect(a.x + a.w).toBeGreaterThan(0);
    expect(b.x).toBeLessThan(fw);
    expect(b.x + b.w).toBeGreaterThan(fw);
    expect(tapeStrips(e, W)).toEqual(s);
  });

  it('takes the top corners when no face is near them', () => {
    expect(tapeFor(el(photo([{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }])), photo([{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }]), W, 1)?.corners).toEqual(['tl', 'tr']);
  });

  it('moves away from faces at the corners, and gives up when every corner has one', () => {
    const topLeft = photo([{ x: 0, y: 0, w: 0.2, h: 0.2 }]);
    const t = tapeFor(el(topLeft), topLeft, W, 1)!;
    expect(t.corners).not.toContain('tl');
    const faces = facesInFrame(el(topLeft), topLeft, W);
    for (const s of tapeStrips({ ...el(topLeft), tape: t }, W).map(boundsOf)) for (const f of faces) expect(s.x > f.x + f.w || f.x > s.x + s.w || s.y > f.y + f.h || f.y > s.y + s.h).toBe(true);
    const everywhere = photo([{ x: 0, y: 0, w: 0.2, h: 0.2 }, { x: 0.8, y: 0, w: 0.2, h: 0.2 }, { x: 0, y: 0.8, w: 0.2, h: 0.2 }, { x: 0.8, y: 0.8, w: 0.2, h: 0.2 }]);
    expect(tapeFor(el(everywhere), everywhere, W, 1)).toBeUndefined();
  });
});
