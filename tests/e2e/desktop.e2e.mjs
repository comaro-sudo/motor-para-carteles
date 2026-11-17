/**
 * The release desktop exe: real system fonts + WebView2.
 * Build first: npx tauri build --no-bundle. Native dialogs (save/open/export) are not automated.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { attachDesktop, check, failed, fillShow, FIXTURES, ROOT } from './lib.mjs';

const EXE = path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe');

export default async function () {
  if (!fs.existsSync(EXE)) {
    console.log(`SKIP ${EXE} not built`);
    return 0;
  }
  const app = spawn(EXE, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' },
    stdio: 'ignore',
  });
  try {
    await new Promise((r) => setTimeout(r, 4000));
    const { browser, page, errors } = await attachDesktop();
    await page.waitForFunction(() => /\d+ font families/.test(document.querySelector('.tb-meta')?.textContent ?? ''), { timeout: 30000 });
    const fonts = await page.$eval('.tb-meta', (e) => e.textContent);
    check('system fonts listed', parseInt(fonts) > 50, fonts);
    const photos = fs.readdirSync(FIXTURES).filter((f) => f.startsWith('band') && f.endsWith('.jpg')).map((f) => path.join(FIXTURES, f));
    await fillShow(page, { photos, bandLogo: path.join(FIXTURES, 'band-logo.png'), headliner: 'NOCTURNA', date: '2026-11-27', venue: 'Nodriza Estudio', city: 'Monterrey', state: 'N.L.', acts: [['Glass Teeth']] });
    const t0 = Date.now();
    await page.click('.show-dialog button[type=submit]');
    await page.waitForFunction(() => { const n = document.querySelectorAll('.card').length; return n > 0 && document.querySelectorAll('.card img').length === n && !document.querySelector('.gallery .busy'); }, { timeout: 180000 });
    // Every photo × layout, plus a B&W twin of each flyer that isn't B&W.
    const counts = await page.evaluate(() => { const vs = window.__flyer.useProject.getState().variants; return { n: vs.length, nonBw: vs.filter((v) => v.recipe.style.treatment !== 'bw').length, layouts: new Set(vs.map((v) => v.recipe.templateId)).size }; });
    check('every photo × layout + B&W twins in the desktop app', counts.n === photos.length * counts.layouts + counts.nonBw, `${counts.n} flyers in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    const used = await page.evaluate(() => [...new Set(window.__flyer.useProject.getState().variants.flatMap((v) => v.doc.elements.filter((e) => e.type === 'text').map((e) => e.fontFamily)))]);
    check('several installed font families used', used.length >= 3, JSON.stringify(used));
    // Face detection inside WebView2 (ONNX Runtime WASM + CSP): needs a real photo with faces, from the BRAILLE test show if present.
    const group = path.join(ROOT, 'reference/test-shows/braille/source/759408887_122249415026263383_6239068862061515345_n.jpg');
    if (fs.existsSync(group)) {
      const faces = await page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const file = new File([bytes], 'group.jpg', { type: 'image/jpeg' });
        return (await window.__flyer.importImage(file)).analysis?.faces?.length ?? 0;
      }, fs.readFileSync(group).toString('base64'));
      check('face detection works in the desktop app', faces >= 2, `${faces} faces in the band photo`);
    }
    // P1: a .flyer with embedded photos (saved by the web build / tests) must open WITH its photos in the desktop app.
    const embedded = path.join(ROOT, 'reference/test-shows/braille/output/braille.flyer');
    if (fs.existsSync(embedded)) {
      const res = await page.evaluate(async (json) => {
        await window.__flyer.openFromJson('braille.flyer', json);
        const p = window.__flyer.useProject.getState();
        return { missing: p.missing.length, assets: Object.keys(p.assets).length };
      }, fs.readFileSync(embedded, 'utf8'));
      check('embedded .flyer opens with all its photos (P1)', res.missing === 0 && res.assets > 0, JSON.stringify(res));
    }
    check('no page errors', errors.length === 0, errors.join(' | '));
    await browser.disconnect();
  } finally {
    try {
      execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      /* closed */
    }
  }
  return failed();
}
