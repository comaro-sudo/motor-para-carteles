import { describe, expect, it } from 'vitest';
import { fitComunicado, parseComunicado, type FitOptions } from '../comunicado';
import { buildFlyer, comunicadoRecipes, comunicadoSlideCount, resyncComunicadoSlides, type BuildEnv } from '../generator';
import { getTemplate, TEMPLATES } from '../templates';
import { blockOverlaps, faceOverlaps, textBox } from '../faceLayout';
import type { Asset, FlyerDoc, Recipe, TextElement } from '../types';
import { fixture, measure, pairs } from './helpers';

/** BRAILLE's statement (reference/test-shows/braille/comunicado.md, 2026-12-22), as the band wrote it. */
const BRAILLE = `# Comunicado

Hola, público de BRAILLE:

Queremos dar a conocer que la fecha del 16 de enero (en Monterrey) será nuestro único show del año. No volveremos a tener presentaciones en vivo en lo que resta del 2027 (en ninguna ciudad).

Queremos enfocar nuestro tiempo en futuros lanzamientos de estudio y también procurar nuestra salud mental.

Dicho esto, nos alegrará muchísimo que nos acompañen en la que será nuestra última fecha por un buen tiempo.

Nos vemos en el show. — BRAILLE
`;

describe('parseComunicado', () => {
  it("reads BRAILLE's statement: title, greeting, paragraphs, sign-off, words unchanged", () => {
    const c = parseComunicado(BRAILLE);
    expect(c.title).toBe('Comunicado');
    expect(c.paragraphs).toEqual([
      'Hola, público de BRAILLE:',
      'Queremos dar a conocer que la fecha del 16 de enero (en Monterrey) será nuestro único show del año. No volveremos a tener presentaciones en vivo en lo que resta del 2027 (en ninguna ciudad).',
      'Queremos enfocar nuestro tiempo en futuros lanzamientos de estudio y también procurar nuestra salud mental.',
      'Dicho esto, nos alegrará muchísimo que nos acompañen en la que será nuestra última fecha por un buen tiempo.',
      'Nos vemos en el show.',
    ]);
    expect(c.signOff).toBe('— BRAILLE');
  });

  it('takes a short first line as the title, but not a greeting', () => {
    expect(parseComunicado('Aviso importante\n\nEl show se mueve al sábado.').title).toBe('Aviso importante');
    const g = parseComunicado('Hola a todos:\n\nEl show se mueve al sábado.');
    expect(g.title).toBeUndefined();
    expect(g.paragraphs[0]).toBe('Hola a todos:');
  });

  it('joins soft line breaks, drops emphasis and quote markers, keeps the words', () => {
    const c = parseComunicado('# Statement\n\n> We are **really** sorry,\n> the show on _Friday_ is cancelled.\n\nRefunds at the door.\n— The Band');
    expect(c.paragraphs).toEqual(['We are really sorry, the show on Friday is cancelled.', 'Refunds at the door.']);
    expect(c.signOff).toBe('— The Band');
  });

  it('a sign-off on its own paragraph', () => {
    const c = parseComunicado('Gracias por todo.\n\n– Punkis');
    expect(c.paragraphs).toEqual(['Gracias por todo.']);
    expect(c.signOff).toBe('– Punkis');
  });

  it('a one-line statement: one paragraph, no title', () => {
    expect(parseComunicado('Nos vemos el 16 de enero en Nodriza.')).toEqual({ paragraphs: ['Nos vemos el 16 de enero en Nodriza.'] });
  });

  it('a title glued to the text (copied from a chat)', () => {
    const c = parseComunicado('ComunicadoHola, público de BRAILLE: este es nuestro único show del año.');
    expect(c.title).toBe('Comunicado');
    expect(c.paragraphs).toEqual(['Hola, público de BRAILLE: este es nuestro único show del año.']);
  });

  it('a hyphen inside a sentence is not a sign-off', () => {
    const c = parseComunicado('El show es all-ages - traigan identificación.');
    expect(c.signOff).toBeUndefined();
    expect(c.paragraphs).toEqual(['El show es all-ages - traigan identificación.']);
  });

  it('empty text', () => {
    expect(parseComunicado('  \n\n ')).toEqual({ paragraphs: [] });
  });
});

