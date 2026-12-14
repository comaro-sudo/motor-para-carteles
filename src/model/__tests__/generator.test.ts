import { describe, expect, it } from 'vitest';
import { autoVariations, buildFlyer, firstBatch, planRecipes, showForDensity, type BuildEnv } from '../generator';
import { contrast, luminance } from '../color';
import { TEMPLATES } from '../templates';
import type { Asset, FlyerDoc, Recipe, Style, TextElement } from '../types';
import { makeAsset, usedAssetIds } from '../doc';
import { blockOverlaps } from '../faceLayout';
import { bodiesUnderFaces, cleanCutout } from '../templates/extra';
import { act, fixture, fullInfo, measure, pairs } from './helpers';

const env = (locale = 'en-US'): BuildEnv => ({ presetId: 'ig-3x4', fontPairs: pairs, measure, locale });

const style = (patch: Partial<Style> = {}): Style => ({
  treatment: 'color',
  placement: 'full',
  bg: '#335577',
  fg: '#ffffff',
  accent: '#ff3355',
  duotone: ['#000000', '#ffffff'],
  fontPairId: 'condensed',
  align: 'center',
  density: 'full',
  ...patch,
});

const binds = (d: FlyerDoc) => d.elements.map((e) => e.bind);
const textOf = (d: FlyerDoc, bind: string) => (d.elements.find((e) => e.bind === bind) as TextElement | undefined)?.text;

describe('planRecipes', () => {
  it('9:16 is opt-in, doubles the first batch and keeps every look/seed', async () => {
    const { firstBatch } = await import('../generator');
    const { textBox, blockOverlaps } = await import('../faceLayout');
    const { info, assets } = fixture(fullInfo());
    const base = firstBatch(info, assets, pairs, 42);
    const both = firstBatch({ ...info, batch: { twins: true, dark: true, noBand: true, portrait916: true } }, assets, pairs, 42);
    expect(both).toHaveLength(base.length * 2);
    expect(both.filter((r) => !r.format)).toEqual(base);
    for (const r of both.filter((r) => r.format)) {
      const doc = buildFlyer(r, info, assets, env());
      expect([doc.artboard.width, doc.artboard.height]).toEqual([1080, 1920]);
      for (const el of doc.elements.filter((e) => e.type === 'text')) {
        expect(el.x * 1080).toBeGreaterThanOrEqual(53);
        expect((el.x + el.w) * 1080).toBeLessThanOrEqual(951);
        expect(el.y * 1920).toBeGreaterThanOrEqual(239);
        expect(el.y * 1920).toBeLessThan(1480);
        const box = textBox(el as TextElement, 1080, 1920, measure);
        expect(box.y + box.h).toBeLessThanOrEqual(1481);
      }
      expect(blockOverlaps(doc, measure)).toHaveLength(0);
    }
  });
  it('is deterministic for a seed', () => {
    const { assets, info } = fixture();
    const a = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 42, existing: [] });
    const b = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 42, existing: [] });
    expect(a).toEqual(b);
    expect(a).toHaveLength(12);
  });

  it('spreads across every template and every photo', () => {
    const { assets, info } = fixture({}, 4);
    const r = planRecipes({ show: info, assets, fontPairs: pairs, count: 48, seed: 7, existing: [] });
    const fitting = TEMPLATES.filter((t) => !t.applies || t.applies(info)).map((t) => t.id);
    expect(fitting).not.toContain('night'); // no event name
    expect(new Set(r.map((x) => x.templateId))).toEqual(new Set(fitting));
    expect(new Set(r.map((x) => x.photoId)).size).toBe(4);
  });

  it('never repeats an existing recipe', () => {
    const { assets, info } = fixture();
    const first = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 1, existing: [] });
    const more = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 1, existing: first });
    const key = (r: Recipe) => JSON.stringify([r.templateId, r.photoId, r.style]);
    const firstKeys = new Set(first.map(key));
    expect(more.some((r) => firstKeys.has(key(r)))).toBe(false);
  });

  it('"more like this" keeps the locked template and photo', () => {
    const { assets, info, photos } = fixture();
    const r = planRecipes({ show: info, assets, fontPairs: pairs, count: 4, seed: 3, existing: [], lock: { templateId: 'house', photoId: photos[1].id } });
    expect(r.length).toBeGreaterThan(0);
    for (const x of r) {
      expect(x.templateId).toBe('house');
      expect(x.photoId).toBe(photos[1].id);
    }
  });

  it('house and editorial backgrounds give readable text', () => {
    const { assets, info } = fixture();
    const r = planRecipes({ show: info, assets, fontPairs: pairs, count: 30, seed: 11, existing: [] });
    for (const x of r.filter((y) => y.templateId !== 'poster')) {
      expect(['#111111', '#ffffff', '#1a1a1a']).toContain(x.style.fg);
    }
  });
});

describe('buildFlyer', () => {
  it('is deterministic', () => {
    const { assets, info, photos } = fixture();
    const recipe: Recipe = { templateId: 'house', photoId: photos[0].id, seed: 9, style: style() };
    const a = buildFlyer(recipe, info, assets, env());
    const b = buildFlyer(recipe, info, assets, env());
    const strip = (d: FlyerDoc) => d.elements.map(({ id: _id, ...rest }) => rest);
    expect(strip(a)).toEqual(strip(b));
  });

  it('minimal density drops the optional info', () => {
    const { assets, info, photos, l1 } = fixture();
    const full = { ...info, ...fullInfo([l1.id]) };
    for (const t of TEMPLATES) {
      const r = (density: Style['density']): Recipe => ({ templateId: t.id, photoId: photos[0].id, seed: 1, style: style({ density }) });
      const rich = binds(buildFlyer(r('full'), full, assets, env('es-MX')));
      const min = binds(buildFlyer(r('minimal'), full, assets, env('es-MX')));
      expect(rich, t.id).toContain('logo:0');
      expect(min, t.id).not.toContain('logo:0');
      expect(min, t.id).not.toContain('presenter');
      expect(min, t.id).toContain('date');
      expect(min, t.id).toContain('venue');
    }
  });

  it('showForDensity keeps band, date, venue, room and city', () => {
    const { info } = fixture({ ...fullInfo(), room: 'Side Room', releaseNote: 'New Album', extras: 'VIP', freeWithRsvp: true });
    const m = showForDensity(info, 'minimal');
    expect(m.headliner).toBe(info.headliner);
    expect(m.venue).toBe(info.venue);
    expect(m.room).toBe('Side Room');
    expect(m.city).toBe('Monterrey');
    expect(m.releaseNote).toBe('');
    expect(m.extras).toBe('');
    expect(m.freeWithRsvp).toBe(false);
    expect(m.tickets).toBe('');
    expect(m.address).toBe('');
  });
});

