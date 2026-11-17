/** Main workflow in the web build: show details → 24 flyers → gallery actions → edit → export → save → reopen. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, clickButton, failed, fillShow, FIXTURES, openBrowser } from './lib.mjs';

export default async function () {
  const photos = fs.readdirSync(FIXTURES).filter((f) => f.startsWith('band') && f.endsWith('.jpg')).map((f) => path.join(FIXTURES, f));
  const { browser, page, errors } = await openBrowser();
  const cards = () => page.$$eval('.card', (c) => c.length);
  const state = (fn, ...args) => page.evaluate(fn, ...args);

  // 1. Dialog + validation
  check('dialog on startup', !!(await page.$('.show-dialog')));
  await page.click('.show-dialog button[type=submit]');
  check('validation lists required fields', (await page.$eval('.form-error', (e) => e.textContent)).includes('at least one photo'));

  // 2. Fill in
  const t0 = Date.now();
  await fillShow(page, {
    photos,
    bandLogo: path.join(FIXTURES, 'band-logo.png'),
    logos: [path.join(FIXTURES, 'sponsor.svg')],
    headliner: 'NOCTURNA',
    date: '2026-11-27',
    doorsTime: '20:00',
    venue: 'Paper Tiger',
    city: 'San Antonio',
    state: 'TX',
    presenter: 'Resound',
    pricePresale: '$15',
    priceDoor: '$20',
    acts: [['Glass Teeth'], ['Low Orbit', 'Austin']],
  });
  await page.click('.show-dialog button[type=submit]');

  // 3. Gallery
  await page.waitForFunction(() => document.querySelectorAll('.card img').length === 24, { timeout: 120000 });
  check('24 flyers with thumbnails', true, `${((Date.now() - t0) / 1000).toFixed(1)}s incl. import`);
  const labels = await page.$$eval('.card-label', (l) => l.map((x) => x.textContent.split(' · ')[0]));
  check('every applicable template in the batch (4: no event name → no themed night)', new Set(labels).size === 4, JSON.stringify([...new Set(labels)]));
  const v = await state(() => window.__flyer.useProject.getState().variants);
  check('band logo used on most flyers', v.filter((x) => x.recipe.style.useLogo).length > 12);
  const logoAsset = await state(() => {
    const p = window.__flyer.useProject.getState();
    return p.assets[p.show.bandLogoId]?.analysis;
  });
  check('logo analysed: dark background, trimmed content', logoAsset?.background === 'dark' && logoAsset.content.h < 0.5, JSON.stringify(logoAsset?.content));
  check('big photo downscaled to ≤2560', (await state(() => Object.values(window.__flyer.useProject.getState().assets).every((a) => Math.max(a.width, a.height) <= 2560))));

  // 4. Star / reject
  const stars = await page.$$('.card .star');
  const starredIds = await state(() => window.__flyer.useProject.getState().variants.filter((_, i) => i === 0 || i === 4).map((v) => v.id));
  await stars[0].click();
  await page.waitForFunction(() => window.__flyer.useProject.getState().variants.length === 28, { timeout: 60000 });
  await stars[4].click();
  // Starring makes variations by itself: 3 other treatments + logo <-> typed name (no event name here) = 4 each.
  await page.waitForFunction(() => window.__flyer.useProject.getState().variants.length === 32 && !document.querySelector('.gallery .busy'), { timeout: 60000 });
  const autoOk = await state((ids) => {
    const vs = window.__flyer.useProject.getState().variants;
    return ids.every((id) => {
      const src = vs.find((v) => v.id === id).recipe;
      const kids = vs.filter((v) => v.id !== id && v.recipe.seed === src.seed && v.recipe.photoId === src.photoId && v.recipe.templateId === src.templateId);
      return kids.length === 4 && new Set(kids.map((k) => k.recipe.style.treatment + k.recipe.style.useLogo)).size === 4;
    });
  }, starredIds);
  check('starring adds 4 variations of each starred flyer (same layout + photo)', autoOk);
  await (await page.$$('.card .reject'))[1].click();
  check('starred count = 2', (await page.$eval('.gallery-bar .primary', (b) => b.textContent)).includes('(2)'));
  check('rejected card hidden', (await cards()) === 31);

  // 5. More like this
  const firstLabel = (await page.$$eval('.card-label', (l) => l.map((x) => x.textContent)))[0].split(' · ')[0];
  await (await page.$$('.card [title="More like this"]'))[0].click();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 39, { timeout: 60000 });
  const after = await page.$$eval('.card-label', (l) => l.map((x) => x.textContent.split(' · ')[0]));
  check('more like this: 8 of the same template next to the card', after.slice(1, 9).every((x) => x === firstLabel));

  // 6. Edit → back (real mouse clicks: catches overlapping cards)
  const firstId = await state(() => window.__flyer.useProject.getState().variants[0].id);
  await page.click(`.card[data-variant="${firstId}"] .thumb-btn`);
  await page.waitForSelector('.canvas-area');
  check('opened the clicked flyer', (await state(() => window.__flyer.useProject.getState().editingId)) === firstId);
  const n = await page.$$eval('.layers li', (l) => l.length);
  await page.keyboard.press('t');
  await page.waitForFunction((k) => document.querySelectorAll('.layers li').length === k + 1, {}, n);
  await clickButton(page, '.toolbar', 'Gallery');
  await page.waitForSelector('.gallery');
  check('edited badge', (await page.$$eval('.card-label', (l) => l[0].textContent)).includes('edited'));

  // 7. Show edit keeps hand edits
  await clickButton(page, '.gallery-bar', 'Show details');
  await page.waitForSelector('input[name=headliner]');
  check('dialog prefilled (photos + logo)', (await page.$$eval('.photo-pool .thumb', (t) => t.length)) === photos.length && !!(await page.$('.band-logo img')));
  await page.click('input[name=headliner]', { clickCount: 3 });
  await page.type('input[name=headliner]', 'RENAMED');
  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('.gallery .busy'), { timeout: 120000 });
  const edited = await state((id) => window.__flyer.useProject.getState().variants.find((x) => x.id === id), firstId);
  check('edited flyer keeps its free layer', edited.doc.elements.some((e) => !e.bind));

  // 8. Export starred
  const before = await state(() => window.__downloads ?? 0);
  const blobsBefore = await state(() => window.__blobs.length);
  await page.click('.gallery-bar .primary');
  await page.waitForFunction((k) => (window.__downloads ?? 0) >= k + 2, { timeout: 60000 }, before);
  const pngs = await state(async (from) => {
    const out = [];
    for (const { b } of window.__blobs.slice(from)) if (b.type === 'image/png') { const bm = await createImageBitmap(b); out.push([bm.width, bm.height]); }
    return out;
  }, blobsBefore);
  check('exported 2 starred PNGs at 1080x1440', pngs.length === 2 && pngs.every(([w, h]) => w === 1080 && h === 1440), JSON.stringify(pngs));

  // 9. Save + reopen
  await page.keyboard.down('Control');
  await page.keyboard.press('s');
  await page.keyboard.up('Control');
  await page.waitForFunction(() => window.__blobs.some(({ b }) => b.type === 'application/json'), { timeout: 30000 });
  const json = await state(async () => window.__blobs.filter(({ b }) => b.type === 'application/json').pop().b.text());
  const saved = JSON.parse(json);
  check('saved v4 project', saved.schemaVersion === 4 && saved.variants.length === 40 && !!saved.show.bandLogoId);
  const tmp = path.join(os.tmpdir(), `flyer-e2e-${Date.now()}.flyer`);
  fs.writeFileSync(tmp, json);
  page.on('dialog', (d) => d.accept());
  const [chooser] = await Promise.all([
    page.waitForFileChooser(),
    (async () => {
      await page.keyboard.down('Control');
      await page.keyboard.press('o');
      await page.keyboard.up('Control');
    })(),
  ]);
  await chooser.accept([tmp]);
  await page.waitForFunction(() => document.querySelectorAll('.card img').length >= 30, { timeout: 120000 });
  check('reopened project', (await cards()) === 39);
  fs.rmSync(tmp);

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
