/**
 * N1 helper (docs/plans/platform/native-ui-plan.md): runs canvas call traces (the format n1-replay.mjs records)
 * both in WebView2, calling the real 2D canvas, and in Skia (flyer-render-replay), and compares the final pixels.
 * For cutting a flyer's trace down to the call that differs, and for stability test S4 (§7): on n1-replay.mjs's own
 * traces (bench/tmp/n1/replay-<width>/flyer-XX.json) it also says whether the browser replay equals the real render (`realRender`).
 *
 *   node scripts/bench/n1-trace-run.mjs <trace.json>...     # bitmaps are read from the trace's folder (bm-<key>.png)
 */
import { execFileSync, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

// Skia built from source like Chromium (native-ui-plan.md §6) when there; N1_PREBUILT=1 uses the skia-safe prebuilt.
// Skia built from source like Chromium (`npm run skia`, into target/skia-src); N1_PREBUILT=1: skia-safe's prebuilt.
const SRC_REPLAY = path.join(ROOT, 'target/skia-src/release/flyer-render-replay.exe');
const REPLAY = !process.env.N1_PREBUILT && fs.existsSync(SRC_REPLAY) ? SRC_REPLAY : path.join(ROOT, 'crates/flyer-render/target/release/flyer-render-replay.exe');
const files = process.argv.slice(2);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-n1t-'));
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
  stdio: 'ignore',
});
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer, { timeout: 30000 });
  // READ_CHECKS=1: read the canvas back at each 'check', as the recording run did.
  if (process.env.READ_CHECKS) await page.evaluate(() => (window.__n1readChecks = true));
  // WARM=1: open the BRAILLE project and render one flyer first, so the page is in the state a real render leaves.
  if (process.env.WARM) {
    const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
    const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
      .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    await page.evaluate(async (json) => {
      const f = window.__flyer;
      await f.openFromJson('braille.flyer', json);
      const v = f.useProject.getState().variants.filter((x) => x.recipe)[0];
      await f.renderThumbnail(v.doc, 320, true);
      await f.renderThumbnail(v.doc, 320, true);
    }, fs.readFileSync(project, 'utf8'));
  }
  for (const file of files) {
    const trace = JSON.parse(fs.readFileSync(file, 'utf8'));
    const dir = path.dirname(file);
    const keys = [...new Set(JSON.stringify(trace.ops).match(/"bitmap":"[^"]+"/g) ?? [])].map((s) => s.slice(10, -1));
    const pngs = Object.fromEntries(keys.map((k) => [k, fs.readFileSync(path.join(dir, `bm-${k}.png`)).toString('base64')]));
    const b64 = await page.evaluate(
      async (trace, pngs) => {
        const bitmaps = {};
        for (const [k, b] of Object.entries(pngs)) bitmaps[k] = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: 'image/png' }));
        const blobs = trace.blobs.map((b) => Uint8ClampedArray.from(atob(b), (c) => c.charCodeAt(0)));
        const canvases = {};
        const grads = {};
        const ctx = {};
        let out = null;
        const arg = (a) => {
          if (a && typeof a === 'object') {
            if ('canvas' in a) return canvases[a.canvas];
            if ('bitmap' in a) return bitmaps[a.bitmap];
            if ('grad' in a) return grads[a.grad];
            if ('imagedata' in a) return new ImageData(blobs[a.imagedata], a.w, a.h);
          }
          return a === null ? undefined : a;
        };
        for (const op of trace.ops) {
          if (op[0] === 'canvas') {
            const c = document.createElement('canvas');
            c.width = op[2];
            c.height = op[3];
            canvases[op[1]] = c;
            ctx[op[1]] = c.getContext('2d', { willReadFrequently: true });
            if (op[4] !== null && op[4] !== undefined) ctx[op[1]].putImageData(new ImageData(blobs[op[4]], op[2], op[3]), 0, 0);
            continue;
          }
          const [id, name, ...a] = op;
          if (name === 'addColorStop') grads[a[0]].addColorStop(a[1], a[2]);
          else if (name === 'getContext') continue;
          else if (name === 'check') {
            if (window.__n1readChecks) ctx[id].getImageData(0, 0, canvases[id].width, canvases[id].height);
          }
          else if (name === 'size') canvases[id][a[0]] = a[1];
          else if (name === 'set') ctx[id][a[0]] = arg(a[1]);
          else if (name === 'final') {
            const c = canvases[id];
            out = ctx[id].getImageData(0, 0, c.width, c.height).data;
          } else if (name === 'createLinearGradient') grads[a[4].gradId] = ctx[id].createLinearGradient(a[0], a[1], a[2], a[3]);
          else if (name === 'measureText' || name === 'getImageData') ctx[id][name](...a.slice(0, -1).map(arg));
          else ctx[id][name](...a.map(arg).filter((x, i, all) => !(x === undefined && i === all.length - 1)));
        }
        let s = '';
        for (let k = 0; k < out.length; k += 0x8000) s += String.fromCharCode(...out.subarray(k, k + 0x8000));
        return btoa(s);
      },
      trace,
      pngs,
    );
    const web = Buffer.from(b64, 'base64');
    const skFile = path.join(tmp, 'skia.rgba');
    const report = JSON.parse(execFileSync(REPLAY, [file, dir, path.join(ROOT, 'public/fonts'), skFile], { maxBuffer: 1 << 26 }).toString());
    const sk = fs.readFileSync(skFile);
    let diff = 0;
    let max = 0;
    for (let p = 0; p < web.length; p += 4) {
      const d = Math.max(Math.abs(web[p] - sk[p]), Math.abs(web[p + 1] - sk[p + 1]), Math.abs(web[p + 2] - sk[p + 2]), Math.abs(web[p + 3] - sk[p + 3]));
      if (d) diff++;
      max = Math.max(max, d);
    }
    // A trace n1-replay.mjs recorded has the real render's pixels next to it (.web.rgba): then this is S4 (does the
    // trace replayed in the browser give the real render back?), and the browser replay goes to .tweb.rgba.
    const recordedFile = file.replace(/\.json$/, '.web.rgba');
    const recorded = fs.existsSync(recordedFile) && /^flyer-\d+\.json$/.test(path.basename(file)) ? fs.readFileSync(recordedFile) : null;
    fs.writeFileSync(recorded ? file.replace(/\.json$/, '.tweb.rgba') : recordedFile, web);
    if (!recorded) fs.writeFileSync(file.replace(/\.json$/, '.skia.rgba'), sk);
    const realRender = recorded ? Buffer.compare(recorded, web) === 0 : undefined;
    console.log(JSON.stringify({ trace: path.basename(file), differing: diff, maxLevels: max, realRender, unsupported: report.unsupported }));
  }
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
