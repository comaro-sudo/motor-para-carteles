/** Diagnostic: opens output/braille.flyer and lists which layers still cover a face, per flyer. */
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, ROOT } from './lib.mjs';

export default async function () {
  const file = path.join(ROOT, 'reference/test-shows/braille/output/braille.flyer');
  if (!fs.existsSync(file)) return console.log('SKIP'), 0;
  const { browser, page } = await openBrowser({ lang: 'es-MX' });
  await page.waitForSelector('input[name=headliner]');
  await page.focus('input[name=headliner]');
  await page.keyboard.press('Escape');
  await page.evaluate((s) => window.__flyer.openFromJson('braille.flyer', s), fs.readFileSync(file, 'utf8'));
  const rows = await page.evaluate(() => {
    const out = [];
    const vs = window.__flyer.useProject.getState().variants;
    vs.forEach((v, i) => {
      if (!window.__flyer.coversFace(v.doc)) return;
      const els = v.doc.elements;
      const photo = els.find((e) => e.bind === 'mainPhoto');
      const hits = window.__flyer.faceOverlaps(v.doc).map((o) => { const e = els.find((x) => x.id === o.elementId); return `${e.bind ?? e.name}:${Math.round(o.share * 100)}%`; }).join(',');
      out.push(`${String(i + 1).padStart(3, '0')} ${v.recipe.templateId} [${hits}] ${v.recipe.style.hideBandName ? 'noband' : v.recipe.style.useLogo ? 'logo' : 'text'} crop=${JSON.stringify(photo?.crop)} y=${photo?.y.toFixed(3)} h=${(photo?.w * photo?.aspect * 1080 / 1440).toFixed(3)}`);
    });
    return out;
  });
  console.log(rows.join('\n'));
  await browser.close();
  return 0;
}
