/**
 * U1 option B (docs/plans/performance/rust-ui-port-plan.md): the editor's own Konva drawing code in a pool
 * of Web Workers vs on the page, inside the release exe on BRAILLE.
 *   Output: 60 flyers as full-size PNG (decoded pixels compared) and as gallery JPEG thumbnails (bytes compared).
 *   Speed: every flyer's thumbnail, page (one after another, as today) vs the worker pool (in parallel);
 *   RUNS interleaved rounds (default 3).
 *   node scripts/bench/u1-worker-render.mjs
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const RUNS = Number(process.env.RUNS) || 3;
const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' },
  stdio: 'ignore',
});
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab?.renderInWorker, { timeout: 30000 });
  const res = await page.evaluate(async (json, RUNS, bitmapOpts) => {
    const f = window.__flyer;
    if (bitmapOpts) f.ab.setBitmapOptions(JSON.parse(bitmapOpts));
    await f.openFromJson('braille.flyer', json);
    const all = f.useProject.getState().variants.filter((v) => v.recipe);
    const step = Math.max(1, Math.floor(all.length / 60));
    const sample = all.filter((_, i) => i % step === 0).slice(0, 60);
    const pixels = async (blob) => {
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0);
      return g.getImageData(0, 0, bmp.width, bmp.height).data;
    };
    const b64 = async (blob) => {
      const u = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode(...u.subarray(k, k + 0x8000));
      return btoa(s);
    };
    // Output: full-size PNG pixels and thumbnail JPEG bytes.
    let pngSame = 0, jpgSame = 0, nulls = 0, maxDiff = 0;
    const differ = [];
    for (const [i, v] of sample.entries()) {
      const wPng = await f.ab.renderInWorker(v.doc, 1, 'image/png');
      const wJpg = await f.ab.renderInWorker(v.doc, 320 / v.doc.artboard.width, 'image/jpeg', 0.85);
      if (!wPng || !wJpg) { nulls++; continue; }
      const a = await pixels(await f.renderPng(v.doc, true)); // page, software canvases
      const b = await pixels(wPng);
      let d = 0, m = 0;
      for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) { d++; m = Math.max(m, Math.abs(a[k] - b[k])); }
      if (d === 0 && a.length === b.length) pngSame++;
      else differ.push({ i, layout: v.recipe.templateId, differingValues: d, maxDiff: m });
      maxDiff = Math.max(maxDiff, m);
      const pageThumb = (await f.renderThumbnail(v.doc, 320, true)).split(',')[1];
      if (pageThumb === (await b64(wJpg))) jpgSame++;
    }
    // Speed: every flyer's thumbnail, interleaved rounds.
    const timesPage = [], timesPageSoftware = [], timesWorkers = [];
    for (let r = 0; r < RUNS; r++) {
      let t0 = performance.now();
      for (const v of all) await f.renderThumbnail(v.doc, 320);
      timesPage.push(Math.round(performance.now() - t0));
      t0 = performance.now();
      for (const v of all) await f.renderThumbnail(v.doc, 320, true);
      timesPageSoftware.push(Math.round(performance.now() - t0));
      t0 = performance.now();
      await Promise.all(all.map((v) => f.ab.renderInWorker(v.doc, 320 / v.doc.artboard.width, 'image/jpeg', 0.85)));
      timesWorkers.push(Math.round(performance.now() - t0));
    }
    return { sample: sample.length, pngSame, jpgSame, nulls, maxDiff, differ: differ.slice(0, 8), thumbs: all.length, timesPage, timesPageSoftware, timesWorkers };
  }, fs.readFileSync(project, 'utf8'), RUNS, process.env.BITMAP_OPTS ?? '');
  console.log(JSON.stringify(res, null, 2));
  fs.mkdirSync(path.join(ROOT, 'bench/results'), { recursive: true });
  fs.writeFileSync(path.resolve(ROOT, 'bench/results', process.env.BENCH_OUT || `${new Date().toISOString().slice(0, 10)}-${os.arch()}-u1-worker-render.json`), JSON.stringify({ project: path.relative(ROOT, project), ...res }, null, 2));
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
}
