/**
 * Why do web and native face fingerprints differ? (rust-ab-round-2-plan.md R1, user 2026-12-15: outputs
 * must be the same.) Inside the release exe, on BRAILLE photos with faces, checks each step separately:
 *   1. canvas: the web models on the main thread vs in a worker (same models, different canvas)
 *   2. YuNet: web vs native on the very same 640×640 pixels
 *   3. SFace: web vs native on the very same aligned 112×112 face
 *   node scripts/bench/diag-face-ids.mjs
 */
import { execSync, spawn } from 'node:child_process';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_PICK_DIR: path.join(ROOT, 'reference/test-shows/braille/source') },
  stdio: 'ignore',
});
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
  const res = await page.evaluate(async () => {
    const { ab } = window.__flyer;
    const folder = await ab.pickSourceFolder();
    const assets = (await ab.importFolderImages(folder.images)).filter((a) => !a.mirrorOf && a.analysis?.faces?.length);
    const web = await ab.webFaceIdModels();
    const q = (v) => {
      const n = Math.hypot(...v) || 1;
      return Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round((x / n) * 127))));
    };
    const st = { canvasSame: 0, canvasDiff: 0, yunetCalls: 0, yunetSameRows: 0, yunetMaxPx: 0, yunetMaxScore: 0, sfaceCalls: 0, sfaceSameInt8: 0, sfaceMaxFloat: 0, sfaceMaxInt8: 0 };
    for (const a of assets) {
      const bmp = await createImageBitmap(ab.getBlob(a.id));
      const boxes = a.analysis.faces;
      // 1. canvas: worker vs main thread, both on the web models.
      ab.setFlags({ nativeFaceIds: false });
      const inWorker = (await ab.fingerprintFaces(bmp, bmp.width, bmp.height, boxes)).map((f) => f.id);
      // 2 + 3: main thread, web outputs drive the pipeline; native runs on the same pixels alongside.
      const probe = {
        yunet: async (px) => {
          const w = await web.yunet(px);
          const n = await ab.aiYunet(px);
          st.yunetCalls++;
          const key = (r) => r.map((x) => x.toFixed(3)).join(',');
          const sw = w.map(key).sort().join('|');
          const sn = n.map(key).sort().join('|');
          if (sw === sn) st.yunetSameRows++;
          else if (w.length === n.length) {
            const ws = [...w].sort((p, q2) => q2[0] - p[0]);
            const ns = [...n].sort((p, q2) => q2[0] - p[0]);
            ws.forEach((r, i) => {
              st.yunetMaxScore = Math.max(st.yunetMaxScore, Math.abs(r[0] - ns[i][0]));
              for (let k = 1; k < 11; k++) st.yunetMaxPx = Math.max(st.yunetMaxPx, Math.abs(r[k] - ns[i][k]));
            });
          } else st.yunetMaxPx = Infinity;
          return w;
        },
        sface: async (px) => {
          const w = await web.sface(px);
          const n = await ab.aiSface(px);
          st.sfaceCalls++;
          let mf = 0;
          for (let i = 0; i < w.length; i++) mf = Math.max(mf, Math.abs(w[i] - n[i]));
          st.sfaceMaxFloat = Math.max(st.sfaceMaxFloat, mf);
          const qw = q(w), qn = q(n);
          const mi = Math.max(...qw.map((x, i) => Math.abs(x - qn[i])));
          st.sfaceMaxInt8 = Math.max(st.sfaceMaxInt8, mi);
          if (mi === 0) st.sfaceSameInt8++;
          return w;
        },
      };
      const onMain = (await ab.computeFaceIds(bmp, bmp.width, bmp.height, boxes, probe)).map((f) => f.id);
      inWorker.forEach((id, i) => (id === onMain[i] ? st.canvasSame++ : st.canvasDiff++));
      bmp.close();
    }
    return st;
  });
  console.log(JSON.stringify(res, null, 2));
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
}
