import { describe, expect, it } from 'vitest';
import { makeAsset, makeImage } from '../doc';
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

  it('photoBox enables virtual 3×3 mirrorPad only when the faces do not fit', () => {
    const photo: Asset = { ...makeAsset({ width: 1440, height: 1440, analysis: { faces: FOUR } as Asset['analysis'] }), id: 'p' };
    const ctx = {
      artboard: { width: 1080, height: 1440 },
      photo,
      assets: { p: photo },
      style: { treatment: 'color' },
    } as unknown as BuildCtx;
    const tall = photoBox(ctx, { x: 0, y: 0, w: 1080, h: 1440 })!;
    expect(tall.assetId).toBe('p');
    expect(tall.mirrorPad).toBe(true);
    expect(tall.crop!.y).toBeLessThan(0);
    // A wide strip shows everyone from the original itself (no mirror padding needed).
    const strip = photoBox(ctx, { x: 0, y: 0, w: 1080, h: 400 })!;
    expect(strip.assetId).toBe('p');
    expect(strip.mirrorPad).toBeUndefined();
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

  it('keeps a smaller member behind the one the mask holds (dependientes, 2026-12-18)', async () => {
    const { memberFaces } = await import('../mirror');
    const guitarist = { x: 0.331, y: 0.255, w: 0.127, h: 0.12 };
    const drummer = { x: 0.774, y: 0.523, w: 0.077, h: 0.092 };
    const subject = Array.from({ length: 24 * 32 }, (_, i) => ((i % 24) / 24 >= 0.2 && (i % 24) / 24 <= 0.55 ? 1 : 0));
    const a = makeAsset({ width: 1440, height: 1440, analysis: { faces: [guitarist, drummer], subject } as Asset['analysis'] });
    expect(memberFaces([guitarist, drummer], a)).toHaveLength(2);
  });

  it('keeps members the mask missed when they line up with the band (busy wall; user 2026-11-24)', async () => {
    const { memberFaces, mirrorUseful } = await import('../mirror');
    // BRAILLE's 213 Quintas photo: four members in a row, the mask only found two (x 0.34 and 0.83).
    const row = [
      { x: 0.34, y: 0.21, w: 0.08, h: 0.1 },
      { x: 0.83, y: 0.26, w: 0.07, h: 0.09 },
      { x: 0.61, y: 0.27, w: 0.07, h: 0.09 },
      { x: 0.14, y: 0.29, w: 0.07, h: 0.08 },
    ];
    const subject = Array.from({ length: 24 * 32 }, (_, i) => {
      const x = (i % 24) / 24;
      return (x >= 0.3 && x <= 0.45) || x >= 0.78 ? 1 : 0;
    });
    const asset = makeAsset({ width: 1440, height: 1440, analysis: { faces: row, subject } as Asset['analysis'] });
    expect(memberFaces(row, asset)).toHaveLength(4);
    // All four can't fit a normal 3:4 crop of a square photo: the mirrored companion is made.
    expect(mirrorUseful(asset, POSTER)).toBe(true);
  });
});

