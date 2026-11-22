/**
 * Print PDF of a rendered flyer: one page, the flyer as a JPEG at its real size (300 dpi presets),
 * TrimBox / BleedBox for the print shop, and crop marks in a slug around the bleed.
 * Pure (bytes in, bytes out), PDF 1.4, RGB. CMYK conversion is the print shop's RIP (see todo.md).
 */
export interface PrintPdfInput {
  jpeg: Uint8Array;
  /** Rendered size in px, bleed included. */
  width: number;
  height: number;
  /** Bleed per side in px (0 for screen formats). */
  bleed: number;
  dpi?: number;
  /** Crop marks in a 3/8″ slug around the page (default: when there is a bleed). */
  marks?: boolean;
  title?: string;
}

const SLUG = 27; // pt (3/8″): room for the marks
const MARK = 18; // pt mark length
const GAP = 3; // pt between the bleed edge and a mark

const enc = (s: string) => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
/** PDF literal string: Latin-1, with ( ) \ escaped; other characters dropped. */
const pdfString = (s: string) => `(${s.replace(/[^\x20-\x7e\xa0-\xff]/g, '').replace(/([()\\])/g, '\\$1')})`;

export function printPdf(input: PrintPdfInput): Uint8Array<ArrayBuffer> {
  const dpi = input.dpi ?? 300;
  const pt = 72 / dpi;
  const marks = input.marks ?? input.bleed > 0;
  const slug = marks ? SLUG : 0;
  const iw = input.width * pt;
  const ih = input.height * pt;
  const b = input.bleed * pt;
  const pw = iw + 2 * slug;
  const ph = ih + 2 * slug;
  const box = (x0: number, y0: number, x1: number, y1: number) => `[${n(x0)} ${n(y0)} ${n(x1)} ${n(y1)}]`;
  const bleedBox = box(slug, slug, slug + iw, slug + ih);
  const trim = { x0: slug + b, y0: slug + b, x1: slug + iw - b, y1: slug + ih - b };
  const trimBox = box(trim.x0, trim.y0, trim.x1, trim.y1);

  let content = `q ${n(iw)} 0 0 ${n(ih)} ${n(slug)} ${n(slug)} cm /Im0 Do Q\n`;
  if (marks) {
    // Each trim corner: a horizontal and a vertical line in the slug, outside the bleed.
    const lines: string[] = [];
    const out0 = slug - GAP; // just outside the bleed (low side)
    const out1 = slug + iw + GAP; // high side x
    const outY1 = slug + ih + GAP;
    for (const y of [trim.y0, trim.y1]) {
      lines.push(`${n(out0 - MARK)} ${n(y)} m ${n(out0)} ${n(y)} l`, `${n(out1)} ${n(y)} m ${n(out1 + MARK)} ${n(y)} l`);
    }
    for (const x of [trim.x0, trim.x1]) {
      lines.push(`${n(x)} ${n(out0 - MARK)} m ${n(x)} ${n(out0)} l`, `${n(x)} ${n(outY1)} m ${n(x)} ${n(outY1 + MARK)} l`);
    }
    content += `q 0.25 w 0 0 0 RG\n${lines.join('\n')}\nS Q\n`;
  }

  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (p: Uint8Array | string) => {
    const bytes = typeof p === 'string' ? enc(p) : p;
    parts.push(bytes);
    length += bytes.length;
  };
  const obj = (id: number, body: string) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${body}\nendobj\n`);
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox ${box(0, 0, pw, ph)} /BleedBox ${bleedBox} /TrimBox ${trimBox} /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = length;
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${input.width} /Height ${input.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${input.jpeg.length} >>\nstream\n`);
  push(input.jpeg);
  push('\nendstream\nendobj\n');
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}endstream`);
  obj(6, `<< /Title ${pdfString(input.title ?? 'Flyer')} /Creator (Flyer Engine) >>`);
  const xref = length;
  push(`xref\n0 7\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