const opts = (over: Partial<FitOptions> = {}): FitOptions => ({
  boxW: 900,
  boxH: 1100,
  firstReserve: 200,
  lastReserve: 80,
  measure: (t: string) => measure(t, 'Inter', 400, false),
  lineHeight: 1.35,
  paragraphGap: 0.5,
  minPx: 30,
  maxPx: 54,
  maxSlides: 3,
  ...over,
});

describe('fitComunicado', () => {
  it("BRAILLE's statement fits one 3:4 image at a size that reads on a phone", () => {
    const f = fitComunicado(parseComunicado(BRAILLE).paragraphs, opts());
    expect(f.slides).toEqual([[0, 1, 2, 3, 4]]);
    expect(f.overflow).toBe(false);
    expect(f.px).toBeGreaterThanOrEqual(30);
    expect(f.px).toBeLessThanOrEqual(54);
    expect((f.px * 4) % 1).toBe(0);
  });

  it('a short statement is set at the largest size', () => {
    expect(fitComunicado(['Nos vemos el 16 de enero.'], opts()).px).toBe(54);
  });

  it('the largest size that fits: one quarter px more does not', () => {
    const paras = parseComunicado(BRAILLE).paragraphs;
    const f = fitComunicado(paras, opts({ maxPx: 200 }));
    expect(f.slides.length).toBe(1);
    expect(fitComunicado(paras, opts({ minPx: f.px + 0.25, maxPx: f.px + 0.25, maxSlides: 1 })).overflow).toBe(true);
  });

  it('a long text goes to two slides instead of below the minimum, paragraphs in order', () => {
    const long = Array.from({ length: 8 }, (_, i) => `Párrafo ${i + 1}: ` + 'palabra '.repeat(40).trim() + '.');
    const f = fitComunicado(long, opts());
    expect(f.overflow).toBe(false);
    expect(f.slides.length).toBeGreaterThan(1);
    expect(f.slides.flat()).toEqual(long.map((_, i) => i));
    expect(f.px).toBeGreaterThanOrEqual(30);
  });

  it('too long even for the slides: the minimum size, marked as overflowing', () => {
    const huge = Array.from({ length: 4 }, () => 'palabra '.repeat(400).trim());
    const f = fitComunicado(huge, opts());
    expect(f.overflow).toBe(true);
    expect(f.px).toBe(30);
    expect(f.slides.flat()).toEqual([0, 1, 2, 3]);
  });
});

