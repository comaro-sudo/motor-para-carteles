import { describe, expect, it } from 'vitest';
import { makeAsset } from '../doc';
import { facesFit, mirrorCrop, mirroredFaces, needsMirror } from '../mirror';
import { coverCrop, photoBox, type BuildCtx } from '../templates/common';
import type { Asset, Crop } from '../types';

// Four members side by side in a square photo (like the 213 Quintas shot).
const FOUR: Crop[] = [
  { x: 0.13, y: 0.25, w: 0.08, h: 0.09 },
  { x: 0.33, y: 0.2, w: 0.08, h: 0.09 },
  { x: 0.6, y: 0.24, w: 0.08, h: 0.09 },
  { x: 0.83, y: 0.24, w: 0.08, h: 0.09 },
];
const POSTER = 1440 / 1080;

describe('_mirrors photos', () => {
  it('only photos flatter than the poster frame need one', () => {
    expect(needsMirror(makeAsset({ width: 1440, height: 1440 }))).toBe(true);
    expect(needsMirror(makeAsset({ width: 4160, height: 2774 }))).toBe(true);
    expect(needsMirror(makeAsset({ width: 1080, height: 1440 }))).toBe(false);
    expect(needsMirror(makeAsset({ width: 1440, height: 1440, mirrorOf: 'x' }))).toBe(false);
  });

  it('faces move to the middle third', () => {
    const f = mirroredFaces([{ x: 0.2, y: 0.3, w: 0.1, h: 0.3 }])[0];
    expect(f.x).toBe(0.2);
    expect(f.w).toBe(0.1);
    expect(f.y).toBeCloseTo(1.3 / 3);
    expect(f.h).toBeCloseTo(0.1);
  });

  it('a normal portrait crop of a square group photo loses members; the mirror crop keeps them all', () => {
    const plain = coverCrop(1, POSTER, FOUR);
    expect(facesFit(plain, FOUR)).toBe(false);
    const m = mirrorCrop(1, POSTER, FOUR);
    expect(m.x).toBe(0);
    expect(m.w).toBe(1);
    expect(facesFit(m, mirroredFaces(FOUR))).toBe(true);
    // The whole original (middle third) stays in view; the mirrored parts only fill the margins.
    expect(m.y).toBeLessThanOrEqual(1 / 3 + 1e-9);
    expect(m.y + m.h).toBeGreaterThanOrEqual(2 / 3 - 1e-9);
    // Window height = the frame's shape on an image three times as tall.
    expect(m.h).toBeCloseTo(POSTER / 3);
  });

  it('above the original, only the empty space over the heads; the rest of the extra height goes below', () => {
    // Heads high in a wide photo: the window can't reach far above without showing upside-down members.
    const high: Crop[] = FOUR.map((f) => ({ ...f, y: 0.12 }));
    const m = mirrorCrop(0.67, 1.2, high);
    const above = 1 / 3 - m.y; // mirrored part above the original
    const below = m.y + m.h - 2 / 3;
    expect(above).toBeLessThanOrEqual((0.12 - 0.09 * 0.6) / 3 + 1e-9);
    expect(below).toBeGreaterThan(above);
  });

  it('a crop inside the middle third uses the original', () => {
    const strip = mirrorCrop(1, 0.3, FOUR);
    expect(strip.y).toBeGreaterThanOrEqual(1 / 3);
  });

  it('photoBox uses the _mirrors asset only when the faces do not fit', () => {
    const photo: Asset = { ...makeAsset({ width: 1440, height: 1440, analysis: { faces: FOUR } as Asset['analysis'] }), id: 'p', mirrorId: 'm' };
    const mirror: Asset = { ...makeAsset({ width: 1440, height: 4320 }), id: 'm', mirrorOf: 'p' };
    const ctx = {
      artboard: { width: 1080, height: 1440 },
      photo,
      assets: { p: photo, m: mirror },
      style: { treatment: 'color' },
    } as unknown as BuildCtx;
    const tall = photoBox(ctx, { x: 0, y: 0, w: 1080, h: 1440 })!;
    expect(tall.assetId).toBe('m');
    // A wide strip shows everyone from the original itself.
    const strip = photoBox(ctx, { x: 0, y: 0, w: 1080, h: 400 })!;
    expect(strip.assetId).toBe('p');
    // No companion → the original, as before.
    const without = photoBox({ ...ctx, photo: { ...photo, mirrorId: undefined } } as BuildCtx, { x: 0, y: 0, w: 1080, h: 1440 })!;
    expect(without.assetId).toBe('p');
  });
});

describe('making the companion only when it can be used', () => {
  it('needs faces that a normal crop for the tallest frame would cut', async () => {
    const { mirrorUseful } = await import('../mirror');
    const square = (faces?: Crop[]) => makeAsset({ width: 1440, height: 1440, analysis: faces ? ({ faces } as Asset['analysis']) : undefined });
    expect(mirrorUseful(square(FOUR), POSTER)).toBe(true);
    expect(mirrorUseful(square(), POSTER)).toBe(false); // no faces: the mirror is never used
    expect(mirrorUseful(square([{ x: 0.45, y: 0.3, w: 0.1, h: 0.1 }]), POSTER)).toBe(false); // one face in the middle fits
    expect(mirrorUseful(makeAsset({ width: 1080, height: 1440, analysis: { faces: FOUR } as Asset['analysis'] }), POSTER)).toBe(false); // already tall
  });

  it('filters wall-poster faces outside the subject mask to prevent unnecessary mirror', async () => {
    const { memberFaces, mirrorUseful } = await import('../mirror');
    const drummer = { x: 0.45, y: 0.4, w: 0.15, h: 0.15 };
    const posterFace = { x: 0.05, y: 0.1, w: 0.08, h: 0.08 };
    // Subject mask covering only the drummer in the center (x: 0.35 to 0.65)
    const subject = Array.from({ length: 24 * 32 }, (_, i) => {
      const x = (i % 24) / 24;
      return x >= 0.35 && x <= 0.65 ? 1 : 0;
    });
    const asset = makeAsset({
      width: 1440,
      height: 1440,
      analysis: { faces: [drummer, posterFace], subject } as Asset['analysis'],
    });
    expect(memberFaces([drummer, posterFace], asset)).toEqual([drummer]);
    // With only drummer face in the center, mirrorUseful is false!
    expect(mirrorUseful(asset, POSTER)).toBe(false);
  });
});
