/**
 * The user's variations of BRAILLE #06 and #16 (2026-11-16), kept in output/variations/:
 *   "without the logo" = NO band name at all (logo or text): the event name "BRAILLE Y AMIGOS" carries it.
 *   #06 → no band name: same duotone · neon · B&W        #16 → no band name: B&W · colour
 * Opens variations.flyer, re-renders with the current engine, (re)creates the no-band-name versions
 * through the ◐ Variations menu, writes the PNGs and saves the project again.
 *
 * Flyers are identified by RECIPE (seed + style), never by position: new variations are inserted next
 * to their source, which shifts every later card.
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, openBrowser, ROOT } from './lib.mjs';

const DIR = path.join(ROOT, 'reference/test-shows/braille/output/variations');
const FILE = path.join(DIR, 'variations.flyer');
const WANT = {
  '06': [['a-no-logo-duotone', 'duotone'], ['b-no-logo-neon', 'neon'], ['c-no-logo-bw', 'bw']],
  '16': [['a-no-logo-bw', 'bw'], ['b-no-logo-colour', 'color']],
};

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
  await page.waitForFunction(() => document.querySelectorAll('.card').length > 0 && document.querySelectorAll('.card img').length === document.querySelectorAll('.card').length, { timeout: 300000 });

  // Find the two originals by recipe: the first variations run made a neon (only from #06) and a colour (only from #16)
  // version without logo; those share their source's seed.
  const src = await ev(() => {
    const vs = window.__flyer.useProject.getState().variants.filter((v) => v.recipe);
    const plain = (v) => !v.recipe.style.useLogo && !v.recipe.style.hideBandName;
    const s06 = vs.find((v) => plain(v) && v.recipe.style.treatment === 'neon')?.recipe.seed;
    // #16: the seed that has a B&W original with logo AND plain colour + plain B&W versions (made from it on the first run).
    const has = (seed, f) => vs.some((v) => v.recipe.seed === seed && f(v));
    const s16 = [...new Set(vs.map((v) => v.recipe.seed))].find(
      (seed) =>
        seed !== s06 &&
        has(seed, (v) => plain(v) && v.recipe.style.treatment === 'color') &&
        has(seed, (v) => plain(v) && v.recipe.style.treatment === 'bw') &&
        has(seed, (v) => v.recipe.style.useLogo && v.recipe.style.treatment === 'bw'),
    );
    const orig = (seed) => vs.find((v) => v.recipe.seed === seed && v.recipe.style.useLogo && !v.recipe.style.hideBandName);
    return { '06': orig(s06)?.id, '16': orig(s16)?.id, t06: orig(s06)?.recipe.style.treatment, t16: orig(s16)?.recipe.style.treatment };
  });
  check('found originals #06 (duotone) and #16 (B&W) by recipe', src.t06 === 'duotone' && src.t16 === 'bw', JSON.stringify(src));

  // Drop every earlier no-band-name version (one earlier run made some from the wrong source), then rebuild all.
  await ev(() => {
    const p = window.__flyer.useProject.getState();
    window.__flyer.useProject.setState({ variants: p.variants.filter((v) => !v.recipe?.style.hideBandName) });
  });
  await ev(() => { const p = window.__flyer.useProject.getState(); return window.__flyer.actions.applyShow(p.show, [], 'edit'); });
  await page.waitForFunction(() => !document.querySelector('.gallery .busy'), { timeout: 300000 });

  const out = [];
  for (const [card, list] of Object.entries(WANT)) {
    out.push({ name: `${card}-original`, id: src[card] });
    for (const [suffix, treatment] of list) {
      const n = await ev(() => window.__flyer.useProject.getState().variants.length);
      await page.click(`.card[data-variant="${src[card]}"] [title^="Variations"]`);
      await page.waitForSelector('[data-testid=variations-menu]');
      await page.click(`[data-testid=variations-menu] [data-treatment="${treatment}"]`);
      await page.click('[data-testid=variations-menu] [data-band="none"]');
      await page.click('[data-testid=variations-menu] .var-create');
      await page.waitForFunction((k) => window.__flyer.useProject.getState().variants.length === k + 1, { timeout: 60000 }, n);
      const id = await ev(({ s, t }) => {
        const vs = window.__flyer.useProject.getState().variants;
        const seed = vs.find((v) => v.id === s).recipe.seed;
        return vs.find((v) => v.recipe?.seed === seed && v.recipe.style.hideBandName && v.recipe.style.treatment === t)?.id;
      }, { s: src[card], t: treatment });
      out.push({ name: `${card}-${suffix}`, id });
    }
  }

  const pngs = await ev(async (list) => {
    const { useProject, pngOf: renderPng } = window.__flyer;
    const vs = useProject.getState().variants;
    const res = [];
    for (const { name, id } of list) {
      const v = vs.find((x) => x.id === id);
      if (!v) { res.push({ name, missing: true }); continue; }
      const buf = new Uint8Array(await (await renderPng(v.doc)).arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const st = v.recipe.style;
      res.push({ name, desc: `${st.treatment}${st.useLogo ? '+logo' : ''}${st.hideBandName ? '+noband' : ''}`, band: v.doc.elements.some((e) => e.bind === 'headliner'), data: btoa(s) });
    }
    return res;
  }, out);
  check('every version found', pngs.every((p) => !p.missing), pngs.filter((p) => p.missing).map((p) => p.name).join(','));
  check('no band name on the no-logo versions', pngs.filter((p) => p.name.includes('no-logo')).every((p) => !p.band));
  const locked = [];
  for (const p of pngs.filter((x) => !x.missing)) {
    try {
      fs.writeFileSync(path.join(DIR, `${p.name}.png`), Buffer.from(p.data, 'base64'));
    } catch {
      locked.push(p.name); // open in another program: leave it alone
    }
  }
  if (locked.length) console.log(`NOTE skipped (file in use): ${locked.join(', ')}`);
  check('rendered', true, pngs.map((p) => `${p.name}:${p.desc}`).join(' '));

  const before = await ev(() => window.__blobs.length);
  await ev(() => window.__flyer.actions.save());
  await page.waitForFunction((k) => window.__blobs.slice(k).some(({ b }) => b.type === 'application/json'), { timeout: 60000 }, before);
  fs.writeFileSync(FILE, await ev(async (k) => window.__blobs.slice(k).find(({ b }) => b.type === 'application/json').b.text(), before));
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  return failed();
}
