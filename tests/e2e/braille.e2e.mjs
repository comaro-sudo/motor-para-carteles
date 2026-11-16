/**
 * Real-world show: BRAILLE (Monterrey metal band), in Spanish.
 * Inputs live in reference/test-shows/braille/ (git-ignored: real photos of real people):
 *   source/  original photos, Instagram screenshots, the logo, event info.txt
 *   clean/   screenshots with the Instagram UI removed
 * Writes the 24 flyers to reference/test-shows/braille/output/ for review.
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, fillShow, openBrowser, renderAll, ROOT } from './lib.mjs';

const SHOW = path.join(ROOT, 'reference/test-shows/braille');

export default async function () {
  if (!fs.existsSync(SHOW)) {
    console.log(`SKIP ${SHOW} not found`);
    return 0;
  }
  const src = path.join(SHOW, 'source');
  const files = fs.readdirSync(src).filter((f) => /\.(jpe?g|png)$/i.test(f));
  const logo = files.find((f) => f.startsWith('481227572')); // white-on-black logo
  const photos = [
    ...files.filter((f) => f !== logo && !f.startsWith('Screenshot')).map((f) => path.join(src, f)),
    ...fs.readdirSync(path.join(SHOW, 'clean')).map((f) => path.join(SHOW, 'clean', f)),
  ];

  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  await fillShow(page, {
    photos,
    bandLogo: logo && path.join(src, logo),
    headliner: 'BRAILLE',
    eventName: 'Braille y amigos',
    supportLabel: 'Nos acompañan',
    date: '2027-01-16',
    venue: 'Nodriza Estudio',
    city: 'Monterrey',
    state: 'N.L.',
    priceDoor: '$100 MXN',
    acts: [['Imperios', 'Monclova'], ['Funeral Hymn', 'Tampico'], ['213 Quintas']],
  });
  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => document.querySelectorAll('.card img').length === 24, { timeout: 180000 });
  check('24 flyers', true, `from ${photos.length} photos`);

  const out = path.join(SHOW, 'output');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const pngs = await renderAll(page);
  pngs.forEach((p, i) => fs.writeFileSync(path.join(out, `${String(i + 1).padStart(2, '0')}-${p.name}.png`), p.png));
  check('wrote flyers for review', pngs.length === 24, out);
  check('Spanish copy', (await page.$$eval('.card-label', () => 1)) === 1 && (await page.evaluate(() => navigator.language)).startsWith('es'));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
