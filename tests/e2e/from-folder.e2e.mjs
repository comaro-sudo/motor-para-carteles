/** New project from one folder (plan P3): photos + logo.png + event info.txt → pre-filled dialog → generate. */
import path from 'node:path';
import { check, failed, FIXTURES, openBrowser } from './lib.mjs';

const FOLDER = path.join(FIXTURES, 'show-folder');

export default async function () {
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  await page.waitForSelector('[data-testid=from-folder]');
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('[data-testid=from-folder]')]);
  await chooser.accept([FOLDER]);
  await page.waitForSelector('[data-testid=folder-note]', { timeout: 60000 });
  const note = await page.$eval('[data-testid=folder-note]', (e) => e.textContent);
  check('folder read: 4 photos, logo, event info, screenshot skipped', /4 photos/.test(note) && /logo\.png/.test(note) && /event info\.txt/.test(note) && /skipped 1 screenshot/.test(note), note);
  const val = (n) => page.$eval(`input[name=${n}]`, (e) => e.value);
  const fields = { headliner: await val('headliner'), eventName: await val('eventName'), venue: await val('venue'), city: await val('city'), date: await val('date'), priceDoor: await val('priceDoor'), s0: await val('support-0'), o0: await val('support-origin-0') };
  check('fields pre-filled from event info.txt', fields.headliner === 'NOCTURNA' && fields.eventName === 'NOCTURNA y amigos' && fields.venue === 'Nodriza Estudio' && fields.city === 'Monterrey' && /-01-16$/.test(fields.date) && fields.priceDoor === '$100 MXN' && fields.s0 === 'Imperio' && fields.o0 === 'monclova', JSON.stringify(fields));
  check('band logo set from logo.png', !!(await page.$('.band-logo img')));
  check('logo.png found → no "looks like a logo" question', !(await page.$('[data-testid=logo-guess]')));

  // Versions switches (batch-plan.md part A): live count; all on by default.
  const count = () => page.$eval('[data-testid=batch-count]', (e) => Number(e.textContent.replace(/[^0-9]/g, '')));
  const all = await count();
  const boxes = await page.$$eval('[data-version]', (b) => b.map((x) => [x.dataset.version, x.checked]));
  await page.click('[data-version=noBand]');
  const noBandOff = await count();
  await page.click('[data-version=twins]');
  const twinsOff = await count();
  await page.click('[data-version=noBand]');
  await page.click('[data-version=twins]');
  check('versions: all on by default; live count; without-band-name halves it', boxes.length === 3 && boxes.every(([, c]) => c) && noBandOff * 2 === all && twinsOff < noBandOff && (await count()) === all, JSON.stringify({ all, noBandOff, twinsOff, boxes }));

  // "Find the band's shape" (subject-detection-plan.md): off by default; on → every photo gets a mask while generating.
  check("find the band's shape: off by default", !(await page.$eval('[data-testid=find-subject]', (e) => e.checked)));
  await page.click('[data-testid=find-subject]');
  const tSub = Date.now();
  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => { const n = document.querySelectorAll('.card').length; return n > 0 && document.querySelectorAll('.card img').length === n && !document.querySelector('.gallery .busy'); }, { timeout: 180000 });
  const r = await ev(() => {
    const vs = window.__flyer.useProject.getState().variants;
    return { n: vs.length, dark: vs.filter((v) => v.recipe.style.darkTwin).length, without: vs.filter((v) => v.recipe.style.hideBandName).length, bw: vs.filter((v) => v.recipe.style.treatment === 'bw').length, layouts: new Set(vs.map((v) => v.recipe.templateId)).size };
  });
  // 4 photos × layouts × {with, without band name}, plus a B&W twin of each one that isn't B&W.
  check('band in event name → every flyer also without the band name (× colour/B&W)', r.n - r.dark === 4 * r.layouts * 2 * 2 && r.without === r.n / 2, JSON.stringify(r));
  const masks = await ev(() => {
    const { show, assets } = window.__flyer.useProject.getState();
    return { saved: !!show.findSubject, withMask: show.photoIds.filter((id) => assets[id].analysis?.subject?.length === 768).length, n: show.photoIds.length };
  });
  check('subject masks for every photo when asked', masks.saved && masks.withMask === masks.n, `${JSON.stringify(masks)} in ${((Date.now() - tSub) / 1000).toFixed(1)}s incl. generating`);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  return failed();
}
