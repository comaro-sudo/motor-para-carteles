/** Main workflow in the web build: show details → every photo × layout (+ B&W twins) → gallery actions → edit → export → save → reopen. */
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
    actLogos: [
      [0, path.join(FIXTURES, 'band-logo.png')],
      [1, path.join(FIXTURES, 'band-logo.png')],
    ],
  });
  await page.select('[data-testid=venue-preset]', 'Nodriza Estudio');
  const nodriza = await state(() => ['venue', 'address', 'city', 'state'].map((name) => document.querySelector(`input[name=${name}]`).value));
  await page.select('[data-testid=venue-preset]', 'Paper Tiger');
  const paperTiger = await state(() => ['venue', 'address', 'city', 'state'].map((name) => document.querySelector(`input[name=${name}]`).value));
  await page.select('[data-testid=show-language]', 'es-MX');
  check(
    'venue presets fill the venue, address, city and state',
    JSON.stringify(nodriza) === JSON.stringify(['Nodriza Estudio', 'C. Mariano Matamoros 534, Centro', 'Monterrey', 'N.L.']) &&
      JSON.stringify(paperTiger) === JSON.stringify(['Paper Tiger', "2410 N St Mary's St", 'San Antonio', 'TX']),
    JSON.stringify({ nodriza, paperTiger }),
  );
  await page.click('.show-dialog button[type=submit]');

  // 3. Gallery
  await page.waitForFunction(() => { const n = document.querySelectorAll('.card').length; return n > 0 && document.querySelectorAll('.card img').length === n && !document.querySelector('.gallery .busy'); }, { timeout: 180000 });
  const N0 = await cards();
  const dark0 = await state(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.darkTwin).length);
  const grain0 = await state(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.finish === 'grain').length);
  // Every photo in the 4 layouts, each in colour and B&W (twins), plus dark twins of light house/editorial flyers; posters default to grain.
  check('every photo × layout × colour/B&W (+ dark twins), with thumbnails', N0 - dark0 === photos.length * 4 * 2 && dark0 > 0 && grain0 === photos.length * 2, `${N0} flyers in ${((Date.now() - t0) / 1000).toFixed(1)}s incl. import`);
  const labels = await page.$$eval('.card-label', (l) => l.map((x) => x.textContent.split(' · ')[0]));
  check('every applicable template in the batch (4: no event name → no themed night)', new Set(labels).size === 4, JSON.stringify([...new Set(labels)]));
  const v = await state(() => window.__flyer.useProject.getState().variants);
  const languageOverride = await state(() => {
    const p = window.__flyer.useProject.getState();
    const presenterText = p.variants.map((variant) => variant.doc.elements.find((element) => element.bind === 'presenter' && element.type === 'text')?.text).filter(Boolean);
    return { language: p.show.language, presenters: [...new Set(presenterText)], presenterCount: presenterText.length, variants: p.variants.length };
  });
  check(
    'language override: Spanish copy is used even with an English system locale',
    languageOverride.language === 'es-MX' && languageOverride.presenterCount > 0 && languageOverride.presenters.length === 1 && languageOverride.presenters[0] === 'RESOUND PRESENTA',
    JSON.stringify(languageOverride),
  );
  check('band logo used on every flyer (typed name = a variation)', v.every((x) => x.recipe.style.useLogo));
  check('dark twins only for house/editorial colour flyers', v.filter((x) => x.recipe.style.darkTwin).every((x) => ['house', 'editorial'].includes(x.recipe.templateId) && x.recipe.style.treatment === 'color'));
  check('every flyer has its twin (B&W ↔ colour)', v.filter((x) => !x.recipe.style.darkTwin).every((x) => v.some((o) => o !== x && o.recipe.seed === x.recipe.seed && (o.recipe.style.treatment === 'bw') !== (x.recipe.style.treatment === 'bw'))));

  // Gallery for big batches: twins collapsed, filters, grouping, best first.
  const groups = new Set(v.map((x) => `${x.recipe.templateId}|${x.recipe.photoId}|${x.recipe.seed}|${!!x.recipe.style.hideBandName}|${!!x.recipe.style.useLogo}`)).size;
  await page.click('[data-facet=twins]');
  await page.waitForFunction((g) => document.querySelectorAll('.card').length === g, { timeout: 10000 }, groups).catch(() => {});
  const collapsed = await cards();
  const firstTwins = await page.$$eval('.card:first-child [data-twin]', (b) => b.length);
  const twinBefore = await page.$eval('.card:first-child', (c) => c.dataset.variant);
  await page.click('.card:first-child [data-twin]:nth-child(2)');
  const twinAfter = await page.$eval('.card:first-child', (c) => c.dataset.variant);
  check('one card per flyer, its looks switchable on the card', collapsed === groups && firstTwins >= 2 && twinBefore !== twinAfter, `${collapsed} cards for ${N0} flyers; first card ${firstTwins} looks`);
  await page.click('[data-facet=twins]');
  await page.select('[data-facet=look]', 'bw');
  const bwCards = await cards();
  check('look filter: B&W only', bwCards === v.filter((x) => x.recipe.style.treatment === 'bw').length && bwCards < N0, `${bwCards}`);
  await page.select('[data-facet=look]', 'all');
  await page.select('[data-facet=group]', 'photo');
  const sections = await page.$$eval('.section-title', (s) => s.length);
  check('group by photo: one section per photo', sections === photos.length, `${sections}`);
  await page.select('[data-facet=group]', 'none');
  await page.select('[data-facet=sort]', 'best');
  await page.waitForFunction((n) => document.querySelectorAll('.card').length === n, { timeout: 10000 }, N0);
  const bestOrder = await page.$$eval('.card', (c) => c.map((x) => x.dataset.variant));
  check('best first: every flyer still shown, order changed', bestOrder.length === N0 && bestOrder.some((id, i) => id !== v[i].id), bestOrder.slice(0, 3).join(','));
  await page.click('[data-facet=reset]');
  check('reset shows the whole batch again', (await cards()) === N0);

  // The band logo (white on a black square) is made transparent on import (image-cleanup-plan.md M1); the original is kept.
  const logoPair = await state(() => {
    const p = window.__flyer.useProject.getState();
    const a = p.assets[p.show.bandLogoId];
    const o = a?.derivedFrom ? p.assets[a.derivedFrom] : undefined;
    return { cleaned: a?.analysis?.background, key: a?.edits?.key, mime: a?.mime, original: o?.analysis?.background, originalContentH: o?.analysis?.content?.h, aspect: a?.aspect, originalAspect: o?.aspect };
  });
  check('logo: black square keyed out to a transparent, trimmed PNG; original kept', logoPair.cleaned === 'transparent' && logoPair.mime === 'image/png' && logoPair.original === 'dark' && logoPair.originalContentH < 0.5 && logoPair.aspect < logoPair.originalAspect, JSON.stringify(logoPair));

  // White logo on white: invisible without the outline; the subtle outline draws grey edges, also just outside the box (padding).
  const outlined = await state(async () => {
    const { useProject, pngOf: renderPng } = window.__flyer;
    const p = useProject.getState();
    const logo = p.assets[p.show.bandLogoId];
    const crop = logo.analysis.content;
    const aspect = (crop.h * logo.height) / (crop.w * logo.width);
    const el = (outline) => ({ id: 'L', type: 'image', name: 'Band logo', bind: 'headliner', x: 0.1, y: 0.1, w: 0.8, aspect, crop, rotation: 0, opacity: 1, visible: true, locked: false, assetId: logo.id, tint: { color: '#ffffff', key: logo.analysis.background === 'transparent' ? 'alpha' : logo.analysis.background === 'dark' ? 'light' : 'dark' }, ...(outline ? { outline: { color: '#000000', width: outline / 864, opacity: 0.4 } } : {}) });
    const stats = async (outline) => {
      const doc = { artboard: { width: 1080, height: 1440, background: '#ffffff' }, show: p.show, assets: p.assets, elements: [el(outline)] };
      const bmp = await createImageBitmap(await renderPng(doc));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0);
      const box = { x: 108, y: 144, w: 864, h: Math.round(864 * aspect) };
      const d = g.getImageData(box.x - 4, box.y - 4, box.w + 8, box.h + 8).data;
      let grey = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 235) grey++;
      // Just outside the left edge of the box: only the outline can reach there.
      const edge = g.getImageData(box.x - 3, box.y, 3, box.h).data;
      let outside = 0;
      for (let i = 0; i < edge.length; i += 4) if (edge[i] < 235) outside++;
      return { grey, outside };
    };
    return { off: await stats(0), on: await stats(2), thick: await stats(10) };
  });
  check('white logo on white: outline draws grey edges (none without it); a thick one is not cut off at the box edge', outlined.off.grey === 0 && outlined.on.grey > 200 && outlined.thick.outside > 0, JSON.stringify(outlined));
  // `_mirrors` companions are 3× as tall as their photo by design; the photos themselves are downscaled.
  check('big photo downscaled to ≤2560', (await state(() => Object.values(window.__flyer.useProject.getState().assets).every((a) => a.mirrorOf || Math.max(a.width, a.height) <= 2560))));
  check('square/landscape photos get a _mirrors companion', (await state(() => { const as = Object.values(window.__flyer.useProject.getState().assets); return as.filter((a) => a.mirrorOf).every((m) => as.some((p) => p.mirrorId === m.id && m.name === p.name + '_mirrors' && m.height === p.height * 3)); })));

  // 4. Star / reject
  const count = () => state(() => window.__flyer.useProject.getState().variants.length);
  const settle = async () => {
    // Wait until the gallery is idle and the count stops changing.
    let last = -1;
    for (;;) {
      await page.waitForFunction(() => !document.querySelector('.gallery .busy'), { timeout: 60000 });
      await new Promise((r) => setTimeout(r, 400));
      const n = await count();
      if (n === last) return n;
      last = n;
    }
  };
  // Star two flyers of different seeds (cards 0 and 1 are a flyer and its B&W twin).
  const starredIds = await state(() => {
    const vs = window.__flyer.useProject.getState().variants;
    const a = vs[0];
    const b = vs.find((x) => x.recipe.seed !== a.recipe.seed);
    return [a.id, b.id];
  });
  for (const id of starredIds) {
    await page.click(`.card[data-variant="${id}"] .star`);
    await settle();
  }
  // Starring makes variations by itself: the other treatments + logo <-> typed name (no event name here),
  // skipping ones that already exist (the B&W twin).
  const autoOk = await state((ids) => {
    const vs = window.__flyer.useProject.getState().variants;
    return ids.every((id) => {
      const src = vs.find((x) => x.id === id).recipe;
      const same = vs.filter((x) => x.recipe.seed === src.seed && x.recipe.photoId === src.photoId && x.recipe.templateId === src.templateId);
      const looks = new Set(same.map((k) => k.recipe.style.treatment + k.recipe.style.useLogo));
      return ['color', 'bw', 'duotone', 'neon'].every((t) => looks.has(t + src.style.useLogo)) && looks.has(src.style.treatment + !src.style.useLogo);
    });
  }, starredIds);
  check('starring adds the variations of each starred flyer (same layout + photo)', autoOk);
  const N1 = await count();
  const rejectId = await state((ids) => window.__flyer.useProject.getState().variants.find((x) => !ids.includes(x.id)).id, starredIds);
  await page.click(`.card[data-variant="${rejectId}"] .reject`);
  check('starred count = 2', (await page.$eval('.gallery-bar .primary', (b) => b.textContent)).includes('(2)'));
  check('rejected card hidden', (await cards()) === N1 - 1);

  // 5. More like this
  const firstLabel = (await page.$$eval('.card-label', (l) => l.map((x) => x.textContent)))[0].split(' · ')[0];
  await (await page.$$('.card [title="More like this"]'))[0].click();
  await page.waitForFunction((k) => document.querySelectorAll('.card').length === k + 8, { timeout: 60000 }, N1 - 1);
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
  check('saved v4 project', saved.schemaVersion === 4 && saved.variants.length === N1 + 8 && !!saved.show.bandLogoId);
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
  await page.waitForFunction((k) => document.querySelectorAll('.card img').length >= k, { timeout: 180000 }, N1 + 7);
  check('reopened project', (await cards()) === N1 + 7);
  fs.rmSync(tmp);

  // Photo pool (photo-pool-plan.md part A): "don't use" → no new flyers from it; "remove" → its untouched flyers rejected.
  const firstCard = await page.$eval('.card', (c) => c.dataset.variant);
  const photoId = await state((id) => window.__flyer.useProject.getState().variants.find((v) => v.id === id).recipe.photoId, firstCard);
  await page.click(`.card[data-variant="${firstCard}"] [data-testid=photo-menu-btn]`);
  await page.click('[data-testid=photo-menu] [data-photo-action=toggle]');
  const dimmed = await page.$$eval('[data-testid=photo-unused]', (e) => e.length);
  const nPool = await state(() => window.__flyer.useProject.getState().variants.length);
  await state(() => window.__flyer.actions.generateMore());
  await page.waitForFunction((k) => window.__flyer.useProject.getState().variants.length > k && !document.querySelector('.gallery .busy'), { timeout: 120000 }, nPool);
  const fromIt = await state(({ k, p }) => window.__flyer.useProject.getState().variants.slice(k).filter((v) => v.recipe?.photoId === p).length, { k: nPool, p: photoId });
  check("don't use this photo: its flyers dimmed, no new ones from it", dimmed > 0 && fromIt === 0, JSON.stringify({ dimmed, fromIt }));
  await state((id) => window.__flyer.actions.toggleStar(id), firstCard);
  await state((p) => window.__flyer.actions.removePhoto(p), photoId);
  const removed = await state(({ p, id }) => {
    const s = window.__flyer.useProject.getState();
    const mine = s.variants.filter((v) => v.recipe?.photoId === p);
    return { inPool: s.show.photoIds.includes(p), rejected: mine.filter((v) => v.rejected).length, kept: mine.filter((v) => !v.rejected).map((v) => v.id), starredKept: mine.some((v) => v.id === id && !v.rejected) };
  }, { p: photoId, id: firstCard });
  check('remove photo: out of the pool, untouched flyers rejected, the starred one kept', !removed.inPool && removed.rejected > 0 && removed.starredKept, JSON.stringify({ ...removed, kept: removed.kept.length }));

  // Grit finish (grit-effects-plan.md): ◐ → Finish: Grain → the photo gets film grain (same brightness).
  // Halftone and dither were removed (user, 2026-11-22): the menu offers Clean and Grain only.
  // A clean house flyer (posters already come with grain in the batch).
  const src = await state(() => window.__flyer.useProject.getState().variants.find((v) => v.recipe?.templateId === 'house' && !v.recipe.style.finish && !v.rejected).id);
  const nBefore = await state(() => window.__flyer.useProject.getState().variants.length);
  await page.click(`.card[data-variant="${src}"] [title^="Variations"]`);
  await page.waitForSelector('[data-testid=variations-menu]');
  const finishes = await page.$$eval('[data-testid=variations-menu] [data-finish]', (b) => b.map((x) => x.dataset.finish));
  await page.click('[data-testid=variations-menu] [data-finish="grain"]');
  await page.click('[data-testid=variations-menu] .var-create');
  await page.waitForFunction((k) => window.__flyer.useProject.getState().variants.length === k + 1, { timeout: 60000 }, nBefore).catch(async (e) => {
    await page.screenshot({ path: process.env.SHOT || path.join(os.tmpdir(), 'flyer-e2e-variation.png') });
    console.log('DEBUG', await state(() => ({ n: window.__flyer.useProject.getState().variants.length, busy: document.querySelector('.busy')?.textContent, menu: !!document.querySelector('[data-testid=variations-menu]') })), nBefore);
    throw e;
  });
  const grainy = await state(async (srcId) => {
    const { useProject, pngOf: renderPng } = window.__flyer;
    const vs = useProject.getState().variants;
    const srcV = vs.find((x) => x.id === srcId);
    // The grain version of the same flyer: same layout, photo, seed and look, finish grain.
    const grainV = vs.find((x) => x.id !== srcId && x.recipe?.seed === srcV.recipe.seed && x.recipe.templateId === srcV.recipe.templateId && x.recipe.photoId === srcV.recipe.photoId && x.recipe.style.treatment === srcV.recipe.style.treatment && x.recipe.style.finish === 'grain');
    const sample = async (v) => {
      const el = v.doc.elements.find((e) => e.type === 'image' && e.bind === 'mainPhoto');
      const bmp = await createImageBitmap(await renderPng(v.doc));
      const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
      g.drawImage(bmp, 0, 0);
      // The whole photo frame: grain must keep its overall brightness.
      const box = { x: Math.round(el.x * bmp.width), y: Math.round(el.y * bmp.height), w: Math.round(el.w * bmp.width), h: Math.round(el.w * el.aspect * bmp.width) };
      const d = g.getImageData(box.x, box.y, Math.min(box.w, bmp.width - box.x), Math.min(box.h, bmp.height - box.y)).data;
      let s = 0;
      for (let k = 0; k < d.length; k += 4) s += d[k] + d[k + 1] + d[k + 2];
      return { d, mean: s / (d.length / 4) / 3 };
    };
    const a = await sample(srcV);
    const b = await sample(grainV);
    let changed = 0;
    for (let k = 0; k < a.d.length; k += 4) if (Math.abs(a.d[k] - b.d[k]) > 2) changed++;
    return { finish: grainV.recipe.style.finish, changed: changed / (a.d.length / 4), meanDiff: Math.abs(a.mean - b.mean), label: document.querySelector(`.card[data-variant="${grainV.id}"] .card-label`)?.textContent };
  }, src);
  check('finish variation: grain on the photo (most pixels change, brightness kept), labelled; Clean, Grain, Folds and Paper+Folds offered', finishes.includes('grain') && finishes.includes('folds') && finishes.includes('paper_folds') && !finishes.includes('xerox') && !finishes.includes('riso') && grainy.finish === 'grain' && grainy.changed > 0.5 && grainy.meanDiff < 4 && /grain/i.test(grainy.label ?? ''), JSON.stringify({ finishes, ...grainy }));
  await page.select('[data-facet=finish]', 'grain');
  const grainCards = await page.$$eval('.card-label', (l) => l.map((x) => /grain/i.test(x.textContent)));
  const grainNow = await state(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe?.style.finish === 'grain' && !v.rejected).length);
  check('finish filter: only grain flyers (the grain posters + the new one)', grainCards.length === grainNow && grainCards.every(Boolean), `${grainCards.length} of ${grainNow}`);
  await page.select('[data-facet=finish]', 'all');

  // Mark faces by hand (editor): drag a box on the photo → the photo gets one more face (manual), flyers are laid out again;
  // removing it puts the list back.
  const posterId = await state(() => window.__flyer.useProject.getState().variants.find((v) => v.recipe?.templateId === 'poster' && !v.rejected && !v.edited).id);
  await state((id) => window.__flyer.actions.openVariant(id), posterId);
  await page.waitForSelector('.stage-wrap canvas');
  await page.click('[data-testid=mark-faces]');
  const photoOf = await state((id) => window.__flyer.useProject.getState().variants.find((v) => v.id === id).recipe.photoId, posterId);
  const facesBefore = await state((p) => window.__flyer.useProject.getState().assets[p].analysis.faces?.length ?? 0, photoOf);
  const box = await page.$eval('.stage-wrap', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const ab = await state(() => window.__flyer.useDoc.getState().doc.artboard);
  const z = Math.min((box.w - 80) / ab.width, (box.h - 80) / ab.height);
  const ox = box.x + (box.w - ab.width * z) / 2;
  const oy = box.y + (box.h - ab.height * z) / 2;
  // A face-sized box in the lower-left part of the photo (away from the detected faces).
  await page.mouse.move(ox + 120 * z, oy + 1100 * z);
  await page.mouse.down();
  await page.mouse.move(ox + 200 * z, oy + 1150 * z, { steps: 5 });
  await page.mouse.move(ox + 240 * z, oy + 1220 * z, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction((p, n) => (window.__flyer.useProject.getState().assets[p].analysis.faces?.length ?? 0) === n + 1 && !document.querySelector('.busy'), { timeout: 30000 }, photoOf, facesBefore);
  const marked = await state((p) => { const a = window.__flyer.useProject.getState().assets[p]; return { n: a.analysis.faces.length, manual: a.analysis.facesManual }; }, photoOf);
  await state((p) => { const a = window.__flyer.useProject.getState().assets[p]; return window.__flyer.actions.setFaces(p, a.analysis.faces.slice(0, -1)); }, photoOf);
  const facesAfter = await state((p) => window.__flyer.useProject.getState().assets[p].analysis.faces.length, photoOf);
  check('mark faces: a box dragged on the photo adds a manual face; removing it restores the list', marked.n === facesBefore + 1 && marked.manual === true && facesAfter === facesBefore, JSON.stringify({ facesBefore, marked, facesAfter }));
  await page.click('[data-testid=mark-faces]');
  await state(() => window.__flyer.actions.backToGallery());

  // Gallery interactions (2026-11-22): drag a card onto another → that layout with the dragged photo; lock chips.
  const pair = await state(() => {
    const vs = window.__flyer.useProject.getState().variants.filter((v) => v.recipe && !v.rejected);
    const a = vs[0];
    const b = vs.find((v) => v.recipe.photoId !== a.recipe.photoId && v.recipe.templateId !== a.recipe.templateId);
    return { a: a.id, b: b.id, aPhoto: a.recipe.photoId, bTemplate: b.recipe.templateId, bTreatment: b.recipe.style.treatment };
  });
  const nDrag = await state(() => window.__flyer.useProject.getState().variants.length);
  await page.setDragInterception(true);
  const dragSrc = await page.$(`.card[data-variant="${pair.a}"]`);
  const dragDst = await page.$(`.card[data-variant="${pair.b}"]`);
  await dragSrc.dragAndDrop(dragDst);
  await page.setDragInterception(false);
  await page.waitForFunction((k) => window.__flyer.useProject.getState().variants.length === k + 1 && !window.__flyer.useProject.getState().busy, { timeout: 30000 }, nDrag).catch(() => {});
  const dropped = await state((p) => {
    const vs = window.__flyer.useProject.getState().variants;
    const v = vs[vs.findIndex((x) => x.id === p.b) + 1];
    return { template: v?.recipe?.templateId, photo: v?.recipe?.photoId, treatment: v?.recipe?.style.treatment };
  }, pair);
  check('drag a card onto another: that layout and look with the dragged photo, next to it', dropped.template === pair.bTemplate && dropped.photo === pair.aPhoto && dropped.treatment === pair.bTreatment, JSON.stringify({ pair, dropped }));

  await page.$eval(`.card[data-variant="${pair.b}"] [title^="Variations"]`, (e) => e.click());
  await page.waitForSelector('[data-testid=variations-menu]');
  // Clicked in the page: thumbnails still updating re-render the menu between lookup and a mouse click.
  await page.$eval('[data-testid=variations-menu] [data-lock="treatment"]', (e) => e.click());
  const chip = await page.$eval('[data-testid=lock-chips]', (e) => e.textContent).catch(() => '');
  await page.mouse.move(5, 5);
  const nLock = await state(() => window.__flyer.useProject.getState().variants.length);
  await state(() => window.__flyer.actions.generateMore());
  await page.waitForFunction((k) => window.__flyer.useProject.getState().variants.length > k && !document.querySelector('.gallery .busy'), { timeout: 120000 }, nLock);
  const lockedLooks = await state((k) => [...new Set(window.__flyer.useProject.getState().variants.slice(k).map((v) => v.recipe.style.treatment))], nLock);
  await page.click('[data-testid=lock-chips] [data-chip="treatment"] button');
  const chipsAfter = await page.$('[data-testid=lock-chips]');
  check('lock the look: chip shown, "Generate more" keeps it, ✕ clears it', /Look/.test(chip) && JSON.stringify(lockedLooks) === JSON.stringify([pair.bTreatment]) && !chipsAfter, JSON.stringify({ chip, lockedLooks }));

  // Editor extras (2026-11-22): + Badge adds a starburst label; text on an arc renders.
  const anyId = await state(() => window.__flyer.useProject.getState().variants.find((v) => v.recipe && !v.rejected).id);
  await state((id) => window.__flyer.actions.openVariant(id), anyId);
  await page.waitForSelector('[data-testid=add-badge]');
  await page.click('[data-testid=add-badge]');
  const badge = await state(async () => {
    const { useDoc, pngOf: renderPng } = window.__flyer;
    const s = useDoc.getState();
    const b = s.doc.elements.find((e) => e.name === 'Badge');
    // Bend another text layer along an arc.
    const other = s.doc.elements.find((e) => e.type === 'text' && e.id !== b.id);
    s.updateElement(other.id, { arc: 0.4 });
    const doc = useDoc.getState().doc;
    const bmp = await createImageBitmap(await renderPng(doc));
    const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
    g.drawImage(bmp, 0, 0);
    const W = bmp.width;
    const H = bmp.height;
    const d = g.getImageData(Math.round(b.x * W), Math.round(b.y * H) - 20, Math.round(b.w * W), Math.round(0.12 * H)).data;
    let yellow = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 220 && d[i + 1] > 180 && d[i + 2] < 80) yellow++;
    return { shape: b.label?.shape, yellow: yellow / (d.length / 4), arc: useDoc.getState().doc.elements.find((e) => e.id === other.id).arc };
  });
  check('+ Badge: starburst label drawn behind the text; arc text renders', badge.shape === 'starburst' && badge.yellow > 0.15 && badge.arc === 0.4, JSON.stringify(badge));

  // + QR: a link → QR image at the bottom right; it decodes from the rendered flyer.
  await page.click('[data-testid=add-qr]');
  await page.waitForSelector('[data-testid=qr-text]');
  await page.$eval('[data-testid=qr-text]', (e) => (e.value = ''));
  await page.type('[data-testid=qr-text]', 'https://boletia.com/braille-nodriza');
  await page.click('[data-testid=qr-ok]');
  await page.waitForFunction(() => window.__flyer.useDoc.getState().doc.elements.some((e) => e.name === 'QR code'), { timeout: 10000 }).catch(() => {});
  const qrPx = await state(async () => {
    const { useDoc, pngOf: renderPng } = window.__flyer;
    const doc = useDoc.getState().doc;
    const q = doc.elements.find((e) => e.name === 'QR code');
    if (!q) return null;
    const bmp = await createImageBitmap(await renderPng(doc));
    const W = bmp.width;
    const H = bmp.height;
    const x = Math.round(q.x * W);
    const y = Math.round(q.y * H);
    const w = Math.round(q.w * W);
    const g = new OffscreenCanvas(W, H).getContext('2d');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(x, y, w, w).data;
    let s = '';
    for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000));
    return { w, data: btoa(s), right: (q.x + q.w) <= 1, bottom: q.y > 0.7 };
  });
  const jsQR = (await import('jsqr')).default;
  const qrText = qrPx && jsQR(new Uint8ClampedArray(Buffer.from(qrPx.data, 'base64')), qrPx.w, qrPx.w)?.data;
  check('+ QR: decodes from the exported flyer, bottom right', qrText === 'https://boletia.com/braille-nodriza' && qrPx.bottom && qrPx.right, JSON.stringify({ qrText, w: qrPx?.w }));

  // Export PDF (A5 with bleed): the browser build "downloads" it through a link; catch that blob
  // in the page, then check boxes, crop marks and the JPEG.
  await state(() => {
    window.__pdfOut = null;
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download?.endsWith('.pdf')) {
        fetch(this.href).then((r) => r.arrayBuffer()).then((b) => {
          const u = new Uint8Array(b);
          let s = '';
          for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
          window.__pdfOut = { name: this.download, data: btoa(s) };
        });
        HTMLAnchorElement.prototype.click = orig;
        return;
      }
      return orig.call(this);
    };
    window.__flyer.useDoc.getState().setPreset('a5');
  });
  await page.click('[data-testid=export-pdf]');
  const pdfOut = await page.waitForFunction(() => window.__pdfOut, { timeout: 30000 }).then((h) => h.jsonValue(), () => null);
  const pdfFile = pdfOut?.name ?? '';
  const pdfBytes = pdfOut ? Buffer.from(pdfOut.data, 'base64') : Buffer.alloc(0);
  const pdfText = pdfBytes.toString('latin1');
  const boxOf = (k) => (pdfText.match(new RegExp(String.raw`/${k} \[([^\]]+)\]`))?.[1] ?? '').split(' ').map(Number);
  const trimBox = boxOf('TrimBox');
  const trimMm = trimBox.length === 4 ? [((trimBox[2] - trimBox[0]) / 72) * 25.4, ((trimBox[3] - trimBox[1]) / 72) * 25.4].map((v) => Math.round(v)) : [];
  check('Export PDF: A5 trim 148×210 mm, bleed box, crop marks, JPEG inside', pdfText.startsWith('%PDF-1.4') && JSON.stringify(trimMm) === '[148,210]' && /\/BleedBox/.test(pdfText) && /0\.25 w 0 0 0 RG/.test(pdfText) && /\/DCTDecode/.test(pdfText), JSON.stringify({ pdfFile, trimMm, size: pdfText.length }));
  if (process.env.KEEP_PDF && pdfFile) fs.writeFileSync(process.env.KEEP_PDF, pdfBytes);
  await state(() => window.__flyer.actions.backToGallery());

  // Brand kit: ◐ → Save as brand kit → listed in Show details → choosing it fills the empty footer.
  const kitCard = await state(() => window.__flyer.useProject.getState().variants.find((v) => v.recipe && !v.rejected).id);
  await page.click(`.card[data-variant="${kitCard}"] [title^="Variations"]`);
  await page.waitForSelector('[data-testid=variations-menu] [data-testid=kit-name]');
  await page.type('[data-testid=kit-name]', 'E2E kit');
  await page.click('[data-testid=kit-save]');
  await page.mouse.move(5, 5);
  const savedKits = await state(() => JSON.parse(localStorage.getItem('flyer-engine.brand-kits') ?? '[]').map((k) => k.name));
  await page.evaluate(() => [...document.querySelectorAll('.gallery-bar button')].find((b) => /Show details/.test(b.textContent))?.click());
  const opened = await page.waitForSelector('[data-testid=brand-kit]', { timeout: 5000 }).then(() => true, () => false);
  let kitOptions = [];
  if (opened) {
    kitOptions = await page.$$eval('[data-testid=brand-kit] option', (o) => o.map((x) => x.textContent));
    await page.select('[data-testid=brand-kit]', 'E2E kit');
    await page.keyboard.press('Escape');
  }
  check('brand kit: saved from ◐ and offered in Show details', savedKits.includes('E2E kit') && kitOptions.includes('E2E kit'), JSON.stringify({ savedKits, kitOptions, opened }));
  await page.evaluate(() => localStorage.removeItem('flyer-engine.brand-kits'));

  // Image clean-up on import (image-cleanup-plan.md M1): an Instagram grid tile under the mouse (darkened to 70%,
  // white ♥/💬 counts, white page strip below) and a smaller B&W copy of a photo already in the pool.
  const fx = (f) => fs.readFileSync(path.join(FIXTURES, f)).toString('base64');
  const cleaned = await state(async ({ hover, bw, orig }) => {
    const { importImage, clean } = window.__flyer;
    const file = (b64, name, type) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type });
    const shot = await importImage(file(hover, 'Screenshot ig.png', 'image/png'));
    const fixed = await clean.cleanPhoto(shot);
    const plain = await clean.cleanPhoto(await importImage(file(orig, 'band1.jpg', 'image/jpeg')));
    const a = await importImage(file(orig, 'band1.jpg', 'image/jpeg'));
    const b = await importImage(file(bw, 'band1-bw.jpg', 'image/jpeg'));
    return {
      edits: fixed?.edits,
      size: fixed && [fixed.width, fixed.height],
      from: fixed?.derivedFrom === shot.id,
      brightBefore: shot.analysis.quality.mean,
      brightAfter: fixed?.analysis.quality.mean,
      plainUntouched: plain === null,
      dupes: clean.dupes([a, b]).map((d) => [d.id === b.id ? 'bw' : 'colour', d.of === a.id ? 'colour' : 'bw']),
      hashes: [a.analysis.hash, b.analysis.hash],
    };
  }, { hover: fx('clean/ig-hover.png'), bw: fx('clean/band1-bw.jpg'), orig: fx('band1.jpg') });
  check('screenshot: page strip cut off, hover darkening undone, counts recorded; a normal photo untouched', cleaned.from && cleaned.edits?.undarken && cleaned.edits?.crop && cleaned.edits.crop.h < 0.95 && cleaned.edits.overlays?.length === 1 && cleaned.size[1] < 630 && cleaned.brightAfter > cleaned.brightBefore && cleaned.plainUntouched, JSON.stringify(cleaned));
  check('near-duplicate: the small B&W copy is the duplicate of the colour photo', JSON.stringify(cleaned.dupes) === JSON.stringify([['bw', 'colour']]), JSON.stringify(cleaned.dupes));

  // Logo wall: the act logos from Show details are saved on the acts and drawn in the wall.
  const wall = await state(async () => {
    const { useProject, buildFlyer, buildEnv } = window.__flyer;
    const st = useProject.getState();
    const ids = st.show.support.map((a) => a.logoId);
    const v = st.variants.find((x) => x.recipe);
    const d = buildFlyer({ ...v.recipe, templateId: 'logowall' }, st.show, st.assets, await buildEnv());
    return { ids: ids.map((id) => !!id && !!st.assets[id]), logos: d.elements.filter((e) => e.type === 'image' && /^support:/.test(e.bind)).length };
  });
  check('act logos: saved on the acts, drawn in the logo wall', JSON.stringify(wall) === JSON.stringify({ ids: [true, true], logos: 2 }), JSON.stringify(wall));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
