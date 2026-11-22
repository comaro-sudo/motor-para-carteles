import { describe, expect, it } from 'vitest';
import { emptyShow, makeText, newDoc } from '../doc';
import {
  addressText,
  applyShowToDoc,
  copyFor,
  formatShowDate,
  formatTime,
  headlineOf,
  localeFor,
  priceText,
  supportText,
  ticketsText,
  timeText,
  venueName,
  venueText,
} from '../showLayout';
import type { TextElement } from '../types';
import { act } from './helpers';

const ES = copyFor('es-MX');
const EN = copyFor('en-US');

describe('dates and times', () => {
  it('applies custom date order, ordinals and toggles without changing template defaults', () => {
    expect(formatShowDate('2026-11-21', 'en-US', 'dots', { preset: 'plain', ordinals: true, year: false })).toBe('NOV 21ST');
    expect(formatShowDate('2026-11-11', 'en-US', 'dots', { preset: 'plain', ordinals: true, year: false })).toBe('NOV 11TH');
    expect(formatShowDate('2026-11-21', 'es-MX', 'dots', { preset: 'numeric', year: true })).toBe('21/11/2026');
    expect(formatShowDate('2026-11-21', 'en-US', 'dots', { preset: 'numeric' })).toBe('11/21/2026');
    expect(formatShowDate('2026-11-21', 'en-US', 'dots', { preset: 'template' })).toBe(formatShowDate('2026-11-21', 'en-US', 'dots'));
  });
  it('uses the saved language override and otherwise follows the system', () => {
    expect(localeFor({ language: 'es-MX' }, 'en-US')).toBe('es-MX');
    expect(localeFor({ language: 'en-US' }, 'es-MX')).toBe('en-US');
    expect(localeFor({ language: 'auto' }, 'es-MX')).toBe('es-MX');
    expect(localeFor({}, 'en-US')).toBe('en-US');
  });

  it('formats the dot style in both languages', () => {
    expect(formatShowDate('2026-01-31', 'en-US')).toBe('31 . JAN . 2026');
    expect(formatShowDate('2026-11-27', 'es-MX')).toBe('27 . NOV . 2026');
    expect(formatShowDate('2026-12-05', 'es-MX')).toBe('05 . DIC . 2026');
    expect(formatShowDate('', 'en-US')).toBe('');
  });

  it('plain style follows the language order (M/D vs D/M)', () => {
    expect(formatShowDate('2026-10-16', 'en-US', 'plain')).toBe('OCT 16 2026');
    expect(formatShowDate('2026-10-16', 'es-MX', 'plain')).toBe('16 OCT 2026');
  });

  it('long style', () => {
    expect(formatShowDate('2026-11-14', 'en-US', 'long')).toBe('SATURDAY, NOVEMBER 14');
    expect(formatShowDate('2026-11-14', 'es-MX', 'long')).toBe('SÁBADO 14 DE NOVIEMBRE');
  });

  it('times', () => {
    expect(formatTime('20:00')).toBe('8PM');
    expect(formatTime('09:15')).toBe('9:15AM');
    expect(formatTime('00:00')).toBe('12AM');
    const s = emptyShow();
    expect(timeText({ ...s, doorsTime: '20:00' }, ES)).toBe('8PM');
    expect(timeText({ ...s, doorsTime: '20:00', showTime: '21:00' }, ES)).toBe('PUERTAS 8PM / SHOW 9PM');
    expect(timeText({ ...s, doorsTime: '19:00', showTime: '20:00' }, EN)).toBe('DOORS 7PM / SHOW 8PM');
  });
});

