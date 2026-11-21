import { describe, expect, it } from 'vitest';
import { bandFromEventName, bandInEventName, isLogoFileName, isMirrorFileName, isScreenshotFileName, parseDate, parseEventInfo } from '../eventInfo';

const today = new Date(2026, 10, 16); // 16 Nov 2026

describe('parseEventInfo', () => {
  it('reads the BRAILLE event info.txt', () => {
    const txt = `Sabado 16 de Enero
Nodriza

BRAILLE y amigos

Nos acompañan:
Imperio (monclova),
Funeral Hymn (altamira),
213 Quintas,
Punkis

100 mxn`;
    const s = parseEventInfo(txt, today);
    expect(s.date).toBe('2027-01-16'); // next 16 January after today
    expect(s.venue).toBe('Nodriza Estudio');
    expect(s.city).toBe('Monterrey');
    expect(s.state).toBe('N.L.');
    expect(s.eventName).toBe('BRAILLE y amigos');
    expect(s.headliner).toBe('BRAILLE');
    expect(s.support).toEqual([
      { name: 'Imperio', origin: 'monclova' },
      { name: 'Funeral Hymn', origin: 'altamira' },
      { name: '213 Quintas', origin: '' },
      { name: 'Punkis', origin: '' },
    ]);
    expect(s.priceDoor).toBe('$100 MXN');
  });

  it('reads an English Paper Tiger style note', () => {
    const txt = `NIGHT STATIC Fall Tour
Nov 28
Paper Tiger
doors 7pm / show 8pm
with special guests:
Glass Teeth (Austin)
Low Orbit
$15 adv / $20 dos`;
    const s = parseEventInfo(txt, today);
    expect(s.date).toBe('2026-11-28');
    expect(s.venue).toBe('Paper Tiger');
    expect(s.city).toBe('San Antonio');
    expect(s.doorsTime).toBe('19:00');
    expect(s.showTime).toBe('20:00');
    expect(s.support?.map((a) => a.name)).toEqual(['Glass Teeth', 'Low Orbit']);
    expect(s.pricePresale).toBe('$15');
    expect(s.priceDoor).toBe('$20');
    expect(s.headliner).toBe('NIGHT STATIC');
  });

  it('dates', () => {
    expect(parseDate('16 de enero 2027', today)).toBe('2027-01-16');
    expect(parseDate('2027-03-04', today)).toBe('2027-03-04');
    expect(parseDate('Viernes 20 de Noviembre', today)).toBe('2026-11-20');
    expect(parseDate('04/03/2027', today)).toBe('2027-03-04');
    expect(parseDate('no date here', today)).toBeNull();
  });
});

describe('folder rules', () => {
  it('band name in the event name', () => {
    expect(bandFromEventName('BRAILLE y amigos')).toBe('BRAILLE');
    expect(bandInEventName({ headliner: 'Braille', eventName: 'BRAILLE y amigos' })).toBe(true);
    expect(bandInEventName({ headliner: 'Braille', eventName: 'Fiesta del Grito' })).toBe(false);
    expect(bandInEventName({ headliner: '', eventName: 'Emo Nite' })).toBe(false);
  });

  it('logo and screenshot file names', () => {
    for (const n of ['logo.png', 'braille-logo.svg', 'Logo Braille.jpg', 'LOGO.PNG']) expect(isLogoFileName(n), n).toBe(true);
    for (const n of ['band1.jpg', 'catalogo.png', 'logotipo-final.png'].slice(0, 2)) expect(isLogoFileName(n), n).toBe(false);
    expect(isScreenshotFileName('Screenshot 2026-11-15 at 23-12-04 Instagram.png')).toBe(true);
    expect(isScreenshotFileName('band1.jpg')).toBe(false);
    expect(isMirrorFileName('insta_213quintas_mirrors.png')).toBe(true);
    expect(isMirrorFileName('mirrors of the band.jpg')).toBe(false);
  });
});