describe('templates', () => {
  const { assets, info, photos } = fixture({ ...fullInfo() });

  for (const t of TEMPLATES) {
    describe(t.id, () => {
      const doc = buildFlyer({ templateId: t.id, photoId: photos[0].id, seed: 5, style: style({ fontPairId: t.fontKinds.includes('serif') ? 'serif' : 'condensed' }) }, info, assets, env('es-MX'));
      const { width: W, height: H } = doc.artboard;

      it('has a photo and the core lines', () => {
        expect(binds(doc)).toContain('mainPhoto');
        for (const b of ['headliner', 'date', 'venue']) expect(binds(doc)).toContain(b);
      });

      it('keeps text inside the artboard', () => {
        for (const e of doc.elements) {
          if (e.type !== 'text') continue;
          expect(e.y * H, `${e.bind}`).toBeGreaterThanOrEqual(0);
          expect(e.y * H, `${e.bind}`).toBeLessThan(H);
          expect(e.x * W, `${e.bind}`).toBeGreaterThanOrEqual(0);
          expect((e.x + e.w) * W, `${e.bind}`).toBeLessThanOrEqual(W + 0.5);
        }
      });

      it('photo crop stays inside the source', () => {
        const p = doc.elements.find((e) => e.bind === 'mainPhoto');
        expect(p?.type).toBe('image');
        if (p?.type !== 'image' || !p.crop) return;
        expect(p.crop.x).toBeGreaterThanOrEqual(0);
        expect(p.crop.y).toBeGreaterThanOrEqual(0);
        expect(p.crop.x + p.crop.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(p.crop.y + p.crop.h).toBeLessThanOrEqual(1 + 1e-9);
      });

      it('uses the event name as headline when there is no main band', () => {
        const d = buildFlyer({ templateId: t.id, photoId: photos[0].id, seed: 5, style: style() }, { ...info, headliner: '', eventName: 'Emo Nite' }, assets, env());
        expect(textOf(d, 'eventName')?.toUpperCase()).toContain('EMO NITE');
        expect(binds(d)).not.toContain('headliner');
      });
    });
  }

  it('house stretches the band name and splits long names over two lines', () => {
    const short = buildFlyer({ templateId: 'house', photoId: photos[0].id, seed: 1, style: style() }, { ...info, headliner: 'IVRI' }, assets, env());
    const long = buildFlyer({ templateId: 'house', photoId: photos[0].id, seed: 1, style: style() }, { ...info, headliner: 'Nik Parr and the Selfless Lovers' }, assets, env());
    const s = short.elements.find((e) => e.bind === 'headliner') as TextElement;
    const l = long.elements.find((e) => e.bind === 'headliner') as TextElement;
    expect(s.stretch).toBeGreaterThan(1);
    expect(l.text).toContain('\n');
  });
});

describe('band logo', () => {
  const { assets, info, photos } = fixture();
  const logo = { ...photos[0], id: 'logo1', width: 1000, height: 1000, aspect: 1, analysis: { avg: '#111111', palette: [], lumaTop: 0.1, lumaMid: 0.3, lumaBottom: 0.1, background: 'dark' as const, content: { x: 0, y: 0.35, w: 1, h: 0.3 } } };
  const withLogo = { ...info, bandLogoId: logo.id };
  const all = { ...assets, [logo.id]: logo };

  for (const t of TEMPLATES) {
    it(`${t.id}: uses the trimmed, tinted logo as the headline`, () => {
      const d = buildFlyer({ templateId: t.id, photoId: photos[0].id, seed: 2, style: style({ useLogo: true, fg: '#ffffff' }) }, withLogo, all, env());
      const head = d.elements.find((e) => e.bind === 'headliner');
      expect(head?.type).toBe('image');
      if (head?.type !== 'image') return;
      expect(head.assetId).toBe('logo1');
      expect(head.crop).toEqual({ x: 0, y: 0.35, w: 1, h: 0.3 });
      expect(head.aspect).toBeCloseTo(0.3, 5); // trimmed box, not the square file
      expect(head.tint?.key).toBe('light');
    });
  }

  it('falls back to the typed name when the style says so', () => {
    const d = buildFlyer({ templateId: 'poster', photoId: photos[0].id, seed: 2, style: style({ useLogo: false }) }, withLogo, all, env());
    expect(d.elements.find((e) => e.bind === 'headliner')?.type).toBe('text');
  });

  it('planner uses the logo on every flyer when one is given (typed name = a variation)', () => {
    const r = planRecipes({ show: withLogo, assets: all, fontPairs: pairs, count: 24, seed: 5, existing: [] });
    expect(r.every((x) => x.style.useLogo)).toBe(true);
  });

  it('first batch: every flyer has a twin in the other look (B&W ↔ colour)', () => {
    const show = { ...withLogo, eventName: `${withLogo.headliner} y amigos` };
    const r = planRecipes({ show, assets: all, fontPairs: pairs, count: 0, seed: 5, existing: [], mode: 'every', alsoWithoutBandName: true, alsoBlackAndWhite: true });
    const key = (x: (typeof r)[number]) => `${x.seed}|${!!x.style.hideBandName}`;
    const groups = new Map<string, typeof r>();
    for (const x of r.filter((x) => !x.style.darkTwin)) groups.set(key(x), [...(groups.get(key(x)) ?? []), x]);
    for (const g of groups.values()) {
      expect(g.length).toBe(2);
      expect(g[1].style.treatment).toBe(g[0].style.treatment === 'bw' ? 'color' : 'bw');
    }
  });

  it('first batch: light house/editorial colour flyers also get a dark-palette twin', () => {
    const show = { ...withLogo, eventName: `${withLogo.headliner} y amigos` };
    const r = planRecipes({ show, assets: all, fontPairs: pairs, count: 0, seed: 5, existing: [], mode: 'every', alsoWithoutBandName: true, alsoBlackAndWhite: true, alsoDarkTwin: true });
    const dark = r.filter((x) => x.style.darkTwin);
    const light = r.filter((x) => ['house', 'editorial'].includes(x.templateId) && x.style.treatment === 'color' && !x.style.darkTwin && luminance(x.style.bg) > 0.18);
    expect(light.length).toBeGreaterThan(0);
    expect(dark.length).toBe(light.length);
    for (const d of dark) {
      expect(['house', 'editorial']).toContain(d.templateId);
      expect(d.style.treatment).toBe('color');
      expect(luminance(d.style.bg)).toBeLessThan(0.05);
      expect(d.style.fg).toBe('#ffffff');
      expect(contrast(d.style.accent, d.style.bg)).toBeGreaterThanOrEqual(3.5);
      // Same flyer otherwise: its light sibling has the same seed and band-name flags.
      expect(light.some((l) => l.seed === d.seed && !!l.style.hideBandName === !!d.style.hideBandName)).toBe(true);
    }
    // Other layouts and B&W never get one.
    expect(r.some((x) => x.style.darkTwin && x.templateId !== 'house' && x.templateId !== 'editorial')).toBe(false);
  });
});

describe('template applicability', () => {
  const { assets, info, photos } = fixture();
  it('themed night only with an event name; lineup only with support acts', () => {
    const plan = (show: typeof info) => new Set(planRecipes({ show, assets, fontPairs: pairs, count: 30, seed: 3, existing: [] }).map((r) => r.templateId));
    expect(plan({ ...info, eventName: 'Emo Nite' }).has('night')).toBe(true);
    expect(plan(info).has('night')).toBe(false);
    expect(plan({ ...info, support: [] }).has('lineup')).toBe(false);
    expect(plan(info).has('lineup')).toBe(true);
  });

  it('lineup puts every act on its own stretched line', () => {
    const d = buildFlyer({ templateId: 'lineup', photoId: photos[0].id, seed: 1, style: style({ fg: '#ffffff', accent: '#ff3355' }) }, info, assets, env());
    const lines = d.elements.filter((e): e is TextElement => e.type === 'text' && (e.bind === 'headliner' || !!e.bind?.startsWith('support:')));
    expect(lines.map((l) => l.text)).toEqual(['NIGHT STATIC', 'GLASS TEETH', 'LOW ORBIT']);
    for (const l of lines) expect(l.stretch).toBeGreaterThan(0);
    expect(lines[1].fill).not.toBe(lines[0].fill); // alternating colours
    expect(lines[0].fontSize).toBeGreaterThan(lines[1].fontSize * 0.9);
  });

  it('night makes the event name the headline and lists the band below', () => {
    const d = buildFlyer({ templateId: 'night', photoId: photos[0].id, seed: 1, style: style() }, { ...info, eventName: 'Braille y amigos' }, assets, env('es-MX'));
    expect(textOf(d, 'eventName')?.replace(/\n/g, ' ')).toBe('BRAILLE Y AMIGOS');
    expect(textOf(d, 'headliner')).toBe('Night Static');
    const photo = d.elements.find((e) => e.bind === 'mainPhoto');
    expect(Math.abs(photo?.rotation ?? 0)).toBeLessThanOrEqual(3);
  });
});


describe('support act cities (from the user\'s BRAILLE v3 edit)', () => {
  const { assets, info, photos } = fixture();
  const show = { ...info, support: [act('213 Quintas'), act('Imperio', 'Monclova'), act('Funeral Hymn', 'Altamira')] };
  const withNote = pairs.map((p) => ({ ...p, note: { family: 'Segoe UI', weight: 400 } }));
  const d = buildFlyer({ templateId: 'poster', photoId: photos[0].id, seed: 1, style: style() }, show, assets, { ...env(), fontPairs: withNote });
  const el = (b: string) => d.elements.find((e) => e.bind === b) as TextElement;

  it('one layer per act name, one per city', () => {
    expect([el('support:0').text, el('support:1').text, el('support:2').text]).toEqual(['213 Quintas', 'Imperio', 'Funeral Hymn']);
    expect(el('origin:0')).toBeUndefined(); // no city → name only
    expect(el('origin:1').text).toBe('(monclova)');
    expect(el('origin:2').text).toBe('(altamira)');
  });

  it('city is smaller, in the lighter note font, on the same baseline, right after the name', () => {
    const name = el('support:1');
    const city = el('origin:1');
    expect(city.fontFamily).toBe('Segoe UI');
    expect(city.fontSize / name.fontSize).toBeCloseTo(0.48, 2);
    const H = d.artboard.height;
    const W = d.artboard.width;
    const baseline = (t: TextElement) => t.y * H + t.fontSize * W * 0.75;
    expect(baseline(city)).toBeCloseTo(baseline(name), 0);
    expect(city.x).toBeGreaterThan(name.x + name.w * 0.9);
  });

  it('each name + city pair is centred together', () => {
    const W = d.artboard.width;
    const name = el('support:1');
    const city = el('origin:1');
    const left = name.x * W;
    const right = (city.x + city.w / 1.1) * W;
    expect((left + right) / 2).toBeCloseTo(W / 2, -1);
  });
});

describe("'every' mode: every photo in every layout", () => {
  it('one flyer per photo × fitting template, photo by photo', () => {
    const { assets, info, photos } = fixture({}, 4);
    const r = planRecipes({ show: info, assets, fontPairs: pairs, count: 1, seed: 3, existing: [], mode: 'every' });
    const fitting = TEMPLATES.filter((t) => t.inFirstBatch !== false).filter((t) => !t.applies || t.applies(info));
    expect(r).toHaveLength(photos.length * fitting.length);
    for (const p of photos) for (const t of fitting) expect(r.filter((x) => x.photoId === p.id && x.templateId === t.id)).toHaveLength(1);
    expect(r.slice(0, fitting.length).every((x) => x.photoId === r[0].photoId)).toBe(true); // grouped by photo
  });

  it('uses weak photos too (no filtering)', () => {
    const { assets, info } = fixture({}, 6);
    const weak = { ...Object.values(assets)[0], id: 'weak', width: 300, height: 200, aspect: 0.66 };
    const all = { ...assets, weak };
    const r = planRecipes({ show: { ...info, photoIds: [...info.photoIds, 'weak'] }, assets: all, fontPairs: pairs, count: 1, seed: 3, existing: [], mode: 'every' });
    expect(r.some((x) => x.photoId === 'weak')).toBe(true);
  });
});

describe('subtle text outlines (user requests 2026-11-16)', () => {
  const { assets, info, photos } = fixture();
  it('white text gets a very thin black outline; black and coloured text a very thin white one', () => {
    const d = buildFlyer({ templateId: 'poster', photoId: photos[0].id, seed: 1, style: style({ fg: '#ffffff' }) }, info, assets, env());
    const texts = d.elements.filter((e): e is TextElement => e.type === 'text');
    for (const t of texts) {
      if (t.fill === '#ffffff') {
        expect(t.stroke, t.bind).toBe('#000000');
        expect(t.strokeWidth, t.bind).toBeGreaterThan(0);
        expect(t.strokeWidth * t.fontSize * d.artboard.width, t.bind).toBeLessThan(Math.max(3, t.fontSize * d.artboard.width * 0.05));
      }
    }
    const light = buildFlyer({ templateId: 'editorial', photoId: photos[0].id, seed: 1, style: style({ fg: '#1a1a1a', bg: '#ffffff' }) }, info, assets, env());
    const dark = light.elements.filter((e): e is TextElement => e.type === 'text');
    expect(dark.length).toBeGreaterThan(3);
    for (const t of dark) {
      if (t.fill === '#ffffff') continue;
      expect(t.stroke, `${t.bind} ${t.fill}`).toBe('#ffffff');
      expect(t.strokeWidth * t.fontSize * light.artboard.width, t.bind).toBeLessThan(Math.max(3, t.fontSize * light.artboard.width * 0.05));
    }
  });
});

describe('no band name (user request 2026-11-16)', () => {
  const { assets, info, photos } = fixture();
  const logo = { ...photos[0], id: 'logo1', analysis: { ...photos[0].analysis!, background: 'dark' as const, content: { x: 0, y: 0.3, w: 1, h: 0.4 } } };
  const show = { ...info, eventName: 'Braille y amigos', bandLogoId: 'logo1' };
  const all = { ...assets, logo1: logo };
  for (const t of TEMPLATES) {
    it(`${t.id}: neither logo nor typed band name; the event name stays`, () => {
      const d = buildFlyer({ templateId: t.id, photoId: photos[0].id, seed: 2, style: style({ hideBandName: true, useLogo: true }) }, show, all, env());
      expect(d.elements.some((e) => e.bind === 'headliner')).toBe(false);
      expect(d.elements.some((e) => e.type === 'image' && e.assetId === 'logo1')).toBe(false);
      expect(d.elements.some((e) => e.bind === 'eventName')).toBe(true);
    });
  }
  it('poster keeps the event name small (no big headline)', () => {
    const d = buildFlyer({ templateId: 'poster', photoId: photos[0].id, seed: 2, style: style({ hideBandName: true }) }, show, all, env());
    const ev = d.elements.find((e) => e.bind === 'eventName') as TextElement;
    expect(ev.fontSize * d.artboard.width).toBeLessThan(d.artboard.width * 0.07);
  });
  it('ignored without an event name (the band must appear somewhere)', () => {
    const d = buildFlyer({ templateId: 'poster', photoId: photos[0].id, seed: 2, style: style({ hideBandName: true }) }, info, assets, env());
    expect(d.elements.some((e) => e.bind === 'headliner')).toBe(true);
  });
});

describe('the engine makes variations by itself', () => {
  const { assets, info, photos } = fixture();
  const show = { ...info, eventName: 'Braille y amigos', bandLogoId: 'logo1' };
  const base = { templateId: 'poster', photoId: photos[0].id, seed: 7, style: style({ treatment: 'duotone', useLogo: true }) };
  it('other treatments + band-name options, skipping existing ones', () => {
    const v = autoVariations(base, show, [base]);
    expect(v.map((r) => r.style.treatment).filter((t) => t !== 'duotone').sort()).toEqual(['bw', 'color', 'neon']);
    expect(v.some((r) => r.style.hideBandName)).toBe(true);
    expect(v.some((r) => !r.style.useLogo && !r.style.hideBandName && r.style.treatment === 'duotone')).toBe(true);
    for (const r of v) expect([r.templateId, r.photoId, r.seed]).toEqual([base.templateId, base.photoId, base.seed]);
    expect(autoVariations(base, show, [base, ...v])).toHaveLength(0);
  });
  it('sampled batches favour the layouts the user liked', () => {
    const r = planRecipes({ show: { ...show, bandLogoId: null }, assets, fontPairs: pairs, count: 40, seed: 5, existing: [] });
    const n = (id: string) => r.filter((x) => x.templateId === id).length;
    expect(n('poster')).toBeGreaterThan(n('editorial') * 3);
    expect(n('editorial')).toBeGreaterThan(0);
  });
});

describe('poster: text colour per text box', () => {
  it('a headline over a dark-left / bright-right background becomes white with the soft shadow', () => {
    const { assets, info, photos } = fixture();
    const p = photos[0];
    // Grid 12 × 16: left half dark, right half bright sky, everywhere.
    const grid = Array.from({ length: 16 * 12 }, (_, i) => (i % 12 < 6 ? 0.1 : 0.95));
    const photo = { ...p, aspect: 1440 / 1080, analysis: { ...p.analysis!, grid, lumaTop: 0.5, lumaMid: 0.5, lumaBottom: 0.5 } };
    const d = buildFlyer({ templateId: 'poster', photoId: p.id, seed: 3, style: style({ treatment: 'color', fg: '#111111', align: 'center' }) }, info, { ...assets, [p.id]: photo }, env());
    const head = d.elements.find((e): e is TextElement => e.type === 'text' && e.bind === 'headliner')!;
    expect(head.fill).toBe('#ffffff');
    expect(head.shadow).toBe(true);
    expect(head.stroke).toBe('#000000');
  });

  it('empty space text placement: prefers calm bottom region when top is busy', () => {
    const { assets, info, photos } = fixture();
    const p = photos[0];
    // Grid 12 × 16: top 6 rows busy alternating black and white, bottom 10 rows calm solid dark
    const grid = Array.from({ length: 16 * 12 }, (_, i) => {
      const y = Math.floor(i / 12);
      return y < 6 ? (i % 2 === 0 ? 0.05 : 0.95) : 0.1;
    });
    const photo = { ...p, aspect: 1440 / 1080, analysis: { ...p.analysis!, faces: [], grid } };
    const d = buildFlyer({ templateId: 'poster', photoId: p.id, seed: 1, style: style({ treatment: 'color' }) }, info, { ...assets, [p.id]: photo }, env());
    const head = d.elements.find((e): e is TextElement => e.type === 'text' && e.bind === 'headliner')!;
    // Headline placed at bottom (y > 0.4) because top is busy
    expect(head.y).toBeGreaterThan(0.4);
  });
});

describe('white logo over a light photo: subtle black outline (user 2026-11-21)', () => {
  it('outlined only when the logo is white and some of the photo behind it is light', async () => {
    const { logoOutlineFor, LOGO_OUTLINE_OPACITY } = await import('../templates/common');
    const { makeAsset, makeImage } = await import('../doc');
    const grid = (left: number, right: number) => Array.from({ length: 16 * 12 }, (_, i) => (i % 12 < 6 ? left : right));
    const photoOf = (g: number[]) => ({ ...makeAsset({ width: 1080, height: 1440, analysis: { avg: '#777777', palette: [], lumaTop: 0.5, lumaMid: 0.5, lumaBottom: 0.5, grid: g } }), id: 'p' });
    const logoAsset = { ...makeAsset({ width: 900, height: 300 }), id: 'l' };
    const ctxFor = (g: number[]) =>
      ({ artboard: { width: 1080, height: 1440 }, assets: { p: photoOf(g), l: logoAsset }, style: style({ treatment: 'color' }) }) as unknown as Parameters<typeof logoOutlineFor>[0];
    const p = makeImage(photoOf(grid(0.5, 0.5)), { bind: 'mainPhoto', x: 0, y: 0, w: 1, aspect: 1440 / 1080, crop: { x: 0, y: 0, w: 1, h: 1 } });
    const pe = { ...p, assetId: 'p' };
    const logo = (color: string) => ({ ...makeImage(logoAsset, { bind: 'headliner', x: 0.05, y: 0.1, w: 0.9, aspect: 1 / 3, tint: { color, key: 'light' as const } }), assetId: 'l' });
    const bright = logoOutlineFor(ctxFor(grid(0.9, 0.9)), logo('#ffffff'), pe)!;
    expect(bright.color).toBe('#000000');
    expect(bright.opacity).toBe(LOGO_OUTLINE_OPACITY);
    // 0.5% of a 324 px tall logo ≈ 1.6 px, as a fraction of its 972 px width.
    expect(bright.width * 972).toBeCloseTo(1.62, 1);
    expect(logoOutlineFor(ctxFor(grid(0.1, 0.1)), logo('#ffffff'), pe)).toBeUndefined(); // dark photo
    expect(logoOutlineFor(ctxFor(grid(0.9, 0.9)), logo('#111111'), pe)).toBeUndefined(); // black logo
    expect(logoOutlineFor(ctxFor(grid(0.1, 0.9)), logo('#ffffff'), pe)).toBeDefined(); // half sky
    expect(logoOutlineFor(ctxFor(grid(0.9, 0.9)), logo('#ffffff'), null)).toBeUndefined(); // plain background
    // Thickness clamped to 1–3 px.
    const huge = { ...logo('#ffffff'), aspect: 1.2 };
    const o = logoOutlineFor(ctxFor(grid(0.9, 0.9)), huge, pe)!;
    expect(o.width * 972).toBeLessThanOrEqual(3.0001);
  });

  it('house, editorial and night logos (plain background) never get one', () => {
    const { assets, info, l1 } = fixture({ ...fullInfo(), eventName: 'Fest' });
    const show = { ...info, bandLogoId: l1.id };
    for (const templateId of ['house', 'editorial', 'night']) {
      const d = buildFlyer({ templateId, photoId: info.photoIds[0], seed: 2, style: style({ treatment: 'color', useLogo: true, bg: '#f2ece0', fg: '#1a1a1a' }) }, show, assets, env());
      expect(d.elements.some((e) => e.type === 'image' && !!e.outline)).toBe(false);
    }
  });
});

describe('first batch versions (show dialog switches)', () => {
  it('twins double, dark adds, no-band doubles; all on by default', async () => {
    const { firstBatch } = await import('../generator');
    const { assets, info } = fixture({ ...fullInfo(), eventName: 'Night Static y amigos' });
    const n = (batch?: { twins: boolean; dark: boolean; noBand: boolean }) => firstBatch({ ...info, batch }, assets, pairs, 1);
    const all = n();
    const bare = n({ twins: false, dark: false, noBand: false });
    expect(n({ twins: true, dark: false, noBand: false })).toHaveLength(bare.length * 2);
    expect(n({ twins: false, dark: false, noBand: true })).toHaveLength(bare.length * 2);
    const dark = n({ twins: false, dark: true, noBand: false });
    expect(dark.filter((r) => r.style.darkTwin).length).toBe(dark.length - bare.length);
    expect(all.length).toBe(n({ twins: true, dark: true, noBand: true }).length);
    expect(all.some((r) => r.style.darkTwin) && all.some((r) => r.style.hideBandName) && all.some((r) => r.style.treatment === 'bw')).toBe(true);
  });
});

describe('photos marked "don\'t use"', () => {
  it('make no new flyers in any mode', async () => {
    const { firstBatch } = await import('../generator');
    const { assets, info, photos } = fixture({}, 3);
    const show = { ...info, unusedPhotoIds: [photos[0].id] };
    expect(firstBatch(show, assets, pairs, 1).some((r) => r.photoId === photos[0].id)).toBe(false);
    expect(planRecipes({ show, assets, fontPairs: pairs, count: 30, seed: 2, existing: [] }).some((r) => r.photoId === photos[0].id)).toBe(false);
    expect(firstBatch(info, assets, pairs, 1).some((r) => r.photoId === photos[0].id)).toBe(true);
  });
});

describe('grit finish', () => {
  it('reaches the photo element, seeded by the photo; clean adds nothing; layout unchanged', () => {
    const { assets, info, photos } = fixture();
    const r = { templateId: 'poster', photoId: photos[0].id, seed: 4, style: style({ treatment: 'bw' }) };
    const clean = buildFlyer(r, info, assets, env());
    const ht = buildFlyer({ ...r, style: { ...r.style, finish: 'grain' } }, info, assets, env());
    const main = (d: FlyerDoc) => d.elements.find((e) => e.type === 'image' && e.bind === 'mainPhoto') as Extract<FlyerDoc['elements'][number], { type: 'image' }>;
    expect(main(clean).finish).toBeUndefined();
    expect(main(ht).finish?.kind).toBe('grain');
    // A removed finish saved in an older file: drawn clean.
    const old = buildFlyer({ ...r, style: { ...r.style, finish: 'halftone' as never } }, info, assets, env());
    expect(main(old).finish).toBeUndefined();
    expect(main(ht).finish?.seed).toBe(main(buildFlyer({ ...r, style: { ...r.style, finish: 'grain' } }, info, assets, env())).finish?.seed);
    // Same layout: only the finish differs.
    expect(ht.elements.map((e) => [e.type, e.x, e.y, e.w])).toEqual(clean.elements.map((e) => [e.type, e.x, e.y, e.w]));
  });
});

describe('grain on posters by default (user 2026-12-03, option B)', () => {
  it('posters come with grain in every look (no duplicate clean copies); other layouts stay clean; grain: false gives clean posters', async () => {
    const { firstBatch, planRecipes } = await import('../generator');
    const { assets, info } = fixture({ ...fullInfo(), eventName: 'Night Static y amigos' });
    const on = firstBatch(info, assets, pairs, 1);
    const off = firstBatch({ ...info, batch: { twins: true, dark: true, noBand: true, grain: false } }, assets, pairs, 1);
    const grain = on.filter((r) => r.style.finish === 'grain');
    const postersOn = on.filter((r) => r.templateId === 'poster');
    const postersOff = off.filter((r) => r.templateId === 'poster');
    expect(on.length).toBe(off.length);
    expect(grain.length).toBe(postersOn.length);
    expect(postersOn.length).toBe(postersOff.length);
    expect(grain.every((r) => r.templateId === 'poster')).toBe(true);
    expect(new Set(grain.map((r) => r.style.treatment === 'bw')).size).toBe(2); // colour and B&W
    expect(off.some((r) => r.style.finish === 'grain')).toBe(false);
    // Sampled batches ("Generate more") also default posters to grain unless grain: false.
    const sampledOn = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 3, existing: [], lock: { templateId: 'poster' } });
    const sampledOff = planRecipes({ show: { ...info, batch: { twins: true, dark: true, noBand: true, grain: false } }, assets, fontPairs: pairs, count: 12, seed: 3, existing: [], lock: { templateId: 'poster' } });
    expect(sampledOn.every((r) => r.style.finish === 'grain')).toBe(true);
    expect(sampledOff.every((r) => !r.style.finish)).toBe(true);
  });
});