describe('comunicado template', () => {
  const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'es-MX' };
  const setup = (text = BRAILLE) => {
    const base = fixture({ headliner: 'BRAILLE', comunicado: text }, 2);
    const logo = { ...base.l1, analysis: { content: { x: 0, y: 0, w: 1, h: 1 }, background: 'transparent' as const } } as Asset;
    return { show: { ...base.info, bandLogoId: logo.id }, assets: { ...base.assets, [logo.id]: logo }, photo: base.photos[0] };
  };
  const recipe = (photoId: string, backdrop: 'plain' | 'photo' | 'split', slide = 0, format: 'ig-3x4' | 'portrait-9x16' = 'ig-3x4'): Recipe => ({
    templateId: 'comunicado',
    photoId,
    seed: 1,
    format,
    style: { treatment: 'color', placement: 'full', bg: '#1d2b44', fg: '#ffffff', accent: '#ffcc33', duotone: ['#000000', '#ffffff'], fontPairId: pairs[0].id, align: 'center', density: 'full', useLogo: true, backdrop, slide },
  });
  const inSafe = (doc: FlyerDoc, label: string) => {
    const { width: W, height: H, safe } = doc.artboard;
    for (const el of doc.elements) {
      if (el.bind === 'mainPhoto') continue;
      const box = el.type === 'text' ? textBox(el, W, H, measure) : { x: el.x * W, y: el.y * H, w: el.w * W, h: el.w * W * el.aspect };
      expect(box.x, `${label} ${el.bind}`).toBeGreaterThanOrEqual(safe.left - 1);
      expect(box.x + box.w, `${label} ${el.bind}`).toBeLessThanOrEqual(W - safe.right + 1);
      expect(box.y, `${label} ${el.bind}`).toBeGreaterThanOrEqual(safe.top - 1);
      expect(box.y + box.h, `${label} ${el.bind}`).toBeLessThanOrEqual(H - safe.bottom + 1);
    }
  };

  it('is made on request only, and only when the show has a statement', () => {
    expect(TEMPLATES.some((t) => t.id === 'comunicado')).toBe(false);
    expect(getTemplate('comunicado')!.applies!(setup().show)).toBe(true);
    expect(getTemplate('comunicado')!.applies!(setup('  ').show)).toBe(false);
  });

  for (const format of ['ig-3x4', 'portrait-9x16'] as const)
    for (const backdrop of ['plain', 'photo', 'split'] as const)
      it(`${format} ${backdrop}: logo, title, every paragraph word for word in order, sign-off; inside the safe area; no overlaps, no face covered`, () => {
        const { show, assets, photo } = setup();
        const first = buildFlyer(recipe(photo.id, backdrop, 0, format), show, assets, env);
        const mark = first.elements.find((e) => e.bind === 'comSlide') as TextElement | undefined;
        const n = mark ? +mark.text.split('/')[1] : 1;
        // The plain letter holds BRAILLE's statement on one image (the photo backdrops may need a second slide with
        // this test's wide stand-in font; comunicadoRecipes then leaves the photo version out).
        if (backdrop === 'plain') expect(n).toBe(1);
        const docs = Array.from({ length: n }, (_, k) => buildFlyer(recipe(photo.id, backdrop, k, format), show, assets, env));
        const texts = (d: FlyerDoc) => d.elements.filter((e): e is TextElement => e.type === 'text');
        expect(texts(docs[0]).find((e) => e.bind === 'comTitle')!.text).toBe('COMUNICADO');
        const paras = docs.flatMap((d) => texts(d).filter((e) => e.bind?.startsWith('comPara:')));
        expect(paras.map((e) => e.text)).toEqual(parseComunicado(BRAILLE).paragraphs);
        expect(texts(docs[n - 1]).find((e) => e.bind === 'comSign')!.text).toBe('— BRAILLE');
        for (const doc of docs) {
          const ps = texts(doc).filter((e) => e.bind?.startsWith('comPara:'));
          expect([...ps.map((e) => e.y)].sort((a, b) => a - b)).toEqual(ps.map((e) => e.y));
          expect(texts(doc).some((e) => e.bind === 'date' || e.bind === 'venue')).toBe(false);
          expect(doc.elements.some((e) => e.bind === 'headliner' && e.type === 'image')).toBe(backdrop === 'plain' && doc === docs[0]);
          expect(doc.elements.every((e) => !!e.bind)).toBe(true);
          expect(ps[0].fontSize * doc.artboard.width).toBeGreaterThanOrEqual(doc.artboard.width * 0.028 - 1e-9);
          inSafe(doc, `${format} ${backdrop}`);
          expect(blockOverlaps(doc, measure), backdrop).toEqual([]);
          expect(faceOverlaps(doc, measure), backdrop).toEqual([]);
          // Over the photo, the text leaves its top part showing.
          if (backdrop === 'photo') expect(Math.min(...ps.map((e) => e.y))).toBeGreaterThanOrEqual(0.4 - 1e-9);
        }
      });

  it('a long statement: slides share one size, logo and title on the first, sign-off on the last, numbered', () => {
    const long = '# Comunicado\n\n' + Array.from({ length: 9 }, (_, i) => `Párrafo ${i + 1}. ` + 'Gracias a todas las personas que nos han acompañado. '.repeat(4).trim()).join('\n\n') + '\n\n— BRAILLE';
    const { show, assets, photo } = setup(long);
    const first = buildFlyer(recipe(photo.id, 'plain', 0), show, assets, env);
    const mark = first.elements.find((e) => e.bind === 'comSlide') as TextElement;
    const n = +mark.text.split('/')[1];
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThanOrEqual(3);
    const docs = Array.from({ length: n }, (_, k) => buildFlyer(recipe(photo.id, 'plain', k), show, assets, env));
    const paras = docs.flatMap((d) => d.elements.filter((e): e is TextElement => e.type === 'text' && !!e.bind?.startsWith('comPara:')));
    expect(paras.map((e) => e.text)).toEqual(parseComunicado(long).paragraphs);
    expect(new Set(paras.map((e) => e.fontSize)).size).toBe(1);
    docs.forEach((d, k) => {
      expect(d.elements.some((e) => e.bind === 'comTitle')).toBe(k === 0);
      expect(d.elements.some((e) => e.bind === 'comSign')).toBe(k === n - 1);
      expect((d.elements.find((e) => e.bind === 'comSlide') as TextElement).text).toBe(`${k + 1}/${n}`);
      inSafe(d, `slide ${k}`);
      expect(blockOverlaps(d, measure)).toEqual([]);
    });
  });

  it('English title when the text has none; without a logo nothing breaks', () => {
    const { show, assets, photo } = setup('We are sorry, the show is cancelled.\n\nRefunds at the door.');
    const doc = buildFlyer(recipe(photo.id, 'split'), { ...show, bandLogoId: null }, assets, { ...env, locale: 'en-US' });
    expect((doc.elements.find((e) => e.bind === 'comTitle') as TextElement).text).toBe('STATEMENT');
    expect(doc.elements.some((e) => e.bind === 'comSign')).toBe(false);
  });
});

