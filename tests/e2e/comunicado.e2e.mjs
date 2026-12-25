/**
 * Comunicado images in the app (docs/plans/flyers/comunicado-plan.md), on the fixture photos: the text box in
 * Show details and its preview, 📣 Comunicado in the gallery, ◐ → "Comunicado in this look", a long text as
 * carousel slides, and a text edit in Show details reaching the images. The band's words must come out word for
 * word. The BRAILLE review samples are comunicado-samples.e2e.mjs.
 */
import path from 'node:path';
import { check, clickButton, failed, fillShow, FIXTURES, openBrowser } from './lib.mjs';

/** Made up for the test, in a band's voice. */
const SHORT = [
  '# Comunicado',
  '',
  'Queremos contarles que el 16 de enero será nuestro último show del año. Gracias por acompañarnos en cada fecha.',
  '',
  'Nos vemos en Nodriza. Traigan a sus amigos.',
  '',
  '— TEST BAND',
].join('\n');

const LONG_PARAS = Array.from(
  { length: 7 },
  (_, i) =>
    `Párrafo ${i + 1}: este año tocamos en muchas ciudades, conocimos bandas increíbles y aprendimos a parar cuando hace falta. Gracias a cada persona que compró un disco, una playera o un boleto, y a quien compartió una canción.`,
);

