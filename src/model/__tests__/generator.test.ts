import { describe, expect, it } from 'vitest';
import { buildFlyer, planRecipes, showForDensity, type BuildEnv } from '../generator';
import { TEMPLATES } from '../templates';
import type { FlyerDoc, Recipe, Style, TextElement } from '../types';
import { fixture, fullInfo, measure, pairs } from './helpers';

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
  it('is deterministic for a seed', () => {
    const { assets, info } = fixture();
    const a = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 42, existing: [] });
    const b = planRecipes({ show: info, assets, fontPairs: pairs, count: 12, seed: 42, existing: [] });
    expect(a).toEqual(b);
    expect(a).toHaveLength(12);
  });

  it('spreads across every template and every photo', () => {
    const { assets, info } = fixture({}, 4);
    const r = planRecipes({ show: info, assets, fontPairs: pairs, count: 24, seed: 7, existing: [] });
    expect(new Set(r.map((x) => x.templateId))).toEqual(new Set(TEMPLATES.map((t) => t.id)));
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

  it('showForDensity keeps band, date, venue and city', () => {
    const { info } = fixture({ ...fullInfo() });
    const m = showForDensity(info, 'minimal');
    expect(m.headliner).toBe(info.headliner);
    expect(m.city).toBe('Monterrey');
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
      expect(head.tint).toEqual({ color: t.id === 'poster' || t.id === 'house' ? '#ffffff' : '#ffffff', key: 'light' });
    });
  }

  it('falls back to the typed name when the style says so', () => {
    const d = buildFlyer({ templateId: 'poster', photoId: photos[0].id, seed: 2, style: style({ useLogo: false }) }, withLogo, all, env());
    expect(d.elements.find((e) => e.bind === 'headliner')?.type).toBe('text');
  });

  it('planner uses the logo on most variants when one is given', () => {
    const r = planRecipes({ show: withLogo, assets: all, fontPairs: pairs, count: 24, seed: 5, existing: [] });
    const n = r.filter((x) => x.style.useLogo).length;
    expect(n).toBeGreaterThan(12);
    expect(n).toBeLessThan(24);
  });
});
