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
  const masks = Object.values(json.assets).filter((a) => a.cutoutOf).map((a) => a.id);
  await ev((s) => window.__flyer.openFromJson('moved.flyer', s), JSON.stringify(json));
  await page.waitForSelector('[data-testid=missing-banner]', { timeout: 30000 });
  const missing = await ev(() => window.__flyer.useProject.getState().missing.length);
  check('missing photos are reported (not the app\'s own cut-out masks)', missing === photos.length && masks.length > 0, `${missing} missing, ${masks.length} masks`);
  // Grayscale pixels of flyer 0 (small), to compare before/after the relink.
  const pixels = () =>
    ev(async () => {
      const { useProject, pngOf: renderPng } = window.__flyer;
      const bm = await createImageBitmap(await renderPng(useProject.getState().variants[0].doc));
      const c = new OffscreenCanvas(90, 120);
      const g = c.getContext('2d');
      g.drawImage(bm, 0, 0, 90, 120);
      const d = g.getImageData(0, 0, 90, 120).data;
      const out = [];
      for (let i = 0; i < d.length; i += 4) out.push((d[i] + d[i + 1] + d[i + 2]) / 3);
      return out;
    });
  const without = await pixels();

  // Relink: pick the folder (the browser build uses a folder input).
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('[data-testid=missing-banner] button')]);
  await chooser.accept([FIXTURES]); // a folder input takes the folder itself
  await page.waitForFunction(() => window.__flyer.useProject.getState().missing.length === 0 && !document.querySelector('[data-testid=missing-banner]'), { timeout: 60000 }).catch(async () => console.log('DEBUG', await ev(() => JSON.stringify({ missing: window.__flyer.useProject.getState().missing.length, busy: window.__flyer.useProject.getState().busy, toast: document.querySelector('.toast')?.textContent }))));
  check('relinked: nothing missing', (await ev(() => window.__flyer.useProject.getState().missing.length)) === 0);
  // The masks are made again from their photos, as small square images (never matched to a file in the folder).
  const restored = await page.waitForFunction((ids) => ids.every((id) => window.__flyer.ab.getBlob(id)), { timeout: 60000 }, masks).then(() => true, () => false);
  const sizes = await ev(async (ids) => Promise.all(ids.map(async (id) => { const b = window.__flyer.ab.getBlob(id); if (!b) return 'none'; const m = await createImageBitmap(b); return `${b.type} ${m.width}x${m.height}`; })), masks);
  check('cut-out masks are made again', restored && sizes.every((s) => s === 'image/png 320x320'), [...new Set(sizes)].join(', '));
  // The photo is back if a real share of the flyer changed (one pixel can land on a black area of the photo).
  const withPhoto = await pixels();
  const changed = withPhoto.filter((v, i) => Math.abs(v - without[i]) > 8).length / withPhoto.length;
  check('flyer renders its photo again', changed > 0.1, `${Math.round(changed * 100)}% of pixels changed`);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  return failed();
}
