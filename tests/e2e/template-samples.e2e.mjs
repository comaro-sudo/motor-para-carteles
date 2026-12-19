/**
 * Samples of the layouts outside the first batch (grid, collage, promo badge, tour admat, logo
 * centerpiece) on BRAILLE photos, for review. Writes reference/test-shows/braille/output/
 * new-layouts-2026-11-22/. Needs output/braille.flyer. Checks no face is covered and no text overlaps.
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, openBrowser, ROOT } from './lib.mjs';

const OUT = path.join(ROOT, 'reference/test-shows/braille/output');
const FILE = path.join(OUT, 'braille.flyer');
const DIR = path.join(OUT, 'new-layouts-2026-11-22');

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
  const { out: res, masks } = await ev(async (fresh) => {
    const { useProject, pngOf: renderPng, buildFlyer, buildEnv, faceOverlaps, blockOverlaps, ensureCutouts } = window.__flyer;
    if (fresh) {
      // FRESH_MASKS=1: ignore the masks saved in the project (compare models / mask settings).
      const a = { ...useProject.getState().assets };
      for (const id of useProject.getState().show.photoIds) if (a[id]?.cutoutId) a[id] = { ...a[id], cutoutId: undefined };
      useProject.setState({ assets: a });
    }
    await ensureCutouts(); // projects saved before cut-outs: make the masks now
    const st = useProject.getState();
    // Sample show extras so every layout applies: a price, two tour stops, "for fans of".
    const show = {
      ...st.show,
      priceDoor: st.show.priceDoor || '$150',
      fansOf: 'Turnstile, Fugazi, Drug Church',
      // Logo wall: the support acts have no logo files here, so the band logo stands in for two of them.
      support: st.show.support.map((a, i) => (i < 2 && st.show.bandLogoId ? { ...a, logoId: st.show.bandLogoId } : a)),
      tourDates: [
        { date: '2026-12-12', venue: 'Foro Indie Rocks', city: 'CDMX' },
        { date: '2026-12-13', venue: 'Bar Américas', city: 'Guadalajara' },
      ],
    };
    const env = await buildEnv();
    const base = st.variants.filter((v) => v.recipe && !v.recipe.style.finish && !v.recipe.style.darkTwin);
    const photos = [...new Set(base.map((v) => v.recipe.photoId))].slice(0, 4);
    const masks = photos.filter((id) => useProject.getState().assets[id]?.cutoutId).length;
    const out = [];
    for (const templateId of ['grid', 'collage', 'promo', 'admat', 'centerpiece', 'cutout', 'logowall']) {
      for (const [i, photoId] of photos.entries()) {
        const v = base.find((x) => x.recipe.photoId === photoId && x.recipe.templateId === ['house', 'editorial', 'poster', 'lineup'][i % 4]) ?? base.find((x) => x.recipe.photoId === photoId);
        const recipe = { ...v.recipe, templateId, seed: v.recipe.seed + i };
        const doc = buildFlyer(recipe, show, st.assets, env);
        const faces = faceOverlaps(doc).length;
        const blocks = blockOverlaps(doc).length;
        const buf = new Uint8Array(await (await renderPng(doc)).arrayBuffer());
        let s = '';
        for (let k = 0; k < buf.length; k += 0x8000) s += String.fromCharCode(...buf.subarray(k, k + 0x8000));
        out.push({ file: `${templateId}-${i + 1}-${recipe.style.treatment}.png`, data: btoa(s), faces, blocks });
      }
    }
    return { out, masks };
  }, !!process.env.FRESH_MASKS);
  fs.mkdirSync(DIR, { recursive: true });
  for (const s of res) fs.writeFileSync(path.join(DIR, s.file), Buffer.from(s.data, 'base64'));
  check('samples written', res.length === 28, `${res.length} images in ${DIR}`);
  const bad = res.filter((s) => s.faces || s.blocks).map((s) => `${s.file} faces ${s.faces} overlaps ${s.blocks}`);
  check('no face covered, no text overlaps', bad.length === 0, bad.join(' | '));
  check('cut-out masks made for the sample photos', masks === 4, `${masks} of 4`);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  return failed();
}
