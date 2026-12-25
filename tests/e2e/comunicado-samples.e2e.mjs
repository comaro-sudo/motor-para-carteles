/**
 * Comunicado samples for review before wiring (docs/plans/flyers/comunicado-plan.md, step 2): BRAILLE's statement
 * (reference/test-shows/braille/comunicado.md) on BRAILLE's photos and logo, every backdrop (letter, photo behind,
 * split) in 3:4 and 9:16, plus a longer statement that needs a 2–3 slide carousel. Checks each image: the text word
 * for word, nothing covering a face, no blocks overlapping, no photo cutting a member.
 *   node tests/e2e/run.mjs comunicado-samples   → output/comunicado-<date>/ (PNGs + sheet.png)
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { check, failed, openBrowser, ROOT } from './lib.mjs';

const SHOW = path.join(ROOT, 'reference/test-shows/braille');
const OUT = path.join(SHOW, 'output', `comunicado-${new Date().toLocaleDateString('sv')}`);

/** A longer statement in the same voice, to show the carousel (made up for the sample; not the band's words). */
const LONG_EXTRA = [
  'Este año fue muy intenso para nosotros. Tocamos en ciudades que nunca imaginamos visitar, conocimos a bandas increíbles y, sobre todo, a ustedes, que llenaron cada lugar con su energía.',
  'También fue un año de aprender a parar. Después de muchos meses en la carretera, sentimos que necesitamos tiempo para escribir, grabar con calma y estar con nuestras familias.',
  'Por eso, después del 16 de enero vamos a tomarnos una pausa. No es una despedida: es un descanso para regresar con más ganas y con música nueva que ya estamos preparando.',
  'Gracias a cada persona que compró un disco, una playera o un boleto, que compartió una canción o que nos escribió un mensaje. Todo eso nos sostuvo.',
];

