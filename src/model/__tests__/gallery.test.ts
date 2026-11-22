import { describe, expect, it } from 'vitest';
import { makeAsset, makeImage, makeText, newDoc } from '../doc';
import { DEFAULT_FACETS, diverseOrder, galleryView, scoreVariant, twinKey, type GalleryFacets } from '../gallery';
import type { Recipe, Style, Variant } from '../types';
import { measure } from './helpers';

const style = (patch: Partial<Style> = {}): Style => ({
  treatment: 'color',
  placement: 'full',
  bg: '#000000',
  fg: '#ffffff',
  accent: '#ff3355',
  duotone: ['#000000', '#ffffff'],
  fontPairId: 'condensed',
  align: 'center',
  density: 'full',
  useLogo: true,
  ...patch,
});

let n = 0;
const variant = (r: Partial<Omit<Recipe, 'style'>> & { style?: Partial<Style> } = {}): Variant => ({
  id: `v${n++}`,
  recipe: { templateId: r.templateId ?? 'poster', photoId: r.photoId ?? 'p1', seed: r.seed ?? 1, style: style(r.style) },
  doc: newDoc(),
  starred: false,
  rejected: false,
  edited: false,
});

const names = { photo: (id: string) => `photo ${id}`, layout: (id: string) => `layout ${id}` };
const facets = (p: Partial<GalleryFacets> = {}): GalleryFacets => ({ ...DEFAULT_FACETS, ...p });

describe('gallery for big batches', () => {
  // One flyer in colour, its B&W twin and dark twin; plus the no-band-name version; plus another photo.
  const colour = variant({ templateId: 'house', seed: 7 });
  const bw = variant({ templateId: 'house', seed: 7, style: { treatment: 'bw' } });
  const dark = variant({ templateId: 'house', seed: 7, style: { darkTwin: true, bg: '#101010' } });
  const noband = variant({ templateId: 'house', seed: 7, style: { hideBandName: true, useLogo: false } });
  const other = variant({ templateId: 'poster', photoId: 'p2', seed: 9 });
  const list = [colour, bw, dark, noband, other];

  it('twins share a key; band-name versions do not', () => {
    expect(twinKey(colour)).toBe(twinKey(bw));
    expect(twinKey(colour)).toBe(twinKey(dark));
    expect(twinKey(colour)).not.toBe(twinKey(noband));
  });

  it('filters by photo, layout, look and band name', () => {
    const cards = (p: Partial<GalleryFacets>) => galleryView(list, facets(p), names)[0].cards.map((c) => c.v.id);
    expect(cards({ photo: 'p2' })).toEqual([other.id]);
    expect(cards({ layout: 'house' })).toHaveLength(4);
    expect(cards({ look: 'bw' })).toEqual([bw.id]);
    expect(cards({ look: 'dark' })).toEqual([dark.id]);
    expect(cards({ band: 'none' })).toEqual([noband.id]);
  });

  it('collapsed twins: one card per flyer, its looks switchable', () => {
    const [sec] = galleryView(list, facets({ collapseTwins: true }), names);
    expect(sec.cards.map((c) => c.v.id)).toEqual([colour.id, noband.id, other.id]);
    expect(sec.cards[0].twins.map((t) => t.id)).toEqual([colour.id, bw.id, dark.id]);
    // A look filter picks which twin the card shows, and the others stay switchable.
    const [bwSec] = galleryView(list, facets({ collapseTwins: true, look: 'bw' }), names);
    expect(bwSec.cards[0].v.id).toBe(bw.id);
    expect(bwSec.cards[0].twins).toHaveLength(3);
  });

  it('groups by photo or layout, with titles', () => {
    const byPhoto = galleryView(list, facets({ group: 'photo' }), names);
    expect(byPhoto.map((s) => s.title)).toEqual(['photo p1', 'photo p2']);
    expect(byPhoto[0].cards).toHaveLength(4);
    const byLayout = galleryView(list, facets({ group: 'layout' }), names);
    expect(byLayout.map((s) => s.key)).toEqual(['house', 'poster']);
  });

  it('best first, but not the same photo over and over', () => {
    const vs = [
      ...[0.9, 0.89, 0.88, 0.87].map((s, i) => ({ v: variant({ photoId: 'a', seed: i }), s })),
      { v: variant({ photoId: 'b', seed: 10 }), s: 0.8 },
    ];
    const score = new Map(vs.map((x) => [x.v.id, x.s]));
    const order = diverseOrder(vs.map((x) => ({ v: x.v, twins: [x.v] })), score);
    expect(order[0].v.id).toBe(vs[0].v.id);
    // Photo b (0.8) comes before the 3rd and 4th flyer of photo a (0.88 × 0.92², 0.87 × 0.92³).
    expect(order.findIndex((c) => c.v.recipe!.photoId === 'b')).toBeLessThan(3);
  });

  it('score: a flyer that covers a face or cuts a member off ranks lower', () => {
    const photo = { ...makeAsset({ width: 1080, height: 1440, analysis: { avg: '#555555', palette: [], lumaTop: 0.3, lumaMid: 0.3, lumaBottom: 0.3, faces: [{ x: 0.2, y: 0.3, w: 0.15, h: 0.12 }, { x: 0.6, y: 0.3, w: 0.15, h: 0.12 }] } }), id: 'p1' };
    const base = (elements: Variant['doc']['elements']): Variant => ({ ...variant(), doc: { ...newDoc(), assets: { p1: photo }, elements } });
    const full = makeImage(photo, { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0, y: 0, w: 1, h: 1 } });
    const clear = scoreVariant(base([full, makeText({ text: 'HI', x: 0.1, y: 0.8, w: 0.8, fontSize: 0.05 })]), [photo], measure);
    const covering = scoreVariant(base([full, makeText({ text: 'BIG HEADLINE', x: 0.05, y: 0.3, w: 0.9, fontSize: 0.12 })]), [photo], measure);
    expect(covering.faces).toBeLessThan(1);
    expect(covering.total).toBeLessThan(clear.total);
    // Cropped so only the left member shows.
    const half = makeImage(photo, { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0, y: 0, w: 0.5, h: 0.5 } });
    const cut = scoreVariant(base([half]), [photo], measure);
    expect(cut.members).toBeLessThan(1);
    expect(clear.members).toBe(1);
  });
});

