/**
 * R0 of docs/plans/performance/rust-ab-round-2-plan.md: where does a real session's time go now?
 * Times a full BRAILLE session inside the release desktop exe, with the app's current defaults (no A/B):
 *   W1 folder import (photos analysed, faces, subject masks) → W3 first batch (first 24 cards, all cards;
 *   build vs thumbnails) → W2 face fingerprints → W4 "Generate more" → W5 export 24 flyers (native PNG).
 * Same review settings as the BRAILLE e2e (colour only, no editorial). Each run starts the app fresh.
 *
 *   npx tauri build --no-bundle
 *   node scripts/bench/bench-session.mjs            # 3 runs; RUNS=n to change
 * Writes bench/results/<date>-<arch>-session.json.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const EXE = process.env.DESKTOP_EXE || path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe');
const BRAILLE_SRC = path.join(ROOT, 'reference/test-shows/braille/source');
const RUNS = Number(process.env.RUNS) || 3;
if (!fs.existsSync(EXE) || !fs.existsSync(BRAILLE_SRC)) {
  console.error('Needs the release exe (npx tauri build --no-bundle) and reference/test-shows/braille/source');
  process.exit(1);
}

function processTreeMb(rootPid) {
  try {
    const ps = `$pids=@(${rootPid}); $all=Get-CimInstance Win32_Process; $c=$true; while($c){$c=$false; foreach($p in $all){ if($pids -contains $p.ParentProcessId -and -not ($pids -contains $p.ProcessId)){ $pids+=$p.ProcessId; $c=$true } } }; $s=($all | Where-Object { $pids -contains $_.ProcessId } | Measure-Object WorkingSetSize -Sum).Sum; Write-Output ([math]::Round($s/1MB))`;
    return Number(execSync(`powershell -NoProfile -Command "${ps}"`, { encoding: 'utf8' }).trim()) || 0;
  } catch {
    return 0;
  }
}

const allCardsReady = () => {
  const n = document.querySelectorAll('.card').length;
  return n > 0 && !document.querySelector('.gallery .busy') && document.querySelectorAll('.card img').length === n;
};

async function oneRun(i) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-session-'));
  const app = spawn(EXE, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_PICK_DIR: BRAILLE_SRC, FLYER_E2E_SAVE_DIR: out },
    stdio: 'ignore',
  });
  const r = { run: i + 1 };
  try {
    const tLaunch = Date.now();
    await new Promise((res) => setTimeout(res, 3000));
    const { browser, page } = await attachDesktop();
    await page.waitForSelector('[data-testid=from-folder]', { timeout: 60000 });
    r.startupMs = Date.now() - tLaunch;

    // W1: folder → show dialog with every photo read and analysed.
    const t1 = Date.now();
    await page.click('[data-testid=from-folder]');
    await page.waitForSelector('[data-testid=folder-note]', { timeout: 600000 });
    r.w1FolderReadyMs = Date.now() - t1;
    if (await page.$eval('[data-version=twins]', (e) => e.checked)) await page.click('[data-version=twins]');
    if (await page.$('[data-layout=editorial]')) if (await page.$eval('[data-layout=editorial]', (e) => e.checked)) await page.click('[data-layout=editorial]');

    // W3: submit → first 24 thumbnails → every card.
    const t3 = Date.now();
    await page.click('.show-dialog button[type=submit]');
    await page.waitForFunction(() => {
      const cards = document.querySelectorAll('.card').length;
      const imgs = document.querySelectorAll('.card img').length;
      return cards > 0 && (imgs >= 24 || (!document.querySelector('.gallery .busy') && imgs === cards));
    }, { timeout: 600000 });
    r.w3First24Ms = Date.now() - t3;
    await page.waitForFunction(allCardsReady, { timeout: 600000 });
    r.w3AllMs = Date.now() - t3;
    Object.assign(
      r,
      await page.evaluate(() => {
        const f = window.__flyer;
        const it = f.importTimings;
        const sum = (k) => Math.round(it.reduce((s, t) => s + (t[k] || 0), 0));
        const b = f.batchTimings[f.batchTimings.length - 1] ?? {};
        return {
          photos: it.length,
          importSumMs: { decode: sum('decode'), resize: sum('resize'), analyze: sum('analyze'), faces: sum('faces'), subject: sum('subject') },
          subjectMsEach: f.subjectStats?.ms?.length ? Math.round(f.subjectStats.ms.reduce((s, x) => s + x, 0) / f.subjectStats.ms.length) : null,
          prep: { mirrors: Math.round(f.prepTimings.mirrors), env: Math.round(f.prepTimings.env) },
          firstBatch: { flyers: b.flyers, buildMs: Math.round(b.build ?? 0), thumbsMs: Math.round(b.thumbs ?? 0) },
          held: f.useProject.getState().heldBack.length,
        };
      }),
    );
    r.ramAfterBatchMb = processTreeMb(app.pid);

    // W2: face fingerprints (runs in the background after import; timed to the end).
    const t2 = Date.now();
    r.fingerprinted = await page.evaluate(async () => {
      await window.__flyer.backfillFaceIds();
      const { show, assets } = window.__flyer.useProject.getState();
      return show.photoIds.filter((id) => assets[id].analysis?.faceIds?.length).length;
    });
    r.w2FingerprintsWaitMs = Date.now() - t2;

    // W4: Generate more.
    const before = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
    const t4 = Date.now();
    await page.evaluate(() => window.__flyer.actions.generateMore());
    await page.waitForFunction((n) => window.__flyer.useProject.getState().variants.length > n, { timeout: 600000 }, before);
    await page.waitForFunction(allCardsReady, { timeout: 600000 });
    r.w4MoreMs = Date.now() - t4;
    r.w4More = await page.evaluate(() => {
      const b = window.__flyer.batchTimings[window.__flyer.batchTimings.length - 1];
      return { flyers: b.flyers, buildMs: Math.round(b.build), thumbsMs: Math.round(b.thumbs) };
    });

    // W5: export 24 flyers as full-size PNGs, by the path the app uses now (rustAb.nativeExport), as exportStarred
    // does (the folder dialog isn't automatable).
    r.w5Export = await page.evaluate(async () => {
      const f = window.__flyer;
      const vs = f.useProject.getState().variants.slice(0, 24);
      const name = (i) => `bench-${String(i + 1).padStart(2, '0')}.png`;
      const t0 = performance.now();
      let fallback = vs.map((_, i) => i);
      const native = f.ab.flags.nativeExport;
      if (native) {
        const ids = new Set();
        for (const v of vs) for (const el of v.doc.elements) if (el.type === 'image' && el.visible) { ids.add(el.assetId); if (el.cutout?.maskId) ids.add(el.cutout.maskId); }
        await Promise.all([...ids].map(async (id) => { const b = f.ab.getBlob(id); if (b && b.type !== 'image/svg+xml') await f.ab.exportCacheAsset(id, b); }));
        fallback = await f.ab.exportBatchPngsNative(vs.map((v, i) => ({ fileName: name(i), doc: v.doc })));
        await f.ab.exportClearCache();
      }
      // Konva path: render + PNG encode (writing needs a folder picked in a dialog; the write itself is a few ms).
      const queue = [...fallback];
      await Promise.all(Array.from({ length: f.outputsAtOnce() }, async () => { while (queue.length) await f.pngOf(vs[queue.shift()].doc); }));
      return { n: vs.length, path: native ? 'rust' : f.ab.flags.workerRender ? 'workers' : 'konva', totalMs: Math.round(performance.now() - t0), konvaRenders: fallback.length };
    });
    r.ramEndMb = processTreeMb(app.pid);
    r.exported = fs.readdirSync(out).filter((n) => n.endsWith('.png')).length;
    await browser.disconnect();
  } finally {
    try {
      execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      /* gone */
    }
    fs.rmSync(out, { recursive: true, force: true });
    await new Promise((res) => setTimeout(res, 2000));
  }
  return r;
}