const setArea = (page, sel, v) =>
  page.$eval(
    sel,
    (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    v,
  );

const idle = (page, n, timeout = 120000) =>
  page.waitForFunction((n) => window.__flyer.useProject.getState().variants.length > n && !document.querySelector('.gallery .busy'), { timeout }, n);

/** Every comunicado image: its words (title, paragraphs, sign-off) and the layout checks. */
const comunicados = (page) =>
  page.evaluate(() =>
    window.__flyer.useProject.getState().variants.filter((v) => v.recipe?.templateId === 'comunicado').map((v) => {
      const els = v.doc.elements;
      const paras = els.filter((e) => /^comPara:/.test(e.bind ?? '')).map((e) => e.text.replace(/\s+/g, ' ').trim());
      return {
        id: v.id,
        backdrop: v.recipe.style.backdrop,
        slide: v.recipe.style.slide ?? 0,
        photo: v.recipe.photoId,
        font: v.recipe.style.fontPairId,
        look: [v.recipe.style.bg, v.recipe.style.fg, v.recipe.style.accent, v.recipe.style.treatment, v.recipe.style.finish, v.recipe.format].join(','),
        title: els.find((e) => e.bind === 'comTitle')?.text,
        sign: els.find((e) => e.bind === 'comSign')?.text,
        mark: els.find((e) => e.bind === 'comSlide')?.text,
        paras,
        unbound: els.filter((e) => !e.bind).length,
        overlaps: window.__flyer.blockOverlaps(v.doc).length,
        face: window.__flyer.coversFace(v.doc),
      };
    }),
  );

export default async function () {
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  await page.evaluate(() => (window.__flyerSeed = 20261224));
  await fillShow(page, {
    photos: ['band1.jpg', 'band2.jpg', 'band3.jpg'].map((f) => path.join(FIXTURES, f)),
    headliner: 'TEST BAND',
    date: '2027-01-16',
    venue: 'Nodriza Estudio',
    city: 'Monterrey',
  });

  // --- Show details: the text box and what the parser found ---------------------------------------
  await setArea(page, '[data-testid=comunicado-text]', SHORT);
  const note = await page.$eval('[data-testid=comunicado-preview]', (e) => e.textContent);
  check('Show details preview: title, 2 paragraphs, sign-off', /Title: Comunicado/.test(note) && /2 paragraphs/.test(note) && /signed TEST BAND/.test(note), note);
  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('.gallery .busy') && document.querySelectorAll('.card').length > 0, { timeout: 600000 });
  const flyers = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  check('no comunicado in the flyer batch', (await comunicados(page)).length === 0, `${flyers} flyers`);

  // --- 📣 Comunicado from the gallery -----------------------------------------------------------
  await page.click('[data-testid=comunicado]');
  await idle(page, flyers);
  const made = await comunicados(page);
  const want = ['Queremos contarles que el 16 de enero será nuestro último show del año. Gracias por acompañarnos en cada fecha.', 'Nos vemos en Nodriza. Traigan a sus amigos.'];
  check(
    'gallery: plain/photo/split images, COMUNICADO title, words unchanged, signed, one slide each',
    made.length >= 3 &&
      new Set(made.map((m) => m.backdrop)).size >= 2 &&
      made.every((m) => m.title === 'COMUNICADO' && m.paras.join('|') === want.join('|') && m.sign?.includes('TEST BAND') && !m.mark && m.slide === 0),
    JSON.stringify(made.map((m) => ({ b: m.backdrop, t: m.title, p: m.paras.length, s: m.sign }))),
  );
  check('every layer bound, no overlap, no face covered', made.every((m) => m.unbound === 0 && m.overlaps === 0 && !m.face), JSON.stringify(made.filter((m) => m.unbound || m.overlaps || m.face)));
  const n1 = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  await page.click('[data-testid=comunicado]');
  await page.waitForFunction(() => !document.querySelector('.gallery .busy'), { timeout: 60000 });
  check('a second click adds no duplicates', (await page.evaluate(() => window.__flyer.useProject.getState().variants.length)) === n1);

  // --- ◐ → Comunicado in this look ----------------------------------------------------------------
  const target = await page.evaluate(() => window.__flyer.useProject.getState().variants.find((v) => v.recipe && !['comunicado', 'settimes', 'runsheet'].includes(v.recipe.templateId))?.id);
  await page.evaluate((id) => document.querySelector(`.card[data-variant="${id}"]`)?.scrollIntoView(), target);
  await page.click(`.card[data-variant="${target}"] button[title^="Variations"]`);
  await page.click('[data-testid=comunicado-from]');
  await page.waitForFunction((n) => window.__flyer.useProject.getState().variants.length > n && !document.querySelector('.gallery .busy'), { timeout: 120000 }, n1);
  const look = await page.evaluate((id) => {
    const vs = window.__flyer.useProject.getState().variants;
    const i = vs.findIndex((v) => v.id === id);
    const src = vs[i].recipe;
    const next = vs.slice(i + 1).filter((v) => v.recipe?.templateId === 'comunicado' && v.recipe.photoId === src.photoId && v.recipe.style.fontPairId === src.style.fontPairId);
    return { n: next.length, nextTo: vs[i + 1]?.recipe?.templateId };
  }, target);
  check('◐ Comunicado in this look: next to the flyer, its photo and fonts', look.n >= 2 && look.nextTo === 'comunicado', JSON.stringify(look));
  const menuOnCom = await page.evaluate(() => {
    const v = window.__flyer.useProject.getState().variants.find((x) => x.recipe?.templateId === 'comunicado');
    const card = document.querySelector(`.card[data-variant="${v.id}"]`);
    return !card.querySelector('button[title="More like this"]');
  });
  check('no "More like this" on a comunicado', menuOnCom);

  // --- A long text: carousel slides; then edited in Show details -----------------------------------
  const long = ['# Comunicado', ...LONG_PARAS, '— TEST BAND'].join('\n\n');
  await clickButton(page, '.gallery', 'Show details / photos');
  await page.waitForSelector('[data-testid=comunicado-text]');
  await setArea(page, '[data-testid=comunicado-text]', long);
  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('.gallery .busy') && !document.querySelector('.show-dialog'), { timeout: 120000 });
  const n2 = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  // The edit itself completed the earlier sets, so 📣 now has nothing new to add (same photos and looks).
  check('the Show details edit added the missing slides', n2 > n1 + 2, `${n1} → ${n2}`);
  await page.click('[data-testid=comunicado]');
  await page.waitForFunction(() => !document.querySelector('.gallery .busy'), { timeout: 60000 });
  check('📣 again adds nothing', (await page.evaluate(() => window.__flyer.useProject.getState().variants.length)) === n2);
  const all = await comunicados(page);
  const slides = all.filter((m) => m.mark);
  const sets = {};
  for (const m of slides) (sets[`${m.photo}|${m.backdrop}|${m.font}|${m.look}|${m.mark.split('/')[1]}`] ??= []).push(m);
  const complete = Object.values(sets).filter((s) => s.length === Number(s[0].mark.split('/')[1]) && new Set(s.map((m) => m.slide)).size === s.length);
  const words = (s) => s.sort((a, b) => a.slide - b.slide).flatMap((m) => m.paras).join('|');
  check(
    'long text: every set (old ones completed, new ones) has all its 2–3 slides, numbered k/n, all 7 paragraphs word for word, sign-off on the last',
    complete.length >= 1 &&
      complete.length === Object.keys(sets).length &&
      all.every((m) => m.mark) &&
      complete.every((s) => s.length >= 2 && s.length <= 3 && words(s) === LONG_PARAS.join('|') && s.find((m) => m.slide === s.length - 1).sign?.includes('TEST BAND') && s.filter((m) => m.sign).length === 1),
    JSON.stringify(Object.entries(sets).map(([k, s]) => [k.split('|')[1], s.map((m) => `${m.mark}:${m.paras.length}`)])),
  );
  // The earlier one-slide images were rebuilt with the new text (show edits refresh bound layers).
  const old = all.filter((m) => made.some((o) => o.id === m.id));
  check('earlier comunicados follow the Show details edit', old.length === made.length && old.every((m) => m.paras[0] === LONG_PARAS[0]), JSON.stringify(old.map((m) => m.paras[0]?.slice(0, 30))));
  check('long text: no overlap, no face covered', all.every((m) => m.overlaps === 0 && !m.face), JSON.stringify(all.filter((m) => m.overlaps || m.face).map((m) => m.backdrop)));

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