describe('house: air above the date after a long lineup', () => {
  it('a 3+ line lineup gets more space before the date line than a 1-line one', () => {
    const gapOf = (support: ReturnType<typeof act>[]) => {
      const { assets, info, photos } = fixture({ support });
      const d = buildFlyer({ templateId: 'house', photoId: photos[0].id, seed: 2, style: style({ treatment: 'color', bg: '#dfbc20', fg: '#111111', accent: '#111111' }) }, info, assets, env());
      const t = (b: string) => d.elements.find((e): e is TextElement => e.type === 'text' && e.bind === b)!;
      // The lineup is pieces now (label, names, cities): its bottom is the lowest piece's.
      const pieces = d.elements.filter((e): e is TextElement => e.type === 'text' && /^(support:|origin:|supportLabel$)/.test(e.bind ?? ''));
      const bottom = Math.max(...pieces.map((e) => e.y * 1440 + e.fontSize * 1080 * e.lineHeight));
      // Space between the bottom of the lineup's lines and the top of the date (artboard px).
      return t('date').y * 1440 - bottom;
    };
    const short = gapOf([act('Glass Teeth')]);
    const long = gapOf(Array.from({ length: 9 }, (_, i) => act(`Band number ${i + 1} from far away`)));
    expect(long).toBeGreaterThan(short + 5);
  });
});

