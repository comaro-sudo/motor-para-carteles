/**
 * N1 of docs/plans/platform/native-ui-plan.md: which 2D canvas calls does Konva make for real flyers? Hooks every
 * CanvasRenderingContext2D method and property setter on the page, renders 60 BRAILLE flyers with the software
 * path (`renderCanvas(doc, scale, true)`, what the render workers draw), and counts calls and the values set.
 * That list is what a Skia replay of Konva's drawing has to support.
 *
 *   npx tauri build --no-bundle
 *   node scripts/bench/n1-canvas-calls.mjs     # writes bench/results/<date>-<arch>-n1-canvas-calls.json
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!project) throw new Error('no BRAILLE project with embedded photos in output/ (run npm run test:e2e:braille)');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-n1c-'));
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
  stdio: 'ignore',
});
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
  const out = await page.evaluate(async (json) => {
    const f = window.__flyer;
    await f.openFromJson('braille.flyer', json);
    const vs = f.useProject.getState().variants.filter((v) => v.recipe);
    const step = Math.max(1, Math.floor(vs.length / 60));
    const picked = vs.filter((_, i) => i % step === 0).slice(0, 60);
    const counts = {};
    const bump = (k) => (counts[k] = (counts[k] ?? 0) + 1);
    const kind = (a) => {
      if (a === null || a === undefined) return String(a);
      if (typeof a === 'number') return 'n';
      if (typeof a === 'string') return 's';
      if (typeof a === 'boolean') return 'b';
      return a.constructor?.name ?? 'obj';
    };
    const short = (v) => (typeof v === 'string' ? (v.length > 60 ? v.slice(0, 60) + '…' : v) : typeof v === 'number' ? 'n' : kind(v));
    const P = CanvasRenderingContext2D.prototype;
    const saved = [];
    for (const name of Object.getOwnPropertyNames(P)) {
      const d = Object.getOwnPropertyDescriptor(P, name);
      if (typeof d.value === 'function' && name !== 'constructor') {
        saved.push([name, d]);
        const fn = d.value;
        Object.defineProperty(P, name, { ...d, value: function (...args) { bump(`${name}(${args.map(kind).join(',')})`); return fn.apply(this, args); } });
      } else if (d.set) {
        saved.push([name, d]);
        const set = d.set;
        // Numbers only by name (there are thousands of positions); strings and objects by value.
        Object.defineProperty(P, name, { ...d, set: function (v) { bump(`${name}=${short(v)}`); return set.call(this, v); } });
      }
    }
    // Which per-flyer features (font families, filters) show up, from the docs themselves.
    const families = {};
    for (const v of picked) for (const el of v.doc.elements) if (el.type === 'text') families[el.fontFamily] = (families[el.fontFamily] ?? 0) + 1;
    try {
      for (const v of picked) {
        const c = await f.renderCanvas ? await f.renderCanvas(v.doc, 320 / v.doc.artboard.width, true) : null;
        if (!c) {
          await f.renderThumbnail(v.doc, 320, true);
        } else {
          c.width = 0;
          c.height = 0;
        }
      }
    } finally {
      for (const [name, d] of saved) Object.defineProperty(P, name, d);
    }
    return { n: picked.length, families, counts };
  }, fs.readFileSync(project, 'utf8'));
  const sorted = Object.fromEntries(Object.entries(out.counts).sort((a, b) => b[1] - a[1]));
  const result = { project: path.relative(ROOT, project), flyers: out.n, families: out.families, calls: sorted };
  console.log(JSON.stringify(result, null, 1));
  fs.writeFileSync(path.join(ROOT, 'bench/results', `${new Date().toLocaleDateString('sv')}-${os.arch()}-n1-canvas-calls.json`), JSON.stringify(result, null, 2) + '\n');
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
