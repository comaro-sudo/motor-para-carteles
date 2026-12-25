import { describe, expect, it } from 'vitest';
import { fitComunicado, parseComunicado, type FitOptions } from '../comunicado';
import { measure } from './helpers';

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
