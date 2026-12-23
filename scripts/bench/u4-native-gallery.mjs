/**
 * U4 of docs/plans/performance/rust-ui-port-plan.md: is a native Rust UI worth it? The gallery screen drawn by the
 * egui prototype (crates/flyer-gallery-native) against the app (release exe, WebView2), on the BRAILLE thumbnails.
 *
 * First the app opens the newest BRAILLE project and its thumbnails are saved to bench/tmp/u4-thumbs/, so both
 * show the same images. Then RUNS rounds (default 5), each: app, prototype (interleaved):
 *   - start: process start → first paint (the page's first contentful paint; the prototype's first frame);
 *   - memory of the empty window after 30 s (every process: exe + WebView2's);
 *   - memory with the gallery shown, 30 s after the last thumbnail (the app: project opened and thumbnails drawn;
 *     the prototype: the saved JPEGs, decoded only near the screen, OpenGL);
 *   - scrolling: 20 px a frame for 5 s, frame times.
 * Writes bench/results/<date>-<arch>-u4-native-gallery.json.
 *
 *   npx tauri build --no-bundle
 *   cd crates/flyer-gallery-native; cargo build --release; cd ../..
 *   node scripts/bench/u4-native-gallery.mjs
 * Needs an idle PC, the app closed, on the charger.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const RUNS = Number(process.env.RUNS) || 5;
const IDLE_S = 30;
const APP = path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe');
const PROTO = path.join(ROOT, 'crates/flyer-gallery-native/target/release/flyer-gallery-native.exe');
for (const f of [APP, PROTO]) if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
// Timings on battery aren't comparable (Win32_Battery.BatteryStatus 2 = on the charger; no battery = desktop).
const power = execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Battery).BatteryStatus"', { encoding: 'utf8' }).trim();
if (power && power !== '2' && !process.env.ALLOW_BATTERY) throw new Error(`on battery (BatteryStatus ${power}): plug in the charger, or set ALLOW_BATTERY=1`);
const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!project) throw new Error('no BRAILLE project with embedded photos in output/ (run npm run test:e2e:braille)');
const json = fs.readFileSync(project, 'utf8');
const tmp = path.join(ROOT, 'bench/tmp/u4');
const thumbsDir = path.join(ROOT, 'bench/tmp/u4-thumbs');
fs.mkdirSync(tmp, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

/** Private memory (MB) of a process and everything under it. */
function memoryMb(pid) {
  const ps = `$pids=@(${pid}); $all=Get-CimInstance Win32_Process; $c=$true; while($c){$c=$false; foreach($p in $all){ if($pids -contains $p.ParentProcessId -and -not ($pids -contains $p.ProcessId)){ $pids+=$p.ProcessId; $c=$true } } }; ($all | Where-Object { $pids -contains $_.ProcessId } | Measure-Object -Property PrivatePageCount -Sum).Sum / 1MB`;
  return Math.round(Number(execSync(`powershell -NoProfile -Command "${ps}"`, { encoding: 'utf8' }).trim()));
}

function launchApp() {
  const t0 = Date.now();
  const proc = spawn(APP, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-u4-')) },
    stdio: 'ignore',
  });
  return { t0, proc };
}

async function attach() {
  for (let i = 0; i < 100; i++) {
    try {
      return await attachDesktop();
    } catch {
      await sleep(200);
    }
  }
  throw new Error('could not attach to the app');
}

