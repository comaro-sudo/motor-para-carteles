/**
 * Memory report (docs/plans/performance/memory-plan.md §2): where does the RAM go in a BRAILLE session?
 * Inside the release exe, at each checkpoint (start, folder ready, first batch done, fingerprints done, idle +
 * GC): every process of the app by kind (the Rust exe; WebView2 browser / renderer / GPU / utility), the JS heap
 * of the page and of each Web Worker, and what the app's own caches hold (photo files, decoded photos,
 * thumbnails). Writes bench/results/<date>-<arch>-memory.json.
 *   node scripts/bench/memory-report.mjs        # DESKTOP_EXE=<path> for another build
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const app = spawn(process.env.DESKTOP_EXE || path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_PICK_DIR: path.join(ROOT, 'reference/test-shows/braille/source') },
  stdio: 'ignore',
});

/** Private memory (MB) of the exe and each WebView2 process under it, by kind. */
function processes() {
  const ps = `$pids=@(${app.pid}); $all=Get-CimInstance Win32_Process; $c=$true; while($c){$c=$false; foreach($p in $all){ if($pids -contains $p.ParentProcessId -and -not ($pids -contains $p.ProcessId)){ $pids+=$p.ProcessId; $c=$true } } }; $all | Where-Object { $pids -contains $_.ProcessId } | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.ProcessId, $_.Name, [math]::Round($_.PrivatePageCount/1MB), $(if ($_.CommandLine -match '--type=([a-z-]+)') { $matches[1] } else { 'main' }) }`;
  const out = execSync(`powershell -NoProfile -Command "${ps}"`, { encoding: 'utf8' }).trim().split(/\r?\n/);
  const rows = out.filter(Boolean).map((l) => {
    const [pid, name, mb, kind] = l.split('|');
    return { pid: +pid, name, kind: name.startsWith('flyer-engine') ? 'rust-exe' : kind, mb: +mb };
  });
  const byKind = {};
  for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + r.mb;
  return { totalMb: rows.reduce((s, r) => s + r.mb, 0), byKind, processes: rows.length };
}

let browser, page;
async function heaps() {
  const out = [];
  const pageHeap = await page.evaluate(() => (performance.memory ? performance.memory.totalJSHeapSize : 0));
  out.push({ type: 'page', url: 'page', totalMb: +(pageHeap / 2 ** 20).toFixed(1) });
  // Dedicated workers (faces, masks, AI, repair, render) through puppeteer's worker sessions.
  for (const w of page.workers()) {
    try {
      const h = await w.client.send('Runtime.getHeapUsage');
      out.push({ type: 'worker', url: w.url().replace(/^.*\/assets\//, '').replace(/-[A-Za-z0-9_-]+\.js.*$/, ''), usedMb: +(h.usedSize / 2 ** 20).toFixed(1), totalMb: +(h.totalSize / 2 ** 20).toFixed(1) });
    } catch {
      /* worker gone */
    }
  }
  return out;
}

async function checkpoint(name) {
  const caches = await page.evaluate(async () => {
    const f = window.__flyer;
    const st = f.useProject.getState();
    const thumbChars = Object.values(st.thumbs ?? {}).reduce((s, u) => s + u.length, 0);
    return { ...(await f.ab.assetMemoryStats()), mirrorCanvases: f.ab.mirrorCacheStats.made, mirrorMb: Math.round(f.ab.mirrorCacheStats.mb), thumbs: Object.keys(st.thumbs ?? {}).length, thumbsMb: +((thumbChars * 2) / 2 ** 20).toFixed(1), variants: st.variants.length };
  });
  const h = await heaps();
  const r = { name, ...processes(), caches, workers: h.filter((x) => x.type !== 'page').length, workerHeapMb: +h.filter((x) => x.type !== 'page').reduce((s, x) => s + x.totalMb, 0).toFixed(1), pageHeapMb: h.find((x) => x.type === 'page')?.totalMb, heaps: h };
  console.log(`${name.padEnd(18)} total ${r.totalMb} MB ${JSON.stringify(r.byKind)} · page heap ${r.pageHeapMb} MB · ${r.workers} workers ${r.workerHeapMb} MB ${JSON.stringify(r.heaps.filter((x) => x.type === 'worker').map((x) => x.url + ':' + x.totalMb))} · caches ${JSON.stringify(caches)}`);
  return r;
}

const rows = [];
try {
  await new Promise((r) => setTimeout(r, 3000));
  ({ browser, page } = await attachDesktop());
  await page.waitForSelector('[data-testid=from-folder]', { timeout: 60000 });
  // FLAGS='{"nativeMasks":true}' etc.: compare switch settings (memory-plan.md §2).
  if (process.env.FLAGS) await page.evaluate((f) => window.__flyer.ab.setFlags(JSON.parse(f)), process.env.FLAGS);
  rows.push(await checkpoint('start'));
  await page.click('[data-testid=from-folder]');
  await page.waitForSelector('[data-testid=folder-note]', { timeout: 600000 });
  rows.push(await checkpoint('folder ready'));
  if (await page.$eval('[data-version=twins]', (e) => e.checked)) await page.click('[data-version=twins]');
  if (await page.$('[data-layout=editorial]')) if (await page.$eval('[data-layout=editorial]', (e) => e.checked)) await page.click('[data-layout=editorial]');
  await page.click('.show-dialog button[type=submit]');
  await page.waitForFunction(() => {
    const n = document.querySelectorAll('.card').length;
    return n > 0 && !document.querySelector('.gallery .busy') && document.querySelectorAll('.card img').length === n;
  }, { timeout: 600000 });
  rows.push(await checkpoint('first batch'));
  await page.evaluate(() => window.__flyer.backfillFaceIds());
  rows.push(await checkpoint('fingerprints'));
  await new Promise((r) => setTimeout(r, 30000));
  const s = await page.target().createCDPSession();
  await s.send('HeapProfiler.collectGarbage');
  await new Promise((r) => setTimeout(r, 2000));
  rows.push(await checkpoint('idle 30 s + GC'));
  if (process.env.PROBE) {
    // What is the idle memory? Does it go by itself, or when the system asks for memory back?
    await new Promise((r) => setTimeout(r, 25000));
    rows.push(await checkpoint('idle 60 s'));
    const b = await browser.target().createCDPSession();
    await b.send('Memory.simulatePressureNotification', { level: 'critical' }).catch((e) => console.log('pressure:', e.message));
    await new Promise((r) => setTimeout(r, 4000));
    rows.push(await checkpoint('after pressure'));
  }
  fs.mkdirSync(path.join(ROOT, 'bench/results'), { recursive: true });
  fs.writeFileSync(path.resolve(ROOT, 'bench/results', process.env.BENCH_OUT || `${new Date().toISOString().slice(0, 10)}-${os.arch()}-memory.json`), JSON.stringify(rows, null, 2));
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
}
