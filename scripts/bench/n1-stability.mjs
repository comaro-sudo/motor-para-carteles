/**
 * N1 stability tests (docs/plans/platform/native-ui-plan.md §7). Reads the traces n1-replay.mjs left in
 * bench/tmp/n1/replay (flyer-XX.json, bm-*.png, flyer-XX.web.rgba).
 *
 *   node scripts/bench/n1-stability.mjs s2     # Skia repeats itself: each trace 5x in a row, then all at once on 12 threads
 *   node scripts/bench/n1-stability.mjs s1     # the browser repeats itself: each flyer 5x on the page + once in a render
 *                                              # worker (full size, software path); run it twice for the restart check.
 *                                              # Also compares with the pixels the recorder saw (S3, hooks on vs off).
 */
import { execFile, execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const run = promisify(execFile);
const REPLAY = path.join(ROOT, 'crates/flyer-skia-probe/target/skia-src/release/flyer-skia-replay.exe');
const DIR = path.join(ROOT, 'bench/tmp/n1/replay');
const FONTS = path.join(ROOT, 'public/fonts');
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
const traces = fs.readdirSync(DIR).filter((f) => /^flyer-\d+\.json$/.test(f)).sort();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-n1s-'));

async function replay(trace, tag) {
  const out = path.join(tmp, `${trace}.${tag}.rgba`);
  await run(REPLAY, [path.join(DIR, trace), DIR, FONTS, out], { maxBuffer: 1 << 26 });
  const h = hash(out);
  fs.rmSync(out);
  return h;
}

async function s2() {
  const rows = [];
  for (const t of traces) {
    const web = hash(path.join(DIR, t.replace('.json', '.web.rgba')));
    const seq = [];
    for (let k = 0; k < 5; k++) seq.push(await replay(t, `seq${k}`));
    rows.push({ trace: t, web, seq });
  }
  // 12 at once: every trace twice, 12 processes in flight.
  const jobs = [...traces, ...traces];
  const par = Object.fromEntries(traces.map((t) => [t, []]));
  let next = 0;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      while (next < jobs.length) {
        const k = next++;
        par[jobs[k]].push(await replay(jobs[k], `par${k}`));
      }
    }),
  );
  for (const r of rows) {
    r.par = par[r.trace];
    const all = [...r.seq, ...r.par];
    r.stable = all.every((h) => h === all[0]);
    r.matchesWeb = all[0] === r.web;
  }
  const summary = { test: 'S2', traces: rows.length, runsPerTrace: 7, stable: rows.filter((r) => r.stable).length, matchesWeb: rows.filter((r) => r.matchesWeb).length };
  return { summary, rows };
}

/** Same project and the same 60 flyers as n1-replay.mjs. */
function project() {
  const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
  return [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
    .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

async function s1() {
  const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
    stdio: 'ignore',
  });
  let hashes;
  let webview;
  try {
    await new Promise((r) => setTimeout(r, 3000));
    const { browser, page } = await attachDesktop();
    await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
    webview = await page.evaluate(() => navigator.userAgent.match(/Edg\/[\d.]+/)?.[0] ?? navigator.userAgent);
    hashes = await page.evaluate(async (json) => {
      const f = window.__flyer;
      await f.openFromJson('braille.flyer', json);
      const vs = f.useProject.getState().variants.filter((v) => v.recipe);
      const step = Math.max(1, Math.floor(vs.length / 60));
      const list = vs.filter((_, i) => i % step === 0).slice(0, 60);
      const pixels = async (blob) => {
        const bmp = await createImageBitmap(blob);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
        const h = new Uint8Array(await crypto.subtle.digest('SHA-256', d));
        return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
      };
      const out = [];
      for (const v of list) {
        const page = [];
        for (let k = 0; k < 5; k++) page.push(await pixels(await f.renderPng(v.doc, true)));
        const w = await f.ab.renderInWorker(v.doc, 1, 'image/png');
        out.push({ page, worker: w ? await pixels(w) : null, w: v.doc.artboard.width });
      }
      return out;
    }, fs.readFileSync(project(), 'utf8'));
    await browser.disconnect();
  } finally {
    try {
      execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      /* gone */
    }
  }
  const prevFile = path.join(ROOT, 'bench/tmp/n1/s1-hashes.json');
  const prev = fs.existsSync(prevFile) ? JSON.parse(fs.readFileSync(prevFile, 'utf8')) : null;
  fs.writeFileSync(prevFile, JSON.stringify(hashes));
  const rows = hashes.map((h, i) => {
    const name = `flyer-${String(i).padStart(2, '0')}`;
    const webFile = path.join(DIR, `${name}.web.rgba`);
    const recorded = fs.existsSync(webFile) ? crypto.createHash('sha256').update(fs.readFileSync(webFile)).digest('hex').slice(0, 16) : null;
    return {
      flyer: name,
      ...h,
      pageStable: h.page.every((x) => x === h.page[0]),
      workerMatches: h.worker === h.page[0],
      lastRunMatches: prev ? prev[i]?.page[0] === h.page[0] : null,
      recordedMatches: recorded ? recorded === h.page[0] : null,
    };
  });
  const count = (k) => rows.filter((r) => r[k] === true).length;
  const summary = {
    test: 'S1', webview, flyers: rows.length, pageStable: count('pageStable'), workerMatches: count('workerMatches'),
    lastRunMatches: prev ? count('lastRunMatches') : 'first run', recordedMatches: count('recordedMatches'),
  };
  return { summary, rows, ok: (r) => r.pageStable && r.workerMatches && r.lastRunMatches !== false && r.recordedMatches !== false };
}

const which = process.argv[2] ?? 's2';
const result = await { s1, s2 }[which]();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify(result.summary));
const ok = result.ok ?? ((r) => r.stable && r.matchesWeb);
for (const r of result.rows) if (!ok(r)) console.log(JSON.stringify(r));
fs.writeFileSync(path.join(ROOT, 'bench/results', `${new Date().toLocaleDateString('sv')}-${os.arch()}-n1-${which}.json`), JSON.stringify(result, null, 2) + '\n');
