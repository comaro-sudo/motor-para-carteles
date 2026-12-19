import fs from 'node:fs';
import path from 'node:path';
import { check, failed, fillShow, openBrowser, ROOT } from './lib.mjs';

/** Small real-photo review set, alongside (not replacing) the main BRAILLE regression output. */
export default async function () {
  const source = path.join(ROOT, 'reference/test-shows/braille/source');
  if (!fs.existsSync(source)) { console.log('SKIP real BRAILLE source photos unavailable'); return 0; }
  const files = fs.readdirSync(source).filter((f) => /\.(png|jpe?g)$/i.test(f) && !/screenshot|_mirrors/i.test(f));
  const logo = files.find((f) => f.startsWith('481227572'));
  const PHOTOS = ['funeral-hymn-garage-close.jpeg', 'braille-live-guitarist-blue-light.jpg'];
  const missing = PHOTOS.filter((f) => !files.includes(f));
  if (missing.length) throw new Error(`photos not found: ${missing.join(', ')}`);
  const photos = PHOTOS.map((f) => path.join(source, f));
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  try {
    await page.evaluate(() => { window.__flyerSeed = 20270116; });
    await fillShow(page, { photos, bandLogo: logo && path.join(source, logo), headliner: 'BRAILLE', eventName: 'Braille y amigos', date: '2027-01-16', venue: 'Nodriza Estudio', city: 'Monterrey', state: 'N.L.', acts: [['Punkis'], ['213 Quintas'], ['Imperio', 'Monclova'], ['Funeral Hymn', 'Altamira']] });
    for (const key of ['twins', 'dark', 'grain', 'noBand']) await page.click(`[data-version=${key}]`);
    await page.click('[data-version=portrait916]');
    await page.click('.show-dialog button[type=submit]');
    await page.waitForFunction(() => window.__flyer.useProject.getState().variants.length > 0 && !window.__flyer.useProject.getState().busy && document.querySelectorAll('.card img').length === document.querySelectorAll('.card').length, { timeout: 180000 });
    const report = await page.evaluate(() => {
      const vs = window.__flyer.useProject.getState().variants.filter((v) => v.recipe.format === 'portrait-9x16');
      return { count: vs.length, overlap: vs.filter((v) => window.__flyer.blockOverlaps(v.doc).length).map((v) => v.recipe.templateId), covered: vs.filter((v) => window.__flyer.coversFace(v.doc)).map((v) => v.recipe.templateId), unsafe: vs.flatMap((v) => v.doc.elements.filter((e) => e.type === 'text').filter((e) => { const b = window.__flyer.textBox(e, 1080, 1920); return b.x < 53 || b.x + b.w > 951 || b.y < 239 || b.y + b.h > 1481; }).map((e) => `${v.recipe.templateId}:${e.bind}`)) };
    });
    check('real 9:16 set: all five layouts per photo', report.count === photos.length * 5, JSON.stringify(report));
    check('real 9:16 text safe, no overlapping blocks', report.unsafe.length === 0 && report.overlap.length === 0);
    check('real 9:16 faces remain clear', report.covered.length === 0);
    const output = path.join(ROOT, 'reference/test-shows/braille/output/review-9x16-2026-11-22');
    fs.mkdirSync(output, { recursive: true });
    for (let i = 0; i < report.count; i++) {
      const shot = await page.evaluate(async (i) => {
        const v = window.__flyer.useProject.getState().variants.filter((v) => v.recipe.format === 'portrait-9x16')[i];
        const blob = await window.__flyer.pngOf(v.doc), bmp = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(1080, 1920), g = canvas.getContext('2d'); g.drawImage(bmp, 0, 0); bmp.close();
        g.strokeStyle = '#22d3ee'; g.lineWidth = 4; g.strokeRect(54, 240, 896, 1240);
        g.fillStyle = '#ff000033'; g.fillRect(0, 1480, 1080, 440); g.fillRect(950, 960, 130, 520);
        const encode = async (b) => { const bytes = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let j = 0; j < bytes.length; j += 0x8000) s += String.fromCharCode(...bytes.subarray(j, j + 0x8000)); return btoa(s); };
        return { name: `${String(i + 1).padStart(2, '0')}-${v.recipe.templateId}`, plain: await encode(blob), guides: await encode(await canvas.convertToBlob({ type: 'image/png' })) };
      }, i);
      fs.writeFileSync(path.join(output, `${shot.name}.png`), Buffer.from(shot.plain, 'base64'));
      fs.writeFileSync(path.join(output, `${shot.name}-guides.png`), Buffer.from(shot.guides, 'base64'));
    }
    check('9:16 originals and safe-area overlays written for review', true, output);
    check('no browser errors', errors.length === 0, errors.join(' | '));
  } finally { await browser.close(); }
  return failed();
}
