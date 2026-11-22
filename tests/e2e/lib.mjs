/**
 * Shared helpers for the end-to-end tests (puppeteer-core + the installed Microsoft Edge).
 * See docs/dev-guide.md → Testing.
 */
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURES = path.join(ROOT, 'tests/e2e/fixtures');
export const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const PREVIEW_URL = 'http://localhost:4173';

let failures = 0;
export function check(name, ok, extra = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` ${extra}` : ''}`);
}
export const failed = () => failures;

/** Headless Edge on the vite preview build. Downloads are captured in window.__blobs / __downloads. */
export async function openBrowser({ lang = 'en-US' } = {}) {
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: true,
    defaultViewport: { width: 1440, height: 900 },
    args: [`--lang=${lang}`],
  });
  const page = await browser.newPage();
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
      const { useProject, renderPng } = window.__flyer;
      const v = useProject.getState().variants[k];
      const buf = new Uint8Array(await (await renderPng(v.doc)).arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const r = v.recipe;
      const name = r
        ? `${r.templateId}-${r.style.treatment}-${r.style.density}${r.style.hideBandName ? '-noband' : r.style.useLogo ? '-logo' : ''}${r.style.darkTwin ? '-dark' : ''}`
        : 'custom';
      return { name, photo: r?.photoId, data: btoa(s) };
    }, k);
    out.push({ name: o.name, photo: o.photo, png: Buffer.from(o.data, 'base64') });
  }
  return out;
}
