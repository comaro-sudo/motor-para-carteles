import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { linkIn, qrMatrix, qrSvg } from '../qr';

/** Draws the matrix (with a quiet zone) as RGBA pixels and decodes it with jsQR. */
function decode(m: boolean[][], px = 6): string | undefined {
  const q = 4;
  const size = (m.length + 2 * q) * px;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  m.forEach((row, r) =>
    row.forEach((on, c) => {
      if (!on) return;
      for (let y = 0; y < px; y++)
        for (let x = 0; x < px; x++) {
          const i = (((r + q) * px + y) * size + (c + q) * px + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
    }),
  );
  return jsQR(data, size, size)?.data;
}

describe('QR codes', () => {
  it('round-trips a ticket link and text with accents', () => {
    for (const t of ['https://boletia.com/braille-nodriza', 'Entrada libre · Monterrey, N.L. — sábado']) expect(decode(qrMatrix(t))).toBe(t);
  });

  it('grows with the text and stops at the QR limit', () => {
    expect(qrMatrix('x').length).toBe(21); // version 1
    expect(qrMatrix('https://example.com/' + 'a'.repeat(200)).length).toBeGreaterThan(41);
    expect(() => qrMatrix('a'.repeat(3000))).toThrow();
  });

  it('SVG has a quiet zone and one path of dark modules', () => {
    const svg = qrSvg('hi');
    expect(svg).toContain('viewBox="0 0 29 29"'); // 21 + 2×4
    expect(svg.match(/<path/g)).toHaveLength(1);
  });

  it('finds the link in a ticket line', () => {
    expect(linkIn('Boletos en https://boletia.com/x · $100')).toBe('https://boletia.com/x');
    expect(linkIn('TICKETS AT linktr.ee/braille')).toBe('linktr.ee/braille');
    expect(linkIn('$100 en taquilla')).toBe('');
  });
});
