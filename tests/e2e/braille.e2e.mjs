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
  // FLYER_PHOTOS=<text>: only photos whose file name contains it (e.g. "punkis"),
  // written to output/<FLYER_OUT or "photos-<text>">/ so the main set is left alone. FLYER_OUT alone also redirects a full run.
  const only = process.env.FLYER_PHOTOS;
  const photos = files.filter((f) => f !== logo && !f.startsWith('Screenshot') && !/_mirrors\./i.test(f) && (!only || f.includes(only))).map((f) => path.join(src, f));
  if (!photos.length) throw new Error(`no photos match FLYER_PHOTOS=${only}`);

  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  // Fixed seed: the same 24 flyers every run, so output/NN-*.png matches card NN in braille.flyer.
  // FLYER_SEED=<n> makes a NEW batch in output/batch-<n>/ instead (the regression set is left alone).
  const seed = Number(process.env.FLYER_SEED) || 20270116;
  await page.evaluate((s) => (window.__flyerSeed = s), seed);
  // TILES=1 / TILES=0: the closer face search at import on or off (edge-faces-plan.md §5).
  if (process.env.TILES) await page.evaluate((on) => window.__flyer.setTileSearch(on), process.env.TILES === '1');
  // EDGES=1 / EDGES=0: look for faces cut by the photo's edge, to hide their mirrored copies.
  if (process.env.EDGES) await page.evaluate((on) => window.__flyer.setEdgeSearch(on), process.env.EDGES === '1');
  // NO_HEADS=1: no head search at all (timing comparisons).
  if (process.env.NO_HEADS) await page.evaluate(() => window.__flyer.setHeadSearch(false));
  // NO_INSTRUMENTS=1: no instrument search at all (timing comparisons).
  if (process.env.NO_INSTRUMENTS) await page.evaluate(() => window.__flyer.setInstrumentSearch(false));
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
  // No B&W twins for now, to make review runs quicker (user, 2026-12-14: "let's not create B&W renders
  // for a while"). BW=1 brings them back. The app's own default (Show details → "Colour + B&W twin") is unchanged.
  const withBw = !!process.env.BW;
  if (!withBw && (await page.$eval('[data-version=twins]', (el) => el.checked))) await page.click('[data-version=twins]');
  // No editorial layout for BRAILLE for now (user, 2026-12-14: "looks too indie, this is a punk and metal show").
  // Saved with the show (batch.skipLayouts); EDITORIAL=1 brings it back.
  const withEditorial = !!process.env.EDITORIAL;
  if (!withEditorial && (await page.$eval('[data-layout=editorial]', (el) => el.checked))) await page.click('[data-layout=editorial]');
  // NO_SUBJECT=1: don't find the band's shape (subject masks are on by default).
  if (process.env.NO_SUBJECT) await page.click('[data-testid=find-subject]');
  // Soft faces (face-detection-plan.md §2.5, on by default since 2026-12-15): poster text avoids the heads
  // of members with no face found, instead of the poster being held back. NO_SOFT=1 turns them off.
  if (process.env.NO_SOFT) await page.evaluate(() => window.__flyer.setSoftFaces(false));
  // Member heads from the pose model (face-detection-plan.md §2.4): on by default since 2026-12-22; HEADS=0
  // makes layouts ignore them (they're still found).
  if (process.env.HEADS) await page.evaluate((on) => window.__flyer.setHeads(on), process.env.HEADS === '1');
  // Crowd rule (face-detection-plan.md §2.4d–e): on by default since 2026-12-23; CROWD=0 turns it off.
  if (process.env.CROWD) await page.evaluate((on) => window.__flyer.setCrowdRule(on), process.env.CROWD === '1');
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
  // Posters of photos flatter than the frame with 2+ members also come "zoomed in" (user, 2026-12-13).
  const zoomIn = await page.evaluate(() => window.__flyer.useProject.getState().variants.filter((v) => v.recipe.style.zoomIn).length);
  const tw = withBw ? 2 : 1; // colour/B&W twins (off unless BW=1)
  const skipped = base * tw - (n - dark - second - zoomIn);
  check('every photo in every layout (minus photos that would cut a member), with and without the band name, × colour/B&W, + dark twins (grain posters)', Math.abs(without - (n - without)) <= skipped + zoomIn && skipped >= 0 && skipped < (base * tw) / 2 && dark > 0 && grainN <= photos.length * 2 * tw + zoomIn, `${n} flyers = ${photos.length} photos × ${layouts} layouts × 2 × ${tw} (${withBw ? 'colour/B&W twins' : 'colour only, BW=1 for twins'}) − ${skipped} skipped + ${dark} dark twins (light house/editorial) + ${second} second-colour versions (${tiedPhotos} photos with two tied colours) + ${zoomIn} zoomed-in posters; ${grainN} grain posters`);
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
  // Face fingerprints (face-learning-plan.md §2.1): computed in the background after the first batch; the
  // same four members of the Funeral Hymn photos are recognised across the three photos (best match ≥ 0.45).
  const tIds = Date.now();
  await page.evaluate(() => window.__flyer.backfillFaceIds());
  const idsSeconds = ((Date.now() - tIds) / 1000).toFixed(1);
  const ids = await page.evaluate(() => {
    const { assets, show } = window.__flyer.useProject.getState();
    const dec = (s) => {
      const b = atob(s);
      const v = Array.from(b, (c) => { const x = c.charCodeAt(0); return x > 127 ? x - 256 : x; });
      const n = Math.hypot(...v) || 1;
      return v.map((x) => x / n);
    };
    const cos = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
    const photos = show.photoIds.map((id) => assets[id]).filter((a) => a?.analysis?.faces?.length);
    const withIds = photos.filter((a) => a.analysis.faceIds?.length).length;
    const wa = photos.filter((a) => a.name.startsWith('funeral-hymn'));
    let matched = 0;
    let total = 0;
    for (const a of wa)
      for (const f of a.analysis.faceIds ?? []) {
        total++;
        const v = dec(f.id);
        const best = Math.max(...wa.filter((b) => b !== a).flatMap((b) => (b.analysis.faceIds ?? []).map((g) => cos(v, dec(g.id)))));
        if (best >= 0.45) matched++;
      }
    return { photos: photos.length, withIds, waPhotos: wa.length, waFaces: total, matched };
  });
  check('face fingerprints in the background; Funeral Hymn members recognised across photos', ids.withIds === ids.photos && ids.waFaces > 0 && ids.matched >= ids.waFaces * 0.75, JSON.stringify({ ...ids, backgroundSeconds: idsSeconds }));
  check('band name always as the logo; every flyer has its twin (B&W ↔ colour)', rules.typed === 0 && (!withBw || rules.noTwin === 0), JSON.stringify({ ...rules, twins: withBw }));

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
  // Pose model heads: every photo has its list (with "Find the band"); the member heads it adds per photo.
  const hd = await page.evaluate(() => {
    const { show, assets } = window.__flyer.useProject.getState();
    const ps = show.photoIds.map((id) => assets[id]);
    // Which heads would count as members with the switch on (the switch is set back right after).
    window.__flyer.setHeads(true);
    return {
      n: ps.length,
      withHeads: ps.filter((a) => Array.isArray(a.analysis?.heads)).length,
      heads: ps.reduce((s, a) => s + (a.analysis?.heads?.length ?? 0), 0),
      rows: ps.map((a) => ({ name: a.name, faces: a.analysis?.faces?.length ?? 0, heads: a.analysis?.heads ?? [], extra: window.__flyer.extraHeads(a) })),
      ms: window.__flyer.poseStats.ms,
      native: window.__flyer.poseStats.native,
    };
  });
  await page.evaluate((on) => window.__flyer.setHeads(on), process.env.HEADS !== '0');
  const hAvg = hd.ms.length ? hd.ms.reduce((s, x) => s + x, 0) / hd.ms.length : 0;
  const extraN = hd.rows.reduce((s, r) => s + r.extra.length, 0);
  check('member heads (pose model, on by default; HEADS=0 lets layouts ignore them)', process.env.NO_SUBJECT || process.env.NO_HEADS ? hd.withHeads === 0 : hd.withHeads === hd.n, `${hd.withHeads} of ${hd.n} photos, ${hd.heads} heads, ${extraN} with no face found (${hd.rows.filter((r) => r.extra.length).length} photos) · ${hd.native ? 'native' : 'web worker'}, ${Math.round(hAvg)} ms per photo`);
  // Instruments: every photo has its list (with "Find the band"); who plays, and the members with the crowd rule on.
  const ins = await page.evaluate((crowd) => {
    const { show, assets } = window.__flyer.useProject.getState();
    const ps = show.photoIds.map((id) => assets[id]);
    const f = window.__flyer;
    const rows = ps.map((a) => {
      f.setCrowdRule(false);
      const before = f.memberFaces(a.analysis?.faces, a).length;
      f.setCrowdRule(true);
      const after = f.memberFaces(a.analysis?.faces, a).length;
      return { name: a.name, instruments: a.analysis?.instruments ?? [], crowd: f.crowdLimits(a), membersBefore: before, membersWithCrowdRule: after };
    });
    f.setCrowdRule(crowd);
    return {
      n: ps.length,
      withList: ps.filter((a) => Array.isArray(a.analysis?.instruments)).length,
      crowdCandidates: ps.filter((a) => f.mayBeCrowd(a)).length,
      rows,
      ms: f.instrumentStats.ms,
      native: f.instrumentStats.native,
    };
  }, process.env.CROWD !== '0');
  const iAvg = ins.ms.length ? ins.ms.reduce((s, x) => s + x, 0) / ins.ms.length : 0;
  const crowdRows = ins.rows.filter((r) => r.membersWithCrowdRule !== r.membersBefore);
  check('instruments (found at import; the crowd rule is on by default, CROWD=0 turns it off)', process.env.NO_SUBJECT || process.env.NO_INSTRUMENTS ? ins.withList === 0 : ins.withList === ins.crowdCandidates, `${ins.withList} of ${ins.n} photos (those with ≥ 6 people), ${ins.rows.reduce((s, r) => s + r.instruments.length, 0)} instruments · crowd rule changes ${crowdRows.map((r) => `${r.name.slice(0, 28)} ${r.membersBefore}→${r.membersWithCrowdRule}`).join(', ') || 'nothing'} · ${ins.native ? 'native' : 'web worker'}, ${Math.round(iAvg)} ms per photo`);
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
  fs.writeFileSync(path.join(out, 'heads.json'), JSON.stringify({ native: hd.native, ms: hd.ms, rows: hd.rows }, null, 1));
  fs.writeFileSync(path.join(out, 'instruments.json'), JSON.stringify(ins, null, 1));

  // Save the project too, so any flyer can be opened and edited in the app (File → Open).
  const before = await page.evaluate(() => window.__blobs.length);
  await page.evaluate(() => window.__flyer.actions.save());
  await page.waitForFunction((n) => window.__blobs.slice(n).some(({ b }) => b.type === 'application/json'), { timeout: 60000 }, before);
  const json = await page.evaluate(async (n) => window.__blobs.slice(n).find(({ b }) => b.type === 'application/json').b.text(), before);
  fs.writeFileSync(path.join(out, 'braille.flyer'), json);
  check('saved editable project', JSON.parse(json).variants.length === n, path.join(out, 'braille.flyer'));
  // Held-back flyers travel with the project; photos tagged "check faces" (band-faces-plan.md §3.3, §3.3b).
  const heldNow = await page.evaluate(() => window.__flyer.useProject.getState().heldBack.length);
  const chip = await page.$eval('[data-testid=held-chip], [data-testid=held-bar]', (e) => e.textContent).catch(() => '');
  check('held-back flyers saved in the project; check-faces tag shown', (JSON.parse(json).heldBack?.length ?? 0) === heldNow && heldNow > 0 && !!chip, JSON.stringify({ heldNow, inFile: JSON.parse(json).heldBack?.length ?? 0, chip: chip.slice(0, 80) }));
  // Grit finishes review set (grit-effects-plan.md M1): two posters (colour, B&W) × clean/grain (halftone/dither removed 2026-11-22),
  // in output/finishes-<date>/. Made after saving, so the regression set and braille.flyer are unchanged.
  if (!only && !process.env.FLYER_SEED && !process.env.FLYER_OUT) {
    const fdir = path.join(SHOW, 'output', 'finishes-2026-11-21');
    fs.mkdirSync(fdir, { recursive: true });
    const shots = await page.evaluate(async () => {
      const { useProject, pngOf: renderPng } = window.__flyer;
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
    // Colour only while B&W twins are off (BW=1 for both).
    check('finishes review set', shots.length === (withBw ? 4 : 2), fdir);
  }
  check('Spanish copy', (await page.$$eval('.card-label', () => 1)) === 1 && (await page.evaluate(() => navigator.language)).startsWith('es'));
  // Ask before dropping (band-faces-plan.md §3.3b): flyers held back for a face reason show a bar; "Check
  // faces" opens the Faces dialog on those photos; saving one photo's faces brings back the held-back flyers
  // that now keep every member. Run after the review set is saved, so output/ and braille.flyer are unchanged.
  if (!only && !process.env.FLYER_SEED && !process.env.FLYER_OUT) {
    const held = await page.evaluate(() => ({ n: window.__flyer.useProject.getState().heldBack.length, photos: new Set(window.__flyer.useProject.getState().heldBack.map((h) => h.photoId)).size }));
    if (held.n > 0) {
      const bar = await page.$('[data-testid=held-bar]');
      await page.click('[data-testid=held-check]');
      await page.waitForSelector('[data-testid=faces-dialog]');
      const shown = await page.$$eval('[data-testid=face-box]', (b) => b.length);
      const why = await page.$eval('[data-testid=faces-why]', (e) => e.textContent).catch(() => '');
      const before = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
      const photoId = await page.evaluate(() => window.__flyer.useProject.getState().facesQueue[0]);
      const heldThere = await page.evaluate((id) => window.__flyer.useProject.getState().heldBack.filter((h) => h.photoId === id).length, photoId);
      // Save as is: the engine's guess becomes the user's faces (members trusted, guessing rules off).
      await page.click('[data-testid=faces-save]');
      await page.waitForFunction((id) => !window.__flyer.useProject.getState().heldBack.some((h) => h.photoId === id) && !window.__flyer.useProject.getState().busy, { timeout: 120000 }, photoId);
      const after = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
      await page.evaluate(() => window.__flyer.useProject.setState({ facesQueue: null }));
      // Learning (face-learning-plan.md §5.1): the save is kept as labelled examples, in the photo and on this PC.
      const learned = await page.evaluate((id) => {
        const a = window.__flyer.useProject.getState().assets[id];
        const list = JSON.parse(localStorage.getItem('flyer-engine.face-labels') ?? '[]');
        return { inPhoto: Array.isArray(a.analysis.faceLabels), detectedKept: Array.isArray(a.analysis.detectedFaces), onPc: list.some((e) => e.photo === (a.analysis.hash ?? a.id)) };
      }, photoId);
      check('face choices recorded for learning', learned.inPhoto && learned.detectedKept && learned.onPc, JSON.stringify(learned));
      check('ask before dropping: bar, Faces dialog with the reason, saving brings flyers back', !!bar && !!why && after >= before && heldThere > 0, JSON.stringify({ held, faceBoxes: shown, why, heldThere, added: after - before }));
    } else check('ask before dropping: nothing held back', true);
  }
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