describe('neon in sampled batches (user 2026-11-22)', () => {
  it('"Generate more" sometimes picks neon; the first batch never does', async () => {
    const { firstBatch } = await import('../generator');
    const { assets, info } = fixture({}, 6);
    const sampled = Array.from({ length: 12 }, (_, k) => planRecipes({ show: info, assets, fontPairs: pairs, count: 30, seed: 100 + k, existing: [] })).flat();
    const neon = sampled.filter((r) => r.style.treatment === 'neon').length;
    expect(neon).toBeGreaterThan(0);
    expect(neon / sampled.length).toBeLessThan(0.2);
    for (let k = 0; k < 5; k++) expect(firstBatch(info, assets, pairs, k).some((r) => r.style.treatment === 'neon')).toBe(false);
  });
});

describe('gallery interactions', () => {
  it('locks keep the look, fonts or colours in new recipes', async () => {
    const { applyLocks } = await import('../generator');
    const { assets, info } = fixture({}, 3);
    const rs = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 7, existing: [] });
    const locked = applyLocks(rs, { treatment: 'bw', fontPairId: pairs[0].id, colors: { bg: '#123456', fg: '#ffffff', accent: '#ff0000', duotone: ['#000000', '#ffffff'] } });
    expect(locked.every((r) => r.style.treatment === 'bw' && r.style.fontPairId === pairs[0].id && r.style.bg === '#123456')).toBe(true);
    expect(locked.map((r) => [r.templateId, r.photoId, r.seed])).toEqual(rs.map((r) => [r.templateId, r.photoId, r.seed]));
    expect(applyLocks(rs, {})).toBe(rs);
  });

  it("dropping a card on another: the target's layout and style with the dragged card's photo", async () => {
    const { photoOnLayout } = await import('../generator');
    const a = { templateId: 'poster', photoId: 'p1', seed: 1, style: style() };
    const b = { templateId: 'house', photoId: 'p2', seed: 9, style: style({ treatment: 'bw' }) };
    expect(photoOnLayout(a, b)).toEqual({ ...b, photoId: 'p1' });
    expect(photoOnLayout(a, { ...b, photoId: 'p1' })).toBeUndefined();
  });
});

