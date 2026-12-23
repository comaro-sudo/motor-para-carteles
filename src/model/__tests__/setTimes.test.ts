import { describe, expect, it } from 'vitest';
import { applyRunningOrder, formatDuration, formatSetTime, formatTimeRange, parseRunningOrder, runningOrderRows, runningOrderText, setTimeRows } from '../setTimes';
import { buildFlyer, cutsFaces, deriveRecipe, runsheetRecipes, setTimesRecipes, type BuildEnv } from '../generator';
import { TEMPLATES } from '../templates';
import { setRunsheetColumns } from '../templates/runsheet';
import { blockOverlaps, faceOverlaps, facesOnFlyer, textBox } from '../faceLayout';
import { applyShowToDoc } from '../showLayout';
import { makeAsset } from '../doc';
import type { FlyerElement, ImageElement, ShowInfo, TextElement } from '../types';
import { act, fixture, measure, pairs } from './helpers';

/** The user's running order for BRAILLE (2026-12-12), pasted with its table cells glued together. */
const PASTED =
  'tinerario Oficial (8:00 PM – 1:00 AM)HorarioBanda / BloqueDuración8:00 – 8:35 PMDependientes35 min8:35 – 8:50 PMCambio de escenario 115 min8:50 – 9:25 PMPunkis35 min9:25 – 9:40 PMCambio de escenario 215 min9:40 – 10:15 PMFuneral Hymn35 min10:15 – 10:30 PMCambio de escenario 315 min10:30 – 11:00 PMBRAILLE30 min11:00 – 11:15 PMCambio de escenario 415 min11:15 – 11:50 PM213 Quintas35 min11:50 PM – 12:05 AMCambio de escenario 515 min12:05 – 12:40 AMImperio35 min12:40 – 1:00 AMMargen de seguridad / cierre20 min';

const braille = (): Pick<ShowInfo, 'headliner' | 'headlinerOrigin' | 'headlinerStart' | 'headlinerEnd' | 'support' | 'runningOrder'> => ({
  headliner: 'BRAILLE',
  headlinerOrigin: '',
  support: [act('Punkis'), act('Dependientes'), act('213 Quintas'), act('Imperio', 'Monclova'), act('Funeral Hymn', 'Altamira')],
});

describe('running order', () => {
  it("reads the user's pasted itinerary: 12 rows, stage changes and closing marked as crew", () => {
    const rows = parseRunningOrder(PASTED);
    expect(rows.map((r) => [r.start, r.name, r.crew])).toEqual([
      ['20:00', 'Dependientes', false],
      ['20:35', 'Cambio de escenario 1', true],
      ['20:50', 'Punkis', false],
      ['21:25', 'Cambio de escenario 2', true],
      ['21:40', 'Funeral Hymn', false],
      ['22:15', 'Cambio de escenario 3', true],
      ['22:30', 'BRAILLE', false],
      ['23:00', 'Cambio de escenario 4', true],
      ['23:15', '213 Quintas', false],
      ['23:50', 'Cambio de escenario 5', true],
      ['00:05', 'Imperio', false],
      ['00:40', 'Margen de seguridad / cierre', true],
    ]);
    expect(rows.find((r) => r.name === 'Imperio')?.end).toBe('00:40');
  });

  it('puts the times on the lineup, drops crew rows, adds nothing', () => {
    const { show, kept, dropped } = applyRunningOrder(braille(), PASTED);
    expect(show.headlinerStart).toBe('22:30');
    expect(Object.fromEntries(show.support.map((a) => [a.name, a.start]))).toEqual({ Punkis: '20:50', Dependientes: '20:00', '213 Quintas': '23:15', Imperio: '00:05', 'Funeral Hymn': '21:40' });
    expect(kept.every((k) => !k.added)).toBe(true);
    expect(dropped).toHaveLength(6);
    expect(show.support[3].origin).toBe('Monclova');
  });

  it('playing order goes through midnight; start times only, as "8:00 PM"', () => {
    const { show } = applyRunningOrder(braille(), PASTED);
    const rows = setTimeRows(show);
    expect(rows.map((r) => `${formatSetTime(r.start)} ${r.name}`)).toEqual([
      '8:00 PM Dependientes',
      '8:50 PM Punkis',
      '9:40 PM Funeral Hymn',
      '10:30 PM BRAILLE',
      '11:15 PM 213 Quintas',
      '12:05 AM Imperio',
    ]);
    expect(rows.filter((r) => r.main).map((r) => r.name)).toEqual(['BRAILLE']);
  });

  it('one act per line, with or without am/pm; unknown acts are added; a bare number is not a time', () => {
    const text = '20:00 Dependientes\n9:00 - Punkis\nCambio de escenario 21:30\n213 Quintas 11:15 pm\nLos Nuevos 12:10\n';
    const { show, kept, dropped } = applyRunningOrder(braille(), text);
    expect(Object.fromEntries(show.support.filter((a) => a.start).map((a) => [a.name, a.start]))).toEqual({ Dependientes: '20:00', Punkis: '21:00', '213 Quintas': '23:15', 'Los Nuevos': '00:10' });
    expect(kept.find((k) => k.name === 'Los Nuevos')?.added).toBe(true);
    expect(dropped).toEqual(['Cambio de escenario']);
  });

  it('an act whose name has a crew word is kept', () => {
    const { show } = applyRunningOrder({ ...braille(), support: [act('The Close')] }, '8:00 PM The Close\n9:00 PM BRAILLE');
    expect(show.support[0].start).toBe('20:00');
  });

  it('pasting again replaces the earlier times', () => {
    const first = applyRunningOrder(braille(), PASTED).show;
    const again = applyRunningOrder(first, '9:00 PM Punkis\n10:00 PM BRAILLE').show;
    expect(again.support.filter((a) => a.start).map((a) => a.name)).toEqual(['Punkis']);
    expect(again.headlinerStart).toBe('22:00');
  });
});

