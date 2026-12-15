/**
 * Stage A A/B benchmark: compares TypeScript/WebView2 (A) vs Rust (B) inside the real
 * release desktop executable (`flyer-engine.exe`) on the 38-photo BRAILLE dataset.
 *
 * Usage:
 *   npx tauri build --no-bundle
 *   node scripts/bench/bench-rust-ab.mjs
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const EXE = process.env.DESKTOP_EXE || path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe');
const BRAILLE_SRC = path.join(ROOT, 'reference/test-shows/braille/source');

if (!fs.existsSync(EXE)) {
  console.error(`Missing release exe: ${EXE}\nRun: npx tauri build --no-bundle`);
  process.exit(1);
}
if (!fs.existsSync(BRAILLE_SRC)) {
  console.error(`Missing BRAILLE source folder: ${BRAILLE_SRC}`);
  process.exit(1);
}

const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-ab-'));

function launch(env = {}) {
  return spawn(EXE, [], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222',
      FLYER_E2E_PICK_DIR: BRAILLE_SRC,
      FLYER_E2E_SAVE_DIR: tmpOut,
      ...env,
    },
    stdio: 'ignore',
  });
}

function kill(app) {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* already exited */
  }
}

/** Total working set (MB) of flyer-engine.exe + its WebView2 child processes. */
function processTreeMb(rootPid) {
  try {
    const ps = `
      $pids = @(${rootPid});
      $all = Get-CimInstance Win32_Process;
      $changed = $true;
      while ($changed) {
        $changed = $false;
        foreach ($p in $all) {
          if ($pids -contains $p.ParentProcessId -and -not ($pids -contains $p.ProcessId)) {
            $pids += $p.ProcessId; $changed = $true;
          }
        }
      }
      $rust = ($all | Where-Object { $_.ProcessId -eq ${rootPid} } | Measure-Object WorkingSetSize -Sum).Sum;
      $wv = ($all | Where-Object { $pids -contains $_.ProcessId -and $_.ProcessId -ne ${rootPid} } | Measure-Object WorkingSetSize -Sum).Sum;
      Write-Output "$([math]::Round($rust/1MB,1)),$([math]::Round($wv/1MB,1))"
    `;
    const out = execSync(`powershell -NoProfile -Command "${ps.replace(/\r?\n/g, ' ')}"`, { encoding: 'utf8' }).trim();
    const [rustMb, webviewMb] = out.split(',').map(Number);
    return { rustMb: rustMb || 0, webviewMb: webviewMb || 0, totalMb: +((rustMb || 0) + (webviewMb || 0)).toFixed(1) };
  } catch {
    return { rustMb: 0, webviewMb: 0, totalMb: 0 };
  }
}

