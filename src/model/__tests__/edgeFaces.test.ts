/** Edge face search geometry (docs/plans/faces/edge-faces-plan.md). */
import { describe, expect, it } from 'vitest';
import { addTileFaces, cutFaces, edgeWindows, fromMirrorPad, MIRROR_PAD, fromWindow, newEdgeFaces } from '../edgeFaces';

const netScale = (w: number, h: number) => Math.min(320 / w, 240 / h);

describe('edgeWindows', () => {
  for (const [name, w, h] of [['portrait', 1920, 2560], ['square', 2000, 2000], ['landscape', 2560, 1440]] as const)
    it(`${name}: every window is shown twice as large, they stay inside and cover all four edges`, () => {
      const wins = edgeWindows(w, h, 2);
      for (const t of wins) {
        expect(netScale(t.w * w, t.h * h) / netScale(w, h)).toBeGreaterThan(1.99);
        expect(Math.min(t.x, t.y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(t.x + t.w, t.y + t.h)).toBeLessThanOrEqual(1 + 1e-9);
      }
      for (let i = 0; i <= 50; i++) {
        const p = i / 50;
        for (const [x, y] of [[0, p], [1, p], [p, 0], [p, 1]])
          expect(wins.some((t) => x >= t.x - 1e-9 && x <= t.x + t.w + 1e-9 && y >= t.y - 1e-9 && y <= t.y + t.h + 1e-9)).toBe(true);
      }
    });
  it('a full-height strip would gain nothing on a portrait photo (why these are windows)', () => {
    expect(netScale(0.3 * 1920, 2560)).toBeCloseTo(netScale(1920, 2560), 9);
  });
});

describe('newEdgeFaces', () => {
  const f = (x: number, y: number, score = 0.9, s = 0.1) => ({ box: { x, y, w: s, h: s }, score });
  it('keeps faces near an edge, not central ones', () => {
    expect(newEdgeFaces([f(0, 0.5), f(0.45, 0.45)], [], 0.6).map((r) => r.box.x)).toEqual([0]);
  });
  it('drops known faces, duplicates from overlapping windows and low scores', () => {
    expect(newEdgeFaces([f(0, 0.5), f(0.01, 0.51, 0.8), f(0.9, 0.2), f(0, 0.1, 0.4)], [{ x: 0.89, y: 0.2, w: 0.11, h: 0.1 }], 0.6)).toEqual([f(0, 0.5)]);
  });
  it('maps a window box back to the photo', () => {
    expect(fromWindow({ x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 })).toEqual({ x: 0.75, y: 0.5, w: 0.25, h: 0.25 });
  });
});
describe('addTileFaces', () => {
  const b = (x: number, s = 0.1) => ({ x, y: 0.3, w: s, h: s });
  const found = (x: number, score = 0.9, s = 0.1) => ({ box: b(x, s), score });
  it('adds only what the detector missed and keeps its boxes as they were', () => {
    const known = [b(0.1)];
    const r = addTileFaces(known, [found(0.11, 0.99), found(0.6)], 0.75);
    expect(r.faces).toEqual([b(0.1), b(0.6)]);
    expect(addTileFaces(known, [found(0.11, 0.99)], 0.75).faces).toBe(known);
  });
  it('works when the detector found nobody (punkis 4 (1))', () => {
    expect(addTileFaces([], [found(0.2), found(0.7, 0.8, 0.2)], 0.75).faces).toEqual([b(0.7, 0.2), b(0.2)]);
  });
  it('ignores weak finds, tiny background faces and crowds', () => {
    expect(addTileFaces([b(0.1)], [found(0.6, 0.7), found(0.8, 0.9, 0.04)], 0.75).added).toEqual([]);
    const crowd = Array.from({ length: 7 }, (_, i) => b(i * 0.12));
    expect(addTileFaces(crowd, [found(0.9)], 0.75).faces).toBe(crowd);
  });
});

describe('faces cut by the edge (punkis 2)', () => {
  // A photo box as the detector would report it on the extended photo.
  const padded = (x: number, y: number, w: number, h: number) => {
    const k = 1 + 2 * MIRROR_PAD;
    return { x: (x + MIRROR_PAD) / k, y: (y + MIRROR_PAD) / k, w: w / k, h: h / k };
  };
  it('keeps only the part of a half-mirrored face that is in the photo', () => {
    const b = fromMirrorPad(padded(-0.12, 0.7, 0.24, 0.2))!;
    expect(b.x).toBe(0);
    expect(b.w).toBeCloseTo(0.12, 9);
    expect(fromMirrorPad(padded(-0.2, 0.3, 0.15, 0.15))).toBeUndefined(); // a copy, wholly in the mirror
  });
  it('returns cut faces, not whole ones, known ones or weak finds', () => {
    const cut = { box: padded(-0.12, 0.7, 0.24, 0.2), score: 0.8 };
    const whole = { box: padded(0.05, 0.1, 0.1, 0.1), score: 0.9 };
    expect(cutFaces([cut, whole], [], 0.75)).toHaveLength(1);
    expect(cutFaces([cut], [{ x: 0, y: 0.7, w: 0.12, h: 0.2 }], 0.75)).toEqual([]);
    expect(cutFaces([{ ...cut, score: 0.6 }], [], 0.75)).toEqual([]);
  });
  it('the mirrored copy is hidden, never the real half face', async () => {
    const { copyBoxes } = await import('../mirror');
    const crop = { x: -0.3, y: 0, w: 1.3, h: 1 };
    const boxes = copyBoxes(crop, [{ x: 0, y: 0.7, w: 0.12, h: 0.2 }], 'all');
    expect(boxes).toHaveLength(1);
    expect(boxes[0].x + boxes[0].w).toBeLessThanOrEqual(0); // never over the real half face
  });
});

describe("don't mirror a side where the edge cuts a face (punkis 2, house layout)", () => {
  const faces = [
    { x: 0.746, y: 0.58, w: 0.248, h: 0.28 },
    { x: 0.317, y: 0, w: 0.146, h: 0.15 },
  ];
  const cut = [{ x: 0, y: 0.67, w: 0.146, h: 0.262 }];
  it('the photo ends at that side and every member stays whole', async () => {
    const { cutSides, facesFit, safeMirrorCrop3x3 } = await import('../mirror');
    expect(cutSides(cut)).toEqual({ left: true, right: false, top: false, bottom: false });
    const old = safeMirrorCrop3x3(4 / 3, 0.855, faces, 0, { hideCopies: 'all' })!;
    expect(old.x).toBeLessThan(-0.05); // the mirrored half face
    const c = safeMirrorCrop3x3(4 / 3, 0.855, faces, 0, { hideCopies: 'all', noMirror: cutSides(cut) })!;
    expect(c.x).toBeCloseTo(0, 9);
    expect(c.x + c.w).toBeLessThanOrEqual(1.35 + 1e-9);
    expect((c.h * (4 / 3)) / c.w).toBeCloseTo(0.855, 6); // still the frame's shape
    expect(facesFit(c, faces)).toBe(true);
  });
  it('no safe crop when both sides are cut, or when the rest is too wide', async () => {
    const { safeMirrorCrop3x3 } = await import('../mirror');
    expect(safeMirrorCrop3x3(4 / 3, 0.855, faces, 0, { hideCopies: 'all', noMirror: { left: true, right: true } })).toBeUndefined();
    expect(safeMirrorCrop3x3(4 / 3, 0.5, faces, 0, { hideCopies: 'all', noMirror: { left: true } })).toBeUndefined();
  });
  it('a cut face the crop does not show changes nothing (passer-by above the strip, BRAILLE 217/218)', async () => {
    const { safeCropAtEdges, safeMirrorCrop3x3 } = await import('../mirror');
    const row = [{ x: 0.25, y: 0.3, w: 0.1, h: 0.08 }, { x: 0.65, y: 0.5, w: 0.1, h: 0.08 }];
    const plain = safeMirrorCrop3x3(1.5, 0.5, row, 0.28, { hideCopies: 'all' })!;
    expect(plain.x).toBeLessThan(0);
    expect(plain.y).toBeGreaterThan(0.1);
    expect(safeCropAtEdges(1.5, 0.5, row, 0.28, [{ x: 0, y: 0, w: 0.1, h: 0.07 }])).toEqual(plain);
    expect(safeCropAtEdges(4 / 3, 0.855, faces, 0, cut)!.x).toBeCloseTo(0, 9); // punkis 2 still ends at her side
  });
  it('tall frames extend on the other side only', async () => {
    const { safeMirrorCrop3x3 } = await import('../mirror');
    const mid = [{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }];
    expect(safeMirrorCrop3x3(1, 1.33, mid, 0.3, { hideCopies: 'all', noMirror: { top: true } })!.y).toBeCloseTo(0, 9);
    const up = safeMirrorCrop3x3(1, 1.33, mid, 0.3, { hideCopies: 'all', noMirror: { bottom: true } })!;
    expect(up.y + up.h).toBeCloseTo(1, 9);
  });
});