describe('set-times image', () => {
  const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'es-MX' };
  const setup = (patch: Partial<ShowInfo> = {}) => {
    const base = fixture({ ...braille(), date: '2027-01-16', venue: 'Nodriza', ...patch }, 3);
    const logo = makeAsset({ name: 'logo', width: 800, height: 200, analysis: { avg: '#000', palette: [], lumaTop: 0, lumaMid: 0, lumaBottom: 0, background: 'transparent' } });
    // One photo with a band: four faces across the upper part.
    const p = base.photos[0];
    base.assets[p.id] = { ...p, analysis: { ...p.analysis!, faces: [0.15, 0.35, 0.55, 0.75].map((x) => ({ x, y: 0.25, w: 0.1, h: 0.08 })) } };
    base.assets[logo.id] = logo;
    const show: ShowInfo = { ...applyRunningOrder(base.info, PASTED).show, bandLogoId: logo.id };
    return { ...base, show, logo };
  };

  it('plain and split backdrops per photo; none without start times', () => {
    const { show, assets } = setup();
    const r = setTimesRecipes({ show, assets, fontPairs: pairs, seed: 5 });
    expect(r).toHaveLength(6);
    expect(new Set(r.map((x) => x.style.backdrop))).toEqual(new Set(['plain', 'split']));
    expect(r.every((x) => x.templateId === 'settimes' && x.style.useLogo)).toBe(true);
    expect(setTimesRecipes({ show: { ...show, headlinerStart: undefined, support: show.support.map(({ start: _s, ...a }) => a) }, assets, fontPairs: pairs, seed: 5 })).toEqual([]);
    const with916 = setTimesRecipes({ show: { ...show, batch: { twins: true, dark: true, noBand: true, portrait916: true } }, assets, fontPairs: pairs, seed: 5 });
    expect(with916).toHaveLength(12);
  });

  it("from a flyer: its photo, fonts and format", () => {
    const { show, assets, photos } = setup();
    const from = { templateId: 'house', photoId: photos[1].id, seed: 3, format: 'portrait-9x16' as const, style: { treatment: 'color' as const, placement: 'full' as const, bg: '#224466', fg: '#ffffff', accent: '#ffcc00', duotone: ['#000000', '#ffffff'] as [string, string], fontPairId: 'serif', align: 'center' as const, density: 'minimal' as const } };
    const r = setTimesRecipes({ show, assets, fontPairs: pairs, seed: 5, from });
    expect(r).toHaveLength(2);
    expect(r.every((x) => x.photoId === photos[1].id && x.style.fontPairId === 'serif' && x.format === 'portrait-9x16')).toBe(true);
    expect(r.find((x) => x.style.backdrop === 'plain')!.style.bg).toBe('#224466');
  });

  for (const format of ['ig-3x4', 'portrait-9x16'] as const)
    it(`${format}: title, six rows in order, logo bigger, no date/venue, inside the safe area, nothing covers a face or overlaps`, () => {
      const { show, assets } = setup();
      for (const recipe of setTimesRecipes({ show, assets, fontPairs: pairs, seed: 9 })) {
        const doc = buildFlyer({ ...recipe, format }, show, assets, env);
        const { width: W, height: H, safe } = doc.artboard;
        const binds = doc.elements.map((e) => e.bind);
        expect(binds).toContain('setTitle');
        expect(binds).not.toContain('date');
        expect(binds).not.toContain('venue');
        const title = doc.elements.find((e) => e.bind === 'setTitle') as TextElement;
        expect(title.text).toBe('HORARIOS');
        const times = [0, 1, 2, 3, 4, 5].map((k) => (doc.elements.find((e) => e.bind === `setTime:${k}`) as TextElement).text);
        expect(times).toEqual(['8:00 PM', '8:50 PM', '9:40 PM', '10:30 PM', '11:15 PM', '12:05 AM']);
        const logo = doc.elements.find((e) => e.bind === 'setAct:3') as ImageElement;
        expect(logo.type).toBe('image');
        const name = doc.elements.find((e) => e.bind === 'setAct:0') as TextElement;
        expect(name.text).toBe('DEPENDIENTES');
        expect(logo.w * W * logo.aspect).toBeGreaterThan(name.fontSize * W * 1.2);
        expect((doc.elements.find((e) => e.bind === 'setOrigin:5') as TextElement).text).toBe('(monclova)');
        // Rows go down the page in order.
        const ys = [0, 1, 2, 3, 4, 5].map((k) => doc.elements.find((e) => e.bind === `setTime:${k}`)!.y);
        expect([...ys].sort((a, b) => a - b)).toEqual(ys);
        for (const el of doc.elements) {
          if (el.bind === 'mainPhoto') continue;
          const box = el.type === 'text' ? textBox(el, W, H, measure) : { x: el.x * W, y: el.y * H, w: el.w * W, h: el.w * W * el.aspect };
          expect(box.x, `${recipe.style.backdrop} ${el.bind}`).toBeGreaterThanOrEqual(safe.left - 1);
          expect(box.x + box.w, `${recipe.style.backdrop} ${el.bind}`).toBeLessThanOrEqual(W - safe.right + 1);
          expect(box.y, `${recipe.style.backdrop} ${el.bind}`).toBeGreaterThanOrEqual(safe.top - 1);
          expect(box.y + box.h, `${recipe.style.backdrop} ${el.bind}`).toBeLessThanOrEqual(H - safe.bottom + 1);
        }
        expect(blockOverlaps(doc, measure), recipe.style.backdrop).toEqual([]);
        expect(faceOverlaps(doc, measure), recipe.style.backdrop).toEqual([]);
      }
    });

  it('the photo backdrop still renders for saved flyers; English says SET TIMES; without a logo the main band is a bigger name', () => {
    const { show, assets } = setup();
    const [base] = setTimesRecipes({ show, assets, fontPairs: pairs, seed: 9 });
    const photoR = { ...base, style: { ...base.style, backdrop: 'photo' as const } };
    const doc = buildFlyer(photoR, show, assets, { ...env, locale: 'en-US' });
    expect((doc.elements.find((e) => e.bind === 'mainPhoto') as ImageElement).luminance).toBeLessThan(-0.3);
    expect((doc.elements.find((e) => e.bind === 'setTitle') as TextElement).text).toBe('SET TIMES');
    const plain = buildFlyer(photoR, { ...show, bandLogoId: null }, assets, env);
    const main = plain.elements.find((e) => e.bind === 'setAct:3') as TextElement;
    const other = plain.elements.find((e) => e.bind === 'setAct:0') as TextElement;
    expect(main.text).toBe('BRAILLE');
    expect(main.fontSize).toBeGreaterThan(other.fontSize);
  });
});

