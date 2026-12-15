/** docs/plans/mirror/mirror-guards-plan.md: the guarded 3×3 mirror never shows a copy of a face. */
import { describe, expect, it } from 'vitest';
import {
  copyBoxes,
  cropCutsBand,
  cropNeedsMirror,
  facesFit,
  floorBlurBoxes,
  MAX_SIDE_MIRROR,
  mirrorCoordSafe,
  mirrorCrop3x3,
  mirrorShowsCopies,
  safeMirrorCrop3x3,
} from '../mirror';
import { makeAsset } from '../doc';
import { coverCrop, photoBox, type BuildCtx } from '../templates/common';
import type { Asset, Crop, FlyerDoc, Recipe } from '../types';

const STORY = 16 / 9;
const POSTER = 4 / 3;

/** BRAILLE 213 Quintas (square, four members against graffiti), face boxes read off the photo. */
const quintas: Crop[] = [
  { x: 0.13, y: 0.28, w: 0.09, h: 0.09 },
  { x: 0.34, y: 0.21, w: 0.09, h: 0.1 },
  { x: 0.61, y: 0.27, w: 0.09, h: 0.09 },
  { x: 0.83, y: 0.27, w: 0.09, h: 0.09 },
];

describe('mirrorShowsCopies', () => {
  it('a crop inside the photo never shows copies', () => {
    expect(mirrorShowsCopies({ x: 0, y: 0, w: 1, h: 1 }, quintas)).toBe(false);
  });
  it('sees the upside-down copy above the heads', () => {
    expect(mirrorShowsCopies({ x: 0, y: -0.5, w: 1, h: 1.5 }, quintas)).toBe(true);
  });
  it('sees the reflected faces below', () => {
    // Faces end at y ≈ 0.37, so their reflection starts at 2 − 0.37 − margin ≈ 1.61.
    expect(mirrorShowsCopies({ x: 0, y: 0, w: 1, h: 1.55 }, quintas)).toBe(false);
    expect(mirrorShowsCopies({ x: 0, y: 0, w: 1, h: 1.7 }, quintas)).toBe(true);
  });
  it('sees a sideways copy of an edge member', () => {
    const edge = [{ x: 0.03, y: 0.3, w: 0.1, h: 0.1 }];
    expect(mirrorShowsCopies({ x: -0.2, y: 0.2, w: 1.2, h: 0.3 }, edge)).toBe(true);
    expect(mirrorShowsCopies({ x: -0.005, y: 0.2, w: 1.005, h: 0.3 }, edge)).toBe(false);
  });
});

describe('safeMirrorCrop3x3: today’s good cases stay the same', () => {
  it('213 Quintas in the 3:4 poster: about the same crop as mirrorCrop3x3', () => {
    const old = mirrorCrop3x3(1, POSTER, quintas);
    const safe = safeMirrorCrop3x3(1, POSTER, quintas)!;
    expect(safe).toBeDefined();
    expect(safe.x).toBe(0);
    expect(safe.w).toBe(1);
    expect(safe.h).toBeCloseTo(old.h, 9);
    // The headroom now comes from the highest face's own height (old: the first face's): 0.006 less.
    expect(Math.abs(safe.y - old.y)).toBeLessThan(0.01);
    expect(cropNeedsMirror(safe)).toBe(true);
  });
  it('213 Quintas in 9:16 is on the edge: the old floor reflection reaches the reflected chins', () => {
    // Needs 0.78 photo heights of mirror; head room 0.15 + floor room 0.61 = 0.76.
    expect(mirrorShowsCopies(mirrorCrop3x3(1, STORY, quintas), quintas)).toBe(true);
    expect(safeMirrorCrop3x3(1, STORY, quintas)).toBeUndefined();
  });
  it('lineup strip with the dependientes drummer: same crop as today', () => {
    const drummer = [{ x: 0.774, y: 0.523, w: 0.077, h: 0.092 }];
    const old = mirrorCrop3x3(1, 0.37, drummer, 0.19);
    const safe = safeMirrorCrop3x3(1, 0.37, drummer, 0.19)!;
    expect(safe).toBeDefined();
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(safe[k]).toBeCloseTo(old[k], 9);
  });
  it('two members at the edges in the poster (existing mirror.test case)', () => {
    const band = [
      { x: 0.05, y: 0.3, w: 0.1, h: 0.1 },
      { x: 0.85, y: 0.3, w: 0.1, h: 0.1 },
    ];
    const safe = safeMirrorCrop3x3(1, POSTER, band)!;
    expect(safe).toEqual(mirrorCrop3x3(1, POSTER, band));
  });
});

