/**
 * N1 helper (docs/plans/platform/native-ui-plan.md §6): are photos decoded to the same pixels by WebView2 and by
 * the Chromium-configured Skia build? Takes every unique JPEG/PNG embedded in a .flyer project, decodes it in the
 * page the way software renders do (`createImageBitmap(blob)`, drawn 1:1 on a 2D canvas, read with getImageData)
 * and with `flyer-skia-decode`, and compares the RGBA bytes.
 *
 *   node scripts/bench/n1-decode.mjs [project.flyer]     # default: the newest BRAILLE project with pixels
 */
import { execFileSync, execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const DECODE = path.join(ROOT, 'crates/flyer-skia-probe/target/skia-src/release/flyer-skia-decode.exe');
const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project =
  process.argv[2] ??
  [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
    .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];

const work = path.join(ROOT, 'bench/tmp/n1/decode');
fs.mkdirSync(work, { recursive: true });
const images = new Map();
for (const m of fs.readFileSync(project, 'utf8').matchAll(/"src":"data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)"/g)) {
  const bytes = Buffer.from(m[2], 'base64');
  const name = `${crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 10)}.${m[1] === 'image/png' ? 'png' : 'jpg'}`;
  if (!images.has(name)) images.set(name, { type: m[1], bytes });
}
for (const [name, { bytes }] of images) fs.writeFileSync(path.join(work, name), bytes);
const skia = execFileSync(DECODE, [work, ...[...images.keys()].map((n) => path.join(work, n))], { maxBuffer: 1 << 26 })
  .toString()
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-n1d-'));
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
  stdio: 'ignore',
});
const rows = [];
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer, { timeout: 30000 });
  for (const [name, { type, bytes }] of images) {
    const res = await page.evaluate(
      async ([b64, type]) => {
        const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type }));
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let s = '';
        for (let k = 0; k < d.length; k += 0x8000) s += String.fromCharCode(...d.subarray(k, k + 0x8000));
        return { w: c.width, h: c.height, data: btoa(s) };
      },
      [bytes.toString('base64'), type],
    );
    const web = Buffer.from(res.data, 'base64');
    const sk = skia.find((r) => r.name === name);
    const row = { name, type, w: res.w, h: res.h, skiaW: sk?.w, skiaH: sk?.h };
    if (sk && sk.w === res.w && sk.h === res.h) {
      const s = fs.readFileSync(path.join(work, `${name}.skia.rgba`));
      let differing = 0;
      let maxLevels = 0;
      for (let p = 0; p < web.length; p += 4) {
        let d = 0;
        for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(web[p + k] - s[p + k]));
        if (d) differing++;
        if (d > maxLevels) maxLevels = d;
      }
      Object.assign(row, { identical: differing === 0, differing, maxLevels });
      if (differing) fs.writeFileSync(path.join(work, `${name}.web.rgba`), web);
    } else row.identical = false;
    rows.push(row);
    console.log(JSON.stringify(row));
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
const summary = { project: path.relative(ROOT, project), images: rows.length, identical: rows.filter((r) => r.identical).length };
console.log(JSON.stringify(summary));
fs.writeFileSync(path.join(ROOT, 'bench/results', `${new Date().toLocaleDateString('sv')}-${os.arch()}-n1-decode.json`), JSON.stringify({ summary, rows }, null, 2) + '\n');