describe('set-times photo without doubled people', () => {
  const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'es-MX' };
  /** A tall photo whose two members stand at the sides, one high and one low: the strip used to mirror both. */
  const setup = (faces = [{ x: 0.03, y: 0.12, w: 0.12, h: 0.1 }, { x: 0.82, y: 0.55, w: 0.12, h: 0.1 }]) => {
    const base = fixture({ ...braille(), date: '2027-01-16', venue: 'Nodriza' }, 1);
    const p = { ...base.photos[0], width: 1440, height: 1919, aspect: 1919 / 1440 };
    base.assets[p.id] = { ...p, analysis: { ...p.analysis!, subject: undefined, edgeFaces: undefined, faces } };
    const { show } = applyRunningOrder(base.info, PASTED);
    const recipe = setTimesRecipes({ show, assets: base.assets, fontPairs: pairs, seed: 5 }).find((r) => r.style.backdrop === 'split')!;
    return { show, assets: base.assets, recipe };
  };
  const photoOf = (els: FlyerElement[]) => els.find((e) => e.bind === 'mainPhoto') as ImageElement;

  it('shows the photo once, narrower and centred, with plain sides by default', () => {
    const { show, assets, recipe } = setup();
    const doc = buildFlyer(recipe, show, assets, env);
    const p = photoOf(doc.elements);
    expect(p.w).toBeLessThan(0.95);
    expect(p.x).toBeCloseTo((1 - p.w) / 2, 9);
    expect(p.mirrorPad).toBeUndefined();
    expect(p.mirrorFaces).toBeUndefined();
    expect(p.w * p.aspect * 1080).toBeCloseTo(1440 * 0.4, 6); // same strip height
    expect(doc.elements.some((e) => e.bind === 'photoSides')).toBe(false);
    expect(cutsFaces(doc)).toBe(false);
  });

  it('blurred sides: the same photo behind, over the whole strip; it counts as no face and no block', () => {
    const { show, assets, recipe } = setup();
    const plain = buildFlyer(recipe, show, assets, env);
    const doc = buildFlyer(deriveRecipe(recipe, { photoSides: 'blur' }), show, assets, env);
    const [sides, main] = doc.elements as ImageElement[];
    expect([sides.bind, main.bind]).toEqual(['photoSides', 'mainPhoto']);
    expect(sides).toMatchObject({ x: 0, y: 0, w: 1, softFill: true, assetId: main.assetId });
    const a = assets[main.assetId].aspect;
    expect((sides.crop!.h * a) / sides.crop!.w).toBeCloseTo(sides.aspect, 6); // not stretched
    expect((main.crop!.h * a) / main.crop!.w).toBeCloseTo(main.aspect, 6);
    expect(blockOverlaps(doc, measure)).toEqual([]);
    expect(facesOnFlyer(doc)).toEqual(facesOnFlyer(plain));
    // Everything else stays where it was.
    const rest = (els: FlyerElement[]) => els.filter((e) => e.bind !== 'photoSides').map(({ id: _id, ...e }) => e);
    expect(rest(doc.elements)).toEqual(rest(plain.elements));
  });

  it('a photo whose band fits the strip is left as it was, with either choice', () => {
    const { show, assets, recipe } = setup([{ x: 0.3, y: 0.3, w: 0.12, h: 0.1 }, { x: 0.55, y: 0.32, w: 0.12, h: 0.1 }]);
    for (const photoSides of [undefined, 'blur'] as const) {
      const doc = buildFlyer(deriveRecipe(recipe, { photoSides }), show, assets, env);
      expect(photoOf(doc.elements).w).toBe(1);
      expect(doc.elements.some((e) => e.bind === 'photoSides')).toBe(false);
    }
  });

  it('editing the show keeps an older, edited image unstretched; a removed photo comes back above its sides', () => {
    const { show, assets, recipe } = setup();
    const fresh = buildFlyer(deriveRecipe(recipe, { photoSides: 'blur' }), show, assets, env);
    const old: ImageElement = { ...photoOf(fresh.elements), x: 0, w: 1, aspect: (1440 * 0.4) / 1080, crop: { x: -0.2, y: 0.05, w: 1.5, h: 0.6 }, mirrorPad: true };
    const kept = applyShowToDoc({ ...fresh, elements: [old, ...fresh.elements.slice(2)] }, show, fresh.elements, false);
    expect(photoOf(kept.elements)).toEqual(old);
    const back = applyShowToDoc({ ...fresh, elements: fresh.elements.filter((e) => e.bind !== 'mainPhoto') }, show, fresh.elements, false);
    expect(back.elements.slice(0, 2).map((e) => e.bind)).toEqual(['photoSides', 'mainPhoto']);
  });
});