describe('auto-levels for B&W and duotone', () => {
  it('a dark stage photo is stretched and lifted; a well-exposed one is left alone', async () => {
    const { autoLevels, leveledLuma } = await import('../photoMetrics');
    const q = (mean: number, levels: [number, number]) => ({ avg: '#000000', palette: [], lumaTop: mean, lumaMid: mean, lumaBottom: mean, quality: { sharpness: 1, blown: 0, crushed: 0.3, mean, levels } });
    const dark = autoLevels(q(0.12, [0.01, 0.55]))!;
    expect(dark.white).toBeCloseTo(0.6);
    expect(dark.gamma).toBeLessThan(1);
    // The average ends up near mid-grey instead of near-black.
    expect(leveledLuma(0.12, dark)).toBeGreaterThan(0.35);
    expect(leveledLuma(0.12, dark)).toBeLessThan(0.5);
    expect(autoLevels(q(0.5, [0.01, 0.99]))).toBeUndefined();
    // Never clips more than a quarter at either end.
    const flat = autoLevels(q(0.5, [0.4, 0.55]))!;
    expect(flat.black).toBeLessThanOrEqual(0.25);
    expect(flat.white).toBeGreaterThanOrEqual(0.6);
  });
});

describe('logo fallback (no logo.* file)', () => {
  it('a flat plain border around a small mark looks like a logo; a photo does not', async () => {
    const { looksLikeLogo } = await import('../photoMetrics');
    const base = { avg: '#000000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0 };
    const flat = Array.from({ length: 12 * 16 }, (_, i) => ((i % 12 > 3 && i % 12 < 8 && i > 60 && i < 130) ? 0.9 : 0.03));
    const logo = makeAsset({ width: 800, height: 600, analysis: { ...base, background: 'dark', grid: flat, content: { x: 0.3, y: 0.3, w: 0.4, h: 0.4 } } });
    expect(looksLikeLogo(logo)).toBe(true);
    const photo = makeAsset({ width: 800, height: 600, analysis: { ...base, background: 'dark', grid: flat.map((v, i) => v + (i % 7) * 0.05), content: { x: 0, y: 0, w: 1, h: 1 } } });
    expect(looksLikeLogo(photo)).toBe(false);
    expect(looksLikeLogo(makeAsset({ width: 10, height: 10, analysis: { ...base, background: 'transparent' } }))).toBe(true);
    expect(looksLikeLogo(makeAsset({ width: 10, height: 10, analysis: { ...base, background: 'transparent', faces: [{ x: 0, y: 0, w: 0.5, h: 0.5 }] } }))).toBe(false);
  });
});

describe('low-resolution warning', () => {
  it('a 720 px photo full-bleed on the 1080 px poster is low-res; the same photo in a smaller frame is not', async () => {
    const { photoResolution, LOW_RES } = await import('../photoMetrics');
    const punkis = { ...makeAsset({ width: 720, height: 1280 }), id: 'p' };
    const doc = (w: number, crop = { x: 0, y: 0.1, w: 1, h: 0.75 }) => ({
      ...newDoc(),
      assets: { p: punkis },
      elements: [{ ...makeImage(punkis, { bind: 'mainPhoto', x: 0, y: 0, w, aspect: 1.33, crop }), assetId: 'p' }],
    });
    const full = photoResolution(doc(1))!;
    expect(full.needW).toBe(1080);
    expect(full.haveW).toBe(720);
    expect(full.scale).toBeLessThan(LOW_RES);
    expect(photoResolution(doc(0.6))!.scale).toBeGreaterThan(LOW_RES); // 648 px frame
    // A tight crop (half the width) enlarges it more.
    expect(photoResolution(doc(0.6, { x: 0.25, y: 0, w: 0.5, h: 0.5 }))!.scale).toBeLessThan(LOW_RES);
  });
});
