/**
 * Set times for fans (docs/plans/flyers/set-times-plan.md), on the real BRAILLE show (skipped if absent):
 * paste the user's running order in Show details, check what was kept and left out, make the
 * set-times images from the gallery and from a flyer (◐ → "Set times in this look"), and write
 * them to reference/test-shows/braille/output/schedules-2026-12-18/ for review.
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, fillShow, openBrowser, ROOT } from './lib.mjs';

const SHOW = path.join(ROOT, 'reference/test-shows/braille');

/**
 * The user's running order, as pasted: table cells glued together. Order changed 2026-12-18 (Punkis 8:00 PM,
 * Funeral Hymn, Dependientes, BRAILLE, 213 Quintas, Imperio); set lengths and changeovers from 2026-12-12.
 */
const ORDER =
  'tinerario Oficial (8:00 PM – 1:00 AM)HorarioBanda / BloqueDuración8:00 – 8:35 PMPunkis35 min8:35 – 8:50 PMCambio de escenario 115 min8:50 – 9:25 PMFuneral Hymn35 min9:25 – 9:40 PMCambio de escenario 215 min9:40 – 10:15 PMDependientes35 min10:15 – 10:30 PMCambio de escenario 315 min10:30 – 11:00 PMBRAILLE30 min11:00 – 11:15 PMCambio de escenario 415 min11:15 – 11:50 PM213 Quintas35 min11:50 PM – 12:05 AMCambio de escenario 515 min12:05 – 12:40 AMImperio35 min12:40 – 1:00 AMMargen de seguridad / cierre20 min';