const runs = [];
for (let i = 0; i < RUNS; i++) {
  const r = await oneRun(i);
  runs.push(r);
  console.log(JSON.stringify(r));
}
const med = (k) => {
  const v = runs.map((r) => k.split('.').reduce((o, p) => o?.[p], r)).filter((x) => typeof x === 'number').sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
};
const keys = ['startupMs', 'w1FolderReadyMs', 'w3First24Ms', 'w3AllMs', 'firstBatch.buildMs', 'firstBatch.thumbsMs', 'prep.mirrors', 'prep.env', 'w2FingerprintsWaitMs', 'w4MoreMs', 'w4More.buildMs', 'w4More.thumbsMs', 'w5Export.totalMs', 'w5Export.konvaRenders', 'ramAfterBatchMb', 'ramEndMb'];
const summary = Object.fromEntries(keys.map((k) => [k, med(k)]));
console.log('\nMedians:', JSON.stringify(summary, null, 2));
const dir = path.join(ROOT, 'bench/results');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${new Date().toISOString().slice(0, 10)}-${os.arch()}-session.json`);
fs.writeFileSync(file, JSON.stringify({ machine: { arch: os.arch(), cpus: os.cpus().length, cpu: os.cpus()[0]?.model, quiet: true }, exe: EXE, runs, medians: summary }, null, 2));
console.log(file);
