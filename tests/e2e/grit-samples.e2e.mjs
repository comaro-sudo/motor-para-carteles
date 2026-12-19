/**
 * Grit samples for the user to judge (grit-effects-plan.md M2, 2026-11-22): xerox, riso, paper, folds,
 * paper + folds, on four BRAILLE flyers. Review only: these effects are not in the app.
 * Writes reference/test-shows/braille/output/grit-samples-2026-11-22/. Needs output/braille.flyer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, openBrowser, ROOT } from './lib.mjs';

const OUT = path.join(ROOT, 'reference/test-shows/braille/output');
const FILE = path.join(OUT, 'braille.flyer');
const DIR = path.join(OUT, 'grit-samples-2026-11-22');

export default async function () {
  if (!fs.existsSync(FILE)) return console.log(`SKIP ${FILE}`), 0;
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  await page.waitForSelector('input[name=headliner]');
  await page.focus('input[name=headliner]');
  await page.keyboard.press('Escape');
  page.on('dialog', (d) => d.accept());
  const [chooser] = await Promise.all([page.waitForFileChooser(), ev(() => void window.__flyer.actions.open())]);
  await chooser.accept([FILE]);
  await page.waitForFunction(() => window.__flyer.useProject.getState().variants.length > 100, { timeout: 300000 });
  const shots = await ev(async () => {
    const { useProject, pngOf: renderPng, experimental: x } = window.__flyer;
    const vs = useProject.getState().variants.filter((v) => !v.recipe.style.finish);
    const pick = [
      ['poster-colour', vs.find((v) => v.recipe.templateId === 'poster' && v.recipe.style.treatment === 'color' && v.recipe.style.useLogo)],
      ['poster-bw', vs.find((v) => v.recipe.templateId === 'poster' && v.recipe.style.treatment === 'bw' && v.recipe.style.useLogo)],
      ['house', vs.find((v) => v.recipe.templateId === 'house' && v.recipe.style.treatment === 'color' && !v.recipe.style.darkTwin)],
      ['editorial', vs.find((v) => v.recipe.templateId === 'editorial' && v.recipe.style.treatment === 'color' && !v.recipe.style.darkTwin)],
    ].filter(([, v]) => v);
    const effects = {
      original: () => {},
      xerox: (px) => x.xerox(px, 3),
      riso: (px) => x.riso(px, 3),
      paper: (px) => x.paper(px, 3),
      folds: (px) => x.folds(px, 3),
      'paper+folds': (px) => (x.paper(px, 3), x.folds(px, 3)),
    };
    const out = [];
    for (const [name, v] of pick) {
      const bmp = await createImageBitmap(await renderPng(v.doc));
      for (const [fx, fn] of Object.entries(effects)) {
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0);
        const img = g.getImageData(0, 0, c.width, c.height);
        fn(img);
        g.putImageData(img, 0, 0);
        const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
        let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        out.push({ file: `${name}-${fx}.png`, data: btoa(s) });
      }
    }
    return out;
  });
  fs.mkdirSync(DIR, { recursive: true });
  for (const f of fs.readdirSync(DIR)) if (/^(poster|house|editorial)-.*\.png$/.test(f)) fs.rmSync(path.join(DIR, f));
  for (const s of shots) fs.writeFileSync(path.join(DIR, s.file), Buffer.from(s.data, 'base64'));
  check('grit samples written', shots.length === 24, `${shots.length} images in ${DIR}`);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  return failed();
}