export default async function () {
  if (!fs.existsSync(SHOW)) {
    console.log(`SKIP ${SHOW} not found`);
    return 0;
  }
  const src = path.join(SHOW, 'source');
  const files = fs.readdirSync(src);
  const logo = files.find((f) => /logo/i.test(f));
  // Four group photos + the 3 requested review photos for 09-split. A renamed photo fails here instead of being left out.
  const PHOTOS = [
    'funeral-hymn-garage-close.jpeg',
    'funeral-hymn-rooftop.jpeg',
    'funeral-hymn-garage-full.jpeg',
    'imperio-wooden-gate.jpeg',
    'braille-band-wall-sunset.jpg',
    'braille-band-wall-one-crouching.jpg',
    'braille-band-wall-sepia.jpg',
  ];
  const missing = PHOTOS.filter((f) => !files.includes(f));
  if (missing.length) throw new Error(`photos not found: ${missing.join(', ')}`);
  const photos = PHOTOS.map((f) => path.join(src, f));

  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  await page.evaluate(() => (window.__flyerSeed = 20261212));
  await fillShow(page, {
    photos,
    bandLogo: logo && path.join(src, logo),
    headliner: 'BRAILLE',
    eventName: 'Braille y amigos',
    date: '2027-01-16',
    doorsTime: '20:00',
    venue: 'Nodriza Estudio',
    address: 'C. Mariano Matamoros 534, Centro',
    city: 'Monterrey',
    state: 'N.L.',
    acts: [['Punkis'], ['Dependientes'], ['213 Quintas'], ['Imperio', 'Monclova'], ['Funeral Hymn', 'Altamira']],
  });
  await page.$eval('input[name=bandNotes]', (el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, 'Load-in 7:00 PM · Backline compartido');

  // --- Paste the running order ---------------------------------------------------------------
  await page.click('[data-testid=running-order] summary');
  await page.$eval('[data-testid=running-order-text]', (el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, ORDER);
  await page.click('[data-testid=running-order-read]');
  const note = await page.$eval('[data-testid=running-order-note]', (e) => e.textContent);
  check(
    'running order read: six acts for fans, stage changes and closing left out',
    /8:00 PM Punkis · 8:50 PM Funeral Hymn · 9:40 PM Dependientes · 10:30 PM BRAILLE · 11:15 PM 213 Quintas · 12:05 AM Imperio/.test(note) && (note.match(/Cambio de escenario/g) ?? []).length === 5 && /cierre/.test(note) && !/added/.test(note),
    note,
  );
  const starts = await page.$$eval('.support-row input.start', (els) => els.map((e) => e.value));
  const mainStart = await page.$eval('input[name=headlinerStart]', (e) => e.value);
  check('start times filled in on the lineup', mainStart === '22:30' && starts.join(',') === '20:00,21:40,23:15,00:05,20:50', `${mainStart} | ${starts.join(',')}`);

  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('.gallery .busy') && document.querySelectorAll('.card').length > 0 && document.querySelectorAll('.card img').length === document.querySelectorAll('.card').length, { timeout: 600000 });
  const flyers = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  check('no set-times image in the flyer batch', await page.evaluate(() => !window.__flyer.useProject.getState().variants.some((v) => v.recipe?.templateId === 'settimes')), `${flyers} flyers`);

  // --- From the gallery (fans) -----------------------------------------------------------------
  await page.click('[data-testid=set-times]');
  await page.waitForSelector('[data-testid=set-times-fans]');
  await page.click('[data-testid=set-times-fans]');
  await page.waitForFunction((n) => window.__flyer.useProject.getState().variants.length > n && !document.querySelector('.gallery .busy'), { timeout: 120000 }, flyers);
  const made = await page.evaluate(() =>
    window.__flyer.useProject.getState().variants.filter((v) => v.recipe?.templateId === 'settimes').map((v) => ({
      backdrop: v.recipe.style.backdrop,
      photo: v.recipe.photoId,
      rows: [0, 1, 2, 3, 4, 5].map((k) => v.doc.elements.find((e) => e.bind === `setTime:${k}`)?.text),
      logo: v.doc.elements.find((e) => e.bind === 'setAct:3')?.type,
      title: v.doc.elements.find((e) => e.bind === 'setTitle')?.text,
      date: v.doc.elements.some((e) => e.bind === 'date' || e.bind === 'venue'),
    })),
  );
  check(
    'Set times: plain and split backdrops per photo, HORARIOS, times in playing order, BRAILLE as its logo, no date/venue',
    made.length === 6 &&
      new Set(made.map((m) => m.backdrop)).size === 2 &&
      made.every((m) => m.title === 'HORARIOS' && m.rows.join('|') === '8:00 PM|8:50 PM|9:40 PM|10:30 PM|11:15 PM|12:05 AM' && m.logo === 'image' && !m.date),
    JSON.stringify(made.slice(0, 2)),
  );
  const bad = await page.evaluate(() =>
    window.__flyer.useProject.getState().variants.filter((v) => v.recipe?.templateId === 'settimes').flatMap((v) => {
      const o = window.__flyer.blockOverlaps(v.doc);
      return [...(o.length ? [`${v.recipe.style.backdrop}: overlap ${JSON.stringify(o)}`] : []), ...(window.__flyer.coversFace(v.doc) ? [`${v.recipe.style.backdrop}: covers a face`] : [])];
    }),
  );
  check('set-times images: no overlapping blocks, no face covered', bad.length === 0, bad.join(' | '));

  // --- From a flyer: ◐ → Set times in this look ----------------------------------------------
  const before = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  const target = await page.evaluate(() => window.__flyer.useProject.getState().variants.find((v) => v.recipe?.templateId === 'poster')?.id);
  await page.evaluate((id) => document.querySelector(`.card[data-variant="${id}"]`)?.scrollIntoView(), target);
  await page.click(`.card[data-variant="${target}"] button[title^="Variations"]`);
  await page.click('[data-testid=set-times-from]');
  await page.waitForFunction((n) => window.__flyer.useProject.getState().variants.length >= n + 2 && !document.querySelector('.gallery .busy'), { timeout: 120000 }, before);
  const fromFlyer = await page.evaluate((id) => {
    const vs = window.__flyer.useProject.getState().variants;
    const i = vs.findIndex((v) => v.id === id);
    const src = vs[i].recipe;
    const next = vs.slice(i + 1, i + 3).map((v) => v.recipe);
    return { ok: next.every((r) => r.templateId === 'settimes' && r.photoId === src.photoId && r.style.fontPairId === src.style.fontPairId), n: next.length };
  }, target);
  check('◐ Set times in this look: plain + split next to the flyer, its photo and fonts', fromFlyer.ok && fromFlyer.n === 2, JSON.stringify(fromFlyer));

  // --- Running order for the bands ("ITINERARIO": Dark Stage + Backstage Paper) ----------------
  const beforeRun = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  await page.click('[data-testid=set-times]');
  await page.waitForSelector('[data-testid=set-times-bands]');
  await page.click('[data-testid=set-times-bands]');
  await page.waitForFunction((n) => window.__flyer.useProject.getState().variants.length === n + 2 && !document.querySelector('.gallery .busy'), { timeout: 120000 }, beforeRun);
  // Clicking again replaces the untouched runsheets rather than duplicating them.
  await page.click('[data-testid=set-times]');
  await page.waitForSelector('[data-testid=set-times-bands]');
  await page.click('[data-testid=set-times-bands]');
  await page.waitForFunction(() => !document.querySelector('.gallery .busy'), { timeout: 30000 });

  // --- Review set in a NEW folder (never overwrites earlier review folders/files) ---
  const reviewDir = path.join(SHOW, 'output', 'schedules-2026-12-18');
  fs.mkdirSync(reviewDir, { recursive: true });
  const review = await page.evaluate(async () => {
    const { useProject, blockOverlaps, pngOf: renderPng, actions } = window.__flyer;
    const st = useProject.getState();
    const enc = async (doc) => {
      const buf = new Uint8Array(await (await renderPng(doc)).arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    };
    const runs = st.variants.filter((v) => v.recipe?.templateId === 'runsheet');
    const runFiles = [];
    for (const v of runs) {
      runFiles.push({
        name: `itinerario-${v.recipe.style.backdrop === 'black' ? '02-black' : '08-color'}.png`,
        backdrop: v.recipe.style.backdrop,
        preset: v.doc.artboard.presetId,
        title: v.doc.elements.find((e) => e.bind === 'runTitle')?.text,
        sub: v.doc.elements.find((e) => e.bind === 'runSub')?.text,
        footer: v.doc.elements.find((e) => e.bind === 'runFooter')?.text,
        notes: v.doc.elements.find((e) => e.bind === 'runNotes')?.text,
        overlaps: blockOverlaps(v.doc).length,
        rows: Array.from({ length: 12 }, (_, k) => v.doc.elements.find((e) => e.bind === `runAct:${k}`)?.text),
        png: await enc(v.doc),
      });
    }
    const text = await actions.copyRunsheetText();
    const fans = [];
    for (const [i, v] of st.variants.filter((x) => x.recipe?.templateId === 'settimes').entries())
      fans.push({ name: `horarios-${String(i + 1).padStart(2, '0')}-${v.recipe.style.backdrop}.png`, acts: [0, 1, 2, 3, 4, 5].map((k) => { const e = v.doc.elements.find((x) => x.bind === `setAct:${k}`); return e?.type === 'image' ? 'BRAILLE' : e?.text; }), png: await enc(v.doc) });
    return { runCount: runs.length, runFiles, fans, text };
  });

  check(
    'Itinerario for bands: 02-black + 08-color (replaces untouched), 3:4, 12 rows incl. 5 stage changes + closing, footer + band notes, 0 overlaps',
    review.runCount === 2 &&
      review.runFiles.every(
        (r) =>
          r.preset === 'ig-3x4' &&
          r.title === 'ITINERARIO' &&
          r.sub === 'BRAILLE Y AMIGOS' &&
          r.footer?.includes('PUERTAS 8:00 PM') &&
          r.notes === 'Load-in 7:00 PM · Backline compartido' &&
          r.rows.filter((x) => x?.startsWith('Cambio de escenario')).length === 5 &&
          r.rows[11]?.startsWith('Margen de seguridad / cierre') &&
          r.overlaps === 0,
      ) &&
      review.text.includes('PUERTAS 8:00 PM') &&
      review.text.includes('Load-in 7:00 PM · Backline compartido'),
    JSON.stringify(review.runFiles.map((r) => ({ backdrop: r.backdrop, overlaps: r.overlaps, footer: r.footer }))),
  );
  const playing = 'punkis|funeral hymn|dependientes|braille|213 quintas|imperio';
  check('set-times images for fans: the bands in playing order', review.fans.length > 0 && review.fans.every((f) => f.acts.map((a) => a?.toLowerCase().split('\n')[0].replace(/ \(.*/, '')).join('|') === playing), JSON.stringify(review.fans[0]?.acts));
  fs.writeFileSync(path.join(reviewDir, 'itinerario.txt'), review.text);
  for (const f of [...review.fans, ...review.runFiles]) {
    fs.writeFileSync(path.join(reviewDir, f.name), Buffer.from(f.png, 'base64'));
  }
  check('wrote 2 new itinerario review images without touching earlier samples', review.runFiles.length === 2, reviewDir);

  // --- ◐ → Photo sides: Blurred (last, so the review files above keep their numbers) ------------
  const narrow = await page.evaluate(() => window.__flyer.useProject.getState().variants.find((v) => v.recipe?.templateId === 'settimes' && v.doc.elements.some((e) => e.bind === 'mainPhoto' && e.w < 0.999))?.id);
  check('a photo whose band does not fit the strip is shown once, narrower', !!narrow);
  if (narrow) {
    const n0 = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
    // The "copied" message (2.5 s) lies over the last row and would take the click.
    await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 10000 });
    await page.evaluate((id) => document.querySelector(`.card[data-variant="${id}"]`)?.scrollIntoView(), narrow);
    await page.click(`.card[data-variant="${narrow}"] button[title^="Variations"]`);
    await page.waitForSelector('[data-testid=variations-menu] [data-photo-sides="blur"]', { timeout: 10000 });
    await page.click('[data-testid=variations-menu] [data-photo-sides="blur"]');
    await page.click('[data-testid=variations-menu] .var-create');
    await page.waitForFunction((n) => window.__flyer.useProject.getState().variants.length === n + 1 && !document.querySelector('.gallery .busy'), { timeout: 60000 }, n0);
    const blurred = await page.evaluate(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe?.style.photoSides === 'blur').map((v) => v.doc.elements.slice(0, 2).map((e) => e.bind).join()));
    check('◐ Photo sides: Blurred makes a copy with the photo blurred behind', blurred.length === 1 && blurred[0] === 'photoSides,mainPhoto', JSON.stringify(blurred));
  }

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
