/**
 * N1 stability tests (docs/plans/platform/native-ui-plan.md §7). Reads the traces n1-replay.mjs left in
 * bench/tmp/n1/replay-<width> (flyer-XX.json, bm-*.png, flyer-XX.web.rgba); s1/s2 use TRACES=<folder name>, default
 * replay-1080.
 *
 *   node scripts/bench/n1-stability.mjs s2     # Skia repeats itself: each trace 5x in a row, then all at once on 12 threads
 *   node scripts/bench/n1-stability.mjs s1     # the browser repeats itself: each flyer 5x on the page + once in a render
 *                                              # worker (full size, software path); run it twice for the restart check.
 *                                              # Also compares with the pixels the recorder saw (S3, hooks on vs off).
 *   node scripts/bench/n1-stability.mjs s7     # text measuring: every measureText the generator makes while it rebuilds
 *                                              # the whole BRAILLE batch, replayed in Skia (bit-equal widths)
 *   node scripts/bench/n1-stability.mjs s8     # long runs: every recorded trace (batch + cover sets) PASSES=3 times in
 *                                              # ONE replayer process; same hashes each pass, memory/handles per pass
 *   node scripts/bench/n1-stability.mjs s10    # regression guard: the recorded sets' browser pixels and Skia replays
 *                                              # against the golden hashes (bench/results/n1-golden.json); exit 1 on any
 *                                              # change. `s10 save` writes the golden file from the current recordings.
 *                                              # Record again first (n1-replay.mjs, each set and size) to catch a
 *                                              # WebView2 update; replay only to catch a Skia/replayer change.
 */
import { execFile, execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const run = promisify(execFile);
// N1_REPLAY=<exe>: check another build of the replayer (e.g. a fresh `npm run skia -- --target-dir target/skia-fresh`).
const REPLAY = process.env.N1_REPLAY ?? path.join(ROOT, 'crates/flyer-skia-probe/target/skia-src/release/flyer-skia-replay.exe');
const DIR = path.join(ROOT, 'bench/tmp/n1', process.env.TRACES ?? 'replay-1080');
const FONTS = path.join(ROOT, 'public/fonts');
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
const traces = fs.readdirSync(DIR).filter((f) => /^flyer-\d+\.json$/.test(f)).sort();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-n1s-'));

async function replay(trace, tag, dir = DIR) {
  const out = path.join(tmp, `${trace}.${tag}.rgba`);
  await run(REPLAY, [path.join(dir, trace), dir, FONTS, out], { maxBuffer: 1 << 26 });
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

async function s7() {
  const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
    stdio: 'ignore',
  });
  let calls;
  try {
    await new Promise((r) => setTimeout(r, 3000));
    const { browser, page } = await attachDesktop();
    await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
    calls = await page.evaluate(async (json) => {
      const f = window.__flyer;
      await f.openFromJson('braille.flyer', json);
      const env = await f.buildEnv();
      const st = f.useProject.getState();
      const seen = new Map();
      const orig = CanvasRenderingContext2D.prototype.measureText;
      CanvasRenderingContext2D.prototype.measureText = function (text) {
        const r = orig.call(this, text);
        const key = `${this.font}|${this.fontKerning}|${text}`;
        if (!seen.has(key)) seen.set(key, [this.font, this.fontKerning, text, r.width]);
        return r;
      };
      let built = 0;
      try {
        for (const v of st.variants.filter((x) => x.recipe)) {
          f.buildFlyer(v.recipe, st.show, st.assets, env);
          built++;
        }
      } finally {
        CanvasRenderingContext2D.prototype.measureText = orig;
      }
      return { built, calls: [...seen.values()] };
    }, fs.readFileSync(project(), 'utf8'));
    await browser.disconnect();
  } finally {
    try {
      execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      /* gone */
    }
  }
  const ops = [['canvas', 1, 300, 150, null]];
  for (const [font, kerning, text, width] of calls.calls) ops.push([1, 'set', 'font', font], [1, 'set', 'fontKerning', kerning], [1, 'measureText', text, { width }]);
  ops.push([1, 'final']);
  const trace = path.join(tmp, 's7.json');
  fs.writeFileSync(trace, JSON.stringify({ ops, blobs: [] }));
  const { stdout } = await run(REPLAY, [trace, tmp, FONTS, path.join(tmp, 's7.rgba')], { maxBuffer: 1 << 26, env: { ...process.env, N1_MEASURE_ALL: '1' } });
  const report = JSON.parse(stdout);
  const rows = report.measureFirst.filter((m) => !m.same);
  const summary = { test: 'S7', flyersBuilt: calls.built, distinctMeasures: report.measureText, mismatches: report.measureMismatch, missingGlyphs: report.missingGlyphs, unsupported: report.unsupported };
  return { summary, rows, ok: () => false };
}

