/**
 * The release desktop exe: real system fonts + WebView2.
 * Build first: npx tauri build --no-bundle. Native dialogs (save/open/export) are not automated.
 * DESKTOP_EXE=<path> tests another copy, e.g. the installed one (%LOCALAPPDATA%/Flyer Engine/flyer-engine.exe).
 * Also the offline guard (installer-plan.md §8): fails on any request that leaves the app.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { attachDesktop, check, failed, fillShow, FIXTURES, ROOT } from './lib.mjs';

const EXE = process.env.DESKTOP_EXE || path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe');
const LOCAL = /^(https?:\/\/tauri\.localhost|tauri:|ipc:|https?:\/\/ipc\.localhost|data:|blob:|about:)/;

/** Starts the exe with remote debugging; returns the process. */
const launch = (args = []) =>
  spawn(EXE, args, { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' }, stdio: 'ignore' });
const kill = (app) => {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* closed */
  }
};

export default async function () {
  if (!fs.existsSync(EXE)) {
    console.log(`SKIP ${EXE} not built`);
    return 0;
  }
  const app = launch();
  try {
    await new Promise((r) => setTimeout(r, 4000));
    const { browser, page, errors } = await attachDesktop();
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.waitForFunction(() => /\d+ font families/.test(document.querySelector('.tb-meta')?.textContent ?? ''), { timeout: 30000 });
    const fonts = await page.$eval('.tb-meta', (e) => e.textContent);
    check('system fonts listed', parseInt(fonts) > 50, fonts);
    // .ttc collections: a face other than the first (Cambria Math, face 1 of cambria.ttc) loads in WebView2.
    const ttc = await page.evaluate(async () => {
      try {
        await window.__flyer.ensureFamily('Cambria Math');
        await document.fonts.ready;
        return { loaded: document.fonts.check('40px "Cambria Math"'), faces: [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Cambria Math').map((f) => f.status) };
      } catch (e) {
        return { error: String(e) };
      }
    });
    if (fs.existsSync(path.join(process.env.WINDIR || 'C:/Windows', 'Fonts/cambria.ttc')))
      check('.ttc collection: a second face (Cambria Math) loads', ttc.loaded === true && ttc.faces?.includes('loaded'), JSON.stringify(ttc));
    const photos = fs.readdirSync(FIXTURES).filter((f) => f.startsWith('band') && f.endsWith('.jpg')).map((f) => path.join(FIXTURES, f));
    await fillShow(page, { photos, bandLogo: path.join(FIXTURES, 'band-logo.png'), headliner: 'NOCTURNA', date: '2026-11-27', venue: 'Nodriza Estudio', city: 'Monterrey', state: 'N.L.', acts: [['Glass Teeth']] });
    const t0 = Date.now();
    await page.click('.show-dialog button[type=submit]');
    await page.waitForFunction(() => { const n = document.querySelectorAll('.card').length; return n > 0 && document.querySelectorAll('.card img').length === n && !document.querySelector('.gallery .busy'); }, { timeout: 180000 });
    // Every photo × layout, plus a B&W twin of each flyer that isn't B&W.
    const counts = await page.evaluate(() => { const vs = window.__flyer.useProject.getState().variants; return { n: vs.length, dark: vs.filter((v) => v.recipe.style.darkTwin).length, grain: vs.filter((v) => v.recipe.style.finish === 'grain').length, layouts: new Set(vs.map((v) => v.recipe.templateId)).size }; });
    check('every photo × layout × colour/B&W in the desktop app', counts.n - counts.dark - counts.grain === photos.length * counts.layouts * 2 && counts.dark > 0 && counts.grain === photos.length * 2, `${counts.n} flyers in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    const used = await page.evaluate(() => [...new Set(window.__flyer.useProject.getState().variants.flatMap((v) => v.doc.elements.filter((e) => e.type === 'text').map((e) => e.fontFamily)))]);
    check('several installed font families used', used.length >= 3, JSON.stringify(used));
    check('fonts shipped with the app are used', ['Bebas Neue', 'Archivo Black', 'Zilla Slab'].some((f) => used.includes(f)), JSON.stringify(used));
    await page.click('[data-testid=about]');
    const about = await page.$eval('[data-testid=about-dialog]', (e) => e.textContent);
    check('About lists the shipped fonts and licences', ['Bebas Neue', 'Archivo Black', 'Zilla Slab', 'Open Font License'].every((t) => about.includes(t)));
    await page.keyboard.press('Escape');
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
    // Subject masks inside WebView2: the pool (GPU when the PC has one, else CPU workers) gave every photo a mask.
    const subj = await page.evaluate(async () => {
      const { useProject, subjectBackend, subjectStats } = window.__flyer;
      const { show, assets } = useProject.getState();
      return { ep: await subjectBackend(), masks: show.photoIds.filter((id) => assets[id].analysis?.subject?.length === 768).length, n: show.photoIds.length, ms: subjectStats.ms.map(Math.round) };
    });
    check('subject masks work in the desktop app', subj.ep !== 'none' && subj.masks === subj.n, JSON.stringify(subj));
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
    // Offline: every resource since start-up (performance entries) and every request seen here stays in the app.
    const loaded = await page.evaluate(() => [location.href, ...performance.getEntriesByType('resource').map((e) => e.name)]);
    const external = [...new Set([...loaded, ...requests])].filter((u) => !LOCAL.test(u));
    check('works offline: no request leaves the app', external.length === 0, external.slice(0, 5).join(' | ') || `${loaded.length + requests.length} local requests`);
    check('no page errors', errors.length === 0, errors.join(' | '));
    await browser.disconnect();
  } finally {
    kill(app);
  }

  // Double-click a .flyer in Explorer = the exe started with its path: it opens that project (installer file association).
  if (fs.existsSync(path.join(ROOT, 'reference/test-shows/braille/output/braille.flyer'))) {
    await new Promise((r) => setTimeout(r, 1500));
    const second = launch([path.join(ROOT, 'reference/test-shows/braille/output/braille.flyer')]);
    try {
      await new Promise((r) => setTimeout(r, 4000));
      const { browser, page } = await attachDesktop();
      await page.waitForFunction(() => window.__flyer?.useProject.getState().fileName === 'braille.flyer', { timeout: 120000 });
      const st = await page.evaluate(() => { const p = window.__flyer.useProject.getState(); return { n: p.variants.length, missing: p.missing.length, dialog: !!document.querySelector('.show-dialog') }; });
      check('started with a .flyer → opens it (file association)', st.n > 0 && st.missing === 0 && !st.dialog, JSON.stringify(st));
      // Closing with unsaved changes asks first: No keeps the window, Yes closes the app. The desktop's confirm is a
      // native async dialog CDP can't click, so the test answers through a stub that records the questions.
      await page.evaluate(() => {
        window.__flyer.useProject.setState({ dirty: true });
        const answers = [false, true];
        window.__asked = [];
        window.confirm = (m) => (window.__asked.push(m), Promise.resolve(answers.shift()));
      });
      const exited = new Promise((r) => second.once('exit', () => r(true)));
      await page.evaluate(() => window.__flyer.closeWindow()).catch(() => {});
      await new Promise((r) => setTimeout(r, 1500));
      const afterNo = await page.evaluate(() => ({ alive: true, asked: window.__asked.length })).catch(() => ({ alive: false, asked: -1 }));
      await page.evaluate(() => void window.__flyer.closeWindow()).catch(() => {});
      const closed = await Promise.race([exited, new Promise((r) => setTimeout(() => r(false), 10000))]);
      check('closing with unsaved changes asks: No keeps the window, Yes closes the app', afterNo.alive && afterNo.asked === 1 && closed === true, JSON.stringify({ afterNo, closed }));
      await browser.disconnect().catch(() => {});
    } finally {
      kill(second);
    }
  }
  return failed();
}
