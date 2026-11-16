import { describe, expect, it } from 'vitest';
import { emptyShow, makeAsset, makeText, newDoc, parseDoc, pruneAssets } from '../doc';
import {
  addressText,
  applyShowToDoc,
  buildShowElements,
  copyFor,
  formatShowDate,
  formatTime,
  ticketsText,
  timeText,
  type LayoutFonts,
  type Measure,
} from '../showLayout';
import type { Act, FlyerDoc, ShowInfo, TextElement } from '../types';

const measure: Measure = (t) => t.length * 0.55;
const fonts: LayoutFonts = { display: { family: 'Impact', weight: 400 }, meta: { family: 'Arial', weight: 700 } };
const act = (name: string, origin = ''): Act => ({ name, origin });
const ES = copyFor('es-MX');

function setup(show: Partial<ShowInfo> = {}) {
  const main = makeAsset('data:main', 1.5, 'main');
  const p1 = makeAsset('data:p1', 1, 'p1');
  const p2 = makeAsset('data:p2', 0.75, 'p2');
  const l1 = makeAsset('data:l1', 0.5, 'l1');
  const l2 = makeAsset('data:l2', 1, 'l2');
  const doc: FlyerDoc = {
    ...newDoc(),
    assets: Object.fromEntries([main, p1, p2, l1, l2].map((a) => [a.id, a])),
  };
  const info: ShowInfo = {
    ...emptyShow(),
    date: '2026-12-05',
    venue: 'The Basement',
    headliner: 'Night Static',
    support: [act('Glass Teeth'), act('Low Orbit')],
    mainPhotoId: main.id,
    photoIds: [p1.id, p2.id],
    ...show,
  };
  return { doc, info, main, p1, p2, l1, l2 };
}

const build = (doc: FlyerDoc, info: ShowInfo, relayout = true, locale = 'en-US') =>
  applyShowToDoc(doc, info, buildShowElements(doc, info, fonts, measure, locale), relayout);

const textOf = (d: FlyerDoc, bind: string) => (d.elements.find((e) => e.bind === bind) as TextElement | undefined)?.text;
const binds = (d: FlyerDoc) => d.elements.map((e) => e.bind);

describe('buildShowElements — required fields only', () => {
  it('creates the core bound layers, main photo at the bottom', () => {
    const { doc, info } = setup();
    expect(binds(build(doc, info))).toEqual(['mainPhoto', 'photo:0', 'photo:1', 'headliner', 'support', 'date', 'venue']);
  });

  it('formats content', () => {
    const { doc, info } = setup();
    const out = build(doc, info);
    expect(textOf(out, 'support')).toBe('Glass Teeth\nLow Orbit');
    expect(textOf(out, 'date')).toBe('05 . DEC . 2026');
    expect(textOf(out, 'venue')).toBe('THE BASEMENT');
  });

  it('main photo covers the whole artboard, in B&W', () => {
    const { doc, info } = setup();
    const photo = build(doc, info).elements[0];
    const { width: W, height: H } = doc.artboard;
    expect(photo.x * W).toBeLessThanOrEqual(0.001);
    expect(photo.y * H).toBeLessThanOrEqual(0.001);
    expect(photo.w * W).toBeGreaterThanOrEqual(W - 0.001);
    expect(photo.w * W * 1.5).toBeGreaterThanOrEqual(H - 0.001);
    expect(photo.type === 'image' && photo.grayscale).toBe(true);
  });

  it('headliner at the top, support smaller', () => {
    const { doc, info } = setup();
    const out = build(doc, info);
    const head = out.elements.find((e) => e.bind === 'headliner') as TextElement;
    const sup = out.elements.find((e) => e.bind === 'support') as TextElement;
    expect(head.y * doc.artboard.height).toBeCloseTo(doc.artboard.safe.top, 5);
    expect(sup.fontSize).toBeLessThanOrEqual(head.fontSize * 0.45 + 1e-9);
  });

  it('joins more than four support acts on one line', () => {
    const { doc, info } = setup({ support: ['A', 'B', 'C', 'D', 'E'].map((n) => act(n)) });
    expect(textOf(build(doc, info), 'support')).toBe('A • B • C • D • E');
  });

  it('omits optional parts that are empty', () => {
    const { doc, info } = setup({ support: [act(' ')], photoIds: [] });
    const b = binds(build(doc, info));
    expect(b).not.toContain('support');
    expect(b).not.toContain('photo:0');
    for (const k of ['presenter', 'eventName', 'ageLimit', 'headlinerOrigin', 'supportLabel', 'address', 'tickets']) {
      expect(b).not.toContain(k);
    }
  });
});

