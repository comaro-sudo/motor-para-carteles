import { describe, expect, it } from 'vitest';
import { printPdf } from '../pdf';

const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe('print PDF', () => {
  // A5 at 300 dpi: 148×210 mm + 3 mm bleed = 1819×2551 px with 35 px bleed.
  const pdf = text(printPdf({ jpeg: fakeJpeg, width: 1819, height: 2551, bleed: 35, title: 'BRAILLE (Nodriza)' }));

  it('has a trim box inside the bleed box and room for crop marks', () => {
    const num = (re: RegExp) => pdf.match(re)![1].split(' ').map(Number);
    const media = num(/\/MediaBox \[([^\]]+)\]/);
    const bleed = num(/\/BleedBox \[([^\]]+)\]/);
    const trim = num(/\/TrimBox \[([^\]]+)\]/);
    // Trim = 148 × 210 mm in points.
    expect(trim[2] - trim[0]).toBeCloseTo(((1819 - 70) * 72) / 300, 2);
    expect(((trim[2] - trim[0]) / 72) * 25.4).toBeCloseTo(148, 0);
    expect(bleed[0]).toBeLessThan(trim[0]);
    expect(media[2]).toBeGreaterThan(bleed[2]);
    expect(pdf).toMatch(/0\.25 w 0 0 0 RG/);
  });

  it('xref offsets point at their objects', () => {
    const xref = Number(pdf.match(/startxref\n(\d+)/)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    const rows = pdf.slice(xref).split('\n').slice(3, 9);
    rows.forEach((r, i) => expect(pdf.slice(Number(r.slice(0, 10)), Number(r.slice(0, 10)) + 7)).toBe(`${i + 1} 0 obj`));
    expect(pdf).toContain(String.raw`/Title (BRAILLE \(Nodriza\))`);
  });

  it('screen formats (no bleed): the page is the image, no marks', () => {
    const s = text(printPdf({ jpeg: fakeJpeg, width: 1080, height: 1440, bleed: 0 }));
    expect(s).toMatch(/\/MediaBox \[0 0 259\.2 345\.6\]/);
    expect(s).not.toMatch(/ RG/); // no stroke colour = no marks (DeviceRGB is the image)
  });
});
