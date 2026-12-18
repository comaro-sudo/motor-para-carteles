/**
 * U0 of docs/plans/performance/rust-ui-port-plan.md: are the Rust renders (thumbs.rs) pixel-identical to Konva's?
 * Inside the release exe: opens a BRAILLE project with embedded photos, picks 60 flyers across layouts,
 * exports them full size with the native path (PNG, lossless) and renders the same docs with Konva
 * (`renderPng`), then compares the decoded pixels. Writes diff images of the 6 worst to
 * reference/test-shows/braille/output/u0-diffs/ and a summary JSON to bench/results/.
 *
 *   npx tauri build --no-bundle
 *   node scripts/bench/u0-render-identity.mjs
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
// The newest BRAILLE project that embeds its photos (output/braille.flyer may be the user's own desktop save).
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!project) throw new Error('no BRAILLE project with embedded photos in output/ (run npm run test:e2e:braille)');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-u0-'));
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
  stdio: 'ignore',
});
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
  const picked = await page.evaluate(async (json) => {
    const f = window.__flyer;
    await f.openFromJson('braille.flyer', json);
    const vs = f.useProject.getState().variants.filter((v) => v.recipe);
    // 60 flyers spread over the list (all layouts, colour/dark/grain/mirrored mixed in).
    const step = Math.max(1, Math.floor(vs.length / 60));
    window.__u0 = vs.filter((_, i) => i % step === 0).slice(0, 60);
    const ids = new Set();
    for (const v of window.__u0) for (const el of v.doc.elements) if (el.type === 'image' && el.visible) { ids.add(el.assetId); if (el.cutout?.maskId) ids.add(el.cutout.maskId); }
    await Promise.all([...ids].map(async (id) => { const b = f.ab.getBlob(id); if (b && b.type !== 'image/svg+xml') await f.ab.exportCacheAsset(id, b); }));
    const fallback = await f.ab.exportBatchPngsNative(window.__u0.map((v, i) => ({ fileName: `u0-${String(i).padStart(2, '0')}.png`, doc: v.doc })));
    await f.ab.exportClearCache();
    return { n: window.__u0.length, fallback, layouts: window.__u0.map((v) => v.recipe.templateId) };
  }, fs.readFileSync(project, 'utf8'));
  console.log(`${picked.n} flyers from ${path.relative(ROOT, project)}; Konva fallbacks in the native export: ${picked.fallback.length}`);

  const rows = [];
  for (let i = 0; i < picked.n; i++) {
    if (picked.fallback.includes(i)) continue;
    const file = path.join(tmp, `u0-${String(i).padStart(2, '0')}.png`);
    const r = await page.evaluate(async (i, b64) => {
      const f = window.__flyer;
      const v = window.__u0[i];
      const pixels = async (blob) => {
        const bmp = await createImageBitmap(blob);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0);
        return { w: bmp.width, h: bmp.height, d: g.getImageData(0, 0, bmp.width, bmp.height).data };
      };
      const nat = await pixels(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const kon = await pixels(await f.renderPng(v.doc));
      if (nat.w !== kon.w || nat.h !== kon.h) return { i, size: `${nat.w}×${nat.h} vs ${kon.w}×${kon.h}` };
      let diffPx = 0, max = 0, sum = 0;
      const heat = new Uint8ClampedArray(nat.d.length);
      for (let p = 0; p < nat.d.length; p += 4) {
        const d = Math.max(Math.abs(nat.d[p] - kon.d[p]), Math.abs(nat.d[p + 1] - kon.d[p + 1]), Math.abs(nat.d[p + 2] - kon.d[p + 2]));
        if (d) diffPx++;
        max = Math.max(max, d);
        sum += d;
        const g = Math.round((kon.d[p] + kon.d[p + 1] + kon.d[p + 2]) / 12);
        heat[p] = d ? Math.min(255, 80 + d * 4) : g;
        heat[p + 1] = d ? 0 : g;
        heat[p + 2] = d ? 0 : g;
        heat[p + 3] = 255;
      }
      const n = nat.d.length / 4;
      window.__u0heat ??= {};
      window.__u0heat[i] = { w: nat.w, h: nat.h, heat };
      return { i, layout: v.recipe.templateId, identical: diffPx === 0, diffShare: +(diffPx / n).toFixed(5), maxDiff: max, meanDiff: +(sum / n).toFixed(3), over8: 0 };
    }, i, fs.readFileSync(file).toString('base64'));
    rows.push(r);
    process.stdout.write('.');
  }
  console.log();
  // Diff images (red = differing pixels) of the 6 worst, for the user to look at.
  const worst = [...rows].filter((r) => !r.identical && !r.size).sort((a, b) => b.diffShare - a.diffShare).slice(0, 6);
  const diffDir = path.join(outDir, 'u0-diffs');
  fs.mkdirSync(diffDir, { recursive: true });
  for (const r of worst) {
    const b64 = await page.evaluate(async (i) => {
      const { w, h, heat } = window.__u0heat[i];
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d').putImageData(new ImageData(heat, w, h), 0, 0);
      const blob = await c.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let k = 0; k < buf.length; k += 0x8000) s += String.fromCharCode(...buf.subarray(k, k + 0x8000));
      return btoa(s);
    }, r.i);
    fs.writeFileSync(path.join(diffDir, `diff-${String(r.i).padStart(2, '0')}-${r.layout}.png`), Buffer.from(b64, 'base64'));
  }
  const byLayout = {};
  for (const r of rows) {
    const k = r.layout ?? '?';
    byLayout[k] ??= { n: 0, identical: 0 };
    byLayout[k].n++;
    if (r.identical) byLayout[k].identical++;
  }
  const summary = {
    project: path.relative(ROOT, project),
    compared: rows.length,
    fallbacks: picked.fallback.length,
    identical: rows.filter((r) => r.identical).length,
    sizeMismatch: rows.filter((r) => r.size).length,
    medianDiffShare: [...rows].map((r) => r.diffShare ?? 1).sort((a, b) => a - b)[Math.floor(rows.length / 2)],
    worstMaxDiff: Math.max(...rows.map((r) => r.maxDiff ?? 0)),
    byLayout,
    worst,
  };
  console.log(JSON.stringify(summary, null, 2));
  fs.mkdirSync(path.join(ROOT, 'bench/results'), { recursive: true });
  fs.writeFileSync(path.resolve(ROOT, 'bench/results', process.env.BENCH_OUT || `${new Date().toISOString().slice(0, 10)}-${os.arch()}-u0-render.json`), JSON.stringify({ summary, rows }, null, 2));
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
