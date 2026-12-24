/**
 * N1 of docs/plans/platform/native-ui-plan.md: does Skia (crates/flyer-skia-probe), set up like the browser's
 * canvas, draw the same pixels as a software 2D canvas in this PC's WebView2 (what the render workers use)?
 * Draws the same scenes both ways and compares decoded RGBA, pixel by pixel.
 *
 *   npx tauri build --no-bundle
 *   cd crates/flyer-skia-probe; cargo build --release; cd ../..
 *   node scripts/bench/n1-skia-identity.mjs     # writes bench/results/<date>-<arch>-n1-skia.json
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

// Skia built from source like Chromium (native-ui-plan.md §6) when there; N1_PREBUILT=1 uses the skia-safe prebuilt.
const BIN = (dir) => path.join(ROOT, 'crates/flyer-skia-probe', dir, 'release/flyer-skia-probe.exe');
const PROBE = !process.env.N1_PREBUILT && fs.existsSync(BIN('target/skia-src')) ? BIN('target/skia-src') : BIN('target');
const tmp = path.join(ROOT, 'bench/tmp/n1');
fs.mkdirSync(tmp, { recursive: true });

// Each scene: a size and a list of drawing steps both sides understand.
const W = 320;
const H = 120;
const bg = { op: 'rect', x: 0, y: 0, w: W, h: H, color: '#111111' };
const scenes = [
  { name: 'rects', ops: [bg, { op: 'rect', x: 10.5, y: 10.25, w: 100.3, h: 40.7, color: '#e11d48' }, { op: 'rect', x: 150, y: 20, w: 60, h: 60, color: '#facc15' }] },
  { name: 'star path', ops: [bg, { op: 'star', cx: 160, cy: 60, r1: 50, r2: 30, n: 12, color: '#22c55e' }] },
  { name: 'text arial bold 32', ops: [bg, { op: 'text', text: 'BRAILLE', family: 'Arial', weight: 700, size: 32, x: 10, y: 50, color: '#ffffff' }] },
  { name: 'text arial 13', ops: [bg, { op: 'text', text: 'Sábado 14 · 21:00 · $150', family: 'Arial', weight: 400, size: 13, x: 10, y: 40, color: '#ffffff' }] },
  { name: 'text arial bold 32.6 at x 10.3', ops: [bg, { op: 'text', text: 'Ay Amigos', family: 'Arial', weight: 700, size: 32.6, x: 10.3, y: 60.7, color: '#facc15' }] },
  { name: 'kerning Ay 32 at 10', ops: [bg, { op: 'text', text: 'Ay Amigos', family: 'Arial', weight: 700, size: 32, x: 10, y: 60, color: '#facc15' }] },
  { name: 'BRAILLE 32.6 at 10', ops: [bg, { op: 'text', text: 'BRAILLE', family: 'Arial', weight: 700, size: 32.6, x: 10, y: 60, color: '#ffffff' }] },
  { name: 'BRAILLE 32 at 10.3', ops: [bg, { op: 'text', text: 'BRAILLE', family: 'Arial', weight: 700, size: 32, x: 10.3, y: 60, color: '#ffffff' }] },
  { name: 'BRAILLE 32 at y 60.7', ops: [bg, { op: 'text', text: 'BRAILLE', family: 'Arial', weight: 700, size: 32, x: 10, y: 60.7, color: '#ffffff' }] },
];
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;

const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-n1-')) },
  stdio: 'ignore',
});
const results = [];
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer, { timeout: 30000 });
  for (const s of scenes.filter((x) => !ONLY || ONLY.test(x.name))) {
    // Browser: a software OffscreenCanvas, like the render workers.
    const b64 = await page.evaluate(
      ({ ops, W, H }) => {
        const c = new OffscreenCanvas(W, H);
        const g = c.getContext('2d', { willReadFrequently: true });
        for (const o of ops) {
          g.fillStyle = o.color;
          if (o.op === 'rect') g.fillRect(o.x, o.y, o.w, o.h);
          else if (o.op === 'star') {
            g.beginPath();
            for (let i = 0; i < o.n * 2; i++) {
              const a = (Math.PI * i) / o.n - Math.PI / 2;
              const r = i % 2 ? o.r2 : o.r1;
              const x = o.cx + Math.cos(a) * r;
              const y = o.cy + Math.sin(a) * r;
              if (i) g.lineTo(x, y);
              else g.moveTo(x, y);
            }
            g.closePath();
            g.fill();
          } else if (o.op === 'text') {
            g.font = `${o.weight} ${o.size}px ${o.family}`;
            g.textBaseline = 'alphabetic';
            g.fillText(o.text, o.x, o.y);
          }
        }
        const d = g.getImageData(0, 0, W, H).data;
        let s = '';
        for (let k = 0; k < d.length; k += 0x8000) s += String.fromCharCode(...d.subarray(k, k + 0x8000));
        return btoa(s);
      },
      { ops: s.ops, W, H },
    );
    const web = Buffer.from(b64, 'base64');
    // Skia: the same steps; for text, every combination of the font settings, keeping the closest.
    const hasText = s.ops.some((o) => o.op === 'text');
    const configs = [];
    for (const edging of hasText ? ['antialias', 'subpixel', 'alias'] : ['antialias'])
      for (const subpixel of hasText ? [true, false] : [true])
        for (const hinting of hasText ? ['none', 'slight', 'normal', 'full'] : ['none'])
          for (const shaper of hasText ? [false, true] : [false])
            for (const baselineSnap of hasText ? [true, false] : [true]) configs.push({ edging, subpixel, hinting, shaper, baselineSnap });
    const spec = path.join(tmp, 'scene.json');
    const out = path.join(tmp, 'skia.rgba');
    let best = null;
    // The settings that matched (2026-12-23): Blink's font and surface setup. SWEEP=1 tries every combination instead.
    const matched = { edging: 'subpixel', subpixel: true, hinting: 'slight', shaper: 'words', baselineSnap: true, contrast: 1, gamma: 0, blinkSize: true };
    for (const text of process.env.CONFIG ? [JSON.parse(process.env.CONFIG)] : process.env.SWEEP ? configs : [matched]) {
      fs.writeFileSync(spec, JSON.stringify({ w: W, h: H, ops: s.ops, text }));
      execFileSync(PROBE, [spec, out]);
      const sk = fs.readFileSync(out);
      let diff = 0;
      let max = 0;
      let sum = 0;
      for (let i = 0; i < web.length; i += 4) {
        const d = Math.max(Math.abs(web[i] - sk[i]), Math.abs(web[i + 1] - sk[i + 1]), Math.abs(web[i + 2] - sk[i + 2]), Math.abs(web[i + 3] - sk[i + 3]));
        if (d) diff++;
        max = Math.max(max, d);
        sum += d;
      }
      if (!best || diff < best.diff || (diff === best.diff && sum < best.sum)) best = { diff, max, sum, text, sk };
    }
    const { diff, max, sk } = best;
    fs.writeFileSync(path.join(tmp, `${s.name.replace(/\W+/g, '-')}.web.rgba`), web);
    fs.writeFileSync(path.join(tmp, `${s.name.replace(/\W+/g, '-')}.skia.rgba`), sk);
    const r = { scene: s.name, pixels: W * H, differing: diff, maxLevels: max, identical: diff === 0, bestTextSettings: hasText ? best.text : undefined, configsTried: process.env.SWEEP ? configs.length : 1 };
    console.log(JSON.stringify(r));
    results.push(r);
  }
  await browser.close();
} finally {
  app.kill();
}
fs.writeFileSync(path.join(ROOT, 'bench/results', `${new Date().toLocaleDateString('sv')}-${os.arch()}-n1-skia.json`), JSON.stringify(results, null, 2) + '\n');