describe('blurred floor reflection (user, 2026-12-13: "blur faces of bottom mirrors")', () => {
  it('213 Quintas in 9:16: accepted, with the four reflected faces to blur', () => {
    const crop = safeMirrorCrop3x3(1, STORY, quintas, undefined, { blurFloor: true })!;
    expect(crop).toBeDefined();
    expect(facesFit(crop, quintas)).toBe(true);
    expect(mirrorShowsCopies(crop, quintas, true)).toBe(false);
    const blur = floorBlurBoxes(crop, quintas);
    expect(blur.length).toBeGreaterThan(0);
    for (const b of blur) expect(b.y).toBeGreaterThan(1); // only below the photo
  });
  it('case A (one high, one low member, 9:16): accepted with blur', () => {
    const low = [
      { x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
      { x: 0.8, y: 0.55, w: 0.1, h: 0.1 },
    ];
    const crop = safeMirrorCrop3x3(1, STORY, low, undefined, { blurFloor: true })!;
    expect(crop).toBeDefined();
    expect(floorBlurBoxes(crop, low).length).toBeGreaterThan(0);
  });
  it('no faces in the floor reflection → nothing to blur, same crop as without blur', () => {
    const crop = safeMirrorCrop3x3(1, POSTER, quintas, undefined, { blurFloor: true })!;
    expect(floorBlurBoxes(crop, quintas)).toEqual([]);
    expect(crop).toEqual(safeMirrorCrop3x3(1, POSTER, quintas));
  });
  it('copies above the heads still refuse (C: the panorama), and wide strips are unchanged (D)', () => {
    const pano = [
      { x: 0.1, y: 0.35, w: 0.05, h: 0.1 },
      { x: 0.85, y: 0.35, w: 0.05, h: 0.1 },
    ];
    expect(safeMirrorCrop3x3(0.5, STORY, pano, undefined, { blurFloor: true })).toBeUndefined();
    const wide = [
      { x: 0.03, y: 0.1, w: 0.1, h: 0.1 },
      { x: 0.87, y: 0.75, w: 0.1, h: 0.1 },
    ];
    expect(safeMirrorCrop3x3(1, 0.2, wide, undefined, { blurFloor: true })).toBeUndefined();
  });
});

describe('safeMirrorCrop3x3: the bad cases (plan cases A–D)', () => {
  it('A: one member high, one low, 9:16 → the old floor reflection shows upside-down faces, the new one refuses', () => {
    const low = [
      { x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
      { x: 0.8, y: 0.55, w: 0.1, h: 0.1 },
    ];
    expect(mirrorShowsCopies(mirrorCrop3x3(1, STORY, low), low)).toBe(true);
    expect(safeMirrorCrop3x3(1, STORY, low)).toBeUndefined();
  });
  it('B: the old crop can leave the 3×3 grid (smeared pixels); the new one never does', () => {
    // Little headroom and a 2.4× tall need: the old crop ends below y = 2.
    const band = [
      { x: 0.1, y: 0.06, w: 0.08, h: 0.06 },
      { x: 0.8, y: 0.06, w: 0.08, h: 0.06 },
    ];
    const old = mirrorCrop3x3(1 / 1.35, STORY, band);
    expect(mirrorCoordSafe(old)).toBe(false);
    const safe = safeMirrorCrop3x3(1 / 1.35, STORY, band);
    if (safe) expect(mirrorCoordSafe(safe)).toBe(true);
  });
  it('C: a 2:1 panorama in 9:16 → old crop shows upside-down faces, new one refuses', () => {
    const pano = [
      { x: 0.1, y: 0.35, w: 0.05, h: 0.1 },
      { x: 0.85, y: 0.35, w: 0.05, h: 0.1 },
    ];
    expect(mirrorShowsCopies(mirrorCrop3x3(0.5, STORY, pano), pano)).toBe(true);
    expect(safeMirrorCrop3x3(0.5, STORY, pano)).toBeUndefined();
  });
  it('D: members edge to edge in a tight strip → old crop shows a sideways copy, new one refuses', () => {
    const wide = [
      { x: 0.03, y: 0.1, w: 0.1, h: 0.1 },
      { x: 0.87, y: 0.75, w: 0.1, h: 0.1 },
    ];
    expect(mirrorShowsCopies(mirrorCrop3x3(1, 0.2, wide), wide)).toBe(true);
    expect(safeMirrorCrop3x3(1, 0.2, wide)).toBeUndefined();
  });
});

/** Same PRNG as the generator (mulberry32), local so the test needs nothing else. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('random photos and frames (property test)', () => {
  it('every crop it returns shows every face, no copies, and stays in the grid', () => {
    const r = rng(20261213);
    const frames = [0.2, 0.37, 0.6, 1, POSTER, 1.5, STORY];
    let returned = 0;
    let blurredCount = 0;
    let oldBad = 0;
    for (let i = 0; i < 4000; i++) {
      const photoAspect = 0.4 + r() * 1.4;
      const frameAspect = frames[Math.floor(r() * frames.length)];
      const n = 1 + Math.floor(r() * 5);
      const size = 0.04 + r() * 0.12;
      const faces: Crop[] = Array.from({ length: n }, () => {
        const w = size * (0.8 + r() * 0.4);
        const h = w / photoAspect > 0.4 ? 0.4 : (w * (0.9 + r() * 0.4)) / photoAspect;
        return { x: r() * (1 - w), y: r() * (1 - h), w, h };
      });
      const subTop = r() < 0.5 ? Math.max(0, Math.min(...faces.map((f) => f.y)) - r() * 0.1) : undefined;
      const crop = safeMirrorCrop3x3(photoAspect, frameAspect, faces, subTop);
      const old = mirrorCrop3x3(photoAspect, frameAspect, faces, subTop);
      if (mirrorShowsCopies(old, faces) || !mirrorCoordSafe(old)) oldBad++;
      // Blur mode: accepts at least as much, and only the floor reflection's faces are shown (blurred).
      const blurred = safeMirrorCrop3x3(photoAspect, frameAspect, faces, subTop, { blurFloor: true });
      if (crop) expect(blurred).toBeDefined();
      if (blurred) {
        blurredCount++;
        expect(mirrorShowsCopies(blurred, faces, true)).toBe(false);
        expect(mirrorCoordSafe(blurred)).toBe(true);
        expect(facesFit(blurred, faces)).toBe(true);
        for (const b of floorBlurBoxes(blurred, faces)) expect(b.y + b.h).toBeGreaterThan(1);
      }
      if (!crop) continue;
      returned++;
      expect(mirrorShowsCopies(crop, faces)).toBe(false);
      expect(mirrorCoordSafe(crop)).toBe(true);
      expect(facesFit(crop, faces)).toBe(true);
      // The crop has the frame's shape.
      expect((crop.h / crop.w) * (1 / photoAspect)).toBeCloseTo(frameAspect / photoAspect / photoAspect, 6);
    }
    // Sanity: it doesn't just refuse everything, and the old function really had bad cases.
    expect(returned).toBeGreaterThan(1000);
    expect(blurredCount).toBeGreaterThan(returned);
    expect(oldBad).toBeGreaterThan(50);
  });
});

describe('photoBox with the guards (wired 2026-12-13)', () => {
  const ctxFor = (a: Asset, mirrorFaces?: BuildCtx['style']['mirrorFaces']) =>
    ({
      artboard: { presetId: 'ig-3x4', width: 1080, height: 1440, bleed: 0, safe: { top: 54, right: 54, bottom: 54, left: 54 }, background: '#000' },
      show: {}, assets: { [a.id]: a }, photo: a, fonts: {},
      style: { treatment: 'color', placement: 'full', bg: '#000', fg: '#fff', accent: '#fff', duotone: ['#000', '#fff'], fontPairId: 'c', align: 'center', density: 'minimal', ...(mirrorFaces ? { mirrorFaces } : {}) },
      locale: 'es-MX', rng: () => 0.5, measure: () => 1,
    }) as unknown as BuildCtx;
  const asset = (faces: Crop[], w: number, h: number): Asset => ({ ...makeAsset({ width: w, height: h, analysis: { faces } as Asset['analysis'] }), id: 'p' });
  const STORY_BOX = { x: 0, y: 0, w: 1080, h: 1920 };

  it('floor faces in 9:16 → mirror with hidden faces, light VHS by default', () => {
    const el = photoBox(ctxFor(asset(quintas, 1000, 1000)), STORY_BOX)!;
    expect(el.mirrorPad).toBe(true);
    expect(el.mirrorFaces?.style).toBe('vhs-light');
    expect(el.mirrorFaces!.boxes.length).toBeGreaterThan(0);
    expect(mirrorShowsCopies(el.crop!, quintas, true)).toBe(false);
  });
  it('the ◐ variation style reaches the element', () => {
    const el = photoBox(ctxFor(asset(quintas, 1000, 1000), 'blur-soft'), STORY_BOX)!;
    expect(el.mirrorFaces?.style).toBe('blur-soft');
  });
  it('poster mirror without floor faces → no mirrorFaces', () => {
    const el = photoBox(ctxFor(asset(quintas, 1000, 1000)), { x: 0, y: 0, w: 1080, h: 1440 })!;
    expect(el.mirrorPad).toBe(true);
    expect(el.mirrorFaces).toBeUndefined();
  });
  it('no safe mirror but zoomed → zooms in only as far as every member fits (rule c)', () => {
    // A portrait photo (fits the poster at zoom 1); edge members are cut at zoom 1.3, and a mirror would show side copies.
    const band = [
      { x: 0.1, y: 0.3, w: 0.1, h: 0.07 },
      { x: 0.8, y: 0.3, w: 0.1, h: 0.07 },
    ];
    const a = asset(band, 1000, 1400);
    const el = photoBox(ctxFor(a), { x: 0, y: 0, w: 1080, h: 1440 }, 'mainPhoto', { zoom: 1.3 })!;
    expect(facesFit(el.crop!, band)).toBe(true);
    expect(el.crop!.w).toBeLessThan(1); // still zoomed, a little
    expect(el.mirrorPad).toBeUndefined();
  });
  it('no safe mirror and no zoom → the cut crop stays (batches skip it)', () => {
    const pano = [
      { x: 0.1, y: 0.35, w: 0.05, h: 0.1 },
      { x: 0.85, y: 0.35, w: 0.05, h: 0.1 },
    ];
    const el = photoBox(ctxFor(asset(pano, 2000, 1000)), STORY_BOX)!;
    expect(el.mirrorPad).toBeUndefined();
    expect(facesFit(el.crop!, pano)).toBe(false);
  });
});

describe('user review 2026-12-13 (BRAILLE 029–044, 171–634, 395, 691)', () => {
  const ctxFor = (a: Asset) =>
    ({
      artboard: { presetId: 'ig-3x4', width: 1080, height: 1440, bleed: 0, safe: { top: 54, right: 54, bottom: 54, left: 54 }, background: '#000' },
      show: {}, assets: { [a.id]: a }, photo: a, fonts: {},
      style: { treatment: 'color', placement: 'full', bg: '#000', fg: '#fff', accent: '#fff', duotone: ['#000', '#fff'], fontPairId: 'c', align: 'center', density: 'minimal' },
      locale: 'es-MX', rng: () => 0.5, measure: () => 1,
    }) as unknown as BuildCtx;
  const mask = (on: (x: number, y: number) => boolean) => Array.from({ length: 24 * 32 }, (_, i) => (on((i % 24) / 24, Math.floor(i / 24) / 32) ? 0.9 : 0));

  it('a member further back (20% of the front face) still counts: the crop must show them', () => {
    const faces = [
      { x: 0.203, y: 0.149, w: 0.156, h: 0.16 },
      { x: 0.435, y: 0.18, w: 0.102, h: 0.096 },
      { x: 0.674, y: 0.578, w: 0.067, h: 0.076 },
    ];
    expect(facesFit({ x: 0, y: 0.03, w: 1, h: 0.5 }, faces)).toBe(false); // BRAILLE 029: the third member was cut
  });
  it('no detected faces in a lineup strip → no mirror, crop starts just above the band', () => {
    // Band from y ≈ 0.125 down: the default crop (y ≈ 0.25) would cut the heads off.
    const a: Asset = { ...makeAsset({ width: 1000, height: 1333, analysis: { faces: [], subject: mask((_x, y) => y >= 0.1) } as unknown as Asset['analysis'] }), id: 'nf' };
    const el = photoBox(ctxFor(a), { x: 54, y: 54, w: 972, h: 360 })!;
    expect(el.mirrorPad).toBeUndefined();
    expect(el.crop!.x).toBeCloseTo(0, 6);
    expect(el.crop!.w).toBeCloseTo(1, 6);
    expect(el.crop!.y).toBeCloseTo(0.125 - 0.04, 6);
  });
  it('a zoom that cuts members still gets the zoomed-out mirror first (BRAILLE 762, user: great)', () => {
    const faces = [
      { x: 0.26, y: 0.23, w: 0.04, h: 0.06 },
      { x: 0.55, y: 0.22, w: 0.034, h: 0.05 },
      { x: 0.43, y: 0.24, w: 0.034, h: 0.05 },
      { x: 0.69, y: 0.24, w: 0.034, h: 0.05 },
    ];
    const a: Asset = { ...makeAsset({ width: 1500, height: 1000, analysis: { faces, subject: mask((x, y) => x > 0.2 && x < 0.8 && y > 0.18) } as unknown as Asset['analysis'] }), id: 'w' };
    const el = photoBox(ctxFor(a), { x: 0, y: 0, w: 1080, h: 1440 }, 'mainPhoto', { zoom: 1.3 })!;
    expect(el.mirrorPad).toBe(true);
    expect(facesFit(el.crop!, faces)).toBe(true);
  });
  it('a poster zoom never cuts the band at the sides (a member with no detected face)', () => {
    // Square photo: one detected face on the right; the band (mask) spans x 0.05–0.95.
    const a: Asset = { ...makeAsset({ width: 1000, height: 1000, analysis: { faces: [{ x: 0.77, y: 0.52, w: 0.08, h: 0.09 }], subject: mask((x, y) => x >= 0.05 && x < 0.95 && y > 0.15) } as unknown as Asset['analysis'] }), id: 'z' };
    const zoomed = photoBox(ctxFor(a), { x: 0, y: 0, w: 1080, h: 1440 }, 'mainPhoto', { zoom: 1.15 })!;
    const plain = photoBox(ctxFor(a), { x: 0, y: 0, w: 1080, h: 1440 })!;
    expect(zoomed.crop!.w).toBeCloseTo(plain.crop!.w, 6); // the band is wider than any zoomed window: zoom dropped
  });
});

describe('user review 2026-12-13, second round (BRAILLE 429, 629, 639/642/652, 689, 736/760)', async () => {
  const { memberFaces, cropCutsFaces, zoomedInCrop } = await import('../mirror');
  const mask = (on: (x: number, y: number) => boolean) => Array.from({ length: 24 * 32 }, (_, i) => (on((i % 24) / 24, Math.floor(i / 24) / 32) ? 0.9 : 0));

  it('mask holding fewer than half the faces → similar-size faces are members wherever they are', () => {
    // punkis 4 (2): five members, a dark photo; the mask only covers the lower-middle one.
    const faces = [
      { x: 0.71, y: 0.27, w: 0.093, h: 0.088 },
      { x: 0.51, y: 0.41, w: 0.089, h: 0.075 },
      { x: 0.09, y: 0.35, w: 0.086, h: 0.077 },
      { x: 0.28, y: 0.42, w: 0.089, h: 0.074 },
      { x: 0.26, y: 0.09, w: 0.077, h: 0.077 },
    ];
    const subject = mask((x, y) => x >= 0.26 && x < 0.4 && y >= 0.4 && y < 0.6);
    const a: Asset = { ...makeAsset({ width: 1000, height: 1333, analysis: { faces, subject } as unknown as Asset['analysis'] }), id: 'p4' };
    expect(memberFaces(faces, a)).toHaveLength(5);
  });
  it('a close-up needs room for the mouth below its box', () => {
    const face = [{ x: 0.21, y: 0.26, w: 0.534, h: 0.414 }];
    expect(facesFit({ x: 0, y: 0.022, w: 1, h: 0.733 }, face)).toBe(false); // 689: no nose or mouth
    expect(facesFit({ x: 0, y: 0.022, w: 1, h: 0.862 }, face)).toBe(true); // 706/707 (okay)
  });
  it('no face found, wide tall outline (several people / stage) → skipped in a narrow strip, kept in a poster', () => {
    const a: Asset = { ...makeAsset({ width: 1000, height: 1333, analysis: { faces: [], subject: mask((_x, y) => y > 0.1) } as unknown as Asset['analysis'] }), id: 'nf' };
    expect(cropCutsFaces({ assetId: 'nf', crop: { x: 0, y: 0, w: 1, h: 0.28 } }, { nf: a })).toBe(true);
    expect(cropCutsFaces({ assetId: 'nf', crop: { x: 0, y: 0, w: 1, h: 0.9 } }, { nf: a })).toBe(false);
  });
  it('no face found, one lone figure → kept in the strip (it starts at the head)', () => {
    const a: Asset = { ...makeAsset({ width: 1000, height: 1333, analysis: { faces: [], subject: mask((x, y) => x > 0.3 && x < 0.6 && y > 0.25) } as unknown as Asset['analysis'] }), id: 'lone' };
    expect(cropCutsFaces({ assetId: 'lone', crop: { x: 0, y: 0.2, w: 1, h: 0.28 } }, { lone: a })).toBe(false);
  });
  it('2 faces found but most of the band faceless (punkis 3) → skipped in narrow strips only', () => {
    const faces = [
      { x: 0.2, y: 0.5, w: 0.087, h: 0.098 },
      { x: 0.72, y: 0.34, w: 0.067, h: 0.076 },
    ];
    const a: Asset = { ...makeAsset({ width: 1000, height: 1250, analysis: { faces, subject: mask((x, y) => x > 0.05 && x < 0.95 && y > 0.1) } as unknown as Asset['analysis'] }), id: 'p3' };
    expect(cropCutsFaces({ assetId: 'p3', crop: { x: 0, y: 0.33, w: 1, h: 0.34 } }, { p3: a })).toBe(true);
    expect(cropCutsFaces({ assetId: 'p3', crop: { x: 0, y: 0.05, w: 1, h: 0.9 } }, { p3: a })).toBe(false);
  });
  it('zoomed-in version: tighter than the photo, every member in, no copies above or at the sides', () => {
    const faces = [
      { x: 0.26, y: 0.23, w: 0.04, h: 0.068 },
      { x: 0.55, y: 0.22, w: 0.034, h: 0.073 },
      { x: 0.43, y: 0.24, w: 0.034, h: 0.07 },
      { x: 0.69, y: 0.24, w: 0.034, h: 0.068 },
    ];
    const c = zoomedInCrop(1000 / 1500, 4 / 3, faces)!; // BRAILLE 760's photo
    expect(c.w).toBeLessThan(0.8);
    expect(facesFit(c, faces)).toBe(true);
    expect(mirrorShowsCopies(c, faces, true)).toBe(false);
  });
});

describe('hidden copies never touch the real photo (user 2026-12-14: BRAILLE 017 "wrong face blurred")', async () => {
  const { copyBoxes } = await import('../mirror');
  it('a face at the very top: its copy above is hidden, the real face is not', () => {
    const faces = [
      { x: 0.64, y: 0.02, w: 0.229, h: 0.179 },
      { x: 0.21, y: 0.54, w: 0.143, h: 0.151 },
      { x: 0.34, y: 0.08, w: 0.102, h: 0.111 },
    ];
    const crop = { x: -0.268, y: -0.1, w: 1.536, h: 0.866 };
    const boxes = copyBoxes(crop, faces, 'all');
    expect(boxes.length).toBeGreaterThan(0);
    const inCentre = (b: Crop) => b.x < 1 && b.x + b.w > 0 && b.y < 1 && b.y + b.h > 0;
    expect(boxes.filter(inCentre)).toEqual([]);
  });
  it('punkis 3-style poster (2 of 5 faces found) is dropped; its house version is not', async () => {
    const { posterHidesUnseenMembers } = await import('../generator');
    const mask = Array.from({ length: 24 * 32 }, (_, i) => ((i % 24) / 24 > 0.05 && (i % 24) / 24 < 0.95 && Math.floor(i / 24) / 32 > 0.1 ? 0.9 : 0));
    const faces = [
      { x: 0.2, y: 0.5, w: 0.087, h: 0.098 },
      { x: 0.72, y: 0.34, w: 0.067, h: 0.076 },
    ];
    const a: Asset = { ...makeAsset({ width: 1000, height: 1250, analysis: { faces, subject: mask } as unknown as Asset['analysis'] }), id: 'p3' };
    const doc = { elements: [], assets: { p3: a } } as unknown as FlyerDoc;
    const r = (templateId: string) => ({ templateId, photoId: 'p3', seed: 1, style: {} as Recipe['style'] });
    expect(posterHidesUnseenMembers(r('poster'), doc)).toBe(true);
    expect(posterHidesUnseenMembers(r('house'), doc)).toBe(false);
  });
});

describe('soft faces (face-detection-plan.md §2.5: avoid faceless members, do not drop)', async () => {
  const { softFaces, setSoftFaces, memberFaces } = await import('../mirror');
  const { posterHidesUnseenMembers } = await import('../generator');
  const { coveredBoxArea } = await import('../faceLayout');
  // Band from x 0.05 to 0.95, outline from y 0.1 down; two faces found (left and right), the middle faceless.
  const mask = Array.from({ length: 24 * 32 }, (_, i) => ((i % 24) / 24 > 0.05 && (i % 24) / 24 < 0.95 && Math.floor(i / 24) / 32 > 0.1 ? 0.9 : 0));
  const faces = [
    { x: 0.1, y: 0.2, w: 0.08, h: 0.1 },
    { x: 0.82, y: 0.2, w: 0.08, h: 0.1 },
  ];
  const a: Asset = { ...makeAsset({ width: 1000, height: 1250, analysis: { faces, subject: mask } as unknown as Asset['analysis'] }), id: 'p3' };
  const soft = softFaces(a, memberFaces(faces, a));

  it('puts head boxes over the faceless middle of the band, about a face in size, at the outline top', () => {
    expect(soft.length).toBeGreaterThanOrEqual(2);
    for (const b of soft) {
      expect(b.x).toBeGreaterThan(0.18);
      expect(b.x + b.w).toBeLessThan(0.82);
      expect(b.w).toBeLessThanOrEqual(0.08 * 1.3 + 1e-9);
      expect(b.y).toBeCloseTo(4 / 32, 5);
    }
  });
  it('gives nothing without a mask, without a member face, or for faces the user picked', () => {
    expect(softFaces({ ...a, analysis: { ...a.analysis!, subject: undefined } }, faces)).toEqual([]);
    expect(softFaces(a, [])).toEqual([]);
    expect(softFaces({ ...a, analysis: { ...a.analysis!, facesManual: true } }, faces)).toEqual([]);
  });
  it('posters use soft faces only for photos they would otherwise drop, and only with the switch on', async () => {
    const { posterSoftFaces } = await import('../mirror');
    setSoftFaces(false);
    expect(posterSoftFaces(a)).toEqual([]); // switch off
    setSoftFaces(true);
    try {
      expect(posterSoftFaces(a).length).toBeGreaterThan(0);
      // One face (a singer with a guitar in the outline): nothing to avoid.
      const one: Asset = { ...a, analysis: { ...a.analysis!, faces: [faces[0]] } };
      expect(posterSoftFaces(one)).toEqual([]);
    } finally {
      setSoftFaces(false);
    }
  });
  it('switch on: a poster is dropped only when its text covers a soft face', () => {
    const photo = { id: 'ph', type: 'image', name: 'Photo', bind: 'mainPhoto', assetId: 'p3', x: 0, y: 0, w: 1, aspect: 1.25, rotation: 0, opacity: 1, visible: true, locked: false, crop: { x: 0, y: 0, w: 1, h: 1 } };
    const text = (y: number) => ({ id: 't', type: 'text', name: 'Head', role: 'headline', bind: 'headliner', text: 'WWWWWWWWWW', x: 0.05, y, w: 0.9, rotation: 0, opacity: 1, visible: true, locked: false, fontFamily: 'X', fontWeight: 700, italic: false, fontSize: 0.08, fill: '#fff', align: 'center', lineHeight: 1, letterSpacing: 0, stroke: '', strokeWidth: 0 });
    const doc = (y: number) => ({ artboard: { width: 1000, height: 1250, bleed: 0, safe: { top: 0, right: 0, bottom: 0, left: 0 }, background: '#000', presetId: 'ig-3x4' }, assets: { p3: a }, elements: [photo, text(y)] }) as unknown as FlyerDoc;
    const measure = (t: string) => t.length * 0.6;
    const r = { templateId: 'poster', photoId: 'p3', seed: 1, style: {} as Recipe['style'] };
    expect(coveredBoxArea(doc(0.14), measure, () => soft)).toBeGreaterThan(0);
    setSoftFaces(true);
    try {
      expect(posterHidesUnseenMembers(r, doc(0.14), measure)).toBe(true); // text over the heads
      expect(posterHidesUnseenMembers(r, doc(0.88), measure)).toBe(false); // text below the band's heads
    } finally {
      setSoftFaces(false);
    }
    expect(posterHidesUnseenMembers(r, doc(0.88), measure)).toBe(true); // switch off: today's rule
    setSoftFaces(true); // back to the default
  });
});

describe('faces the user picked (band-faces-plan.md: Faces dialog, ask before dropping)', async () => {
  const { memberFaces, cropCutReason } = await import('../mirror');
  const mask = Array.from({ length: 24 * 32 }, (_, i) => ((i % 24) / 24 > 0.05 && (i % 24) / 24 < 0.95 && Math.floor(i / 24) / 32 > 0.1 ? 0.9 : 0));
  const faces = [
    { x: 0.2, y: 0.5, w: 0.087, h: 0.098 },
    { x: 0.72, y: 0.34, w: 0.067, h: 0.076 },
  ];
  const photo = (manual: boolean): Asset => ({ ...makeAsset({ width: 1000, height: 1250, analysis: { faces, subject: mask, ...(manual ? { facesManual: true } : {}) } as unknown as Asset['analysis'] }), id: 'p' });
  it('manual faces are the members, no guessing (a poster face outside the mask stays)', () => {
    const odd = [{ x: 0.1, y: 0.05, w: 0.03, h: 0.03 }, ...faces];
    const a: Asset = { ...photo(true), analysis: { ...photo(true).analysis!, faces: odd } };
    expect(memberFaces(odd, a)).toEqual(odd);
  });
  it('the guessing rules give a reason before the user checks, and none after (only real cuts count)', () => {
    const strip = { assetId: 'p', crop: { x: 0, y: 0.3, w: 1, h: 0.35 } };
    expect(cropCutReason(strip, { p: photo(false) })).toMatch(/no face found|cut/);
    expect(cropCutReason(strip, { p: photo(true) })).toBeUndefined();
    // A marked member really cut off still counts.
    const cut = { assetId: 'p', crop: { x: 0, y: 0.6, w: 1, h: 0.35 } };
    expect(cropCutReason(cut, { p: photo(true) })).toMatch(/cut off/);
  });
});

describe('"check faces" tag and held-back flyers in the file (band-faces-plan.md §3.3, §3.3b)', async () => {
  const { facesUnsure } = await import('../mirror');
  const { parseProject, serializeProject, emptyShow } = await import('../doc');
  const asset = (faces: Crop[], extra: object = {}): Asset => ({ ...makeAsset({ width: 1000, height: 1000, analysis: { faces, ...extra } as unknown as Asset['analysis'] }), id: 'p' });
  it('flags a crowd, mixed face sizes and a band with no face; never a photo the user checked', () => {
    const crowd = Array.from({ length: 8 }, (_, i) => ({ x: i * 0.1, y: 0.3, w: 0.05, h: 0.05 }));
    expect(facesUnsure(asset(crowd))).toMatch(/crowd/);
    expect(facesUnsure(asset([{ x: 0.1, y: 0.3, w: 0.2, h: 0.2 }, { x: 0.6, y: 0.3, w: 0.05, h: 0.05 }]))).toMatch(/different sizes/);
    const band = Array.from({ length: 24 * 32 }, (_, i) => (Math.floor(i / 24) / 32 > 0.2 ? 0.9 : 0));
    expect(facesUnsure(asset([], { subject: band }))).toMatch(/no face/);
    expect(facesUnsure(asset([{ x: 0.2, y: 0.3, w: 0.1, h: 0.1 }, { x: 0.6, y: 0.3, w: 0.1, h: 0.1 }]))).toBeUndefined();
    expect(facesUnsure(asset(crowd, { facesManual: true }))).toBeUndefined();
  });
  it('held-back flyers are saved in the project and read back', () => {
    const a = asset([]);
    const show = { ...emptyShow(), photoIds: ['p'] };
    const recipe = { templateId: 'lineup', photoId: 'p', seed: 3, style: {} as Recipe['style'] };
    const json = serializeProject({ presetId: 'ig-3x4', show, assets: { p: a }, variants: [], heldBack: [{ recipe, photoId: 'p', reason: 'test' }] }, () => ({}));
    expect(parseProject(json).heldBack).toEqual([{ recipe, photoId: 'p', reason: 'test' }]);
    // Nothing held back: no field at all.
    expect(JSON.parse(serializeProject({ presetId: 'ig-3x4', show, assets: { p: a }, variants: [] }, () => ({}))).heldBack).toBeUndefined();
  });
});

describe('layouts left out of a show (user 2026-12-14: no editorial for punk/metal)', async () => {
  const { planRecipes } = await import('../generator');
  const { emptyShow } = await import('../doc');
  const { pairs } = await import('./helpers');
  it('skipLayouts drops the layout from first batches and sampled batches, but a lock still gets it', () => {
    const a: Asset = { ...makeAsset({ width: 1080, height: 1440, analysis: { faces: [] } as unknown as Asset['analysis'] }), id: 'p1' };
    const show = { ...emptyShow(), headliner: 'BRAILLE', photoIds: ['p1'], batch: { twins: false, dark: false, noBand: false, skipLayouts: ['editorial'] } };
    const base = { show, assets: { p1: a }, fontPairs: pairs, seed: 7, existing: [] };
    const every = planRecipes({ ...base, count: 0, mode: 'every' });
    expect(every.length).toBeGreaterThan(0);
    expect(every.some((r) => r.templateId === 'editorial')).toBe(false);
    const sampled = planRecipes({ ...base, count: 30 });
    expect(sampled.some((r) => r.templateId === 'editorial')).toBe(false);
    const locked = planRecipes({ ...base, count: 2, lock: { templateId: 'editorial', photoId: 'p1' } });
    expect(locked.every((r) => r.templateId === 'editorial')).toBe(true);
  });
  it('without colour/B&W twins the first batch is all colour (no lone B&W flyers)', () => {
    const photos = Array.from({ length: 8 }, (_, i): Asset => ({ ...makeAsset({ width: 1080, height: 1440, analysis: { faces: [] } as unknown as Asset['analysis'] }), id: `p${i}` }));
    const show = { ...emptyShow(), headliner: 'BRAILLE', photoIds: photos.map((p) => p.id) };
    const assets = Object.fromEntries(photos.map((p) => [p.id, p]));
    const every = planRecipes({ show, assets, fontPairs: pairs, seed: 3, existing: [], count: 0, mode: 'every', alsoBlackAndWhite: false });
    expect(every.length).toBeGreaterThan(0);
    expect(every.filter((r) => r.style.treatment === 'bw')).toEqual([]);
  });
});

describe('cropCutsBand (one trigger for both directions)', () => {
  const asset = (faces: Crop[], w = 1000, h = 1000): Asset => ({
    ...makeAsset({ width: w, height: h, analysis: { faces } as Asset['analysis'] }),
    id: 'p',
  });
  it('tall frame: a cut member triggers, a fitting band does not', () => {
    const a = asset(quintas);
    expect(cropCutsBand(a, POSTER, coverCrop(1, POSTER, quintas))).toBe(true);
    const centre = [{ x: 0.4, y: 0.3, w: 0.1, h: 0.1 }];
    const b = asset(centre);
    expect(cropCutsBand(b, POSTER, coverCrop(1, POSTER, centre))).toBe(false);
  });
  it('wide frame: a single cut face now counts too', () => {
    const solo = [{ x: 0.45, y: 0.05, w: 0.1, h: 0.1 }];
    const a = asset(solo);
    expect(cropCutsBand(a, 0.3, { x: 0, y: 0.5, w: 1, h: 0.3 })).toBe(true);
  });
  it('frame within 8% of the photo: a cut face still triggers (dependientes 2), a fitting crop does not', () => {
    const a = asset(quintas);
    expect(cropCutsBand(a, 0.95, { x: 0, y: 0.5, w: 1, h: 0.3 })).toBe(true);
    expect(cropCutsBand(a, 0.95, { x: 0, y: 0.1, w: 1, h: 0.5 })).toBe(false);
  });
  it('subject-mask top only counts in frames clearly wider than the photo', () => {
    const subject = Array.from({ length: 24 * 32 }, (_, i) => (Math.floor(i / 24) / 32 >= 0.1 ? 0.9 : 0));
    const a: Asset = { ...makeAsset({ width: 1000, height: 1000, analysis: { faces: [], subject } as unknown as Asset['analysis'] }), id: 's' };
    const low = { x: 0, y: 0.4, w: 1, h: 0.3 };
    expect(cropCutsBand(a, 0.3, low)).toBe(true);
    expect(cropCutsBand(a, 0.95, low)).toBe(false);
  });
});

describe('hide all mirrored face copies (docs/plans/mirror/hide-all-copies-plan.md)', () => {
  const punkis5: Crop[] = [
    { x: 0.71, y: 0.27, w: 0.09, h: 0.09 },
    { x: 0.51, y: 0.41, w: 0.09, h: 0.07 },
    { x: 0.09, y: 0.35, w: 0.09, h: 0.08 },
    { x: 0.28, y: 0.42, w: 0.09, h: 0.07 },
    { x: 0.26, y: 0.09, w: 0.08, h: 0.08 },
  ];

  it('rescues BRAILLE 652 (punkis 4 (2), 5 faces) in a lineup strip with sideways copies hidden', () => {
    // Without hiding sideways copies, 652 is refused (extraX ≈ 0.46 > cleanL+cleanR = 0.25).
    expect(safeMirrorCrop3x3(4 / 3, 0.494, punkis5, undefined, { blurFloor: true })).toBeUndefined();
    const crop = safeMirrorCrop3x3(4 / 3, 0.494, punkis5, undefined, { hideCopies: 'all' })!;
    expect(crop).toBeDefined();
    expect(facesFit(crop, punkis5)).toBe(true);
    expect(mirrorCoordSafe(crop)).toBe(true);
    // Side mirror stays within the 35%-per-side cap.
    expect(-crop.x).toBeLessThanOrEqual(MAX_SIDE_MIRROR + 1e-6);
    expect(crop.x + crop.w - 1).toBeLessThanOrEqual(MAX_SIDE_MIRROR + 1e-6);
    // Every visible sideways face copy is returned by copyBoxes(..., 'all') for hiding.
    const boxes = copyBoxes(crop, punkis5, 'all');
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.some((b) => b.x < 0 || b.x + b.w > 1)).toBe(true);
  });

  it('still refuses extreme kaleidoscope strips exceeding the 35%-per-side cap', () => {
    const extreme = [
      { x: 0.03, y: 0.1, w: 0.1, h: 0.1 },
      { x: 0.87, y: 0.75, w: 0.1, h: 0.1 },
    ];
    // Needs w = 0.83 / 0.2 = 4.15 (extraX = 3.15 >> 0.70 cap): still refused.
    expect(safeMirrorCrop3x3(1, 0.2, extreme, undefined, { hideCopies: 'all' })).toBeUndefined();
  });

  it('photoBox passes all hidden copy boxes (not just floor) when rescuing 652', () => {
    const photo: Asset = { ...makeAsset({ width: 1920, height: 2560, analysis: { faces: punkis5 } as Asset['analysis'] }), id: 'p5' };
    const ctx = {
      artboard: { width: 1080, height: 1440 },
      photo,
      assets: { p5: photo },
      style: { treatment: 'color' },
    } as unknown as BuildCtx;
    const el = photoBox(ctx, { x: 54, y: 54, w: 972, h: 480 })!;
    expect(el.mirrorPad).toBe(true);
    expect(facesFit(el.crop!, punkis5)).toBe(true);
    expect(el.mirrorFaces?.boxes.length).toBeGreaterThan(0);
  });
});
