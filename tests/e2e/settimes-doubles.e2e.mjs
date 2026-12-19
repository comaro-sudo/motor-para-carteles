/**
 * Set-times images without doubled people (docs/plans/mirror/set-times-doubles-plan.md), on every BRAILLE photo: no strip
 * may show a member's copy in mirrored sides, with plain sides (default) or blurred ones (a ◐ Variation).
 *   node tests/e2e/run.mjs settimes-doubles   → output/set-times-doubles-built/ (the photos this changes)
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { check, failed, openBrowser, ROOT } from './lib.mjs';

const SHOW = path.join(ROOT, 'reference/test-shows/braille');
const OUT = path.join(SHOW, 'output/set-times-doubles-built');

export default async function () {
  const src = path.join(SHOW, 'source');
  if (!fs.existsSync(src)) { console.log('SKIP BRAILLE photos not found'); return 0; }
  // The model code, as a script for the page.
  const entry = '\0strip';
  const built = await build({
    root: ROOT, configFile: false, logLevel: 'error',
    plugins: [{ name: 'strip', resolveId: (id) => (id.endsWith('strip-entry') ? entry : null), load: (id) => (id === entry ? `export * from '${ROOT.replaceAll('\\', '/')}/src/model/wholeBandStrip.ts'; export { memberFaces } from '${ROOT.replaceAll('\\', '/')}/src/model/mirror.ts';` : null) }],
    build: { write: false, minify: false, lib: { entry: 'strip-entry', formats: ['iife'], name: '__strip' } },
  });
  const code = [built].flat()[0].output[0].code;
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  await page.evaluate(code + ';window.__strip = __strip;');
  const names = fs.readdirSync(src).filter((f) => /\.(png|jpe?g|webp)$/i.test(f) && !/logo|_mirrors/i.test(f));
  const b64 = (f) => fs.readFileSync(path.join(src, f)).toString('base64');
  const logoName = fs.readdirSync(src).find((f) => /logo/i.test(f));
  await page.evaluate(async (logo64) => {
    const f = window.__flyer;
    window.__file = (b, n) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: 'image/jpeg' });
    const raw = await f.importImage(window.__file(logo64, 'logo.jpg'));
    window.__logo = (await f.clean.cleanLogo(raw)) ?? raw;
  }, b64(logoName));
  fs.mkdirSync(OUT, { recursive: true });
  const all = [];
  const made = [];
  for (const name of names) {
    const r = await page.evaluate(async ({ b, name }) => {
      const f = window.__flyer;
      const { showsSideDoubles, memberFaces } = window.__strip;
      const photo = await f.importImage(window.__file(b, name));
      const logo = window.__logo;
      const acts = [['Punkis', '', '20:00'], ['Funeral Hymn', 'Altamira', '20:50'], ['Dependientes', '', '21:40'], ['213 Quintas', '', '23:15'], ['Imperio', 'Monclova', '00:05']];
      const show = { ...f.useProject.getState().show, language: 'es-MX', headliner: 'BRAILLE', headlinerStart: '22:30', bandLogoId: logo.id, photoIds: [photo.id], support: acts.map(([n, origin, start]) => ({ name: n, origin, start })) };
      const assets = { [photo.id]: photo, [logo.id]: logo };
      f.useProject.setState({ show, assets });
      const env = { ...(await f.buildEnv()), presetId: 'ig-3x4' };
      const style = { fontPairId: env.fontPairs[0].id, bg: photo.analysis?.palette?.[0] ?? '#222222', fg: '#ffffff', accent: '#ffffff', duotone: ['#000000', '#ffffff'], treatment: 'color', placement: 'full', align: 'center', density: 'full', useLogo: true, hideBandName: false, finish: 'clean', backdrop: 'split' };
      style.bg = '#141414';
      const recipe = { templateId: 'settimes', photoId: photo.id, seed: 1, style };
      const a = f.buildFlyer(recipe, show, assets, env);
      const b2 = f.buildFlyer({ ...recipe, style: { ...style, photoSides: 'blur' } }, show, assets, env);
      const main = (d) => d.elements.find((e) => e.bind === 'mainPhoto');
      const faces = memberFaces(photo.analysis?.faces, photo);
      const doubled = [a, b2].some((d) => main(d)?.mirrorPad && showsSideDoubles(main(d).crop, faces));
      const out = { faces: faces.length, width: main(a)?.w, doubled, cut: [a, b2].some((d) => f.cutsFaces(d)), overlaps: f.blockOverlaps(a).length + f.blockOverlaps(b2).length, covers: f.coversFace(a) || f.coversFace(b2) };
      if (!(out.width < 0.999)) return { ...out, sides: b2.elements.some((e) => e.bind === 'photoSides') };
      const enc = async (blob) => { const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
      return { ...out, sides: b2.elements.some((e) => e.bind === 'photoSides'), a: await enc(await f.pngOf(a)), b: await enc(await f.pngOf(b2)) };
    }, { b: b64(name), name });
    console.log(name, JSON.stringify({ ...r, a: undefined, b: undefined }));
    all.push(r);
    if (!r.a) continue;
    const stem = name.replace(/\.\w+$/, '');
    for (const k of ['a', 'b']) fs.writeFileSync(path.join(OUT, `${stem}-${k}.png`), Buffer.from(r[k], 'base64'));
    made.push(r);
  }
  check('no photo shows a member twice', all.length > 0 && all.every((r) => !r.doubled), `${all.length} photos, ${made.length} narrower`);
  check('narrower photos: nobody cut, no overlaps, no face covered; blurred sides there and only there', made.length > 0 && made.every((r) => !r.cut && !r.overlaps && !r.covers) && all.every((r) => r.sides === !!r.a));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
