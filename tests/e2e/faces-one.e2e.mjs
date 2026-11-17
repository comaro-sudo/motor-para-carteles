/** Diagnostic: imports one photo (FACE_PHOTO=<path>) and prints the faces found. Also dumps the detector input. */
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser } from './lib.mjs';

export default async function () {
  const file = process.env.FACE_PHOTO;
  if (!file || !fs.existsSync(file)) return console.log('SKIP set FACE_PHOTO'), 0;
  const { browser, page } = await openBrowser();
  page.on('console', (m) => m.text().startsWith('FACEDBG') && console.log(m.text()));
  const b64 = fs.readFileSync(file).toString('base64');
  const r = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const f = new File([bytes], 'p.jpg', { type: 'image/jpeg' });
    const a = await window.__flyer.importImage(f);
    // The detector's letterboxed input, as the browser draws it.
    const bmp = await createImageBitmap(f);
    const s = Math.min(320 / bmp.width, 240 / bmp.height);
    const c = new OffscreenCanvas(320, 240);
    const x = c.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, 320, 240);
    x.drawImage(bmp, 0, 0, bmp.width, bmp.height, (320 - bmp.width * s) / 2, (240 - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    const blob = await c.convertToBlob({ type: 'image/png' });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (const v of buf) bin += String.fromCharCode(v);
    return { faces: a.analysis?.faces, png: btoa(bin) };
  }, b64);
  console.log('faces', JSON.stringify(r.faces));
  const out = process.env.FACE_DUMP;
  if (out) fs.writeFileSync(path.resolve(out), Buffer.from(r.png, 'base64'));
  await browser.close();
  return 0;
}
