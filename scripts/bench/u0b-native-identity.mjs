/**
 * U0b of docs/plans/performance/rust-ui-port-plan.md: the native paths still on, checked for IDENTICAL output (user rule
 * 2026-12-15), inside the release exe on BRAILLE:
 *   1. RGB PDF: TS printPdf vs Rust export_rgb_pdf — the bytes.
 *   2. Faces (UltraFace) at import: web worker vs native — every photo's face boxes and candidates.
 *   3. Subject masks (u2netp): web vs native — every grid value. Member heads (RTMO-s pose model): every head box. Instruments (D-FINE small): every box.
 *   4. Find text (PP-OCR det): web vs native — the boxes, on every BRAILLE photo.
 *   5. AI inpaint (MI-GAN): web vs native — the filled pixels, on 4 real photo crops.
 * Each with one timing per side. Writes bench/results/<date>-<arch>-u0b.json.
 *   node scripts/bench/u0b-native-identity.mjs
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-u0b-'));
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_PICK_DIR: path.join(ROOT, 'reference/test-shows/braille/source'), FLYER_E2E_SAVE_DIR: tmp },
  stdio: 'ignore',
});
const out = {};
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });

  // 1. PDF
  const pdf = await page.evaluate(async () => {
    const { ab } = window.__flyer;
    const c = new OffscreenCanvas(1819, 2551);
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 1819, 2551);
    gr.addColorStop(0, '#111111');
    gr.addColorStop(1, '#d94c2e');
    g.fillStyle = gr;
    g.fillRect(0, 0, 1819, 2551);
    const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer());
    let t0 = performance.now();
    const ts = ab.ts.printPdf({ jpeg, width: 1819, height: 2551, bleed: 35, dpi: 300, title: 'BRAILLE A5' });
    const tsMs = performance.now() - t0;
    t0 = performance.now();
    const name = await ab.exportRgbPdf(jpeg, 'u0b.pdf', 1819, 2551, 35, 300, 'BRAILLE A5');
    const rsMs = performance.now() - t0;
    let s = '';
    for (let k = 0; k < ts.length; k += 0x8000) s += String.fromCharCode(...ts.subarray(k, k + 0x8000));
    return { ts: btoa(s), name, tsMs: Math.round(tsMs), rsMs: Math.round(rsMs) };
  });
  const tsPdf = Buffer.from(pdf.ts, 'base64');
  const rsPdf = fs.readFileSync(path.join(tmp, pdf.name));
  let first = -1;
  for (let i = 0; i < Math.max(tsPdf.length, rsPdf.length); i++) if (tsPdf[i] !== rsPdf[i]) { first = i; break; }
  const ctx = (b) => (first < 0 ? '' : b.subarray(Math.max(0, first - 40), first + 40).toString('latin1').replace(/[^\x20-\x7e]/g, '.'));
  out.pdf = { identical: first < 0, tsBytes: tsPdf.length, rsBytes: rsPdf.length, firstDiffAt: first, tsAround: ctx(tsPdf), rsAround: ctx(rsPdf), tsMs: pdf.tsMs, rsMs: pdf.rsMs };
  console.log('PDF', JSON.stringify(out.pdf));

  // 2 + 3. Faces and subject masks on the whole BRAILLE folder, web vs native.
  out.import = await page.evaluate(async () => {
    const { ab } = window.__flyer;
    const folder = await ab.pickSourceFolder();
    const run = async (native) => {
      ab.clearAssets();
      ab.clearSubjectCache();
      ab.clearHeadsCache();
      ab.clearInstrumentsCache();
      ab.setFlags({ nativeAi: native, nativeFaces: native, nativeMasks: native, nativeHeads: native, nativeInstruments: native, nativeText: native, nativeInpaint: native, nativeImport: false });
      let t0 = performance.now();
      const assets = await ab.importFolderImages(folder.images);
      const importMs = performance.now() - t0;
      t0 = performance.now();
      const grids = await Promise.all(assets.map((a) => ab.subjectFor(a.id)));
      const subjMs = performance.now() - t0;
      t0 = performance.now();
      const heads = await Promise.all(assets.map((a) => ab.headsFor(a.id)));
      const headsMs = performance.now() - t0;
      t0 = performance.now();
      const instruments = await Promise.all(assets.map((a) => ab.instrumentsFor(a.id)));
      const instrumentsMs = performance.now() - t0;
      return {
        instrumentsMs: Math.round(instrumentsMs),
        importMs: Math.round(importMs),
        subjMs: Math.round(subjMs),
        headsMs: Math.round(headsMs),
        rows: assets.map((a, i) => ({ name: a.name, faces: JSON.stringify(a.analysis?.faces ?? []), cand: JSON.stringify(a.analysis?.faceCandidates ?? []), grid: grids[i] ? Array.from(grids[i]) : null, heads: heads[i] ? JSON.stringify(heads[i]) : null, instruments: instruments[i] ? JSON.stringify(instruments[i]) : null })),
      };
    };
    const web = await run(false);
    const nat = await run(true);
    let facesSame = 0, candSame = 0, gridSame = 0, gridMax = 0, headsSame = 0, instrumentsSame = 0, n = 0;
    const facesDiffer = [], headsDiffer = [], instrumentsDiffer = [];
    for (const w of web.rows) {
      const v = nat.rows.find((r) => r.name === w.name);
      if (!v) continue;
      n++;
      if (w.faces === v.faces) facesSame++;
      else facesDiffer.push({ name: w.name.slice(0, 30), web: w.faces.slice(0, 160), native: v.faces.slice(0, 160) });
      if (w.cand === v.cand) candSame++;
      if (w.heads !== null && w.heads === v.heads) headsSame++;
      else headsDiffer.push({ name: w.name.slice(0, 30), web: String(w.heads).slice(0, 160), native: String(v.heads).slice(0, 160) });
      if (w.instruments !== null && w.instruments === v.instruments) instrumentsSame++;
      else instrumentsDiffer.push({ name: w.name.slice(0, 30), web: String(w.instruments).slice(0, 160), native: String(v.instruments).slice(0, 160) });
      if (w.grid && v.grid) {
        let m = 0;
        for (let k = 0; k < w.grid.length; k++) m = Math.max(m, Math.abs(w.grid[k] - v.grid[k]));
        gridMax = Math.max(gridMax, m);
        if (m === 0) gridSame++;
      }
    }
    return { photos: n, facesIdentical: facesSame, candidatesIdentical: candSame, masksIdentical: gridSame, maskMaxDiff: gridMax, headsIdentical: headsSame, instrumentsIdentical: instrumentsSame, facesDiffer: facesDiffer.slice(0, 6), headsDiffer: headsDiffer.slice(0, 6), instrumentsDiffer: instrumentsDiffer.slice(0, 6), ms: { instrumentsWeb: web.instrumentsMs, instrumentsNative: nat.instrumentsMs, importWeb: web.importMs, importNative: nat.importMs, masksWeb: web.subjMs, masksNative: nat.subjMs, headsWeb: web.headsMs, headsNative: nat.headsMs } };
  });
  console.log('faces/masks', JSON.stringify(out.import));

  // 4 + 5. Find text on every photo; inpaint on 4 real crops.
  out.ai = await page.evaluate(async () => {
    const { ab, ai } = window.__flyer;
    const folder = await ab.pickSourceFolder();
    ab.clearAssets();
    const assets = (await ab.importFolderImages(folder.images)).filter((a) => !a.mirrorOf);
    const blobs = assets.map((a) => ab.getBlob(a.id)).filter(Boolean);
    const text = async (native) => {
      ab.setFlags({ nativeAi: native, nativeFaces: native, nativeMasks: native, nativeText: native, nativeInpaint: native });
      const t0 = performance.now();
      const r = [];
      for (const b of blobs) r.push(JSON.stringify(await ai.findText(b)));
      return { ms: Math.round(performance.now() - t0), r };
    };
    const tw = await text(false);
    const tn = await text(true);
    const textSame = tw.r.filter((x, i) => x === tn.r[i]).length;
    const textDiffer = tw.r.map((x, i) => ({ i, web: x.slice(0, 120), native: tn.r[i].slice(0, 120) })).filter((d, i) => tw.r[i] !== tn.r[i]).slice(0, 4);
    // Inpaint: 640×480 from the middle of 4 photos, a 220×90 hole.
    const crops = [];
    for (const b of blobs.slice(0, 4)) {
      const bmp = await createImageBitmap(b);
      const c = new OffscreenCanvas(640, 480);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, (bmp.width - 640) / 2, (bmp.height - 480) / 2, 640, 480, 0, 0, 640, 480);
      crops.push(g.getImageData(0, 0, 640, 480));
      bmp.close();
    }
    const mask = () => {
      const m = new Uint8Array(640 * 480).fill(255);
      for (let y = 195; y < 285; y++) m.fill(0, y * 640 + 210, y * 640 + 430);
      return m;
    };
    const fill = async (native) => {
      ab.setFlags({ nativeAi: native, nativeFaces: native, nativeMasks: native, nativeText: native, nativeInpaint: native });
      const t0 = performance.now();
      const r = [];
      for (const im of crops) r.push(await ai.inpaint(new ImageData(new Uint8ClampedArray(im.data), 640, 480), mask()));
      return { ms: Math.round(performance.now() - t0), r };
    };
    const fw = await fill(false);
    const fn = await fill(true);
    let inpSame = 0, inpMax = 0, inpDiffPx = 0;
    fw.r.forEach((a, i) => {
      const b = fn.r[i];
      let m = 0;
      for (let k = 0; k < a.length; k++) {
        const d = Math.abs(a[k] - b[k]);
        if (d && k % 4 === 0) inpDiffPx++;
        m = Math.max(m, d);
      }
      inpMax = Math.max(inpMax, m);
      if (m === 0) inpSame++;
    });
    ab.setFlags({ nativeAi: true, nativeFaces: false, nativeMasks: false, nativeText: true, nativeInpaint: false });
    return {
      text: { photos: blobs.length, identical: textSame, differ: textDiffer, ms: { web: tw.ms, native: tn.ms } },
      inpaint: { crops: crops.length, identical: inpSame, maxDiff: inpMax, differingPixels: inpDiffPx, ms: { web: fw.ms, native: fn.ms } },
    };
  });
  console.log('text/inpaint', JSON.stringify(out.ai));
  fs.mkdirSync(path.join(ROOT, 'bench/results'), { recursive: true });
  fs.writeFileSync(path.resolve(ROOT, 'bench/results', process.env.BENCH_OUT || `${new Date().toISOString().slice(0, 10)}-${os.arch()}-u0b.json`), JSON.stringify(out, null, 2));
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