describe('crops that cut off a band member (skipped in batches; user 2026-11-24)', () => {
  it('a tall photo with members at different heights cut by a wide strip; fine when the strip holds them', async () => {
    const { cropCutsFaces } = await import('../mirror');
    const { cutsFaces } = await import('../generator');
    const standing = { x: 0.2, y: 0.15, w: 0.12, h: 0.09 };
    const sitting = { x: 0.6, y: 0.62, w: 0.12, h: 0.09 };
    const photo = { ...makeAsset({ width: 1080, height: 1350, analysis: { faces: [standing, sitting] } as Asset['analysis'] }), id: 'tall' };
    const assets = { tall: photo };
    expect(cropCutsFaces({ assetId: 'tall', crop: { x: 0, y: 0.1, w: 1, h: 0.3 } }, assets)).toBe(true); // strip at the top
    expect(cropCutsFaces({ assetId: 'tall', crop: { x: 0, y: 0.1, w: 1, h: 0.65 } }, assets)).toBe(false);
    // One face always fits, so single-face photos are never skipped.
    const solo = { ...photo, id: 'solo', analysis: { ...photo.analysis!, faces: [standing] } };
    expect(cropCutsFaces({ assetId: 'solo', crop: { x: 0, y: 0.5, w: 1, h: 0.3 } }, { solo })).toBe(false);
    expect(cutsFaces({ assets, elements: [{ ...makeImage(photo, { bind: 'mainPhoto', crop: { x: 0, y: 0.1, w: 1, h: 0.3 } }), assetId: 'tall' }] })).toBe(true);
  });

  it('virtual 3×3 mirrorPad zooms into the band on wide strips without needing a pre-baked companion (BRAILLE 409-412)', async () => {
    const { wideMirrorUseful, mirrorCrop3x3, cropNeedsMirror, facesFit, subjectTop } = await import('../mirror');
    const drummer = { x: 0.774, y: 0.523, w: 0.077, h: 0.092 };
    const guitarist = { x: 0.35, y: 0.24, w: 0.1, h: 0.12 };
    // Subject mask reaches up to y=0.19 (guitarist's head, missed by UltraFace).
    const subject = Array.from({ length: 24 * 32 }, (_, i) => {
      const y = Math.floor(i / 24) / 32;
      return y >= 0.19 ? 0.9 : 0;
    });
    const photo: Asset = { ...makeAsset({ width: 716, height: 716, analysis: { faces: [drummer], subject } as Asset['analysis'] }), id: 'dep' };
    expect(wideMirrorUseful(photo, 0.37)).toBe(true);
    const crop = mirrorCrop3x3(1.0, 0.37, [drummer], subjectTop(photo));
    expect(cropNeedsMirror(crop)).toBe(true);
    // Zoomed in vertically (not full height) so the mirrored wings stay narrow.
    expect(crop.h).toBeLessThan(0.7);
    expect(crop.w).toBeLessThan(1.6);
    // Both original faces fit, while the mirrored drummer on the right stays off-frame.
    expect(facesFit(crop, [drummer, guitarist])).toBe(true);
    expect(crop.x + crop.w).toBeLessThan(1 + (1 - (drummer.x + drummer.w)));
    const ctx = {
      artboard: { presetId: 'ig-3x4', width: 1080, height: 1440, bleed: 0, safe: { top: 54, right: 54, bottom: 54, left: 54 }, background: '#000' },
      show: {} as BuildCtx['show'],
      assets: { dep: photo },
      photo,
      fonts: {} as BuildCtx['fonts'],
      style: { treatment: 'color', placement: 'inset', bg: '#000', fg: '#fff', accent: '#fff', duotone: ['#000', '#fff'], fontPairId: 'c', align: 'center', density: 'minimal' } as BuildCtx['style'],
      locale: 'es-MX',
      rng: () => 0.5,
      measure: () => 1,
    };
    const el = photoBox(ctx, { x: 54, y: 54, w: 972, h: 360 })!;
    expect(el.assetId).toBe('dep');
    expect(el.mirrorPad).toBe(true);
    expect(el.crop!.h).toBeLessThan(0.7);
    expect(facesFit(el.crop!, [drummer, guitarist])).toBe(true);
    // Tall frame (poster 4:3) with edge-to-edge faces also uses virtual 3×3 mirrorPad directly on original photo.
    const band = [
      { x: 0.05, y: 0.3, w: 0.1, h: 0.1 },
      { x: 0.85, y: 0.3, w: 0.1, h: 0.1 },
    ];
    const tallCrop = mirrorCrop3x3(1.0, 4 / 3, band);
    expect(cropNeedsMirror(tallCrop)).toBe(true);
    expect(tallCrop.x).toBe(0);
    expect(tallCrop.w).toBe(1);
    expect(tallCrop.y).toBeLessThan(0);
    expect(tallCrop.y + tallCrop.h).toBeGreaterThan(1);
    expect(facesFit(tallCrop, band)).toBe(true);
  });
});
