/**
 * R1 A/B (docs/plans/performance/rust-ab-round-2-plan.md): face fingerprints (YuNet points + SFace) on the web path
 * (ONNX Runtime Web in a face worker) vs native `ort` in Rust, inside the release exe, on BRAILLE.
 * Speed AND output: a path only wins if its fingerprints are the same (user, 2026-12-15).
 * Output check per face: the saved fingerprint string identical? If not, how many of its 128 int8 numbers
 * differ, by how much, and the cosine between them.
 *
 *   npx tauri build --no-bundle
 *   node scripts/bench/bench-face-ids.mjs        # RUNS=n (default 3)
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const EXE = path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe');
const BRAILLE_SRC = path.join(ROOT, 'reference/test-shows/braille/source');
const RUNS = Number(process.env.RUNS) || 3;

const app = spawn(EXE, [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_PICK_DIR: BRAILLE_SRC },
  stdio: 'ignore',
});
const bytes = (s) => [...Buffer.from(s, 'base64')].map((c) => (c > 127 ? c - 256 : c));
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
  const photos = await page.evaluate(async () => {
    const { ab } = window.__flyer;
    const folder = await ab.pickSourceFolder();
    const assets = await ab.importFolderImages(folder.images);
    window.__bench = assets.filter((a) => !a.mirrorOf && a.analysis?.faces?.length);
    return window.__bench.map((a) => ({ name: a.name, faces: a.analysis.faces.length }));
  });
  console.log(`${photos.length} photos with faces, ${photos.reduce((s, p) => s + p.faces, 0)} faces`);

  // One pass over every photo, one after another (as backfillFaceIds does), on one path.
  const pass = (native) =>
    page.evaluate(async (native) => {
      const { ab } = window.__flyer;
      ab.setFlags({ nativeFaceIds: native });
      const out = [];
      const t0 = performance.now();
      for (const a of window.__bench) {
        const bmp = await createImageBitmap(ab.getBlob(a.id));
        out.push((await ab.fingerprintFaces(bmp, bmp.width, bmp.height, a.analysis.faces)).map((f) => f.id));
        bmp.close();
      }
      return { ms: Math.round(performance.now() - t0), ids: out };
    }, native);

  const times = { web: [], native: [] };
  let web, nat;
  for (let r = 0; r < RUNS; r++) {
    web = await pass(false);
    nat = await pass(true);
    times.web.push(web.ms);
    times.native.push(nat.ms);
    console.log(`run ${r + 1}: web ${web.ms} ms | native ${nat.ms} ms`);
  }
  const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

  // Output check (last run of each).
  let faces = 0, same = 0, worstDiff = 0, worstCos = 1, missing = 0;
  const differing = [];
  web.ids.forEach((list, p) => {
    list.forEach((id, i) => {
      faces++;
      const other = nat.ids[p][i];
      if (!other) return void missing++;
      if (id === other) return void same++;
      const a = bytes(id), b = bytes(other);
      const diff = a.map((x, k) => Math.abs(x - b[k]));
      const na = Math.hypot(...a), nb = Math.hypot(...b);
      const cos = a.reduce((s, x, k) => s + x * b[k], 0) / (na * nb);
      worstDiff = Math.max(worstDiff, ...diff);
      worstCos = Math.min(worstCos, cos);
      differing.push({ photo: photos[p].name.slice(0, 30), face: i, numbersDiffering: diff.filter((d) => d > 0).length, maxDiff: Math.max(...diff), cos: +cos.toFixed(5) });
    });
  });
  // Web vs web across runs: is the web path itself repeatable?
  const result = {
    machine: { arch: os.arch(), cpus: os.cpus().length },
    photos: photos.length,
    faces,
    medianMs: { web: med(times.web), native: med(times.native) },
    speedup: +(med(times.web) / med(times.native)).toFixed(2),
    times,
    output: { identical: same, differing: differing.length, missing, worstInt8Diff: worstDiff, worstCosine: +worstCos.toFixed(5) },
    differing: differing.slice(0, 20),
  };
  console.log(JSON.stringify(result, null, 2));
  const dir = path.join(ROOT, 'bench/results');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.resolve(dir, process.env.BENCH_OUT || `${new Date().toISOString().slice(0, 10)}-${os.arch()}-face-ids.json`), JSON.stringify(result, null, 2));
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
}
