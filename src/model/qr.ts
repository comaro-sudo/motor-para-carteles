/**
 * QR codes for flyers (tickets link, Instagram, RSVP form). Pure: the text → a module matrix → an SVG
 * file that is imported like any logo, so it stays crisp at print size and is saved with the project.
 * Encoder: qrcode-generator (MIT), byte mode in UTF-8, error correction M (survives a little print wear).
 */
import qrcode from 'qrcode-generator';

// UTF-8 bytes (accents in URLs or text); the library's default is Latin-1 only.
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

/** Dark modules, row by row (true = dark). Throws when the text is too long for a QR code. */
export function qrMatrix(text: string, level: 'L' | 'M' | 'Q' | 'H' = 'M'): boolean[][] {
  const qr = qrcode(0, level);
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

/** The QR as an SVG file: dark modules on a light square with the standard 4-module quiet zone. */
export function qrSvg(text: string, dark = '#000000', light = '#ffffff'): string {
  const m = qrMatrix(text);
  const n = m.length;
  const q = 4;
  const size = n + 2 * q;
  let d = '';
  m.forEach((row, r) =>
    row.forEach((on, c) => {
      if (on) d += `M${c + q} ${r + q}h1v1h-1z`;
    }),
  );
  // 10 px per module as the intrinsic size, so the imported asset has a sensible resolution.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 10}" height="${size * 10}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

/** A link-like guess from the show's ticket line ("boletos en https://…", "linktr.ee/x"), or ''. */
export function linkIn(text: string): string {
  const m = text.match(/\b((?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s·,]*)?)/i);
  return m ? m[1] : '';
}
