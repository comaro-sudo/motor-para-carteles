/**
 * Shared helpers for the end-to-end tests (puppeteer-core + the installed Microsoft Edge).
 * See docs/dev-guide.md → Testing.
 */
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURES = path.join(ROOT, 'tests/e2e/fixtures');
/**
 * The Edge to drive. While an Edge update is pending (two version folders + new_edge_proxy.exe), the
 * top-level msedge.exe hands off to the new version and exits with code 0, so puppeteer reports
 * "Failed to launch". The newest version folder's own msedge.exe avoids that. EDGE_PATH overrides.
 */
function findEdge() {
  if (process.env.EDGE_PATH) return process.env.EDGE_PATH;
  if (process.platform === 'darwin') {
    for (const p of [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ]) if (fs.existsSync(p)) return p;
  }
  if (process.platform === 'linux') {
    for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'])
      if (fs.existsSync(p)) return p;
  }
  const app = 'C:/Program Files (x86)/Microsoft/Edge/Application';
  try {
    const versions = fs
      .readdirSync(app)
      .filter((d) => /^\d+(\.\d+)+$/.test(d) && fs.existsSync(path.join(app, d, 'msedge.exe')))
      .sort((a, b) => {
        const x = a.split('.').map(Number);
        const y = b.split('.').map(Number);
        for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
        return 0;
      });
    if (versions.length) return path.join(app, versions[0], 'msedge.exe');
  } catch {
    /* fall back below */
  }
  return path.join(app, 'msedge.exe');
}
export const EDGE = findEdge();
export const PREVIEW_URL = 'http://localhost:4173';

