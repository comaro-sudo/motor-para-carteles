/**
 * U3 of docs/plans/performance/rust-ui-port-plan.md, phase 1: opening and saving `.flyer` projects with the Rust
 * model (crates/flyer-model as WebAssembly, B) against the TypeScript (src/model/doc.ts, A), inside the release exe,
 * on the newest BRAILLE project. Each path does all its work, as the app would: B includes copying the text into
 * WebAssembly and JSON.parse of the result (open), and JSON.stringify of the project to hand it over (save).
 * Checks the outputs are identical, then times A and B interleaved (warm-up + RUNS rounds, default 7).
 *
 *   npx tauri build --no-bundle
 *   node scripts/bench/u3-model.mjs        # BENCH_OUT=<file> (relative to bench/results)
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';
import { verdict } from './verdict.mjs';

const RUNS = Number(process.env.RUNS) || 7;
const power = execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Battery).BatteryStatus"', { encoding: 'utf8' }).trim();
if (power && power !== '2' && !process.env.ALLOW_BATTERY) throw new Error(`on battery (BatteryStatus ${power}): plug in the charger, or set ALLOW_BATTERY=1`);
const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!project) throw new Error('no BRAILLE project in output/ (run npm run test:e2e:braille)');
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-u3-')) },
  stdio: 'ignore',
});
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab?.model?.ready(), { timeout: 30000 });
  const res = await page.evaluate(
    async ({ json, runs }) => {
      const { model, tsModel } = window.__flyer.ab;
      const file = tsModel.parseProject(json);
      const variants = file.variants.map((v) => ({ id: v.id, recipe: v.recipe, starred: v.starred, rejected: v.rejected, edited: v.edited, doc: { artboard: v.artboard, show: file.show, assets: {}, elements: v.elements } }));
      const p = { presetId: file.presetId, show: file.show, assets: file.assets, variants, heldBack: file.heldBack };
      const ref = (a) => ({ file: `${a.id}.jpg` });
      const tasks = {
        open: { a: () => tsModel.parseProject(json), b: () => model.parseProject(json, true) },
        save: { a: () => tsModel.serializeProject(p, ref), b: () => model.serializeProject(p, ref, true) },
      };
      const out = {};
      for (const [name, t] of Object.entries(tasks)) {
        const ra = t.a();
        const rb = t.b();
        const same = rb !== null && (typeof ra === 'string' ? ra === rb : JSON.stringify(ra) === JSON.stringify(rb));
        const time = (fn) => {
          const s = performance.now();
          fn();
          return performance.now() - s;
        };
        time(t.a);
        time(t.b); // warm-up, not counted
        const timesA = [];
        const timesB = [];
        for (let r = 0; r < runs; r++) {
          timesA.push(time(t.a));
          timesB.push(time(t.b));
        }
        out[name] = { same, declined: rb === null, timesA, timesB };
      }
      return { mb: +(json.length / 2 ** 20).toFixed(1), variants: file.variants.length, assets: Object.keys(file.assets).length, ...out };
    },
    { json: fs.readFileSync(project, 'utf8'), runs: RUNS },
  );
  const summary = { date: new Date().toISOString().slice(0, 10), arch: os.arch(), project: path.relative(ROOT, project), projectMb: res.mb, variants: res.variants, assets: res.assets };
  for (const k of ['open', 'save']) {
    const r = res[k];
    summary[k] = { identical: r.same, declined: r.declined, timesMsTs: r.timesA.map((t) => +t.toFixed(1)), timesMsRust: r.timesB.map((t) => +t.toFixed(1)), verdict: verdict(r.timesA, r.timesB, r.same) };
  }
  console.log(JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(ROOT, 'bench/results', process.env.BENCH_OUT || `${summary.date}-${os.arch()}-u3-model.json`), JSON.stringify(summary, null, 2) + '\n');
  await browser.close();
} finally {
  app.kill();
}