describe('running order for the bands (runsheet / ITINERARIO)', () => {
  const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'en-US' };

  it('stores all 12 rows (incl. 5 stage changes + closing), computes durations across midnight, and formats ranges', () => {
    const { show } = applyRunningOrder(braille(), PASTED);
    expect(show.headlinerStart).toBe('22:30');
    expect(show.headlinerEnd).toBe('23:00');
    expect(show.runningOrder).toHaveLength(12);
    const rows = runningOrderRows(show);
    expect(rows).toHaveLength(12);
    expect(rows.filter((r) => r.crew).map((r) => r.name)).toEqual([
      'Cambio de escenario 1',
      'Cambio de escenario 2',
      'Cambio de escenario 3',
      'Cambio de escenario 4',
      'Cambio de escenario 5',
      'Margen de seguridad / cierre',
    ]);
    expect(rows[0].durationMin).toBe(35);
    expect(rows[6]).toMatchObject({ name: 'BRAILLE', start: '22:30', end: '23:00', crew: false, durationMin: 30 });
    expect(rows[9]).toMatchObject({ name: 'Cambio de escenario 5', start: '23:50', end: '00:05', crew: true, durationMin: 15 });
    expect(rows[11]).toMatchObject({ name: 'Margen de seguridad / cierre', start: '00:40', end: '01:00', crew: true, durationMin: 20 });
    expect(formatTimeRange('20:00', '20:35')).toBe('8:00 – 8:35 PM');
    expect(formatTimeRange('23:50', '00:05')).toBe('11:50 PM – 12:05 AM');
    expect(formatDuration(35)).toBe('35 min');
  });

  it('without a pasted order, derives rows from hand-typed start/end times and inserts stage changes for gaps', () => {
    const manual = {
      headliner: 'BRAILLE',
      headlinerStart: '21:50',
      headlinerEnd: '22:20',
      support: [
        { name: 'Dependientes', origin: '', start: '20:00', end: '20:35' },
        { name: 'Punkis', origin: '', start: '20:50', end: '21:25' },
        { name: 'Imperio', origin: 'Monclova', start: '00:05', end: '00:40' },
      ],
    };
    const rows = runningOrderRows(manual);
    expect(rows.map((r) => [r.name, r.start, r.end, r.crew, r.durationMin])).toEqual([
      ['Dependientes', '20:00', '20:35', false, 35],
      ['Cambio de escenario 1', '20:35', '20:50', true, 15],
      ['Punkis', '20:50', '21:25', false, 35],
      ['Cambio de escenario 2', '21:25', '21:50', true, 25],
      ['BRAILLE', '21:50', '22:20', false, 30],
      ['Cambio de escenario 3', '22:20', '00:05', true, 105],
      ['Imperio', '00:05', '00:40', false, 35],
    ]);
  });

  it('runsheet template: 02-black + 08-colour styles, always 3:4, always Spanish, footer with address/doors/bandNotes, 0 overlaps', () => {
    expect(TEMPLATES.some((t) => t.id === 'runsheet')).toBe(false);
    const { assets, info } = fixture(
      {
        ...braille(),
        eventName: 'Braille y amigos',
        date: '2027-01-16',
        doorsTime: '19:30',
        venue: 'Nodriza Estudio',
        address: 'C. Mariano Matamoros 534, Centro',
        city: 'Monterrey',
        state: 'N.L.',
        bandNotes: 'Load-in 7:00 PM · Backline compartido',
      },
      1,
    );
    const show = applyRunningOrder(info, PASTED).show;
    const recipes = runsheetRecipes(show, assets, pairs);
    expect(recipes).toHaveLength(2);
    expect(recipes.map((r) => r.style.backdrop)).toEqual(['black', 'color']);
    for (const recipe of recipes) {
      expect(recipe.templateId).toBe('runsheet');
      expect(recipe.format).toBe('ig-3x4');
      // Even with English locale, header and list stay Spanish (user decision 2026-12-12).
      const doc = buildFlyer(recipe, show, assets, env);
      expect(doc.artboard.presetId).toBe('ig-3x4');
      if (recipe.style.backdrop === 'black') expect(doc.artboard.background).toBe('#000000');
      expect((doc.elements.find((e) => e.bind === 'runTitle') as TextElement).text).toBe('ITINERARIO');
      expect((doc.elements.find((e) => e.bind === 'runSub') as TextElement).text).toBe('BRAILLE Y AMIGOS');
      const infoEl = doc.elements.find((e) => e.bind === 'runInfo') as TextElement;
      expect(infoEl.text).toContain('8:00 PM – 1:00 AM');
      const footerEl = doc.elements.find((e) => e.bind === 'runFooter') as TextElement;
      expect(footerEl.text).toContain('NODRIZA ESTUDIO');
      expect(footerEl.text).toContain('PUERTAS 7:30 PM');
      const notesEl = doc.elements.find((e) => e.bind === 'runNotes') as TextElement;
      expect(notesEl.text).toBe('Load-in 7:00 PM · Backline compartido');
      const act0 = doc.elements.find((e) => e.bind === 'runAct:0') as TextElement;
      const crew1 = doc.elements.find((e) => e.bind === 'runAct:1') as TextElement;
      const main6 = doc.elements.find((e) => e.bind === 'runAct:6') as TextElement;
      expect(act0.text).toBe('DEPENDIENTES');
      expect(crew1.text).toBe('Cambio de escenario 1 · 15 min');
      expect(crew1.fontWeight).toBe(400);
      expect(main6.text).toBe('BRAILLE');
      expect(main6.fontSize).toBe(act0.fontSize); // main band equal to every other band
      expect(blockOverlaps(doc, measure)).toEqual([]);
    }

    const plain = runningOrderText(show);
    expect(plain).toContain('ITINERARIO · BRAILLE Y AMIGOS');
    expect(plain).toContain('NODRIZA ESTUDIO · C. MARIANO MATAMOROS 534, CENTRO');
    expect(plain).toContain('PUERTAS 7:30 PM');
    expect(plain).toContain('8:00 – 8:35 PM · DEPENDIENTES (35 min)');
    expect(plain).toContain('11:50 PM – 12:05 AM · Cambio de escenario 5 (15 min)');
    expect(plain).toContain('12:40 – 1:00 AM · Margen de seguridad / cierre (20 min)');
    expect(plain).toContain('Load-in 7:00 PM · Backline compartido');
  });
});

