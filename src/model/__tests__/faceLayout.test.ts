import { describe, expect, it } from 'vitest';
import { makeAsset, makeImage, makeText, newDoc } from '../doc';
import { coveredFaceArea, faceOverlaps, facesOfPhoto, textBox } from '../faceLayout';
import { buildFlyer, type BuildEnv } from '../generator';
import type { Crop, Style } from '../types';
import { act, fixture, measure, pairs } from './helpers';

const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'en-US' };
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
  ...patch,
});

/** A 3:4 photo (same shape as the flyer: no room to move without zoom) with faces. */
const photoWithFaces = (faces: Crop[]) =>
  makeAsset({ name: 'band', width: 1440, height: 1920, analysis: { avg: '#555555', palette: ['#cc3344'], lumaTop: 0.3, lumaMid: 0.3, lumaBottom: 0.3, faces } });

describe('faces on the flyer', () => {
  it('maps faces through the crop into artboard px (with margin)', () => {
    const a = photoWithFaces([{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }]);
    const el = makeImage(a, { x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0, y: 0, w: 1, h: 1 } });
    const [f] = facesOfPhoto(el, a, 1080, 1440);
    expect(f.x).toBeLessThan(0.4 * 1080);
    expect(f.x + f.w).toBeGreaterThan(0.6 * 1080);
    expect(f.y).toBeLessThan(0.4 * 1440);
  });

  it('drops faces outside the crop and tiny faces', () => {
    const a = photoWithFaces([{ x: 0.1, y: 0.05, w: 0.1, h: 0.1 }, { x: 0.5, y: 0.5, w: 0.01, h: 0.01 }]);
    const el = makeImage(a, { x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } });
    expect(facesOfPhoto(el, a, 1080, 1440)).toHaveLength(0);
  });

  it('small faces count when they are the main faces (full-body band shot), not next to a big face', () => {
    const el = (a: ReturnType<typeof photoWithFaces>) => makeImage(a, { x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0, y: 0, w: 1, h: 1 } });
    // Four members, faces ~43 × 50 px on the flyer: all kept.
    const band = photoWithFaces([0.25, 0.43, 0.55, 0.69].map((x) => ({ x, y: 0.2, w: 0.04, h: 0.035 })));
    expect(facesOfPhoto(el(band), band, 1080, 1440)).toHaveLength(4);
    // The same small face next to a close-up (a poster on the wall): dropped.
    const poster = photoWithFaces([{ x: 0.3, y: 0.3, w: 0.3, h: 0.25 }, { x: 0.8, y: 0.1, w: 0.04, h: 0.035 }]);
    expect(facesOfPhoto(el(poster), poster, 1080, 1440)).toHaveLength(1);
  });

  it('text boxes cover the lines, not the whole wrap width', () => {
    const t = makeText({ text: 'HI', fontSize: 0.1, w: 0.8, x: 0.1, align: 'center' });
    const r = textBox(t, 1000, 1000, measure);
    expect(r.w).toBeCloseTo(2 * 0.55 * 100);
    expect(r.x).toBeCloseTo(100 + (800 - r.w) / 2);
  });

  it('reports overlaps', () => {
    const a = photoWithFaces([{ x: 0.3, y: 0.05, w: 0.4, h: 0.2 }]);
    const doc = { ...newDoc(), assets: { [a.id]: a }, elements: [makeImage(a, { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0, y: 0, w: 1, h: 1 } }), makeText({ text: 'BIG NAME', y: 0.05, fontSize: 0.15 })] };
    expect(faceOverlaps(doc, measure)[0]?.share).toBeGreaterThan(0);
  });
});