/** Open the project and wait until every flyer has its thumbnail. */
async function openGallery(page) {
  return page.evaluate(async (json) => {
    const f = window.__flyer;
    const t = performance.now();
    await f.openFromJson('braille.flyer', json);
    for (let i = 0; i < 600; i++) {
      await f.ab.thumbsIdle();
      const st = f.useProject.getState();
      if (st.variants.length && Object.keys(st.thumbs).length >= st.variants.length) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const st = f.useProject.getState();
    return { ms: performance.now() - t, thumbs: Object.keys(st.thumbs).length, cards: document.querySelectorAll('.card').length };
  }, json);
}

// --- 1. The thumbnails both will show --------------------------------------------------------------------
{
  const { proc } = launchApp();
  try {
    const { browser, page } = await attach();
    await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
    const g = await openGallery(page);
    const files = await page.evaluate(async () => {
      const st = window.__flyer.useProject.getState();
      const out = [];
      for (const [i, v] of st.variants.entries()) {
        const url = st.thumbs[v.id];
        if (!url) continue;
        // data:image/jpeg;base64,… (the page's security policy doesn't allow fetching data: URLs)
        if (!url.startsWith('data:')) {
          out.failed = (out.failed ?? 0) + 1;
          continue;
        }
        const b64 = url.slice(url.indexOf(',') + 1);
        out.push({ name: `${String(i).padStart(3, '0')}-${v.recipe?.templateId ?? 'flyer'}`, b64, png: url.startsWith('data:image/png') });
      }
      return { list: out, failed: out.failed ?? 0 };
    });
    if (files.failed) console.log(`${files.failed} thumbnails were not data: URLs, left out`);
    fs.rmSync(thumbsDir, { recursive: true, force: true });
    fs.mkdirSync(thumbsDir, { recursive: true });
    for (const f of files.list) fs.writeFileSync(path.join(thumbsDir, `${f.name}.${f.png ? 'png' : 'jpg'}`), Buffer.from(f.b64, 'base64'));
    console.log(`${files.list.length} thumbnails from ${path.relative(ROOT, project)} (app: ${g.cards} cards on the page)`);
    await browser.close();
  } finally {
    proc.kill();
    await sleep(3000);
  }
}
if (process.env.ONLY === 'thumbs') process.exit(0);

// --- 2. Interleaved rounds --------------------------------------------------------------------------------
async function appRound() {
  const { t0, proc } = launchApp();
  try {
    const { browser, page } = await attach();
    await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
    const fcp = await page.evaluate(async () => {
      for (let i = 0; i < 100; i++) {
        const e = performance.getEntriesByName('first-contentful-paint')[0];
        if (e) return performance.timeOrigin + e.startTime;
        await new Promise((r) => setTimeout(r, 50));
      }
      return null;
    });
    const startMs = fcp - t0;
    await sleep(Math.max(0, t0 + IDLE_S * 1000 - Date.now()));
    const emptyMb = memoryMb(proc.pid);
    const g = await openGallery(page);
    await sleep(IDLE_S * 1000);
    const galleryMb = memoryMb(proc.pid);
    // How much of that is the project's photos (kept by any UI that can edit the flyers), not the window.
    const assets = await page.evaluate(() => window.__flyer.ab.assetMemoryStats());
    const scroll = await page.evaluate(async (secs) => {
      const el = document.querySelector('.gallery .sections');
      el.scrollTop = 0;
      const dts = [];
      await new Promise((done) => {
        let last = null;
        const t0 = performance.now();
        const step = (t) => {
          if (last !== null) dts.push(t - last);
          last = t;
          el.scrollTop = el.scrollTop + 20 >= el.scrollHeight - el.clientHeight ? 0 : el.scrollTop + 20;
          if (t - t0 < secs * 1000) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      return dts;
    }, 5);
    await browser.close();
    return { startMs, emptyMb, galleryMb, photoFilesMb: assets.blobMb, decodedPhotosMb: assets.decodedMb, galleryOpenMs: Math.round(g.ms), cards: g.cards, scroll: frameStats(scroll) };
  } finally {
    proc.kill();
    await sleep(3000);
  }
}

function frameStats(dts) {
  const v = [...dts].sort((a, b) => a - b);
  const q = (p) => v[Math.round((v.length - 1) * p)] ?? 0;
  return { frames: v.length, medianMs: +q(0.5).toFixed(2), p95Ms: +q(0.95).toFixed(2), maxMs: +(v.at(-1) ?? 0).toFixed(2), slowFrames: v.filter((d) => d > 25).length };
}

async function protoRun(withThumbs) {
  const out = path.join(tmp, `proto-${withThumbs ? 'full' : 'empty'}.json`);
  for (const f of [out, `${out}.loaded`]) fs.rmSync(f, { force: true });
  const args = ['--bench', out, '--idle-secs', String(IDLE_S), '--scroll-secs', withThumbs ? '5' : '0.5'];
  if (withThumbs) args.push('--thumbs', thumbsDir);
  const t0 = Date.now();
  const proc = spawn(PROTO, args, { stdio: 'ignore' });
  try {
    for (let i = 0; !fs.existsSync(`${out}.loaded`); i++) {
      if (i > 1200) throw new Error('prototype never showed its thumbnails');
      await sleep(50);
    }
    const loadedMs = JSON.parse(fs.readFileSync(`${out}.loaded`, 'utf8')).loadedMs;
    // The app's empty window is measured 30 s after its start; the gallery 30 s after its last thumbnail.
    await sleep(Math.max(0, (withThumbs ? loadedMs : t0) + (IDLE_S - 2) * 1000 - Date.now()));
    const mb = memoryMb(proc.pid);
    for (let i = 0; !fs.existsSync(out); i++) {
      if (i > 1200) throw new Error('prototype never finished scrolling');
      await sleep(50);
    }
    const r = JSON.parse(fs.readFileSync(out, 'utf8'));
    return { startMs: r.firstFrameMs - t0, loadedMs: loadedMs - t0, mb, thumbs: r.thumbs, scroll: { blankCards: r.blankCardsWhileScrolling, frames: r.frames, medianMs: r.frameMsMedian, p95Ms: r.frameMsP95, maxMs: r.frameMsMax, slowFrames: r.slowFrames } };
  } finally {
    proc.kill();
    await sleep(2000);
  }
}

const rounds = [];
for (let r = 0; r < RUNS; r++) {
  const app = await appRound();
  const empty = await protoRun(false);
  const full = await protoRun(true);
  const row = { app, proto: { startMs: empty.startMs, emptyMb: empty.mb, galleryMb: full.mb, allThumbsShownMs: full.loadedMs, thumbs: full.thumbs, scroll: full.scroll } };
  console.log(`round ${r + 1}: ${JSON.stringify(row)}`);
  rounds.push(row);
}

const col = (f) => rounds.map(f);
const summary = {
  date: new Date().toISOString().slice(0, 10),
  arch: os.arch(),
  project: path.relative(ROOT, project),
  thumbnails: rounds[0].proto.thumbs,
  appCards: rounds[0].app.cards,
  median: {
    startMs: { app: med(col((r) => r.app.startMs)), native: med(col((r) => r.proto.startMs)) },
    emptyWindowMb: { app: med(col((r) => r.app.emptyMb)), native: med(col((r) => r.proto.emptyMb)) },
    galleryMb: { app: med(col((r) => r.app.galleryMb)), native: med(col((r) => r.proto.galleryMb)) },
    scrollFrameMs: { app: med(col((r) => r.app.scroll.medianMs)), native: med(col((r) => r.proto.scroll.medianMs)) },
    scrollP95Ms: { app: med(col((r) => r.app.scroll.p95Ms)), native: med(col((r) => r.proto.scroll.p95Ms)) },
    slowFrames: { app: med(col((r) => r.app.scroll.slowFrames)), native: med(col((r) => r.proto.scroll.slowFrames)) },
    appPhotoFilesMb: med(col((r) => r.app.photoFilesMb)),
    appDecodedPhotosMb: med(col((r) => r.app.decodedPhotosMb)),
    appGalleryOpenMs: med(col((r) => r.app.galleryOpenMs)),
    nativeAllThumbsShownMs: med(col((r) => r.proto.allThumbsShownMs)),
  },
  repeatable: {
    start: Math.max(...col((r) => r.proto.startMs)) < Math.min(...col((r) => r.app.startMs)),
    emptyMb: Math.max(...col((r) => r.proto.emptyMb)) < Math.min(...col((r) => r.app.emptyMb)),
  },
  rounds,
};
console.log(JSON.stringify(summary.median, null, 2));
fs.writeFileSync(path.join(ROOT, 'bench/results', `${summary.date}-${os.arch()}-u4-native-gallery.json`), JSON.stringify(summary, null, 2) + '\n');
