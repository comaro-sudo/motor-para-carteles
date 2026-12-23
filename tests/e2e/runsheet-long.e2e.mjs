/**
 * Running order for the bands on long schedules (band-schedule-plan.md "Format"): festivals with 12, 16 and 20
 * bands, one column vs two (`setRunsheetColumns`, on by default since 2026-12-23). Writes before/after images to
 * reference/test-shows/braille/output/runsheet-long-<date>/ for review (a new folder; nothing else is touched).
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, failed, openBrowser, ROOT } from './lib.mjs';

const OUT = path.join(ROOT, 'reference/test-shows/braille/output', `runsheet-long-${new Date().toISOString().slice(0, 10)}`);
// Band names of different lengths, as on real festival bills.
const NAMES = ['Punkis', 'Funeral Hymn', 'Dependientes', '213 Quintas', 'Imperio', 'Los Malditos Recuerdos', 'Ruido Blanco', 'Coyote Negro', 'Sangre de Barrio', 'La Última Ronda', 'Pólvora', 'Hermanos del Asfalto', 'Cenizas', 'Voltaje', 'Tierra Quemada', 'Los Perros del Mal', 'Neón', 'Grito Seco', 'Caos Organizado'];

export default async function () {
  const { browser, page, errors } = await openBrowser({ lang: 'es-MX' });
  fs.mkdirSync(OUT, { recursive: true });
  const rows = [];
  for (const n of [12, 16, 20]) {
    for (const two of [false, true]) {
      const r = await page.evaluate(async (n, two, NAMES) => {
        const f = window.__flyer;
        const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        // Sets of 30 minutes with 10-minute changes from 3:00 PM; the headliner plays last.
        const support = NAMES.slice(0, n - 1).map((name, i) => ({ name, origin: '', start: hm(15 * 60 + i * 40), end: hm(15 * 60 + i * 40 + 30) }));
        const t = 15 * 60 + (n - 1) * 40;
        const st = f.useProject.getState();
        f.useProject.setState({
          variants: [],
          show: { ...st.show, headliner: 'BRAILLE', headlinerStart: hm(t), headlinerEnd: hm(t + 45), support, runningOrder: undefined, eventName: 'Festival de Invierno', date: '2027-01-16', venue: 'Nodriza Estudio', city: 'Monterrey', state: 'N.L.', doorsTime: '14:30', bandNotes: 'Load-in 2:00 PM · Backline compartido' },
        });
        f.setRunsheetColumns(two);
        await f.actions.makeRunsheet();
        const v = f.useProject.getState().variants.find((x) => x.recipe?.templateId === 'runsheet' && x.recipe.style.backdrop === 'black');
        const H = v.doc.artboard.height;
        const texts = v.doc.elements.filter((e) => e.type === 'text');
        const px = (re) => Math.round(Math.min(...texts.filter((e) => re.test(e.bind ?? '')).map((e) => e.fontSize * H)));
        const acts = texts.filter((e) => /^runAct:/.test(e.bind ?? ''));
        const buf = new Uint8Array(await (await f.pngOf(v.doc)).arrayBuffer());
        let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        f.setRunsheetColumns(true);
        return {
          n,
          two,
          rows: acts.length,
          columns: acts.some((e) => e.x > 0.5) ? 2 : 1,
          bandPx: px(/^runAct:/),
          timePx: px(/^runTime:/),
          overlaps: f.blockOverlaps(v.doc).length,
          png: btoa(s),
        };
      }, n, two, NAMES);
      fs.writeFileSync(path.join(OUT, `${n}-bands-${two ? 'two-columns' : 'one-column'}.png`), Buffer.from(r.png, 'base64'));
      delete r.png;
      rows.push(r);
    }
  }
  console.log(JSON.stringify(rows));
  const get = (n, two) => rows.find((r) => r.n === n && r.two === two);
  check('long running orders: one column with the switch off', rows.filter((r) => !r.two).every((r) => r.columns === 1), '');
  check('two columns for 16 and 20 bands, with bigger text', [16, 20].every((n) => get(n, true).columns === 2 && get(n, true).timePx > get(n, false).timePx), rows.filter((r) => r.two).map((r) => `${r.n}: ${r.columns} col, times ${r.timePx} px (one column ${get(r.n, false).timePx} px)`).join(' · '));
  check('every row drawn, no overlapping text', rows.every((r) => r.rows === 2 * r.n - 1 && r.overlaps === 0), rows.map((r) => `${r.n}/${r.two ? 2 : 1}: ${r.rows} rows, ${r.overlaps} overlaps`).join(' · '));
  check('wrote the review images', fs.readdirSync(OUT).filter((x) => x.endsWith('.png')).length >= 6, OUT);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  return failed();
}