describe('brand kits', () => {
  it('a show with a kit: its fonts and colours on every flyer, no dark twins; "only its layout" keeps one layout', async () => {
    const { firstBatch, kitFromRecipe } = await import('../generator');
    const { assets, info, photos } = fixture({}, 2);
    const kit = kitFromRecipe('Nodriza', { templateId: 'house', photoId: photos[0].id, seed: 1, style: style({ bg: '#102030', fg: '#ffffff', accent: '#ff0066', fontPairId: pairs[0].id }) }, 'boletos en passline');
    expect(kit.footer).toBe('boletos en passline');
    const rs = firstBatch({ ...info, brandKit: kit }, assets, pairs, 3);
    expect(rs.every((r) => r.style.fontPairId === pairs[0].id && r.style.bg === '#102030' && r.style.accent === '#ff0066')).toBe(true);
    expect(rs.some((r) => r.style.darkTwin)).toBe(false);
    expect(new Set(rs.map((r) => r.templateId)).size).toBeGreaterThan(1);
    const only = firstBatch({ ...info, brandKit: { ...kit, onlyLayout: true } }, assets, pairs, 3);
    expect(new Set(only.map((r) => r.templateId))).toEqual(new Set(['house']));
  });
});

describe('more layouts (grid, collage, promo badge, tour admat, logo centerpiece)', () => {
  const { assets, info, photos } = fixture({ ...fullInfo(), priceDoor: '$15', fansOf: 'Turnstile, Fugazi' }, 4);
  const build = (templateId: string, show = info) => buildFlyer({ templateId, photoId: photos[0].id, seed: 3, style: style() }, show, assets, env());
  const rects = (d: ReturnType<typeof build>) =>
    d.elements.filter((e) => e.type === 'image' && (e.bind === 'mainPhoto' || !!e.bind?.startsWith('photo:'))).map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.type === 'image' ? (e.w * e.aspect * d.artboard.width) / d.artboard.height : 0 }));
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('are left out of the first batch, except the tour admat when the show has tour dates', () => {
    const first = planRecipes({ show: info, assets, fontPairs: pairs, count: 0, seed: 1, existing: [], mode: 'every' });
    expect(first.some((r) => ['grid', 'collage', 'promo', 'centerpiece', 'admat'].includes(r.templateId))).toBe(false);
    const tour = { ...info, tourDates: [{ date: '2026-12-06', venue: 'Mohawk', city: 'Austin' }] };
    const withTour = planRecipes({ show: tour, assets, fontPairs: pairs, count: 0, seed: 1, existing: [], mode: 'every' });
    expect(withTour.filter((r) => r.templateId === 'admat')).toHaveLength(4);
  });

  it('grid: four different photos, no overlaps', () => {
    const d = build('grid');
    const imgs = d.elements.filter((e) => e.type === 'image' && (e.bind === 'mainPhoto' || !!e.bind?.startsWith('photo:')));
    expect(new Set(imgs.map((e) => (e.type === 'image' ? e.assetId : '')))).toHaveProperty('size', 4);
    const r = rects(d);
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) expect(overlap(r[i], r[j])).toBe(false);
  });

  it('collage: prints do not overlap each other', () => {
    const r = rects(build('collage'));
    expect(r.length).toBe(4);
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) expect(overlap(r[i], r[j]), `${i} ${j}`).toBe(false);
  });

  it('promo: a starburst badge with the door price; applies only when there is something to promote', () => {
    const badge = build('promo').elements.find((e) => e.type === 'text' && e.label?.shape === 'starburst');
    expect(badge?.type === 'text' && badge.text).toBe('$15');
    const free = build('promo', { ...info, freeWithRsvp: true }).elements.find((e) => e.type === 'text' && e.label);
    expect(free?.type === 'text' && free.text).toBe('FREE W/ RSVP');
    const promo = TEMPLATES.find((t) => t.id === 'promo')!;
    expect(promo.applies!({ ...info, priceDoor: '', pricePresale: '', ageLimit: '', extras: '', freeWithRsvp: false })).toBe(false);
  });

  it('admat: every tour stop on its own line, in date order', () => {
    const tour = { ...info, tourDates: [{ date: '2026-12-07', venue: 'Paper Tiger', city: 'San Antonio' }, { date: '2026-12-06', venue: 'Mohawk', city: 'Austin' }] };
    const list = textOf(build('admat', tour), 'tour')!;
    expect(list.split('\n')).toHaveLength(3);
    expect(list.split('\n')[1]).toContain('AUSTIN');
  });

  it('centerpiece needs a band logo', () => {
    const c = TEMPLATES.find((t) => t.id === 'centerpiece')!;
    expect(c.applies!(info)).toBe(false);
    expect(c.applies!({ ...info, bandLogoId: 'x' })).toBe(true);
  });

  it('"for fans of" prints on the night layout and the new ones', () => {
    const show = { ...info, eventName: 'Fest' };
    for (const id of ['night', 'grid', 'promo']) expect(textOf(build(id, show), 'fansOf'), id).toBe('FOR FANS OF TURNSTILE · FUGAZI');
  });
});

