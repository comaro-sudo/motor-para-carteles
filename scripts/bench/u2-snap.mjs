/**
 * U2 of docs/plans/performance/rust-ui-port-plan.md: editor snapping per drag frame, TypeScript (`src/model/snap.ts`, A)
 * vs WebAssembly (`crates/flyer-imaging/src/snap.rs`, B), inside the release exe on real BRAILLE flyers.
 * Every visible layer of 60 flyers is "dragged" over 40 frames (small steps, the editor's 6 px threshold at the
 * usual zoom); both paths get the same frames. Checks the moves and guides are identical, then times A and B
 * interleaved (warm-up round + RUNS rounds, default 7) and gives the rule's verdict (scripts/bench/check.mjs).
 *
 *   npx tauri build --no-bundle
 *   node scripts/bench/u2-snap.mjs        # BENCH_OUT=<file> (relative to bench/results) to change the results file
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';
import { verdict } from './verdict.mjs';

const RUNS = Number(process.env.RUNS) || 7;
const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!project) throw new Error('no BRAILLE project in output/ (run npm run test:e2e:braille)');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-u2-'));
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
  stdio: 'ignore',
});
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab && window.__flyer.isImagingWasmReady(), { timeout: 30000 });
  const res = await page.evaluate(
    async ({ json, runs }) => {
      const f = window.__flyer;
      await f.openFromJson('braille.flyer', json);
      const vs = f.useProject.getState().variants.filter((v) => v.recipe);
      const step = Math.max(1, Math.floor(vs.length / 60));
      const frames = [];
      for (const v of vs.filter((_, i) => i % step === 0).slice(0, 60)) {
        const ab = v.doc.artboard;
        const boxes = v.doc.elements
          .filter((e) => e.visible)
          // Layers store fractions of the artboard; snapping works in artboard px. Images: w × aspect; text ≈ 1.2 × font size.
          .map((e) => ({ x: e.x * ab.width, y: e.y * ab.height, w: e.w * ab.width, h: e.aspect ? e.w * ab.width * e.aspect : e.fontSize ? e.fontSize * ab.height * 1.2 : e.w * ab.width * 0.3 }));
        boxes.forEach((m, i) => {
          const others = boxes.filter((o, j) => j !== i && o.w * o.h < ab.width * ab.height * 0.6);
          for (let k = 0; k < 40; k++) frames.push({ ab, others, moving: { ...m, x: m.x + k * 0.73 - 14, y: m.y - k * 0.41 + 8 } });
        });
      }
      const th = 6 / 0.37;
      const { ts, wasm } = f.ab;
      const runA = () => frames.map((fr) => ts.snap(fr.moving, ts.snapTargets(fr.ab, fr.others), th));
      const runB = () => frames.map((fr) => wasm.snap(fr.ab, fr.moving, fr.others, th, true));
      const a = runA();
      const b = runB();
      let same = 0;
      let snapped = 0;
      for (let i = 0; i < frames.length; i++) {
        if (Object.is(a[i].dx, b[i].dx) && Object.is(a[i].dy, b[i].dy) && JSON.stringify([a[i].guidesX, a[i].guidesY]) === JSON.stringify([b[i].guidesX, b[i].guidesY])) same++;
        if (a[i].guidesX.length || a[i].guidesY.length) snapped++;
      }
      const time = (fn) => {
        const t = performance.now();
        fn();
        return performance.now() - t;
      };
      time(runA);
      time(runB); // warm-up round, not counted
      const timesA = [];
      const timesB = [];
      for (let r = 0; r < runs; r++) {
        timesA.push(time(runA));
        timesB.push(time(runB));
      }
      return { frames: frames.length, othersAvg: frames.reduce((s, fr) => s + fr.others.length, 0) / frames.length, same, snapped, timesA, timesB };
    },
    { json: fs.readFileSync(project, 'utf8'), runs: RUNS },
  );
  const v = verdict(res.timesA, res.timesB, res.same === res.frames);
  const perFrame = (ms) => +((ms / res.frames) * 1000).toFixed(3);
  const summary = {
    date: new Date().toISOString().slice(0, 10),
    arch: os.arch(),
    project: path.relative(ROOT, project),
    frames: res.frames,
    otherBoxesPerFrame: +res.othersAvg.toFixed(1),
    snappedFrames: res.snapped,
    identical: `${res.same}/${res.frames}`,
    timesMsTs: res.timesA.map((t) => +t.toFixed(2)),
    timesMsWasm: res.timesB.map((t) => +t.toFixed(2)),
    medianMicrosecondsPerFrame: { ts: perFrame(v.medA), wasm: perFrame(v.medB) },
    verdict: v,
  };
  console.log(JSON.stringify(summary, null, 2));
  const file = path.join(ROOT, 'bench/results', process.env.BENCH_OUT || `${summary.date}-${os.arch()}-u2-snap.json`);
  fs.writeFileSync(file, JSON.stringify(summary, null, 2) + '\n');
  await browser.close();
} finally {
  app.kill();
}