let failures = 0;
export function check(name, ok, extra = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` ${extra}` : ''}`);
}
export const failed = () => failures;

/** Headless Edge on the vite preview build. Downloads are captured in window.__blobs / __downloads. */
/**
 * Starts headless Edge. Some Edge builds (seen with 157/158, 2026-11-24) relaunch themselves into a new
 * process right away, so the process puppeteer started exits with code 0 ("Failed to launch the browser
 * process") while the real browser keeps running. So: start it ourselves with a debugging port (the
 * relaunched browser keeps the arguments) and connect to that.
 */
async function launchEdge(args, defaultViewport) {
  // puppeteer.launch only when asked (EDGE_LAUNCH=puppeteer): with a relaunching Edge its failed attempt
  // also crashes the run while deleting a temp profile the relaunched browser still holds (EBUSY).
  if (process.env.EDGE_LAUNCH === 'puppeteer') return puppeteer.launch({ executablePath: EDGE, headless: true, defaultViewport, args });
  const port = 9300 + Math.floor(Math.random() * 600);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-edge-'));
  // puppeteer's own default flags (automation, hidden scrollbars, no throttling…), so pages behave as
  // with puppeteer.launch; then the port.
  // Switches must come before the start page: Edge's relaunch drops anything after it.
  const flags = puppeteer.defaultArgs({ headless: true, userDataDir: dir, args }).filter((f) => f.startsWith('--'));
  spawn(EDGE, [...flags, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' }).unref();
  for (let i = 0; i < 120; i++) {
    try {
      const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport });
      const close = browser.close.bind(browser);
      browser.close = async () => {
        await close().catch(() => {});
        await new Promise((r) => setTimeout(r, 1000));
        // Best effort: Edge can hold the profile a little longer; it's a temp folder either way.
        try {
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
        } catch {
          /* left for the OS temp clean-up */
        }
      };
      return browser;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`Edge did not open its debugging port ${port} (${EDGE})`);
}

export async function openBrowser({ lang = 'en-US' } = {}) {
  const browser = await launchEdge([`--lang=${lang}`], { width: 1440, height: 900 });
  const page = await browser.newPage();
  // The language must hold even when Edge relaunched itself and dropped --lang: the app formats
  // dates and words from navigator.language.
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setLocaleOverride', { locale: lang }).catch(() => {});
  await page.setExtraHTTPHeaders({ 'Accept-Language': lang });
  await page.evaluateOnNewDocument((l) => {
    Object.defineProperty(navigator, 'language', { get: () => l });
    Object.defineProperty(navigator, 'languages', { get: () => [l] });
  }, lang);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
  await page.evaluateOnNewDocument(() => {
    window.__blobs = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = (b) => (window.__blobs.push({ b }), orig(b));
    HTMLAnchorElement.prototype.click = function () {
      window.__downloads = (window.__downloads ?? 0) + 1;
    };
  });
  await page.goto(PREVIEW_URL, { waitUntil: 'networkidle0' });
  return { browser, page, errors };
}

/** Attaches to the desktop exe started with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222. */
export async function attachDesktop() {
  const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
  const [page] = await browser.pages();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { browser, page, errors };
}

/** Sets a React-controlled input (date/time inputs can't be typed into reliably). */
export const setValue = (page, sel, v) =>
  page.$eval(
    sel,
    (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    v,
  );

export async function clickButton(page, scope, text) {
  for (const b of await page.$$(`${scope} button`)) {
    if ((await b.evaluate((e) => e.textContent)).includes(text)) return b.click();
  }
  throw new Error(`button "${text}" not found in ${scope}`);
}

/**
 * Fills the Show details dialog. `show` uses the input names of ShowDialog.tsx;
 * `acts` = [[name, origin], …]; `photos`/`logos`/`bandLogo` are file paths.
 */
export async function fillShow(page, { photos = [], logos = [], bandLogo, acts = [], actLogos = [], ...fields }) {
  await page.waitForSelector('[data-testid=photos-input]', { timeout: 30000 });
  let photosMs = 0;
  if (photos.length) {
    const t0 = Date.now();
    await (await page.$('[data-testid=photos-input]')).uploadFile(...photos);
    await page.waitForFunction((n) => document.querySelectorAll('.photo-pool .thumb').length >= n, { timeout: 60000 }, photos.length);
    photosMs = Date.now() - t0; // wall clock: upload → every thumbnail shown
  }
  if (bandLogo) {
    await (await page.$('[data-testid=band-logo-input]')).uploadFile(bandLogo);
    await page.waitForSelector('.band-logo img', { timeout: 30000 });
  }
  if (logos.length) await (await page.$('[data-testid=logos-input]')).uploadFile(...logos);
  for (const [name, value] of Object.entries(fields)) {
    if (['date', 'doorsTime', 'showTime'].includes(name)) await setValue(page, `input[name=${name}]`, value);
    else await page.type(`input[name=${name}]`, value);
  }
  for (const [i, [n, o]] of acts.entries()) {
    if (i > 0) await page.click('.add-support');
    await page.type(`input[name=support-${i}]`, n);
    if (o) await page.type(`input[name=support-origin-${i}]`, o);
  }
  // [act index, file]: a support act's logo (cleaned like the band logo).
  for (const [i, file] of actLogos) {
    await (await page.$(`[data-testid=act-logo-${i}]`)).uploadFile(file);
    await page.waitForFunction((k) => document.querySelectorAll('.support-row')[k]?.querySelector('.act-logo img'), { timeout: 30000 }, i);
  }
  return { photosMs };
}

/** Renders every variant at full size inside the page and returns [{name, png: Buffer}]. */
export async function renderAll(page) {
  // One call per flyer: big batches (190+) would exceed the protocol timeout in a single call.
  const n = await page.evaluate(() => window.__flyer.useProject.getState().variants.length);
  const out = [];
  for (let k = 0; k < n; k++) {
    const o = await page.evaluate(async (k) => {
      const { useProject, pngOf: renderPng } = window.__flyer;
      const v = useProject.getState().variants[k];
      const buf = new Uint8Array(await (await renderPng(v.doc)).arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const r = v.recipe;
      const name = r
        ? `${r.templateId}-${r.style.treatment}-${r.style.density}${r.style.hideBandName ? '-noband' : r.style.useLogo ? '-logo' : ''}${r.style.darkTwin ? '-dark' : ''}${r.style.mainColor === 2 ? '-c2' : ''}`
        : 'custom';
      return { name, photo: r?.photoId, data: btoa(s) };
    }, k);
    out.push({ name: o.name, photo: o.photo, png: Buffer.from(o.data, 'base64') });
  }
  return out;
}