async function s8() {
  const passes = +(process.env.PASSES ?? 3);
  const items = recordedSets().flatMap((s) => s.files.map((f) => `${path.join(s.dir, f)}\t${s.dir}`));
  const list = path.join(tmp, 's8.txt');
  fs.writeFileSync(list, items.join('\n'));
  const child = spawn(REPLAY, ['--batch', list, FONTS, String(passes)], { stdio: ['ignore', 'pipe', 'inherit'] });
  const sample = () => {
    try {
      const out = execSync(`powershell -NoProfile -Command "$p = Get-Process -Id ${child.pid}; '{0} {1} {2}' -f $p.WorkingSet64, $p.PrivateMemorySize64, $p.HandleCount"`).toString().trim().split(' ').map(Number);
      return { workingSetMB: Math.round(out[0] / 1048576), privateMB: Math.round(out[1] / 1048576), handles: out[2] };
    } catch {
      return null;
    }
  };
  const hashes = new Map();
  const perPass = [];
  let peak = 0;
  const timer = setInterval(() => {
    const m = sample();
    if (m) peak = Math.max(peak, m.privateMB);
  }, 2000);
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let k;
    while ((k = buf.indexOf('\n')) >= 0) {
      const line = JSON.parse(buf.slice(0, k));
      buf = buf.slice(k + 1);
      if (line.done) perPass.push({ pass: line.pass, ms: line.ms, ...sample() });
      else {
        if (!hashes.has(line.trace)) hashes.set(line.trace, []);
        hashes.get(line.trace).push(line.hash);
      }
    }
  });
  const code = await new Promise((r) => child.on('close', r));
  clearInterval(timer);
  const rows = [...hashes].map(([trace, h]) => ({ trace: path.relative(ROOT, trace), hashes: h, stable: h.length === passes && h.every((x) => x === h[0]) }));
  const summary = { test: 'S8', exitCode: code, flyers: rows.length, passes, stable: rows.filter((r) => r.stable).length, perPass, peakPrivateMB: peak };
  return { summary, rows, ok: (r) => r.stable };
}

/** The recorded sets: folder → what n1-replay.mjs records into it (set, size). */
function recordedSets() {
  const base = path.join(ROOT, 'bench/tmp/n1');
  return fs
    .readdirSync(base)
    .filter((d) => /^replay(-|$)/.test(d) && fs.statSync(path.join(base, d)).isDirectory())
    .map((d) => {
      const files = fs.readdirSync(path.join(base, d)).filter((f) => /^flyer-\d+\.json$/.test(f)).sort();
      return { name: d, dir: path.join(base, d), files };
    })
    .filter((s) => s.files.length);
}

async function s10() {
  const goldenFile = path.join(ROOT, 'bench/results/n1-golden.json');
  const sets = recordedSets();
  const current = {};
  for (const set of sets) {
    for (const f of set.files) {
      const web = path.join(set.dir, f.replace('.json', '.web.rgba'));
      if (!fs.existsSync(web)) continue;
      const len = fs.statSync(web).size;
      current[`${set.name}/${f.replace('.json', '')}`] = { web: hash(web), bytes: len, trace: path.join(set.dir, f), dir: set.dir };
    }
  }
  if (process.argv[3] === 'save') {
    const golden = Object.fromEntries(Object.entries(current).map(([k, v]) => [k, { pixels: v.web, bytes: v.bytes }]));
    fs.writeFileSync(goldenFile, JSON.stringify({ note: 'N1 golden hashes (native-ui-plan.md §7 S10): sha256/16 of the browser\'s final RGBA pixels per recorded flyer', saved: new Date().toLocaleDateString('sv'), flyers: golden }, null, 2) + '\n');
    return { summary: { test: 'S10', saved: Object.keys(golden).length, file: path.relative(ROOT, goldenFile) }, rows: [] };
  }
  const golden = JSON.parse(fs.readFileSync(goldenFile, 'utf8')).flyers;
  const rows = [];
  for (const [key, g] of Object.entries(golden)) {
    const c = current[key];
    if (!c) {
      rows.push({ flyer: key, missing: true });
      continue;
    }
    rows.push({ flyer: key, browser: c.web === g.pixels, skia: (await replay(path.basename(c.trace), 'g', c.dir)) === g.pixels });
  }
  const summary = { test: 'S10', golden: rows.length, browserSame: rows.filter((r) => r.browser).length, skiaSame: rows.filter((r) => r.skia).length, missing: rows.filter((r) => r.missing).length };
  const failed = rows.some((r) => !r.browser || !r.skia);
  process.exitCode = failed ? 1 : 0;
  return { summary, rows, ok: (r) => r.browser && r.skia };
}

const which = process.argv[2] ?? 's2';
const result = await { s1, s2, s7, s8, s10 }[which]();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify(result.summary));
const ok = result.ok ?? ((r) => r.stable && r.matchesWeb);
for (const r of result.rows) if (!ok(r)) console.log(JSON.stringify(r));
fs.writeFileSync(path.join(ROOT, 'bench/results', `${new Date().toLocaleDateString('sv')}-${os.arch()}-n1-${which}.json`), JSON.stringify(result, null, 2) + '\n');
