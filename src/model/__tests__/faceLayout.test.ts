import { describe, expect, it } from 'vitest';
import { makeAsset, makeImage, makeText, newDoc } from '../doc';
import { coveredFaceArea, faceOverlaps, facesOfPhoto, textBox } from '../faceLayout';
import { buildFlyer, type BuildEnv } from '../generator';
import { TEMPLATES } from '../templates';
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
      // Three photos with the same faces, so the grid and collage layouts apply too.
      const { assets, info, photos } = fixture({ ...fullInfo(), eventName: 'Fest', priceDoor: '$10', tourDates: [{ date: '2026-12-01', venue: 'Mohawk', city: 'Austin' }] }, 3);
      const withFaces = photos.map((p0) => ({ ...p0, analysis: { ...p0.analysis!, faces } }));
      const all = { ...assets, ...Object.fromEntries(withFaces.map((p0) => [p0.id, p0])) };
      const show = { ...info, photoIds: withFaces.map((p0) => p0.id), bandLogoId: null };
      const recipes = planRecipes({ show, assets: all, fontPairs: pairs, count: 0, seed: k, existing: [], mode: 'every' }).filter((r) => r.photoId === withFaces[0].id);
      for (const r of recipes) {
        const covered = coveredFaceArea(buildFlyer(r, show, all, env), measure);
        if (r.templateId === 'poster') {
          posters++;
          if (covered > 0) posterCovers++;
        } else expect(covered, `${r.templateId} with ${n} faces`).toBe(0);
      }
      // Layouts outside the first batch (sampled batches only): never cover a face either.
      for (const t of TEMPLATES.filter((t0) => t0.inFirstBatch === false && (!t0.applies || t0.applies(show)))) {
        const r = { ...recipes[1], templateId: t.id };
        expect(coveredFaceArea(buildFlyer(r, show, all, env), measure), `${t.id} with ${n} faces`).toBe(0);
      }
      // Sampled batches swap a covering poster for another layout of the same photo.
      const swapped = avoidCoveredFaces(recipes, { show, assets: all, fontPairs: pairs, existing: [] }, env, 'photo');
      for (const r of swapped) expect(coveredFaceArea(buildFlyer(r, show, all, env), measure)).toBe(0);
    }
    expect(posterCovers / posters).toBeLessThan(0.2);
  }, 20_000);
});