describe('comunicadoRecipes', () => {
  const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'es-MX' };
  it('every backdrop for up to 3 photos, the logo on; none without a statement; 9:16 with the switch; a slide each', () => {
    const base = fixture({ headliner: 'BRAILLE', comunicado: BRAILLE }, 4);
    const r = comunicadoRecipes({ show: base.info, assets: base.assets, env, seed: 3 });
    expect(r).toHaveLength(9);
    expect(new Set(r.map((x) => x.style.backdrop))).toEqual(new Set(['plain', 'photo', 'split']));
    expect(r.every((x) => x.templateId === 'comunicado' && !x.style.slide)).toBe(true);
    expect(comunicadoRecipes({ show: { ...base.info, comunicado: '' }, assets: base.assets, env, seed: 3 })).toEqual([]);
    const both = comunicadoRecipes({ show: { ...base.info, batch: { twins: true, dark: true, noBand: true, portrait916: true } }, assets: base.assets, env, seed: 3 });
    expect(both.filter((x) => !x.format)).toEqual(r);
    expect(both.filter((x) => x.format === 'portrait-9x16' && x.style.backdrop !== 'photo')).toHaveLength(6);
    // A photo version only where it fits the text in as few slides as the plain letter.
    for (const x of both.filter((y) => y.style.backdrop === 'photo')) {
      const doc = buildFlyer(x, base.info, base.assets, env);
      expect(doc.elements.some((e) => e.bind === 'comSlide')).toBe(false);
    }
    const long = '# Comunicado\n\n' + Array.from({ length: 9 }, () => 'Gracias a todas las personas que nos han acompañado. '.repeat(4).trim()).join('\n\n');
    const slides = comunicadoRecipes({ show: { ...base.info, comunicado: long }, assets: base.assets, env, seed: 3 });
    expect(slides.length).toBeGreaterThan(9);
    expect(slides.some((x) => x.style.slide === 1)).toBe(true);
  });
});

describe('resyncComunicadoSlides', () => {
  const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'es-MX' };
  const long = '# Comunicado\n\n' + Array.from({ length: 9 }, () => 'Gracias a todas las personas que nos han acompañado. '.repeat(4).trim()).join('\n\n');
  it('completes a set when the text grows, trims untouched slides when it shrinks, keeps edited ones', () => {
    const base = fixture({ headliner: 'BRAILLE', comunicado: BRAILLE }, 4);
    const one = comunicadoRecipes({ show: base.info, assets: base.assets, env, seed: 3 }).find((r) => r.style.backdrop === 'plain')!;
    const v = (id: string, recipe: Recipe, edited = false) => ({ id, recipe, edited, starred: false });
    const longShow = { ...base.info, comunicado: long };
    const n = comunicadoSlideCount(one, longShow, base.assets, env);
    expect(n).toBeGreaterThan(1);
    const grow = resyncComunicadoSlides([v('a', one), v('x', { ...one, templateId: 'poster' })], longShow, base.assets, env);
    expect(grow.drop).toEqual([]);
    expect(grow.add.map((a) => [a.after, a.recipe.style.slide])).toEqual(Array.from({ length: n - 1 }, (_, k) => ['a', k + 1]));
    // Back to the short text: the extra slides go, unless edited; an empty text changes nothing.
    const set = [v('a', one), ...grow.add.map((a, k) => v(`s${k}`, a.recipe, k === 0))];
    const shrink = resyncComunicadoSlides(set, base.info, base.assets, env);
    expect(shrink.add).toEqual([]);
    expect(shrink.drop).toEqual(set.slice(2).map((m) => m.id));
    expect(resyncComunicadoSlides(set, { ...base.info, comunicado: '' }, base.assets, env)).toEqual({ add: [], drop: [] });
  });
});