describe('cut-out layout (background removed, the band in front of its name)', () => {
  const { assets, info, photos } = fixture({ ...fullInfo() }, 2);
  // Band in the lower two thirds of the photo, clear background above.
  const grid = Array.from({ length: 24 * 32 }, (_, i) => (Math.floor(i / 24) >= 11 && i % 24 >= 4 && i % 24 < 20 ? 0.95 : 0.02));
  const mask = makeAsset({ name: 'm', width: 320, height: 320, mime: 'image/png', cutoutOf: photos[0].id });
  const withMask = (g: number[]) => ({ ...assets, [mask.id]: mask, [photos[0].id]: { ...photos[0], cutoutId: mask.id, analysis: { ...photos[0].analysis!, subject: g } } });
  const build = (a: Record<string, Asset>) => buildFlyer({ templateId: 'cutout', photoId: photos[0].id, seed: 2, style: style() }, info, a, env());

  it('name first, then the photo with its mask: the band stands in front of the letters', () => {
    const d = build(withMask(grid));
    const head = d.elements.findIndex((e) => e.bind === 'headliner');
    const photo = d.elements.findIndex((e) => e.bind === 'mainPhoto');
    expect(head).toBeLessThan(photo);
    const p = d.elements[photo];
    expect(p.type === 'image' && p.cutout?.maskId).toBe(mask.id);
  });

  it('no clean cut (band touching the top edge, or a blurry mask): the plain photo below the name', () => {
    const touching = grid.map((v, i) => (i % 24 >= 8 && i % 24 < 14 ? 0.95 : v));
    const blurry = grid.map((v) => (v > 0.5 ? 0.5 : v));
    for (const g of [touching, blurry]) {
      const d = build(withMask(g));
      const p = d.elements.find((e) => e.bind === 'mainPhoto');
      expect(p?.type === 'image' && p.cutout).toBeFalsy();
    }
    expect(cleanCutout({ ...photos[0], analysis: { ...photos[0].analysis!, subject: grid } }, { x: 0, y: 0, w: 1, h: 1 })).toBe(true);
  });

  it('without a mask it is a plain photo layout', () => {
    const p = build(assets).elements.find((e) => e.bind === 'mainPhoto');
    expect(p?.type === 'image' && p.cutout).toBeFalsy();
  });
});