describe('photo poster keeps faces clear (plan P4)', () => {
  const { info } = fixture({ support: [act('Glass Teeth'), act('Low Orbit')] });

  for (const [name, faces] of [
    ['face right where the headline goes', [{ x: 0.35, y: 0.08, w: 0.3, h: 0.17 }]],
    ['band of three high in the photo', [{ x: 0.15, y: 0.15, w: 0.14, h: 0.1 }, { x: 0.43, y: 0.12, w: 0.14, h: 0.1 }, { x: 0.71, y: 0.16, w: 0.13, h: 0.1 }]],
    ['face low, behind the lineup', [{ x: 0.4, y: 0.66, w: 0.2, h: 0.13 }]],
  ] as [string, Crop[]][]) {
    for (const useLogo of [false, true]) {
      it(`${name}${useLogo ? ' (logo)' : ''}: no text or logo on a face`, () => {
        const a = photoWithFaces(faces);
        const logo = makeAsset({ id: 'logo1', name: 'logo', width: 1000, height: 1000, analysis: { avg: '#111111', palette: [], lumaTop: 0.1, lumaMid: 0.1, lumaBottom: 0.1, background: 'dark', content: { x: 0, y: 0.35, w: 1, h: 0.3 } } });
        const show = { ...info, photoIds: [a.id], bandLogoId: useLogo ? 'logo1' : null };
        const d = buildFlyer({ templateId: 'poster', photoId: a.id, seed: 1, style: style({ useLogo }) }, show, { [a.id]: a, logo1: logo }, env);
        expect(coveredFaceArea(d, measure)).toBe(0);
      });
    }
  }

  it('without faces the layout is the standard one (headline on top, photo not zoomed)', () => {
    const a = photoWithFaces([]);
    const d = buildFlyer({ templateId: 'poster', photoId: a.id, seed: 1, style: style() }, { ...info, photoIds: [a.id] }, { [a.id]: a }, env);
    const head = d.elements.find((e) => e.bind === 'headliner')!;
    const photo = d.elements.find((e) => e.bind === 'mainPhoto');
    expect(head.y).toBeLessThan(0.3);
    expect(photo?.type === 'image' && photo.crop?.w).toBeCloseTo(1);
  });
});

describe('random faces across every layout (plan P4 property test)', () => {
  it('layouts with text outside the photo never cover a face; the poster rarely, and only when the faces fill the frame', async () => {
    const { planRecipes, avoidCoveredFaces } = await import('../generator');
    const { rngFrom } = await import('../templates/common');
    const { fixture, fullInfo } = await import('./helpers');
    const rng = rngFrom(42);
    let posterCovers = 0;
    let posters = 0;
    for (let k = 0; k < 40; k++) {
      // 1–6 faces of random size in a photo of random shape.
      const n = 1 + Math.floor(rng() * 6);
      const faces: Crop[] = Array.from({ length: n }, () => {
        const w = 0.04 + rng() * 0.16;
        return { x: rng() * (1 - w), y: rng() * 0.7, w, h: w * (0.9 + rng() * 0.4) };
      });
      const { assets, info, photos } = fixture({ ...fullInfo(), eventName: 'Fest' }, 1);
      const p = { ...photos[0], analysis: { ...photos[0].analysis!, faces } };
      const all = { ...assets, [p.id]: p };
      const show = { ...info, photoIds: [p.id] };
      const recipes = planRecipes({ show, assets: all, fontPairs: pairs, count: 0, seed: k, existing: [], mode: 'every' });
      for (const r of recipes) {
        const covered = coveredFaceArea(buildFlyer(r, show, all, env), measure);
        if (r.templateId === 'poster') {
          posters++;
          if (covered > 0) posterCovers++;
        } else expect(covered, `${r.templateId} with ${n} faces`).toBe(0);
      }
      // Sampled batches swap a covering poster for another layout of the same photo.
      const swapped = avoidCoveredFaces(recipes, { show, assets: all, fontPairs: pairs, existing: [] }, env, 'photo');
      for (const r of swapped) expect(coveredFaceArea(buildFlyer(r, show, all, env), measure)).toBe(0);
    }
    expect(posterCovers / posters).toBeLessThan(0.2);
  });
});
