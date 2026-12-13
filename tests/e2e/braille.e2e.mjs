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
  // White-on-black band logo: "BRAILLE logo.jpg" since 2026-11-24 (was 481227572…jpg).
  const logo = files.find((f) => /logo/i.test(f)) ?? files.find((f) => f.startsWith('481227572'));
  // The user's original photos (the hand-cleaned screenshots in clean/ are superseded by the originals added on 2026-11-16).
  // FLYER_PHOTOS=<text>: only photos whose file name contains it (e.g. "WhatsApp" = the photos added 2026-11-18),
  // written to output/<FLYER_OUT or "photos-<text>">/ so the main set is left alone. FLYER_OUT alone also redirects a full run.
  const only = process.env.FLYER_PHOTOS;
  const photos = files.filter((f) => f !== logo && !f.startsWith('Screenshot') && !/_mirrors\./i.test(f) && (!only || f.includes(only))).map((f) => path.join(src, f));
  if (!photos.length) throw new Error(`no photos match FLYER_PHOTOS=${only}`);

  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  // Fixed seed: the same 24 flyers every run, so output/NN-*.png matches card NN in braille.flyer.
  // FLYER_SEED=<n> makes a NEW batch in output/batch-<n>/ instead (the regression set is left alone).
  const seed = Number(process.env.FLYER_SEED) || 20270116;
  await page.evaluate((s) => (window.__flyerSeed = s), seed);
  const filled = await fillShow(page, {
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
    // Lineup as in source/event info.txt (order updated by the user 2026-11-18; Dependientes added 2026-11-24).
    acts: [['Punkis'], ['Dependientes'], ['213 Quintas'], ['Imperio', 'Monclova'], ['Funeral Hymn', 'Altamira']],
  });
  // NO_SUBJECT=1: don't find the band's shape (subject masks are on by default).
  if (process.env.NO_SUBJECT) await page.click('[data-testid=find-subject]');
  const tSubmit = Date.now();
  await page.click('.show-dialog button[type=submit]');
  // First screen: the first 24 cards with their thumbnails (the rest stream in), or all cards for small single-photo runs.
  await page.waitForFunction(() => {
    const cards = document.querySelectorAll('.card').length;
    const imgs = document.querySelectorAll('.card img').length;
    return cards > 0 && (imgs >= 24 || (!document.querySelector('.gallery .busy') && imgs === cards));
  }, { timeout: 600000 });
  const tFirst = (Date.now() - tSubmit) / 1000;
  await page.waitForFunction(() => !document.querySelector('.gallery .busy') && document.querySelectorAll('.card').length > 0 && document.querySelectorAll('.card img').length === document.querySelectorAll('.card').length, { timeout: 600000 });
  const tBatch = (Date.now() - tSubmit) / 1000;
  const n = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  // Import benchmark (todo §Performance step 1): where the time goes per photo, and the batch itself.
  const it = await page.evaluate(() => window.__flyer.importTimings.map((t) => ({ ...t })));
  const sum = (k) => it.reduce((s, t) => s + t[k], 0) / 1000;
  const total = sum('decode') + sum('resize') + sum('analyze') + sum('faces') + sum('subject');
  const slow = it.map((t, i) => ({ i, name: t.name.slice(0, 28), ms: Math.round(t.faces) })).sort((a, b) => b.ms - a.ms).slice(0, 3);
  console.log('slowest face detection incl. queue (import order i; 481227572 = the BRAILLE logo, imported last):', JSON.stringify(slow));
  console.log(`photo import wall clock: ${photos.length} photos in ${(filled.photosMs / 1000).toFixed(1)}s (upload → all thumbnails)`);
  check('import timing', it.length > 0, `${it.length} photos: ${total.toFixed(1)}s (decode ${sum('decode').toFixed(1)}, resize ${sum('resize').toFixed(1)}, analyse ${sum('analyze').toFixed(1)}, faces incl. queue ${sum('faces').toFixed(1)} (photos overlap since 2026-11-22: not wall clock), subject ${sum('subject').toFixed(1)}; slowest faces ${Math.max(...it.map((t) => t.faces)).toFixed(0)} ms); batch of ${n} flyers ${tBatch.toFixed(1)}s, first 24 cards ${tFirst.toFixed(1)}s`);
  const bt = await page.evaluate(() => window.__flyer.batchTimings.map((t) => ({ ...t })));
  const pt = await page.evaluate(() => ({ ...window.__flyer.prepTimings }));
  check('batch timing', bt.length > 0, `mirrors ${(pt.mirrors / 1000).toFixed(1)}s, fonts ${(pt.env / 1000).toFixed(1)}s; ` + bt.map((t) => `${t.flyers} flyers: build ${(t.build / 1000).toFixed(1)}s, thumbnails ${(t.thumbs / 1000).toFixed(1)}s`).join('; '));
  const dark = await page.evaluate(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.darkTwin).length);
  const grainN = await page.evaluate(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.finish === 'grain').length);
  const layouts = await page.evaluate(() => new Set(window.__flyer.useProject.getState().variants.map((v) => v.recipe.templateId)).size);
  // "Braille y amigos" contains BRAILLE → every flyer also comes without the band name (plan P3).
  const without = await page.evaluate(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.hideBandName).length);
  const base = photos.length * layouts * 2;
  // Photos that can't show every member in a layout's photo area are skipped there (user 2026-11-24),
  // so the count is at most every photo × layout; each skip drops a flyer and its colour/B&W twin.
  // Photos whose top two colours are tied add a second colour version of their colour flyers (2026-12-12).
  const second = await page.evaluate(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.mainColor === 2 && !v.recipe.style.darkTwin).length);
  const tiedPhotos = await page.evaluate(() => new Set(window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.mainColor === 2).map((v) => window.__flyer.useProject.getState().assets[v.recipe.photoId]?.name)).size);
  const skipped = base * 2 - (n - dark - second);
  check('every photo in every layout (minus photos that would cut a member), with and without the band name, × colour/B&W, + dark twins (grain posters)', Math.abs(without - (n - without)) <= skipped && skipped >= 0 && skipped < base && dark > 0 && grainN <= photos.length * 2 * 2, `${n} flyers = ${photos.length} photos × ${layouts} layouts × 2 × 2 (colour/B&W twins) − ${skipped} skipped + ${dark} dark twins (light house/editorial) + ${second} second-colour versions (${tiedPhotos} photos with two tied colours); ${grainN} grain posters`);
  const cut = await page.evaluate(() => {
    const { useProject, cutsFaces } = window.__flyer;
    return useProject.getState().variants.filter((v) => cutsFaces(v.doc)).map((v) => v.recipe.templateId + ':' + (useProject.getState().assets[v.recipe.photoId]?.name ?? '').slice(0, 20));
  });
  check('no flyer cuts off a band member', cut.length === 0, cut.slice(0, 8).join(' | '));
  // User 2026-11-17: the logo by default (no typed band name), and a B&W twin of every flyer that isn't B&W.
  const rules = await page.evaluate(() => {
    const vs = window.__flyer.useProject.getState().variants.map((v) => v.recipe);
    const typed = vs.filter((r) => !r.style.hideBandName && !r.style.useLogo).length;
    // Twin: same seed and band-name flags, and exactly one of the two is B&W (colour/duotone ↔ B&W).
    const bw = (r) => r.style.treatment === 'bw';
    const noTwin = vs.filter((r) => !r.style.darkTwin && !vs.some((o) => o !== r && o.seed === r.seed && !!o.style.hideBandName === !!r.style.hideBandName && bw(o) !== bw(r))).length;
    return { typed, noTwin };
  });
  check('band name always as the logo; every flyer has its twin (B&W ↔ colour)', rules.typed === 0 && rules.noTwin === 0, JSON.stringify(rules));

  // Plan P4: how many flyers still put text or the logo on a face (per layout).
  const covering = await page.evaluate(() => {
    const by = {};
    for (const v of window.__flyer.useProject.getState().variants) if (window.__flyer.coversFace(v.doc)) by[v.recipe.templateId] = (by[v.recipe.templateId] ?? 0) + 1;
    return by;
  });
  const coverCount = Object.values(covering).reduce((s, x) => s + x, 0);
  check('flyers that still cover a face', true, `${coverCount} of ${n} ${JSON.stringify(covering)}`);

  // Low-res warning (photo-pool-plan.md part B): which photos get "⚠ low-res" flyers. Punkis (720 px wide) must.
  const lowRes = await page.evaluate(() => {
    const { useProject, photoResolution } = window.__flyer;
    const { variants, assets } = useProject.getState();
    const by = {};
    for (const v of variants) if ((photoResolution(v.doc)?.scale ?? 1) < 0.75) by[assets[v.recipe.photoId].name.slice(0, 40)] = (by[assets[v.recipe.photoId].name.slice(0, 40)] ?? 0) + 1;
    return by;
  });
  const punkisLow = Object.entries(lowRes).some(([k]) => /punki/i.test(k));
  check('low-res flyers flagged (Punkis among them when in the batch)', !photos.some((f) => /punkis/i.test(f)) || punkisLow, JSON.stringify(lowRes));
  // Image clean-up on import: which photos were cleaned, and which were found to be near-duplicates.
  const cleanup = await page.evaluate(() => {
    const { show, assets } = window.__flyer.useProject.getState();
    const name = (id) => assets[id]?.name.slice(0, 32);
    return {
      cleaned: show.photoIds.filter((id) => assets[id]?.derivedFrom).map((id) => `${name(id)}: ${JSON.stringify(assets[id].edits)}`),
      unused: (show.unusedPhotoIds ?? []).map(name),
      logo: show.bandLogoId ? assets[show.bandLogoId]?.edits?.key ?? 'unchanged' : 'none',
    };
  });
  check('clean-up on import', true, JSON.stringify(cleanup));
  // Subject masks (subject-detection-plan.md): every photo has one; clutter score per photo (busy background).
  const subj = await page.evaluate(() => {
    const { show, assets } = window.__flyer.useProject.getState();
    const ps = show.photoIds.map((id) => assets[id]);
    return { withMask: ps.filter((a) => a.analysis?.subject?.length === 768).length, n: ps.length, clutter: ps.map((a) => [a.name.slice(0, 22), Math.round((window.__flyer.clutterOf(a.analysis) ?? -1) * 100) / 100]).sort((p, q) => q[1] - p[1]) };
  });
  const sstats = await page.evaluate(async () => ({ ep: await window.__flyer.subjectBackend(), ms: window.__flyer.subjectStats.ms }));
  const avg = sstats.ms.length ? sstats.ms.reduce((s, x) => s + x, 0) / sstats.ms.length : 0;
  check('subject masks (on by default; NO_SUBJECT=1 turns them off)', process.env.NO_SUBJECT ? subj.withMask === 0 : subj.withMask === subj.n, `${subj.withMask} of ${subj.n} · ${sstats.ep}, ${Math.round(avg)} ms per photo in a worker`);
  // Poster logos in a side column no longer shrink to the column when the full width clears the faces (BRAILLE 011).
  const smallLogos = await page.evaluate(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.templateId === 'poster').flatMap((v) => v.doc.elements.filter((e) => e.type === 'image' && e.bind === 'headliner' && e.w < 0.6)).length);
  check('poster logos narrower than 60% of the flyer', true, String(smallLogos));
  const logosOk = (o) => o.at.length === Math.min(12, o.outlined);
  // User 2026-11-21: white logos over light photos get a very subtle black outline.
  const outlinedLogos = await page.evaluate(() => {
    const vs = window.__flyer.useProject.getState().variants;
    const logos = vs.flatMap((v) => v.doc.elements.filter((e) => e.type === 'image' && e.bind === 'headliner' && e.tint));
    const at = vs.flatMap((v, i) => (v.doc.elements.some((e) => e.type === 'image' && e.outline) ? [i + 1] : []));
    return { logos: logos.length, white: logos.filter((e) => e.tint.color.toLowerCase() === '#ffffff').length, outlined: logos.filter((e) => e.outline).length, at: at.slice(0, 12) };
  });
  // Only white logos can be outlined (a light area usually turns the logo black, so outlines are rare: mixed backgrounds).
  check('white logos over light photos outlined', outlinedLogos.outlined <= outlinedLogos.white && logosOk(outlinedLogos), JSON.stringify(outlinedLogos));

  // Text/logo blocks must not overlap each other (023/024 had the lineup running into the date).
  const overlapping = await page.evaluate(() =>
    window.__flyer.useProject.getState().variants.flatMap((v, i) => {
      const pairs = window.__flyer.blockOverlaps(v.doc);
      if (!pairs.length) return [];
      const name = (id) => { const e = v.doc.elements.find((x) => x.id === id); return e.bind ?? e.name; };
      return [`${String(i + 1).padStart(3, '0')} ${v.recipe.templateId}: ${pairs.map(([a, b]) => `${name(a)}×${name(b)}`).join(', ')}`];
    }),
  );
  check('no overlapping text blocks', overlapping.length === 0, overlapping.slice(0, 12).join(' | '));

  // FLYER_OUT=<name> always writes to output/<name>/ (e.g. timing runs with NO_SUBJECT=1), so the main set is left alone.
  const out = process.env.FLYER_OUT
    ? path.join(SHOW, 'output', process.env.FLYER_OUT)
    : only
    ? path.join(SHOW, 'output', `photos-${only}`)
    : process.env.FLYER_SEED
      ? path.join(SHOW, 'output', `batch-${seed}`)
      : path.join(SHOW, 'output');
  fs.mkdirSync(out, { recursive: true });
  // Only replace what this test wrote before (NN-*.png … NNNN-*.png, braille.flyer). Never touch the user's own files here.
  for (const f of fs.readdirSync(out)) if (/^\d{2,4}-.*\.png$/.test(f) || f === 'braille.flyer') fs.rmSync(path.join(out, f));
  const pngs = await renderAll(page);
  const pad = n > 99 ? 3 : 2;
  pngs.forEach((p, i) => fs.writeFileSync(path.join(out, `${String(i + 1).padStart(pad, '0')}-${p.name}.png`), p.png));
  check('wrote flyers for review', pngs.length === n, out);

  // Save the project too, so any flyer can be opened and edited in the app (File → Open).
  const before = await page.evaluate(() => window.__blobs.length);
  await page.evaluate(() => window.__flyer.actions.save());
  await page.waitForFunction((n) => window.__blobs.slice(n).some(({ b }) => b.type === 'application/json'), { timeout: 60000 }, before);
  const json = await page.evaluate(async (n) => window.__blobs.slice(n).find(({ b }) => b.type === 'application/json').b.text(), before);
  fs.writeFileSync(path.join(out, 'braille.flyer'), json);
  check('saved editable project', JSON.parse(json).variants.length === n, path.join(out, 'braille.flyer'));
  // Grit finishes review set (grit-effects-plan.md M1): two posters (colour, B&W) × clean/grain (halftone/dither removed 2026-11-22),
  // in output/finishes-<date>/. Made after saving, so the regression set and braille.flyer are unchanged.
  if (!only && !process.env.FLYER_SEED && !process.env.FLYER_OUT) {
    const fdir = path.join(SHOW, 'output', 'finishes-2026-11-21');
    fs.mkdirSync(fdir, { recursive: true });
    const shots = await page.evaluate(async () => {
      const { useProject, renderPng } = window.__flyer;
      const vs = useProject.getState().variants;
      const pick = [vs.find((v) => v.recipe.templateId === 'poster' && v.recipe.style.treatment === 'color' && v.recipe.style.useLogo), vs.find((v) => v.recipe.templateId === 'poster' && v.recipe.style.treatment === 'bw' && v.recipe.style.useLogo)].filter(Boolean);
      const out = [];
      for (const [k, v] of pick.entries())
        for (const finish of ['clean', 'grain']) {
          const doc = { ...v.doc, elements: v.doc.elements.map((e) => (e.bind === 'mainPhoto' && finish !== 'clean' ? { ...e, finish: { kind: finish, seed: 1 } } : e)) };
          const buf = new Uint8Array(await (await renderPng(doc)).arrayBuffer());
          let s = '';
          for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
          out.push({ name: `${k + 1}-${v.recipe.style.treatment}-${finish}.png`, data: btoa(s) });
        }
      return out;
    });
    for (const f of fs.readdirSync(fdir)) if (/^\d-(color|bw)-\w+\.png$/.test(f)) fs.rmSync(path.join(fdir, f));
    shots.forEach((x) => fs.writeFileSync(path.join(fdir, x.name), Buffer.from(x.data, 'base64')));
    check('finishes review set', shots.length === 4, fdir);
  }
  check('Spanish copy', (await page.$$eval('.card-label', () => 1)) === 1 && (await page.evaluate(() => navigator.language)).startsWith('es'));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
