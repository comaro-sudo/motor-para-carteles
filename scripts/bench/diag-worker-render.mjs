/**
 * Why do flyers drawn in a render worker differ from the page? (rust-ui-port-plan.md U1 option B.) Renders 12
 * BRAILLE flyers three ways — text only, photo only, whole — on the page and in a worker, and counts identical
 * PNGs; also page vs page (is the page itself repeatable?).
 *   node scripts/bench/diag-worker-render.mjs
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' }, stdio: 'ignore' });
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab?.renderInWorker, { timeout: 30000 });
  const res = await page.evaluate(async (json) => {
    const f = window.__flyer;
    await f.openFromJson('braille.flyer', json);
    const all = f.useProject.getState().variants.filter((v) => v.recipe);
    const sample = all.filter((_, i) => i % Math.floor(all.length / 12) === 0).slice(0, 12);
    const px = async (blob) => {
      const b = await createImageBitmap(blob);
      const c = new OffscreenCanvas(b.width, b.height);
      const g = c.getContext('2d');
      g.drawImage(b, 0, 0);
      return g.getImageData(0, 0, b.width, b.height).data;
    };
    const same = async (a, b) => {
      const x = await px(a), y = await px(b);
      let m = 0;
      for (let k = 0; k < x.length; k++) m = Math.max(m, Math.abs(x[k] - y[k]));
      return m;
    };
    const out = { textOnly: [], photoOnly: [], plainPhoto: [], whole: [], pageTwice: [] };
    for (const v of sample) {
      const text = { ...v.doc, elements: v.doc.elements.filter((e) => e.type === 'text') };
      const photo = { ...v.doc, elements: v.doc.elements.filter((e) => e.type === 'image') };
      // Photo elements with every effect off: just the image drawn into its frame.
      const plain = { ...photo, elements: photo.elements.map((e) => ({ ...e, grayscale: false, contrast: 0, duotone: undefined, saturation: 0, luminance: 0, levels: undefined, outline: undefined, tint: undefined, finish: undefined, cutout: undefined, mirrorFaces: undefined })) };
      for (const [k, d] of [['textOnly', text], ['photoOnly', photo], ['plainPhoto', plain], ['whole', v.doc]]) {
        out[k].push(await same(await f.renderPng(d), await f.ab.renderInWorker(d, 1, 'image/png')));
      }
      out.pageTwice.push(await same(await f.renderPng(v.doc), await f.renderPng(v.doc)));
    }
    return out;
  }, fs.readFileSync(project, 'utf8'));
  for (const [k, v] of Object.entries(res)) console.log(k.padEnd(11), 'identical', v.filter((m) => m === 0).length, 'of', v.length, '· max diffs', JSON.stringify(v));
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
}