describe('buildShowElements — all optional fields', () => {
  const full = () =>
    setup({
      eventName: 'Space Wave Tour 2026',
      presenter: 'Negative Days',
      doorsTime: '20:00',
      showTime: '21:30',
      ageLimit: '+18',
      address: 'C. Mariano Matamoros 534',
      city: 'Monterrey',
      state: 'N.L.',
      headlinerOrigin: 'Atlanta, EU',
      supportLabel: 'Invitados especiales',
      support: [act('Clique', 'LA'), act('Felon')],
      tickets: 'Passline',
      pricePresale: '$150',
      priceDoor: '$200',
    });

  it('adds every line in reading order', () => {
    const { doc, info, l1, l2 } = full();
    const out = build(doc, { ...info, logoIds: [l1.id, l2.id] }, true, 'es-MX');
    expect(binds(out)).toEqual([
      'mainPhoto',
      'photo:0',
      'photo:1',
      'ageLimit',
      'presenter',
      'eventName',
      'headliner',
      'headlinerOrigin',
      'supportLabel',
      'support',
      'date',
      'venue',
      'address',
      'tickets',
      'logo:0',
      'logo:1',
    ]);
    expect(textOf(out, 'presenter')).toBe('NEGATIVE DAYS PRESENTA');
    expect(textOf(out, 'venue')).toBe('THE BASEMENT / PUERTAS 8PM / SHOW 9:30PM');
    expect(textOf(out, 'address')).toBe('C. MARIANO MATAMOROS 534, MONTERREY, N.L.');
    expect(textOf(out, 'tickets')).toBe('BOLETOS EN PASSLINE · PREVENTA $150 / TAQUILLA $200');
    expect(textOf(out, 'support')).toBe('Clique (LA)\nFelon');
    expect(textOf(out, 'supportLabel')).toBe('INVITADOS ESPECIALES');
  });

  it('stacks top and bottom blocks without overlap', () => {
    const { doc, info, l1 } = full();
    const out = build(doc, { ...info, logoIds: [l1.id] }, true, 'es-MX');
    const H = doc.artboard.height;
    const y = (b: string) => out.elements.find((e) => e.bind === b)!.y * H;
    const order = ['presenter', 'eventName', 'headliner', 'headlinerOrigin'];
    for (let i = 1; i < order.length; i++) expect(y(order[i])).toBeGreaterThan(y(order[i - 1]));
    const bottom = ['supportLabel', 'support', 'date', 'venue', 'address', 'tickets', 'logo:0'];
    for (let i = 1; i < bottom.length; i++) expect(y(bottom[i])).toBeGreaterThan(y(bottom[i - 1]));
    expect(y('logo:0')).toBeLessThan(H - doc.artboard.safe.bottom);
  });

  it('logo strip fits inside the safe width', () => {
    const { doc, info, l1, l2 } = full();
    const out = build(doc, { ...info, logoIds: [l1.id, l2.id, l1.id, l2.id, l1.id, l2.id] });
    const { width: W, safe } = doc.artboard;
    const logos = out.elements.filter((e) => e.bind?.startsWith('logo:'));
    expect(logos).toHaveLength(6);
    const left = Math.min(...logos.map((l) => l.x * W));
    const right = Math.max(...logos.map((l) => (l.x + l.w) * W));
    expect(left).toBeGreaterThanOrEqual(safe.left - 0.01);
    expect(right).toBeLessThanOrEqual(W - safe.right + 0.01);
  });
});