describe('logo wall', () => {
  const { assets, info, photos } = fixture({ ...fullInfo() }, 2);
  const logo = (id: string) => ({ ...makeAsset({ name: id, width: 600, height: 200, mime: 'image/png', analysis: { avg: '#000000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0, background: 'transparent' as const, content: { x: 0, y: 0, w: 1, h: 1 } } }), id });
  const acts = [act('Glass Teeth'), act('Low Orbit'), act('Punkis')].map((a, i) => (i < 2 ? { ...a, logoId: `L${i}` } : a));
  const show = { ...info, support: acts };
  const all = { ...assets, L0: logo('L0'), L1: logo('L1') };
  const d = buildFlyer({ templateId: 'logowall', photoId: photos[0].id, seed: 4, style: style() }, show, all, env());

  it('applies with two or more act logos', () => {
    const t = TEMPLATES.find((x) => x.id === 'logowall')!;
    expect(t.applies!(show)).toBe(true);
    expect(t.applies!({ ...show, support: acts.map((a, i) => (i === 0 ? a : { ...a, logoId: undefined })) })).toBe(false);
  });

  it('logos where an act has one, the name where it has none, nothing overlapping', () => {
    const cell = (i: number) => d.elements.find((e) => e.bind === `support:${i}`);
    expect(cell(0)?.type === 'image' && cell(0)?.type === 'image' && (cell(0) as { assetId: string }).assetId).toBe('L0');
    expect(cell(1)?.type).toBe('image');
    expect(cell(2)?.type === 'text' && cell(2)?.type === 'text' && (cell(2) as TextElement).text).toBe('PUNKIS');
    expect(d.elements.some((e) => e.bind === 'support')).toBe(false); // no duplicate support line
    expect(blockOverlaps(d, measure)).toEqual([]);
    for (const e of d.elements) expect(e.y, e.name).toBeGreaterThanOrEqual(0);
  });

  it('act logos are kept when saving', () => {
    expect([...usedAssetIds(show, [], all)]).toEqual(expect.arrayContaining(['L0', 'L1']));
  });
});

describe('cut-out: every main face needs a body under it', () => {
  const { photos } = fixture({}, 1);
  // Band: a column x 8–16; face at the top of it.
  const col = (body: number) => Array.from({ length: 24 * 32 }, (_, i) => {
    const r = Math.floor(i / 24);
    const c = i % 24;
    if (c < 8 || c >= 16) return 0.02;
    return r >= 6 && r < 11 ? 0.95 : r >= 11 ? body : 0.02;
  });
  const face = { x: 0.4, y: 0.2, w: 0.15, h: 0.15 };
  const photo = (grid: number[], faces = [face]) => ({ ...photos[0], analysis: { ...photos[0].analysis!, subject: grid, faces } });
  const all = { x: 0, y: 0, w: 1, h: 1 };

  it('a face whose shirt was dropped (no body in the mask) fails; a whole body passes', () => {
    expect(bodiesUnderFaces(photo(col(0.1)), col(0.1), all)).toBe(false);
    expect(bodiesUnderFaces(photo(col(0.9)), col(0.9), all)).toBe(true);
  });

  it('ignores wall-poster faces, small faces, and bodies cropped away', () => {
    const poster = { x: 0.05, y: 0.05, w: 0.1, h: 0.1 }; // outside the band column
    const small = { x: 0.42, y: 0.75, w: 0.05, h: 0.05 };
    expect(bodiesUnderFaces(photo(col(0.9), [face, poster, small]), col(0.9), all)).toBe(true);
    expect(bodiesUnderFaces(photo(col(0.1)), col(0.1), { x: 0, y: 0, w: 1, h: 0.4 })).toBe(true);
  });
});

describe('joined lineups: cities smaller than the names (user 2026-11-27)', () => {
  const five = [act('Punkis'), act('Dependientes'), act('213 Quintas'), act('Imperio', 'Monclova'), act('Funeral Hymn', 'Altamira')];
  const { assets, info, photos } = fixture({ ...fullInfo(), support: five, eventName: 'Braille y amigos', supportLabel: 'Nos acompañan' });

  for (const id of ['poster', 'house', 'night', 'grid']) {
    it(`${id}: each city is its own, smaller text after its band, nothing overlapping`, () => {
      const d = buildFlyer({ templateId: id, photoId: photos[0].id, seed: 3, style: style() }, info, assets, env('es-MX'));
      const txt = (b: string) => d.elements.find((e): e is TextElement => e.type === 'text' && e.bind === b);
      for (const [i, city] of [[3, '(monclova)'], [4, '(altamira)']] as const) {
        const name = txt(`support:${i}`)!;
        const origin = txt(`origin:${i}`)!;
        expect(origin.text, id).toBe(city);
        expect(origin.fontSize, id).toBeLessThan(name.fontSize * 0.85);
        expect(name.text.toLowerCase(), id).not.toContain('(');
      }
      // No text says the city in the band name's size any more.
      expect(d.elements.some((e) => e.type === 'text' && /Monclova\)/i.test(e.text) && !e.bind?.startsWith('origin:')), id).toBe(false);
      expect(blockOverlaps(d, measure), id).toEqual([]);
    });
  }
});

describe('firstBatch treatments (user 2026-12-13)', () => {
  it('firstBatch always uses natural color + bw (no duotone), while sampled batches still include duotone', () => {
    const { assets, info } = fixture(fullInfo());
    for (const seed of [1, 7, 42, 99, 12345]) {
      const batch = firstBatch(info, assets, pairs, seed);
      expect(batch.some((r) => r.style.treatment === 'duotone')).toBe(false);
      expect(batch.some((r) => r.style.treatment === 'color')).toBe(true);
      expect(batch.some((r) => r.style.treatment === 'bw')).toBe(true);
    }
    const more = planRecipes({ show: info, assets, fontPairs: pairs, count: 60, seed: 42, existing: [], templates: TEMPLATES.filter((t) => t.id === 'poster') });
    expect(more.some((r) => r.style.treatment === 'duotone')).toBe(true);
  });
});