export default async function () {
  const src = path.join(SHOW, 'source');
  const textFile = path.join(SHOW, 'comunicado.md');
  if (!fs.existsSync(src) || !fs.existsSync(textFile)) { console.log('SKIP BRAILLE photos or comunicado.md not found'); return 0; }
  const text = fs.readFileSync(textFile, 'utf8');
  const [head, ...rest] = text.trim().split(/\n\s*\n/);
  const signOff = rest.pop();
  const longText = [head, ...rest, ...LONG_EXTRA, signOff].join('\n\n');

  // The generator's recipe maker, as a script for the page.
  const entry = '\0com';
  const r = ROOT.replaceAll('\\', '/');
  const built = await build({
    root: ROOT, configFile: false, logLevel: 'error',
    plugins: [{ name: 'com', resolveId: (id) => (id.endsWith('com-entry') ? entry : null), load: (id) => (id === entry ? `export { comunicadoRecipes } from '${r}/src/model/generator.ts'; export { parseComunicado } from '${r}/src/model/comunicado.ts';` : null) }],
    build: { write: false, minify: false, lib: { entry: 'com-entry', formats: ['iife'], name: '__com' } },
  });
  const code = [built].flat()[0].output[0].code;
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  await page.evaluate(code + ';window.__com = __com;');

  const names = fs.readdirSync(src).filter((f) => /^braille-.*\.(png|jpe?g|webp)$/i.test(f) && !/logo|_mirrors/i.test(f)); // the band's own photos, as in its photo list
  const logoName = fs.readdirSync(src).find((f) => /logo/i.test(f));
  const b64 = (f) => fs.readFileSync(path.join(src, f)).toString('base64');
  await page.evaluate(() => {
    window.__file = (b, n) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: /\.png$/i.test(n) ? 'image/png' : 'image/jpeg' });
    window.__photos = [];
  });
  await page.evaluate(async (logo64, name) => {
    const f = window.__flyer;
    const raw = await f.importImage(window.__file(logo64, name));
    window.__logo = (await f.clean.cleanLogo(raw)) ?? raw;
  }, b64(logoName), logoName);
  for (const name of names) await page.evaluate(async (b, n) => window.__photos.push(await window.__flyer.importImage(window.__file(b, n))), b64(name), name);
  console.log(`imported ${names.length} photos + logo`);

  fs.mkdirSync(OUT, { recursive: true });
  const sets = [
    { tag: 'braille', text, portrait916: true },
    { tag: 'long', text: longText, portrait916: false },
  ];
  const rows = [];
  for (const set of sets) {
    const res = await page.evaluate(async (set) => {
      const f = window.__flyer;
      const photos = window.__photos;
      const logo = window.__logo;
      const show = { ...f.useProject.getState().show, language: 'es-MX', headliner: 'BRAILLE', bandLogoId: logo.id, photoIds: photos.map((p) => p.id), comunicado: set.text, batch: { twins: true, dark: true, noBand: true, portrait916: set.portrait916 } };
      const assets = Object.fromEntries([...photos, logo].map((a) => [a.id, a]));
      f.useProject.setState({ show, assets });
      const env = { ...(await f.buildEnv()), presetId: 'ig-3x4' };
      let recipes = window.__com.comunicadoRecipes({ show, assets, env, seed: 7 });
      // The long text: one photo is enough to show the carousel in each backdrop.
      if (set.tag === 'long') recipes = recipes.filter((x) => x.photoId === recipes[0].photoId);
      const parsed = window.__com.parseComunicado(set.text);
      const enc = async (blob) => { const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
      const out = [];
      const words = [];
      for (const recipe of recipes) {
        const doc = f.buildFlyer(recipe, show, assets, env);
        for (const e of doc.elements) if (e.bind?.startsWith('comPara:')) words.push([`${recipe.photoId}|${recipe.style.backdrop}|${recipe.format ?? 'ig-3x4'}`, +e.bind.split(':')[1], e.text]);
        const photoName = photos.find((p) => p.id === recipe.photoId)?.name ?? 'photo';
        const mark = doc.elements.find((e) => e.bind === 'comSlide');
        const body = doc.elements.find((e) => e.bind?.startsWith('comPara:'));
        out.push({
          name: `${set.tag}-${photoName.replace(/\.\w+$/, '')}-${recipe.style.backdrop}-${recipe.format === 'portrait-9x16' ? '9x16' : '3x4'}${mark ? `-${mark.text.replace('/', 'of')}` : ''}`,
          bodyPx: body ? Math.round(body.fontSize * doc.artboard.width * 10) / 10 : 0,
          covers: f.coversFace(doc),
          overlaps: f.blockOverlaps(doc).length,
          cut: !!f.cutsFaces(doc),
          png: await enc(await f.pngOf(doc)),
        });
      }
      // Word for word: every paragraph of the text appears, unchanged, once per (photo, backdrop, format).
      const groups = new Map();
      for (const [g, i, t] of words) groups.set(g, [...(groups.get(g) ?? []), [i, t]]);
      const exact = [...groups.values()].every((ps) => JSON.stringify(ps.sort((a, b) => a[0] - b[0]).map((p) => p[1])) === JSON.stringify(parsed.paragraphs));
      return { out, exact, groups: groups.size };
    }, set);
    for (const o of res.out) {
      fs.writeFileSync(path.join(OUT, `${o.name}.png`), Buffer.from(o.png, 'base64'));
      console.log(JSON.stringify({ ...o, png: undefined }));
      rows.push(o);
    }
    check(`${set.tag}: every paragraph word for word in every image set`, res.exact && res.groups > 0, `${res.groups} sets`);
  }
  check('no text over a face, no overlapping blocks, no member cut', rows.length > 0 && rows.every((o) => !o.covers && !o.overlaps && !o.cut), rows.filter((o) => o.covers || o.overlaps || o.cut).map((o) => o.name).join(', '));
  check('body text never below the phone minimum (~30 px at 1080)', rows.every((o) => o.bodyPx >= 30), rows.filter((o) => o.bodyPx < 30).map((o) => `${o.name} ${o.bodyPx}`).join(', '));

  // A contact sheet, drawn in the page: 3:4 and 9:16 thumbnails, 300 px wide, with their names.
  const sheet = await page.evaluate(async (items) => {
    const imgs = await Promise.all(items.map((it) => createImageBitmap(new Blob([Uint8Array.from(atob(it.png), (c) => c.charCodeAt(0))], { type: 'image/png' }))));
    const W = 300, cols = 6, pad = 14, label = 34;
    const cells = imgs.map((im) => ({ w: W, h: Math.round((im.height / im.width) * W) }));
    const rowsH = [];
    for (let i = 0; i < cells.length; i += cols) rowsH.push(Math.max(...cells.slice(i, i + cols).map((c) => c.h)) + label);
    const c = new OffscreenCanvas(cols * (W + pad) + pad, rowsH.reduce((a, b) => a + b + pad, pad));
    const g = c.getContext('2d');
    g.fillStyle = '#e9e9e9';
    g.fillRect(0, 0, c.width, c.height);
    let y = pad;
    for (let r = 0; r < rowsH.length; r++) {
      for (let k = 0; k < cols; k++) {
        const i = r * cols + k;
        if (i >= imgs.length) break;
        const x = pad + k * (W + pad);
        g.drawImage(imgs[i], x, y, cells[i].w, cells[i].h);
        g.fillStyle = '#222';
        g.font = '13px Segoe UI, Arial';
        g.fillText(items[i].name, x, y + cells[i].h + 18, W);
      }
      y += rowsH[r] + pad;
    }
    const blob = await c.convertToBlob({ type: 'image/png' });
    const u = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
  }, rows.map((o) => ({ name: o.name, png: o.png })));
  fs.writeFileSync(path.join(OUT, 'sheet.png'), Buffer.from(sheet, 'base64'));
  console.log(`wrote ${rows.length} images + sheet.png to ${OUT}`);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