describe('mark faces by hand (editor tool)', () => {
  it('a box drawn on the flyer maps back to the photo (through the crop) and round-trips via faceBoxes', async () => {
    const { boxToFace, faceBoxes } = await import('../faceLayout');
    const photo = { ...makeAsset({ width: 1000, height: 1000, analysis: { avg: '#000000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0, faces: [] } }), id: 'p' };
    const el = { ...makeImage(photo, { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0.25, y: 0, w: 0.5, h: 1 } }), assetId: 'p' };
    const doc = { ...newDoc(), assets: { p: photo }, elements: [el] };
    // A 108 × 144 px box at the middle of the 1080 × 1440 flyer.
    const hit = boxToFace(doc, { x: 486, y: 648, w: 108, h: 144 })!;
    expect(hit.assetId).toBe('p');
    expect(hit.face.x).toBeCloseTo(0.25 + 0.45 * 0.5);
    expect(hit.face.w).toBeCloseTo(0.05);
    expect(hit.face.h).toBeCloseTo(0.1);
    const back = faceBoxes({ ...doc, assets: { p: { ...photo, analysis: { ...photo.analysis!, faces: [hit.face] } } } })[0];
    expect(back.rect.x).toBeCloseTo(486);
    expect(back.rect.w).toBeCloseTo(108);
    expect(back.index).toBe(0);
  });

  it('a box drawn on a _mirrors image lands on the original photo', async () => {
    const { boxToFace } = await import('../faceLayout');
    const photo = { ...makeAsset({ width: 1000, height: 1000, analysis: { avg: '#000000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0, faces: [] } }), id: 'p', mirrorId: 'm' };
    const mirror = { ...makeAsset({ width: 1000, height: 3000 }), id: 'm', mirrorOf: 'p' };
    // The flyer shows the whole mirrored image (3× tall) squeezed into the frame.
    const el = { ...makeImage(mirror, { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 3, crop: { x: 0, y: 0, w: 1, h: 1 } }), assetId: 'm' };
    const doc = { ...newDoc(), artboard: { ...newDoc().artboard, width: 1000, height: 3000 }, assets: { p: photo, m: mirror }, elements: [el] };
    // A box in the middle third, at the top of the original.
    const hit = boxToFace(doc, { x: 100, y: 1000, w: 100, h: 300 })!;
    expect(hit.assetId).toBe('p');
    expect(hit.face.y).toBeCloseTo(0);
    expect(hit.face.h).toBeCloseTo(0.3);
  });
});

describe('stacking order', () => {
  it('text drawn under a photo (behind a cut-out band) does not cover its faces', () => {
    const photo = { ...makeAsset({ width: 1000, height: 1000, analysis: { avg: '#000000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0, faces: [{ x: 0.4, y: 0.1, w: 0.2, h: 0.2 }] } }), id: 'p' };
    const img = { ...makeImage(photo, { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 1440 / 1080 }), assetId: 'p' };
    const text = makeText({ text: 'BRAILLE', x: 0, y: 0.1, w: 1, fontSize: 0.2, align: 'center' });
    const behind = { ...newDoc(), assets: { p: photo }, elements: [text, img] };
    const over = { ...newDoc(), assets: { p: photo }, elements: [img, text] };
    expect(coveredFaceArea(behind, measure)).toBe(0);
    expect(coveredFaceArea(over, measure)).toBeGreaterThan(0);
    expect(faceOverlaps(behind, measure)).toHaveLength(0);
  });

  it('side-column poster keeps full readable show-info font sizes instead of shrinking by COLUMN_W', () => {
    const { info, assets } = fixture();
    const baseShow = {
      ...info,
      headliner: 'BRAILLE',
      eventName: 'BRAILLE Y AMIGOS',
      date: '2027-01-16',
      venue: 'Nodriza Estudio',
      city: 'Monterrey',
      state: 'N.L.',
      priceDoor: '$100 MXN',
      supportLabel: 'Nos acompañan',
      support: [act('Punkis'), act('Dependientes'), act('213 Quintas'), act('Imperio', 'Monclova'), act('Funeral Hymn', 'Altamira')],
    };
    const withFaces = (faces: Crop[]) => ({
      ...assets,
      p: { ...makeAsset({ width: 1080, height: 1440, analysis: { avg: '#111111', palette: [], lumaTop: 0.2, lumaMid: 0.2, lumaBottom: 0.2, faces } }), id: 'p' },
    });
    const recipe = { templateId: 'poster', photoId: 'p', seed: 1, style: style({ align: 'center', density: 'full' }) };
    const fullDoc = buildFlyer(recipe, { ...baseShow, photoIds: ['p'] }, withFaces([{ x: 0.35, y: 0.35, w: 0.25, h: 0.2 }]), { ...env, locale: 'es-MX' });
    const sideDoc = buildFlyer(recipe, { ...baseShow, photoIds: ['p'] }, withFaces([{ x: 0.62, y: 0.68, w: 0.32, h: 0.26 }]), { ...env, locale: 'es-MX' });
    const fontSizeOf = (d: typeof fullDoc, bind: string) => {
      const el = d.elements.find((e) => e.type === 'text' && e.bind === bind);
      return el && el.type === 'text' ? el.fontSize : 0;
    };
    const sideDate = sideDoc.elements.find((e) => e.type === 'text' && e.bind === 'date');
    expect(sideDate && sideDate.type === 'text' && sideDate.align).toBe('left');
    for (const bind of ['date', 'venue', 'address', 'tickets', 'supportLabel']) {
      expect(fontSizeOf(sideDoc, bind), bind).toBeGreaterThanOrEqual(fontSizeOf(fullDoc, bind) * 0.8);
    }
    expect(coveredFaceArea(sideDoc, measure)).toBe(0);
  });

  it('big column or 2 joined lines: whichever keeps the member faces clear (user 2026-12-14, old but gold)', () => {
    const { info, assets } = fixture();
    const show = {
      ...info,
      headliner: 'BRAILLE',
      supportLabel: 'Nos acompañan',
      support: [act('Punkis'), act('Dependientes'), act('213 Quintas'), act('Imperio', 'Monclova'), act('Funeral Hymn', 'Altamira')],
      photoIds: ['p'],
    };
    const withFaces = (faces: Crop[]) => ({
      ...assets,
      p: { ...makeAsset({ width: 1080, height: 1440, analysis: { avg: '#111111', palette: [], lumaTop: 0.2, lumaMid: 0.2, lumaBottom: 0.2, faces } }), id: 'p' },
    });
    const recipe = { templateId: 'poster', photoId: 'p', seed: 1, style: style({ align: 'center', density: 'minimal' }) };
    const lines = (d: ReturnType<typeof buildFlyer>) =>
      new Set(d.elements.filter((e) => e.type === 'text' && (e.bind ?? '').startsWith('support:')).map((e) => e.y.toFixed(3))).size;
    // A row of members across the lower middle, where the big 5-line column would sit.
    const row = [0.08, 0.3, 0.52, 0.74].map((x) => ({ x, y: 0.5, w: 0.16, h: 0.12 }));
    const crowded = buildFlyer(recipe, show, withFaces(row), env);
    expect(coveredFaceArea(crowded, measure)).toBe(0);
    expect(lines(crowded)).toBeLessThanOrEqual(2);
    // Faces high up: the big column (one band per line) stays.
    const high = buildFlyer(recipe, show, withFaces([{ x: 0.4, y: 0.12, w: 0.2, h: 0.12 }]), env);
    expect(lines(high)).toBe(5);
  });

  it('keeps eventName at the top even when headAtBottom moves the band logo down (BRAILLE 183/184) and prefers top-left when top-right has a face (BRAILLE 51/52)', () => {
    const { info, assets } = fixture();
    const baseShow = { ...info, headliner: 'BRAILLE', eventName: 'BRAILLE Y AMIGOS', photoIds: ['p'] };
    const withFaces = (faces: Crop[]) => ({
      ...assets,
      p: { ...makeAsset({ width: 1080, height: 1440, analysis: { avg: '#222222', palette: [], lumaTop: 0.3, lumaMid: 0.3, lumaBottom: 0.3, faces } }), id: 'p' },
    });
    // Case 1 (BRAILLE 183/184): faces across the upper-middle (y=0.18..0.34), empty wall at very top (y=0..0.15).
    const doc183 = buildFlyer(
      { templateId: 'poster', photoId: 'p', seed: 1, style: style({ align: 'center', density: 'minimal' }) },
      baseShow,
      withFaces([
        { x: 0.14, y: 0.19, w: 0.14, h: 0.14 },
        { x: 0.44, y: 0.17, w: 0.14, h: 0.14 },
        { x: 0.74, y: 0.16, w: 0.14, h: 0.14 },
      ]),
      { ...env, locale: 'es-MX' },
    );
    const ev183 = doc183.elements.find((e) => e.type === 'text' && e.bind === 'eventName');
    expect(ev183 && ev183.y).toBeLessThan(0.15);
    expect(coveredFaceArea(doc183, measure)).toBe(0);

    // Case 2 (BRAILLE 51/52): big face in top-right (x=0.62..0.92, y=0.02..0.24), open sky in top-left.
    const doc51 = buildFlyer(
      { templateId: 'poster', photoId: 'p', seed: 1, style: style({ align: 'center', density: 'full', hideBandName: true }) },
      baseShow,
      withFaces([
        { x: 0.62, y: 0.02, w: 0.28, h: 0.22 },
        { x: 0.18, y: 0.52, w: 0.22, h: 0.2 },
      ]),
      { ...env, locale: 'es-MX' },
    );
    const ev51 = doc51.elements.find((e) => e.type === 'text' && e.bind === 'eventName');
    expect(ev51 && ev51.y).toBeLessThan(0.15);
    expect(ev51 && ev51.type === 'text' && ev51.align).toBe('left');
    expect(coveredFaceArea(doc51, measure)).toBe(0);

    // Case 3 (BRAILLE 257/258): vocalist's raw face starts at y=0.109 (only hair is above it) → eventName stays top-center.
    const doc257 = buildFlyer(
      { templateId: 'poster', photoId: 'p', seed: 1, style: style({ align: 'center', density: 'minimal', hideBandName: true }) },
      baseShow,
      withFaces([{ x: 0.251, y: 0.109, w: 0.153, h: 0.217 }]),
      { ...env, locale: 'es-MX' },
    );
    const ev257 = doc257.elements.find((e) => e.type === 'text' && e.bind === 'eventName');
    expect(ev257 && ev257.y).toBeLessThan(0.12);
    expect(ev257 && ev257.type === 'text' && ev257.align).toBe('center');
    expect(coveredFaceArea(doc257, measure)).toBe(0);
  });
});