describe('running order for the bands: long schedules', () => {
  const env: BuildEnv = { presetId: 'ig-3x4', fontPairs: pairs, measure, locale: 'en-US' };
  const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const build = (n: number) => {
    const support = Array.from({ length: n - 1 }, (_, i) => ({ ...act(`Banda Numero ${i + 1}`), start: hm(15 * 60 + i * 40), end: hm(15 * 60 + i * 40 + 30) }));
    const { assets, info } = fixture({ headliner: 'BRAILLE', headlinerStart: hm(15 * 60 + (n - 1) * 40), headlinerEnd: hm(15 * 60 + (n - 1) * 40 + 45), support, eventName: 'Festival', venue: 'Nodriza Estudio' }, 1);
    const doc = buildFlyer(runsheetRecipes(info, assets, pairs)[0], info, assets, env);
    const acts = doc.elements.filter((e) => e.type === 'text' && e.bind?.startsWith('runAct:')) as TextElement[];
    // Columns = places where the time column starts.
    const columns = new Set(doc.elements.filter((e) => e.bind?.startsWith('runTime:')).map((e) => Math.round(e.x * 100))).size;
    return { doc, acts, columns, smallest: Math.min(...acts.map((e) => e.fontSize)) };
  };

  it('is on by default; one column with the switch off; with it on, 24 bands go to two columns with bigger rows (the test measurer is wider than real fonts)', () => {
    expect(build(24).columns).toBe(2);
    setRunsheetColumns(false);
    const one = build(24);
    expect(one.columns).toBe(1);
    setRunsheetColumns(true);
    try {
      const two = build(24);
      expect(two.acts).toHaveLength(47);
      expect(two.columns).toBe(2);
      expect(two.smallest).toBeGreaterThan(one.smallest * 1.15);
      expect(blockOverlaps(two.doc, measure)).toEqual([]);
      // A normal night (6 bands) keeps one column.
      expect(build(6).columns).toBe(1);
    } finally {
      setRunsheetColumns(true);
    }
  });
});