describe('lines', () => {
  it('prices per language', () => {
    const s = emptyShow();
    expect(ticketsText({ ...s, pricePresale: '$150', priceDoor: '$200' }, ES)).toBe('PREVENTA $150 / TAQUILLA $200');
    expect(ticketsText({ ...s, pricePresale: '$20', priceDoor: '$25' }, EN)).toBe('$20 ADV / $25 DOS');
    expect(ticketsText({ ...s, priceDoor: '$100' }, ES)).toBe('COVER $100');
    expect(ticketsText({ ...s, tickets: 'boletia' }, EN)).toBe('TICKETS AT BOLETIA');
    expect(ticketsText(s, ES)).toBe('');
  });

  it('formats Free with RSVP price option and extras', () => {
    const s = emptyShow();
    expect(priceText({ ...s, freeWithRsvp: true }, EN)).toBe('FREE W/ RSVP');
    expect(priceText({ ...s, freeWithRsvp: true }, ES)).toBe('ENTRADA LIBRE C/ RSVP');
    expect(priceText({ ...s, freeWithRsvp: true, priceDoor: '$10' }, EN)).toBe('FREE W/ RSVP / $10 DOS');
    expect(priceText({ ...s, freeWithRsvp: true, priceDoor: '$150' }, ES)).toBe('ENTRADA LIBRE C/ RSVP / TAQUILLA $150');
    expect(ticketsText({ ...s, freeWithRsvp: true, extras: '+ VIP meet & greet' }, EN)).toBe('FREE W/ RSVP · + VIP MEET & GREET');
  });

  it('formats venue with room or stage', () => {
    const s = emptyShow();
    expect(venueName({ ...s, venue: 'Paper Tiger', room: 'Side Room' })).toBe('Paper Tiger (Side Room)');
    expect(venueName({ ...s, venue: 'Paper Tiger (Side Room)', room: 'Side Room' })).toBe('Paper Tiger (Side Room)');
    expect(venueName({ ...s, venue: 'Nodriza Estudio' })).toBe('Nodriza Estudio');
    expect(venueText({ ...s, venue: 'Paper Tiger', room: 'Small Room', doorsTime: '20:00' }, EN)).toBe('PAPER TIGER (SMALL ROOM) / 8PM');
  });

  it('address and support', () => {
    expect(addressText({ ...emptyShow(), city: 'Monterrey', state: 'N.L.' })).toBe('MONTERREY, N.L.');
    expect(supportText([act('Clique', 'LA'), act('Felon')])).toBe('Clique (LA)\nFelon');
    expect(supportText(['A', 'B', 'C', 'D', 'E'].map((n) => act(n)))).toBe('A • B • C • D • E');
  });

  it('headline falls back to the event name', () => {
    expect(headlineOf({ ...emptyShow(), headliner: 'Band', eventName: 'Tour' })).toEqual({ text: 'Band', bind: 'headliner' });
    expect(headlineOf({ ...emptyShow(), eventName: 'Emo Nite' })).toEqual({ text: 'Emo Nite', bind: 'eventName' });
  });
});

describe('applyShowToDoc', () => {
  const doc = () => newDoc();
  const head = (text: string) => makeText({ bind: 'headliner', text });

  it('updates content but keeps position and styling', () => {
    const d = { ...doc(), elements: [{ ...head('Old'), x: 0.33, fill: '#ff0000' }] };
    const out = applyShowToDoc(d, emptyShow(), [head('New')], false);
    const el = out.elements[0] as TextElement;
    expect(el.text).toBe('New');
    expect(el.x).toBe(0.33);
    expect(el.fill).toBe('#ff0000');
  });

  it('re-fits headliner font size and stretch on name change', () => {
    const d = { ...doc(), elements: [{ ...head('Short'), fontSize: 0.15, stretch: 1.0 }] };
    const out = applyShowToDoc(d, emptyShow(), [{ ...head('A Very Long Band Name In Concert'), fontSize: 0.07, stretch: 0.85 }], false);
    const el = out.elements[0] as TextElement;
    expect(el.text).toBe('A Very Long Band Name In Concert');
    expect(el.fontSize).toBe(0.07);
    expect(el.stretch).toBe(0.85);
  });

  it('adds new bound layers, removes cleared ones, keeps free layers', () => {
    const free = makeText({ text: 'FREE' });
    const d = { ...doc(), elements: [head('Band'), makeText({ bind: 'support', text: 'X' }), free] };
    const out = applyShowToDoc(d, emptyShow(), [head('Band'), makeText({ bind: 'date', text: 'D' })], false);
    expect(out.elements.map((e) => e.bind)).toEqual(['headliner', undefined, 'date']);
    expect(out.elements.some((e) => e.id === free.id)).toBe(true);
  });
});

describe('tour dates', () => {
  it('lists every stop in date order, the show itself included; nothing without extra dates', async () => {
    const { tourLines } = await import('../showLayout');
    const base = { ...emptyShow(), date: '2026-11-13', venue: 'Paper Tiger', city: 'San Antonio' };
    expect(tourLines(base, 'en-US')).toEqual([]);
    const lines = tourLines({ ...base, tourDates: [{ date: '2026-11-15', venue: 'White Oak Music Hall', city: 'Houston' }, { date: '2026-11-12', venue: 'Come and Take It', city: 'Austin' }] }, 'en-US');
    expect(lines).toEqual(['12 NOV · AUSTIN · COME AND TAKE IT', '13 NOV · SAN ANTONIO · PAPER TIGER', '15 NOV · HOUSTON · WHITE OAK MUSIC HALL']);
    expect(tourLines({ ...base, tourDates: [{ date: '2026-11-15', venue: 'X', city: 'Y' }] }, 'es-MX')[1]).toBe('15 NOV · Y · X');
  });
});