describe('text helpers', () => {
  it('formats dates and times', () => {
    expect(formatShowDate('2026-01-31', 'en-US')).toBe('31 . JAN . 2026');
    expect(formatShowDate('2026-11-27', 'es-MX')).toBe('27 . NOV . 2026');
    expect(formatShowDate('2026-12-05', 'es-MX')).toBe('05 . DIC . 2026');
    expect(formatShowDate('', 'en-US')).toBe('');
    expect(formatTime('20:00')).toBe('8PM');
    expect(formatTime('09:15')).toBe('9:15AM');
    expect(formatTime('00:00')).toBe('12AM');
  });

  it('time line uses one time alone, or doors / show', () => {
    const s = emptyShow();
    expect(timeText({ ...s, doorsTime: '20:00' }, ES)).toBe('8PM');
    expect(timeText({ ...s, showTime: '21:00' }, ES)).toBe('9PM');
    expect(timeText({ ...s, doorsTime: '20:00', showTime: '21:00' }, ES)).toBe('PUERTAS 8PM / SHOW 9PM');
  });

  it('ticket line handles price combinations', () => {
    const s = emptyShow();
    expect(ticketsText({ ...s, priceDoor: '$100' }, ES)).toBe('COVER $100');
    expect(ticketsText({ ...s, pricePresale: '$150' }, ES)).toBe('PREVENTA $150');
    expect(ticketsText({ ...s, tickets: 'boletia' }, copyFor('en-US'))).toBe('TICKETS AT BOLETIA');
    expect(ticketsText(s, ES)).toBe('');
  });

  it('address skips empty parts', () => {
    expect(addressText({ ...emptyShow(), city: 'Monterrey', state: 'N.L.' })).toBe('MONTERREY, N.L.');
  });
});

describe('applyShowToDoc without relayout', () => {
  it('updates content but keeps user position and styling', () => {
    const { doc, info } = setup();
    let d = build(doc, info);
    d = { ...d, elements: d.elements.map((e) => (e.bind === 'headliner' ? { ...e, x: 0.33, fill: '#ff0000' } : e)) };
    const head = build(d, { ...info, headliner: 'Renamed Band' }, false).elements.find(
      (e) => e.bind === 'headliner',
    ) as TextElement;
    expect(head.text).toBe('Renamed Band');
    expect(head.x).toBe(0.33);
    expect(head.fill).toBe('#ff0000');
  });

  it('adds newly filled fields and removes cleared ones, keeping free layers', () => {
    const { doc, info } = setup();
    const free = makeText({ text: 'FREE' });
    let d = build(doc, info);
    d = { ...d, elements: [...d.elements, free] };
    const out = build(d, { ...info, support: [], city: 'Monterrey' }, false);
    expect(binds(out)).not.toContain('support');
    expect(textOf(out, 'address')).toBe('MONTERREY');
    expect(out.elements.some((e) => e.id === free.id)).toBe(true);
  });
});

describe('file format', () => {
  it('migrates v1 files (inline image src) to v3', () => {
    const v1 = {
      schemaVersion: 1,
      artboard: newDoc().artboard,
      elements: [{ id: 'a', type: 'image', name: 'logo', src: 'data:x', aspect: 2, x: 0, y: 0, w: 1 }],
    };
    const doc = parseDoc(JSON.stringify(v1));
    expect(doc.schemaVersion).toBe(3);
    const el = doc.elements[0];
    expect(el.type === 'image' && doc.assets[el.assetId].src).toBe('data:x');
    expect(doc.show.logoIds).toEqual([]);
  });

  it('migrates v2 support strings to acts', () => {
    const v2 = {
      schemaVersion: 2,
      artboard: newDoc().artboard,
      assets: {},
      elements: [],
      show: { date: '2026-01-01', venue: 'V', headliner: 'H', support: ['A', 'B'], mainPhotoId: null, photoIds: [] },
    };
    const doc = parseDoc(JSON.stringify(v2));
    expect(doc.schemaVersion).toBe(3);
    expect(doc.show.support).toEqual([act('A'), act('B')]);
    expect(doc.show.city).toBe('');
    expect(doc.show.venue).toBe('V');
  });

  it('prunes unused assets on save but keeps logos', () => {
    const { doc, info, p2, l1 } = setup();
    const out = pruneAssets(build(doc, { ...info, photoIds: info.photoIds.slice(0, 1), logoIds: [l1.id] }));
    expect(out.assets[p2.id]).toBeUndefined();
    expect(out.assets[l1.id]).toBeDefined();
    expect(Object.keys(out.assets)).toHaveLength(3);
  });
});
