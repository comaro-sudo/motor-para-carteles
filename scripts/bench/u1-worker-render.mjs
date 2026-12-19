/**
 * Render workers vs the page (docs/plans/performance/rust-ui-port-plan.md §4d–4e), on BRAILLE.
 *   Output: flyers spread over the batch (SAMPLE, default 60), full-size PNG pixels and gallery JPEG bytes, worker vs a
 *   software render on the page (must be identical), and how far both are from today's GPU render.
 *   Speed: every thumbnail and 24 exports: today's path, workers from cold (no photo or font loaded), workers warm;
 *   RUNS interleaved rounds (default 3).
 *   node scripts/bench/u1-worker-render.mjs          in the release exe
 *   WEB=1 …                                           in headless Edge on http://localhost:4173 (vite preview)
 *   ONLY=output | ONLY=speed                          half of it
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, openBrowser, ROOT } from '../../tests/e2e/lib.mjs';

const RUNS = Number(process.env.RUNS) || 3;
const SAMPLE = Number(process.env.SAMPLE) || 60;
const ONLY = process.env.ONLY ?? '';
const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = process.env.PROJECT || ['edges-final', 'faces-final', 'soft-on'].map((d) => path.join(outDir, d, 'braille.flyer')).find((f) => fs.existsSync(f));
let app;
try {
  let ctx;
  if (process.env.WEB) ctx = await openBrowser({ lang: 'es-MX' });
  else {
    app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' }, stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 3000));
    ctx = await attachDesktop();
  }
  const { browser, page } = ctx;
  page.setDefaultTimeout(0);
  await page.waitForFunction(() => !!window.__flyer?.ab?.closeRenderPool, { timeout: 30000 });
  const n = await page.evaluate(async (json) => {
    await window.__flyer.openFromJson('braille.flyer', json);
    await window.__flyer.ab.thumbsIdle?.();
    window.__all = window.__flyer.useProject.getState().variants.filter((v) => v.recipe);
    return window.__all.length;
  }, fs.readFileSync(project, 'utf8'));
  const res = { where: process.env.WEB ? 'edge' : 'exe', project: path.relative(ROOT, project), flyers: n };

  if (ONLY !== 'speed')
    res.output = await page.evaluate(async (SAMPLE) => {
      const f = window.__flyer;
      const all = window.__all;
      const sample = all.filter((_, i) => i % Math.max(1, Math.floor(all.length / SAMPLE)) === 0).slice(0, SAMPLE);
      const px = async (blob) => {
        const b = await createImageBitmap(blob);
        const c = new OffscreenCanvas(b.width, b.height);
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(b, 0, 0);
        return g.getImageData(0, 0, b.width, b.height).data;
      };
      const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());
      const r = { sample: sample.length, png: 0, jpg: 0, notDrawn: 0, differ: [], vsToday: [] };
      for (const v of sample) {
        const [wp, wj] = await Promise.all([f.ab.renderInWorker(v.doc, 1, 'image/png'), f.ab.renderInWorker(v.doc, 320 / v.doc.artboard.width, 'image/jpeg', 0.85)]);
        if (!wp || !wj) { r.notDrawn++; continue; }
        const [w, p, t] = [await px(wp), await px(await f.renderPng(v.doc, true)), await px(await f.renderPng(v.doc))];
        let m = 0, far = 0, sum = 0;
        for (let k = 0; k < w.length; k++) { if (w[k] !== p[k]) m = Math.max(m, Math.abs(w[k] - p[k])); const d = Math.abs(w[k] - t[k]); sum += d; if (d > 8) far++; }
        if (m === 0 && w.length === p.length) r.png++;
        else r.differ.push({ layout: v.recipe.templateId, max: m });
        r.vsToday.push([+(sum / w.length).toFixed(3), +((far / w.length) * 100).toFixed(2)]);
        const pj = Uint8Array.from(atob((await f.renderThumbnail(v.doc, 320, true)).split(',')[1]), (c) => c.charCodeAt(0));
        const j = await bytes(wj);
        if (j.length === pj.length && j.every((x, k) => x === pj[k])) r.jpg++;
      }
      const med = (k) => r.vsToday.map((x) => x[k]).sort((a, b) => a - b)[r.vsToday.length >> 1];
      return { ...r, differ: r.differ.slice(0, 8), vsToday: { medianMeanDiff: med(0), medianPctOver8: med(1), worstMeanDiff: Math.max(...r.vsToday.map((x) => x[0])) } };
    }, SAMPLE);

  if (ONLY !== 'output') {
    res.speed = { thumbsToday: [], thumbsCold: [], thumbsWarm: [], exportToday: [], exportWorkers: [] };
    for (let i = 0; i < RUNS; i++) {
      const t = await page.evaluate(async () => {
        const f = window.__flyer;
        const all = window.__all;
        const time = async (fn) => { const t0 = performance.now(); await fn(); return Math.round(performance.now() - t0); };
        const thumb = (v) => f.ab.renderInWorker(v.doc, 320 / v.doc.artboard.width, 'image/jpeg', 0.85);
        // A steady number waiting, as the app's thumbnail queue does.
        const pooled = async (list, fn, at) => { const q = [...list]; await Promise.all(Array.from({ length: at }, async () => { while (q.length) await fn(q.shift()); })); };
        const some = all.filter((_, i) => i % Math.floor(all.length / 24) === 0).slice(0, 24);
        const out = {};
        out.thumbsToday = await time(async () => { for (const v of all) await f.renderThumbnail(v.doc, 320); });
        f.ab.closeRenderPool();
        out.thumbsCold = await time(() => pooled(all, thumb, 18));
        out.thumbsWarm = await time(() => pooled(all, thumb, 18));
        out.exportToday = await time(async () => { for (const v of some) await f.renderPng(v.doc); });
        out.exportWorkers = await time(() => pooled(some, (v) => f.ab.renderInWorker(v.doc, 1, 'image/png'), 18));
        return out;
      });
      for (const k of Object.keys(res.speed)) res.speed[k].push(t[k]);
      console.log(`round ${i + 1}`, JSON.stringify(t));
    }
  }
  console.log(JSON.stringify(res, null, 1));
  const name = process.env.BENCH_OUT || `${new Date().toISOString().slice(0, 10)}-${os.arch()}-u1-worker-render${process.env.WEB ? '-edge' : ''}.json`;
  fs.writeFileSync(path.resolve(ROOT, 'bench/results', name), JSON.stringify(res, null, 2));
  await (process.env.WEB ? browser.close() : browser.disconnect());
} finally {
  if (app)
    try {
      execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      /* gone */
    }
}