const app = launch();
try {
  await new Promise((r) => setTimeout(r, 4000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab && window.__flyer.isImagingWasmReady(), { timeout: 30000 });

  // --- Track 1: Phase 1 (WASM vs TS inside WebView2) ---------------------------------------
  console.log('\n=== Track 1: Phase 1 — Pixel Effects & Patch Fill (WebView2: TS vs WASM) ===');
  const track1 = await page.evaluate(async () => {
    const { ab } = window.__flyer;
    await ab.initImagingWasm();

    function photo(W, H) {
      const data = new Uint8ClampedArray(W * H * 4);
      let s = 12345;
      for (let i = 0; i < W * H; i++) {
        s = (s * 1103515245 + 12345) >>> 0;
        const x = i % W;
        const y = (i / W) | 0;
        data[i * 4] = (x * 255) / W + (s & 15);
        data[i * 4 + 1] = (y * 255) / H + ((s >> 4) & 15);
        data[i * 4 + 2] = 128 + ((s >> 8) & 31);
        data[i * 4 + 3] = 255;
      }
      return { data, width: W, height: H };
    }
    function mask() {
      const data = new Uint8Array(320 * 320);
      for (let y = 0; y < 320; y++)
        for (let x = 0; x < 320; x++) if ((x - 160) ** 2 + (y - 170) ** 2 < 110 * 110) data[y * 320 + x] = 255;
      return { data, width: 320, height: 320 };
    }
    function fnv(d) {
      let h = 2166136261;
      for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619);
      return (h >>> 0).toString(16).padStart(8, '0');
    }
    function median(runs, fn) {
      fn(); // warm-up
      const ts = [];
      for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        fn();
        ts.push(performance.now() - t0);
      }
      ts.sort((a, b) => a - b);
      return ts[Math.floor(runs / 2)];
    }

    const m = mask();
    const full = { x: 0, y: 0, w: 1, h: 1 };
    const base1080 = photo(1080, 1440);
    const base270 = photo(270, 360);
    const base1600 = photo(1600, 1200);
    const clone = (p) => ({ width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) });

    ab.setFlags({ wasm: true, wasmGrit: true });
    const cases = [
      {
        name: 'grain (1080×1440)',
        runs: 7,
        ts: () => { const p = clone(base1080); ab.ts.grain(p, 1.4, 0.09, 7); return p; },
        rs: () => { const p = clone(base1080); ab.wasm.grain(p, 1.4, 0.09, 7); return p; },
      },
      {
        name: 'paper + folds (1080×1440)',
        runs: 5,
        ts: () => { const p = clone(base1080); ab.ts.paper(p, 7); ab.ts.folds(p, 7); return p; },
        rs: () => { const p = clone(base1080); ab.wasm.paper(p, 7); ab.wasm.folds(p, 7); return p; },
      },
      {
        name: 'cutoutAlpha + refine (1080×1440)',
        runs: 5,
        ts: () => { const p = clone(base1080); ab.ts.cutoutAlpha(p, m, full); return p; },
        rs: () => { const p = clone(base1080); ab.wasm.cutoutAlpha(p, m, full, true, 0.3, 0.7); return p; },
      },
      {
        name: 'cutoutAlpha + refine (270×360 thumb)',
        runs: 7,
        ts: () => { const p = clone(base270); ab.ts.cutoutAlpha(p, m, full); return p; },
        rs: () => { const p = clone(base270); ab.wasm.cutoutAlpha(p, m, full, true, 0.3, 0.7); return p; },
      },
      {
        name: 'patchFill 160×72 tag (1600×1200)',
        runs: 3,
        ts: () => { const p = clone(base1600); ab.ts.patchFill(p, [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]); return p; },
        rs: () => { const p = clone(base1600); ab.wasm.patchFill(p, [{ x: 0.45, y: 0.45, w: 0.1, h: 0.06 }]); return p; },
      },
    ];

    const out = [];
    for (const c of cases) {
      const tsOut = c.ts();
      const rsOut = c.rs();
      const parity = fnv(tsOut.data) === fnv(rsOut.data);
      const tsMs = median(c.runs, c.ts);
      const rsMs = median(c.runs, c.rs);
      out.push({ name: c.name, tsMs: +tsMs.toFixed(1), rsMs: +rsMs.toFixed(1), speedup: +(tsMs / rsMs).toFixed(2), parity });
    }
    return out;
  });
  for (const r of track1) {
    console.log(`  ${r.name.padEnd(38)} TS ${String(r.tsMs).padStart(7)} ms | WASM ${String(r.rsMs).padStart(7)} ms | ${r.speedup}× | parity=${r.parity}`);
  }

  // --- Track 2: Phase 2 (38-photo BRAILLE folder import + _mirrors: TS vs Rust) -----------
  console.log('\n=== Track 2: Phase 2 — 38-Photo BRAILLE Folder Import + _mirrors (TS vs Rust) ===');
  async function runImport(nativeImport, nativeMirror) {
    const res = await page.evaluate(async ({ ni, nm }) => {
      const { ab, importTimings } = window.__flyer;
      ab.clearAssets();
      importTimings.length = 0;
      ab.setFlags({ nativeImport: ni, nativeMirror: nm });
      const folder = await ab.pickSourceFolder();
      const t0 = performance.now();
      const assets = await ab.importFolderImages(folder.images);
      const importMs = performance.now() - t0;
      // Pick 6 wide/square photos for `_mirrors` benchmark.
      const wide = assets.filter((a) => a.width / a.height > 0.85).slice(0, 6);
      const tm0 = performance.now();
      const mirrors = [];
      for (const a of wide) {
        const m = await ab.makeMirrorAsset(a, ab.mirroredFaces);
        if (m) mirrors.push(m);
      }
      const mirrorMs = performance.now() - tm0;
      return {
        photos: assets.length,
        importMs: +importMs.toFixed(0),
        mirrors: mirrors.length,
        mirrorMs: +mirrorMs.toFixed(0),
        sample: assets.slice(0, 3).map((a) => ({ name: a.name, w: a.width, h: a.height, sharp: a.analysis?.quality?.sharpness })),
      };
    }, { ni: nativeImport, nm: nativeMirror });
    const mem = processTreeMb(app.pid);
    return { ...res, mem };
  }

  // Warm OS file cache once, then run A (TS) and B (Rust) twice each and take the faster/median.
  const t2A1 = await runImport(false, false);
  const t2B1 = await runImport(true, true);
  const t2A2 = await runImport(false, false);
  const t2B2 = await runImport(true, true);
  console.log(`  Run 1 (cold-ish): TS import ${t2A1.importMs} ms, mirrors(${t2A1.mirrors}) ${t2A1.mirrorMs} ms, RAM ${t2A1.mem.totalMb} MB (Rust ${t2A1.mem.rustMb} + WV2 ${t2A1.mem.webviewMb})`);
  console.log(`  Run 1 (warm):     RS import ${t2B1.importMs} ms, mirrors(${t2B1.mirrors}) ${t2B1.mirrorMs} ms, RAM ${t2B1.mem.totalMb} MB (Rust ${t2B1.mem.rustMb} + WV2 ${t2B1.mem.webviewMb})`);
  console.log(`  Run 2 (warm):     TS import ${t2A2.importMs} ms, mirrors(${t2A2.mirrors}) ${t2A2.mirrorMs} ms, RAM ${t2A2.mem.totalMb} MB (Rust ${t2A2.mem.rustMb} + WV2 ${t2A2.mem.webviewMb})`);
  console.log(`  Run 2 (warm):     RS import ${t2B2.importMs} ms, mirrors(${t2B2.mirrors}) ${t2B2.mirrorMs} ms, RAM ${t2B2.mem.totalMb} MB (Rust ${t2B2.mem.rustMb} + WV2 ${t2B2.mem.webviewMb})`);
  console.log(`  Warm speedup: import ${(t2A2.importMs / t2B2.importMs).toFixed(2)}× | mirrors ${(t2A2.mirrorMs / t2B2.mirrorMs).toFixed(2)}×`);

  // --- Track 3: Phase 4 (RGB PDF: TS printPdf vs Rust export_rgb_pdf) ----------------------
  console.log('\n=== Track 3: Phase 4 — A5 300 dpi RGB PDF Export (TS vs Rust print.rs) ===');
  const track3 = await page.evaluate(async () => {
    const { ab } = window.__flyer;
    const c = new OffscreenCanvas(1819, 2551);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 1819, 2551);
    g.addColorStop(0, '#111111');
    g.addColorStop(1, '#d94c2e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1819, 2551);
    const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer());

    const tsTimes = [];
    let tsBytes = 0;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const pdf = ab.ts.printPdf({ jpeg, width: 1819, height: 2551, bleed: 35, dpi: 300, title: 'BRAILLE A5' });
      tsTimes.push(performance.now() - t0);
      tsBytes = pdf.byteLength;
    }
    tsTimes.sort((a, b) => a - b);

    const rsTimes = [];
    let savedName = null;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      savedName = await ab.exportRgbPdf(jpeg, 'ab-test-a5.pdf', 1819, 2551, 35, 300, 'BRAILLE A5');
      rsTimes.push(performance.now() - t0);
    }
    rsTimes.sort((a, b) => a - b);
    return { jpegBytes: jpeg.byteLength, tsMs: +tsTimes[2].toFixed(1), rsMs: +rsTimes[2].toFixed(1), tsBytes, savedName };
  });
  const rsPdfPath = path.join(tmpOut, track3.savedName);
  const rsPdfBytes = fs.readFileSync(rsPdfPath);
  const rsPdfText = rsPdfBytes.toString('latin1');
  const pdfChecks = ['/ColorSpace /DeviceRGB', '/Filter /DCTDecode', '/TrimBox', '/BleedBox', '0 0 0 RG'].every((k) => rsPdfText.includes(k));
  console.log(`  A5 300 dpi (JPEG ${(track3.jpegBytes / 1024).toFixed(0)} KB): TS ${track3.tsMs} ms (${track3.tsBytes} B) | Rust (incl. IPC+disk write) ${track3.rsMs} ms (${rsPdfBytes.length} B) | structure=${pdfChecks}`);

  // --- Track 4: Phase 3 — Native ONNX (`ort`) vs WebView2 `onnxruntime-web` -----------------
  console.log('\n=== Track 4: Phase 3 — Native ONNX (`ort`) vs WebView2 `onnxruntime-web` ===');
  const track4 = await page.evaluate(async () => {
    const { ab, subjectBackend, ai } = window.__flyer;
    // Use 12 BRAILLE photos already in the folder for subject masks + face detection.
    ab.clearAssets();
    ab.setFlags({ nativeImport: false, nativeMirror: false, nativeAi: false });
    const folder = await ab.pickSourceFolder();
    const subset = folder.images.filter((f) => !/logo|screenshot/i.test(f.name)).slice(0, 12);

    // A: WebView2 ONNX (faces + u2netp)
    ab.clearAssets();
    ab.clearSubjectCache();
    ab.setFlags({ nativeAi: false });
    const tFaceA0 = performance.now();
    const assetsA = await ab.importFolderImages(subset);
    const faceWebMs = performance.now() - tFaceA0;
    const tSubjA0 = performance.now();
    const gridsA = await Promise.all(assetsA.map((a) => ab.subjectFor(a.id)));
    const subjWebMs = performance.now() - tSubjA0;
    const epWeb = await subjectBackend();

    // B: Native Rust `ort` (faces + u2netp)
    ab.clearAssets();
    ab.clearSubjectCache();
    ab.setFlags({ nativeAi: true, nativeFaces: true, nativeMasks: true, nativeText: true, nativeInpaint: true });
    const tFaceB0 = performance.now();
    const assetsB = await ab.importFolderImages(subset);
    const faceRustMs = performance.now() - tFaceB0;
    const tSubjB0 = performance.now();
    const gridsB = await Promise.all(assetsB.map((a) => ab.subjectFor(a.id)));
    const subjRustMs = performance.now() - tSubjB0;
    const epRust = await subjectBackend();

    // Mean absolute diff across all 12 subject grids
    let diffSum = 0;
    let diffN = 0;
    for (let i = 0; i < gridsA.length; i++) {
      if (!gridsA[i] || !gridsB[i]) continue;
      for (let k = 0; k < gridsA[i].length; k++) {
        diffSum += Math.abs(gridsA[i][k] - gridsB[i][k]);
        diffN++;
      }
    }
    const meanMaskDiff = diffN ? +(diffSum / diffN).toFixed(4) : null;
    const facesA = assetsA.reduce((s, a) => s + (a.analysis?.faces?.length ?? 0), 0);
    const facesB = assetsB.reduce((s, a) => s + (a.analysis?.faces?.length ?? 0), 0);

    // PP-OCR + MI-GAN on a synthetic 640×480 card with text
    const c = new OffscreenCanvas(640, 480);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#222222';
    ctx.fillRect(0, 0, 640, 480);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px Arial';
    ctx.fillText('BRAILLE LIVE', 140, 240);
    const blob = await c.convertToBlob({ type: 'image/png' });
    const imgData = ctx.getImageData(0, 0, 640, 480);
    const mask = new Uint8Array(640 * 480).fill(255);
    for (let y = 190; y < 260; y++) mask.fill(0, y * 640 + 130, y * 640 + 500);

    ab.setFlags({ nativeAi: false });
    const tOcrA0 = performance.now();
    const ocrA = await ai.findText(blob);
    const ocrWebMs = performance.now() - tOcrA0;
    const tInpA0 = performance.now();
    await ai.inpaint(imgData, new Uint8Array(mask));
    const inpWebMs = performance.now() - tInpA0;

    ab.setFlags({ nativeAi: true, nativeFaces: true, nativeMasks: true, nativeText: true, nativeInpaint: true });
    const tOcrB0 = performance.now();
    const ocrB = await ai.findText(blob);
    const ocrRustMs = performance.now() - tOcrB0;
    const tInpB0 = performance.now();
    await ai.inpaint(imgData, new Uint8Array(mask));
    const inpRustMs = performance.now() - tInpB0;

    return {
      n: subset.length,
      epWeb, epRust,
      faceWebMs: +faceWebMs.toFixed(0), faceRustMs: +faceRustMs.toFixed(0), facesA, facesB,
      subjWebMs: +subjWebMs.toFixed(0), subjRustMs: +subjRustMs.toFixed(0), meanMaskDiff,
      ocrWebMs: +ocrWebMs.toFixed(0), ocrRustMs: +ocrRustMs.toFixed(0), ocrA: ocrA.length, ocrB: ocrB.length,
      inpWebMs: +inpWebMs.toFixed(0), inpRustMs: +inpRustMs.toFixed(0),
    };
  });
  console.log(`  12-photo import+faces:  Web ${track4.faceWebMs} ms (${track4.facesA} faces) | Rust ort ${track4.faceRustMs} ms (${track4.facesB} faces) | ${(track4.faceWebMs / track4.faceRustMs).toFixed(2)}×`);
  console.log(`  12-photo u2netp masks:  Web (${track4.epWeb}) ${track4.subjWebMs} ms | Rust (${track4.epRust}) ${track4.subjRustMs} ms | ${(track4.subjWebMs / track4.subjRustMs).toFixed(2)}× | meanDiff=${track4.meanMaskDiff}`);
  console.log(`  PP-OCR findText:        Web ${track4.ocrWebMs} ms (${track4.ocrA} boxes) | Rust ort ${track4.ocrRustMs} ms (${track4.ocrB} boxes) | ${(track4.ocrWebMs / track4.ocrRustMs).toFixed(2)}×`);
  console.log(`  MI-GAN inpaint 640×480: Web ${track4.inpWebMs} ms | Rust ort ${track4.inpRustMs} ms | ${(track4.inpWebMs / track4.inpRustMs).toFixed(2)}×`);

  // --- Track 6: Stage C — Parallel Rust Gallery Thumbnails vs Konva -------------------------
  console.log('\n=== Track 6: Stage C — Gallery Thumbnails (Konva vs Rust tiny-skia + rayon) ===');
  const brailleFlyer = path.join(ROOT, 'reference/test-shows/braille/output/braille.flyer');
  if (fs.existsSync(brailleFlyer)) {
    const json = fs.readFileSync(brailleFlyer, 'utf8');
    const track6 = await page.evaluate(async (projectJson) => {
      const { ab, openFromJson, useProject, renderThumbnail } = window.__flyer;
      await openFromJson('braille.flyer', projectJson);
      await ab.thumbsIdle();
      const variants = useProject.getState().variants.slice(0, 60);
      const docs = variants.map((v) => v.doc);

      // A: Konva renderThumbnail sequentially (60 real BRAILLE flyers across all templates)
      ab.setFlags({ nativeThumbs: false });
      const tKonva0 = performance.now();
      let konvaBytes = 0;
      for (const d of docs) {
        const u = await renderThumbnail(d, 320);
        konvaBytes += u.length;
      }
      const konvaMs = performance.now() - tKonva0;

      // B: Rust parallel render_thumbs_batch (same 60 flyers, assets already cached by openFromJson)
      ab.setFlags({ nativeThumbs: true });
      const tRust0 = performance.now();
      let rustBytes = 0;
      let rustCount = 0;
      for (let i = 0; i < docs.length; i += 24) {
        const chunk = docs.slice(i, i + 24);
        const urls = await ab.renderThumbsBatchNative(chunk, 320);
        for (const u of urls) {
          if (u) { rustBytes += u.length; rustCount++; }
        }
      }
      const rustMs = performance.now() - tRust0;
      return {
        n: docs.length,
        konvaMs: +konvaMs.toFixed(0),
        konvaAvgKb: +(konvaBytes / docs.length / 1024).toFixed(1),
        rustMs: +rustMs.toFixed(0),
        rustCount,
        rustAvgKb: +(rustBytes / Math.max(1, rustCount) / 1024).toFixed(1),
      };
    }, json);
    console.log(`  60 BRAILLE flyers (320px JPEG): Konva ${track6.konvaMs} ms (${(track6.konvaMs / track6.n).toFixed(1)} ms/t, ${track6.konvaAvgKb} KB) | Rust ${track6.rustMs} ms (${(track6.rustMs / track6.n).toFixed(1)} ms/t, ${track6.rustCount}/${track6.n} native, ${track6.rustAvgKb} KB) | ${(track6.konvaMs / track6.rustMs).toFixed(2)}×`);
  }

  await browser.disconnect();
} finally {
  kill(app);
  fs.rmSync(tmpOut, { recursive: true, force: true });
}
