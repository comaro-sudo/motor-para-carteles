/** A project whose photos can't be found: banner → Relink… → pick the folder → every photo back. */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, fillShow, FIXTURES, openBrowser } from './lib.mjs';

export default async function () {
  const photos = fs.readdirSync(FIXTURES).filter((f) => f.startsWith('band') && f.endsWith('.jpg')).map((f) => path.join(FIXTURES, f));
  const { browser, page, errors } = await openBrowser();
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  await fillShow(page, { photos, headliner: 'NOCTURNA', date: '2026-11-27', venue: 'Paper Tiger', city: 'San Antonio', state: 'TX' });
  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => { const n = document.querySelectorAll('.card').length; return n > 0 && document.querySelectorAll('.card img').length === n && !document.querySelector('.gallery .busy'); }, { timeout: 120000 });

  // Save, then strip the embedded pixels: as if the photos folder had been moved.
  const before = await ev(() => window.__blobs.length);
  await ev(() => window.__flyer.actions.save());
  await page.waitForFunction((n) => window.__blobs.slice(n).some(({ b }) => b.type === 'application/json'), { timeout: 30000 }, before);
  const json = JSON.parse(await ev(async (n) => window.__blobs.slice(n).find(({ b }) => b.type === 'application/json').b.text(), before));
  for (const a of Object.values(json.assets)) delete a.src;
  await ev((s) => window.__flyer.openFromJson('moved.flyer', s), JSON.stringify(json));
  await page.waitForSelector('[data-testid=missing-banner]', { timeout: 30000 });
  const missing = await ev(() => window.__flyer.useProject.getState().missing.length);
  check('missing photos are reported', missing === photos.length, `${missing} missing`);

  // Relink: pick the folder (the browser build uses a folder input).
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('[data-testid=missing-banner] button')]);
  await chooser.accept([FIXTURES]); // a folder input takes the folder itself
  await page.waitForFunction(() => window.__flyer.useProject.getState().missing.length === 0 && !document.querySelector('[data-testid=missing-banner]'), { timeout: 60000 }).catch(async () => console.log('DEBUG', await ev(() => JSON.stringify({ missing: window.__flyer.useProject.getState().missing.length, busy: window.__flyer.useProject.getState().busy, toast: document.querySelector('.toast')?.textContent }))));
  check('relinked: nothing missing', (await ev(() => window.__flyer.useProject.getState().missing.length)) === 0);
  const renders = await ev(async () => {
    const { useProject, renderPng } = window.__flyer;
    const b = await renderPng(useProject.getState().variants[0].doc);
    const bm = await createImageBitmap(b);
    const c = new OffscreenCanvas(bm.width, bm.height);
    const g = c.getContext('2d');
    g.drawImage(bm, 0, 0);
    const d = g.getImageData(bm.width / 2, bm.height / 2, 1, 1).data;
    return [...d.slice(0, 3)];
  });
  check('flyer renders its photo again', renders.some((v) => v > 20), JSON.stringify(renders));
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  return failed();
}
