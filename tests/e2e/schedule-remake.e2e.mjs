/**
 * Re-renders the three BRAILLE schedule images the user picked (2026-12-12 designs: black & white photo, plain
 * black, black itinerary; Bebas Neue + Arial), fast: no flyer batch. CHECK=1 uses the old order and doors time, to
 * compare with the originals; otherwise the order of 2026-12-18.
 *   node tests/e2e/run.mjs schedule-remake      → output/schedules-2026-12-18/   (CHECK=1 → bench/tmp/sched/)
 */
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, ROOT } from './lib.mjs';

const SHOW = path.join(ROOT, 'reference/test-shows/braille');
const OLD = !!process.env.CHECK;
const OUT = OLD ? path.join(ROOT, 'bench/tmp/sched') : path.join(SHOW, 'output/schedules-2026-12-18');
const ORDER = OLD ? ['Dependientes', 'Punkis', 'Funeral Hymn'] : ['Punkis', 'Funeral Hymn', 'Dependientes'];
const SLOTS = [['20:00', '20:35'], ['20:50', '21:25'], ['21:40', '22:15'], ['22:30', '23:00'], ['23:15', '23:50'], ['00:05', '00:40']];
const ACTS = [...ORDER, 'BRAILLE', '213 Quintas', 'Imperio'];
const ORIGIN = { 'Funeral Hymn': 'Altamira', Imperio: 'Monclova' };

export default async function () {
  const src = path.join(SHOW, 'source');
  const logo = fs.readdirSync(src).find((f) => /logo/i.test(f));
  const read = (f) => fs.readFileSync(path.join(src, f)).toString('base64');
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  const files = await page.evaluate(async ({ photo64, logo64, ACTS, SLOTS, ORIGIN, doors }) => {
    const f = window.__flyer;
    const file = (b, n) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: 'image/jpeg' });
    const photo = await f.importImage(file(photo64, 'photo.jpg'));
    const raw = await f.importImage(file(logo64, 'logo.jpg'));
    const logo = (await f.clean.cleanLogo(raw)) ?? raw; // as Show details does
    const runningOrder = ACTS.flatMap((name, i) => [
      { name, start: SLOTS[i][0], end: SLOTS[i][1], crew: false },
      i < 5 ? { name: `Cambio de escenario ${i + 1}`, start: SLOTS[i][1], end: SLOTS[i + 1][0], crew: true } : { name: 'Margen de seguridad / cierre', start: '00:40', end: '01:00', crew: true },
    ]);
    const at = (n) => SLOTS[ACTS.indexOf(n)];
    const show = {
      ...f.useProject.getState().show,
      language: 'es-MX', eventName: 'Braille y amigos', date: '2027-01-16', doorsTime: doors, venue: 'Nodriza Estudio',
      address: 'C. Mariano Matamoros 534, Centro', city: 'Monterrey', state: 'N.L.', headliner: 'BRAILLE', bandLogoId: logo.id,
      headlinerStart: at('BRAILLE')[0], headlinerEnd: at('BRAILLE')[1],
      support: ACTS.filter((n) => n !== 'BRAILLE').map((name) => ({ name, origin: ORIGIN[name] ?? '', start: at(name)[0], end: at(name)[1] })),
      runningOrder, bandNotes: 'Load-in 7:00 PM · Backline compartido', photoIds: [photo.id],
    };
    const assets = { [photo.id]: photo, [logo.id]: logo };
    f.useProject.setState({ show, assets });
    const env = { ...(await f.buildEnv()), presetId: 'ig-3x4' };
    env.fontPairs = [{ id: 'condensed', kind: 'condensed', display: { family: 'Bebas Neue', weight: 400 }, meta: { family: 'Arial', weight: 700 }, note: { family: 'Arial', weight: 400 } }];
    const style = { fontPairId: 'condensed', bg: '#000000', fg: '#ffffff', accent: '#c7c7c7', treatment: 'bw', placement: 'full', align: 'center', density: 'full', useLogo: true, hideBandName: false, finish: 'clean' };
    const out = {};
    for (const [name, templateId, backdrop, accent] of [['horarios-foto-bn', 'settimes', 'split', '#c7c7c7'], ['horarios-negro', 'settimes', 'plain', '#c7c7c7'], ['itinerario-negro', 'runsheet', 'black', '#cccccc']]) {
      const doc = f.buildFlyer({ templateId, photoId: photo.id, seed: 1, style: { ...style, accent, backdrop } }, show, assets, env);
      const u = new Uint8Array(await (await f.renderPng(doc)).arrayBuffer());
      let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      out[name] = { png: btoa(s), photo: doc.elements.find((e) => e.bind === 'mainPhoto'), overlaps: f.blockOverlaps(doc).length };
    }
    return out;
  }, { photo64: read('759408887_122249415026263383_6239068862061515345_n.jpg'), logo64: read(logo), ACTS, SLOTS, ORIGIN, doors: OLD ? '19:30' : '20:00' });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [n, r] of Object.entries(files)) {
    fs.writeFileSync(path.join(OUT, `${n}.png`), Buffer.from(r.png, 'base64'));
    console.log(n, 'overlaps', r.overlaps, r.photo ? JSON.stringify({ crop: r.photo.crop, grayscale: r.photo.grayscale, contrast: r.photo.contrast, levels: r.photo.levels, finish: r.photo.finish }) : '');
  }
  if (errors.length) console.log('page errors', errors.slice(0, 3));
  await browser.close();
  return errors.length ? 1 : 0;
}
