/**
 * N1 of docs/plans/platform/native-ui-plan.md, step 2: record every 2D canvas call Konva makes while it draws real
 * BRAILLE flyers (software path, what the render workers draw), replay the calls with Skia
 * (crates/flyer-render, `flyer-render-replay`), and compare: the final pixels, every measureText width and every
 * getImageData read. Photos go over as decoded pixels (PNG, lossless), so this tests drawing, not JPEG decoding.
 *
 *   npx tauri build --no-bundle
 *   npm run skia
 *   node scripts/bench/n1-replay.mjs            # N=<flyers> (default 60), WIDTH=<px> (default 320), ONLY=<index>
 *   SET=cover node scripts/bench/n1-replay.mjs  # S5: flyers built to cover layouts, styles, fonts, odd text; PRINT=1: print size
 *   SET=core …                                  # flyer-render R2: only a background and plain photos (no text, no filters)
 *   DOCS=1 …                                    # only each flyer's document and assets (flyer-render-plan.md §3)
 *   TIME=1 …                                    # WebView2's time per flyer, no recording (flyer-render R5; RUNS=7)
 *   BATCH=1 …                                   # the app's batch: every flyer through thumbOf (render workers, JPEG
 *                                               # 0.85), as many at once as the app asks for; wall-clock (R6; RUNS=5)
 *   ENCODED=1 …                                 # the app's encoded bytes: <dir>/encoded/flyer-XX.jpg (thumbOf at
 *                                               # WIDTH) and flyer-XX.png (pngOf, true size) (R6)
 */
import { execFileSync, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachDesktop, ROOT } from '../../tests/e2e/lib.mjs';

const N = +(process.env.N ?? 60);
const WIDTH = +(process.env.WIDTH ?? 320);
// Skia built from source like Chromium (native-ui-plan.md §6) when there; N1_PREBUILT=1 uses the skia-safe prebuilt.
// Skia built from source like Chromium (`npm run skia`, into target/skia-src); N1_PREBUILT=1: skia-safe's prebuilt.
const SRC_REPLAY = path.join(ROOT, 'target/skia-src/release/flyer-render-replay.exe');
const REPLAY = !process.env.N1_PREBUILT && fs.existsSync(SRC_REPLAY) ? SRC_REPLAY : path.join(ROOT, 'crates/flyer-render/target/release/flyer-render-replay.exe');
// Cover sets go to their own folder, so the batch traces (used by n1-stability.mjs) stay.
// One folder per set and size, so recording one size never overwrites another: replay-320, replay-cover-1080,
// replay-cover-print (print flyers carry their own size).
const dir = path.join(ROOT, 'bench/tmp/n1', `replay${process.env.SET ? `-${process.env.SET}` : ''}${process.env.PRINT ? '-print' : `-${WIDTH}`}`);
fs.mkdirSync(dir, { recursive: true });
const outDir = path.join(ROOT, 'reference/test-shows/braille/output');
const project = [path.join(outDir, 'braille.flyer'), ...fs.readdirSync(outDir).map((d) => path.join(outDir, d, 'braille.flyer'))]
  .filter((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('"src":"data:'))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!project) throw new Error('no BRAILLE project with embedded photos in output/ (run npm run test:e2e:braille)');

/** Runs in the page: hooks the 2D context and canvas sizes, and records calls until stop(). */
function installRecorder() {
  const P = CanvasRenderingContext2D.prototype;
  const C = HTMLCanvasElement.prototype;
  const G = CanvasGradient.prototype;
  const orig = {};
  let ops = null;
  const ids = new WeakMap();
  let nextCanvas = 0;
  const gradIds = new WeakMap();
  let nextGrad = 0;
  const bmKeys = new WeakMap();
  const sentBitmaps = new Set();
  let newBitmaps = {};
  let blobs = [];
  let finalCanvas = null;
  const fnv = (d) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 0x01000193);
    return h >>> 0;
  };
  const b64 = (u8) => {
    let s = '';
    for (let k = 0; k < u8.length; k += 0x8000) s += String.fromCharCode(...u8.subarray(k, k + 0x8000));
    return btoa(s);
  };
  let declared = new Set();
  let getContextRaw = null;
  const cid = (c) => {
    if (!ids.has(c)) ids.set(c, nextCanvas++);
    const id = ids.get(c);
    if (ops && !declared.has(id)) {
      declared.add(id);
      // A canvas made before this recording (Konva's measuring canvas, cached crops): send what it holds.
      let pixels = null;
      if (c.width * c.height > 0 && c.__n1had2d) {
        const g = getContextRaw.call(c, '2d');
        blobs.push(b64(new Uint8Array(orig.getImageData.value.call(g, 0, 0, c.width, c.height).data.buffer)));
        pixels = blobs.length - 1;
      }
      ops.push(['canvas', id, c.width, c.height, pixels]);
    }
    return id;
  };
  const bitmapKey = (bmp) => {
    if (bmKeys.has(bmp)) return bmKeys.get(bmp);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
    const key = `${bmp.width}x${bmp.height}-${fnv(d).toString(16)}`;
    bmKeys.set(bmp, key);
    if (!sentBitmaps.has(key)) {
      sentBitmaps.add(key);
      newBitmaps[key] = { w: bmp.width, h: bmp.height, data: d };
    }
    return key;
  };
  const enc = (a) => {
    if (a === undefined || a === null) return null;
    if (typeof a !== 'object') return a;
    if (a instanceof HTMLCanvasElement) return { canvas: cid(a) };
    if (a instanceof ImageBitmap) return { bitmap: bitmapKey(a) };
    if (a instanceof ImageData) {
      blobs.push(b64(new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength)));
      return { imagedata: blobs.length - 1, w: a.width, h: a.height };
    }
    if (a instanceof CanvasGradient) return { grad: gradIds.get(a) };
    return { unknown: a.constructor?.name ?? 'object' };
  };
  for (const name of Object.getOwnPropertyNames(P)) {
    const d = Object.getOwnPropertyDescriptor(P, name);
    if (typeof d.value === 'function' && name !== 'constructor') {
      orig[name] = d;
      const fn = d.value;
      Object.defineProperty(P, name, {
        ...d,
        value: function (...args) {
          if (!ops) return fn.apply(this, args);
          const id = cid(this.canvas);
          if (name === 'getTransform' || name === 'isPointInPath') return fn.apply(this, args);
          const rec = [id, name, ...args.map(enc)];
          ops.push(rec);
          const r = fn.apply(this, args);
          if (window.__n1checks && /^(drawImage|fill|stroke|fillRect|strokeRect|clearRect|fillText|strokeText|putImageData)$/.test(name) && this.canvas.width * this.canvas.height > 0)
          {
            const d = orig.getImageData.value.call(this, 0, 0, this.canvas.width, this.canvas.height).data;
            const chk = [id, 'check', fnv(d)];
            // DUMP=<canvas id>: also keep that canvas's pixels at each check (bench/tmp/n1/replay-<width>/dump-<op>.rgba).
            if (window.__n1dump === id) {
              blobs.push(b64(new Uint8Array(d.buffer)));
              chk.push({ dump: blobs.length - 1, w: this.canvas.width, h: this.canvas.height });
            }
            ops.push(chk);
          }
          if (name === 'measureText') rec.push({ width: r.width });
          else if (name === 'getImageData') rec.push({ hash: fnv(r.data) });
          else if (name === 'createLinearGradient' || name === 'createRadialGradient') {
            gradIds.set(r, nextGrad);
            rec.push({ gradId: nextGrad++ });
          }
          return r;
        },
      });
    } else if (d.set) {
      orig[name] = d;
      const set = d.set;
      Object.defineProperty(P, name, {
        ...d,
        set: function (v) {
          if (ops) ops.push([cid(this.canvas), 'set', name, enc(v)]);
          return set.call(this, v);
        },
      });
    }
  }
  const addStop = G.addColorStop;
  G.addColorStop = function (o, c) {
    if (ops) ops.push([-1, 'addColorStop', gradIds.get(this), o, c]);
    return addStop.call(this, o, c);
  };
  for (const prop of ['width', 'height']) {
    const d = Object.getOwnPropertyDescriptor(C, prop);
    Object.defineProperty(C, prop, {
      ...d,
      set: function (v) {
        if (ops) ops.push([cid(this), 'size', prop, v]);
        return d.set.call(this, v);
      },
    });
  }
  const getContext = C.getContext;
  getContextRaw = getContext;
  C.getContext = function (...args) {
    // The real call first: the context must be made with the caller's options (willReadFrequently), not by our
    // pixel read in cid().
    const r = getContext.apply(this, args);
    if (args[0] === '2d') this.__n1had2d = true;
    if (ops) {
      const id = cid(this);
      ops.push([id, 'getContext', this.width, this.height, JSON.stringify(args[1] ?? null)]);
    }
    return r;
  };
  // The flyer's last canvas: renderThumbnail turns it into a JPEG data URL right after drawing.
  const toDataURL = C.toDataURL;
  C.toDataURL = function (...args) {
    if (ops) {
      const g = getContext.call(this, '2d');
      ops.push([cid(this), 'final']);
      finalCanvas = { id: cid(this), w: this.width, h: this.height, data: b64(new Uint8Array(orig.getImageData.value.call(g, 0, 0, this.width, this.height).data.buffer)) };
    }
    return toDataURL.apply(this, args);
  };
  window.__n1rec = {
    start() {
      ops = [];
      declared = new Set();
      blobs = [];
      newBitmaps = {};
      finalCanvas = null;
    },
    stop() {
      const r = { ops, blobs, final: finalCanvas, bitmapKeys: Object.keys(newBitmaps) };
      ops = null;
      return r;
    },
    /** One new bitmap as a lossless PNG (base64), then forgotten here. */
    async bitmapPng(key) {
      const { w, h, data } = newBitmaps[key];
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
      const blob = await c.convertToBlob({ type: 'image/png' });
      delete newBitmaps[key];
      return b64(new Uint8Array(await blob.arrayBuffer()));
    },
  };
}

/** In the page: the S5 coverage flyers (see SET=cover), kept in window.__n1 like the batch; returns how many. */
async function buildCoverSet(print) {
  const f = window.__flyer;
  const st = f.useProject.getState();
  const env = await f.buildEnv();
  const base = st.variants.filter((v) => v.recipe);
  const photos = [...new Set(base.map((v) => v.recipe.photoId))];
  const pick = (k) => base.find((v) => v.recipe.photoId === photos[k % photos.length]).recipe;
  const out = [];
  const add = (label, recipe, show = st.show, extra = {}) => {
    try {
      const e = { ...env, ...(extra.presetId ? { presetId: extra.presetId } : {}) };
      const doc = f.buildFlyer(recipe, show, st.assets, e);
      out.push({ label, recipe, doc, ...(extra.width ? { width: extra.width } : {}) });
    } catch (err) {
      out.push({ label: `${label} (build failed: ${err.message})`, skip: true });
    }
  };
  if (print) {
    for (const [k, t] of ['poster', 'house', 'night', 'lineup'].entries()) {
      const r = { ...pick(k), templateId: t };
      delete r.format;
      add(`print ${t}`, r, st.show, { presetId: 'tabloid', width: 3375 });
    }
    window.__n1 = out.filter((v) => !v.skip);
    return window.__n1.length;
  }
  const templates = ['poster', 'house', 'editorial', 'lineup', 'night', 'admat', 'grid', 'collage', 'promo', 'centerpiece', 'cutout', 'logowall', 'settimes', 'runsheet'];
  templates.forEach((t, k) => {
    add(t, { ...pick(k), templateId: t });
    add(`${t} 9:16`, { ...pick(k + 3), templateId: t, format: 'portrait-9x16' });
  });
  const styles = [
    ['bw', { treatment: 'bw' }], ['duotone', { treatment: 'duotone' }], ['neon', { treatment: 'neon' }],
    ['folds', { finish: 'folds' }], ['paper_folds', { finish: 'paper_folds' }], ['clean', { finish: 'clean' }],
    ['no logo', { useLogo: false }], ['minimal', { density: 'minimal' }], ['left', { align: 'left' }],
    ['no band name', { hideBandName: true }], ['inset', { placement: 'inset' }], ['zoomed in', { zoomIn: true }],
    ['vhs-medium', { mirrorFaces: 'vhs-medium' }], ['blur-soft', { mirrorFaces: 'blur-soft' }], ['main colour 2', { mainColor: 2 }],
  ];
  styles.forEach(([name, patch], k) => {
    for (const t of ['poster', 'house', 'night']) add(`${t} ${name}`, { ...pick(k * 3 + t.length), templateId: t, style: { ...pick(k * 3 + t.length).style, ...patch } });
  });
  env.fontPairs.forEach((fp, k) => {
    for (const t of ['poster', 'house']) add(`${t} font ${fp.id}`, { ...pick(k + 1), templateId: t, style: { ...pick(k + 1).style, fontPairId: fp.id } });
  });
  // Text the batch never has: long names that wrap, accents, ñ, ·, $, and characters the fonts lack (fallback fonts).
  const odd = {
    ...st.show,
    headliner: 'Los Ñandúes Ácidos de la Sierra',
    eventName: 'Señal · Ruido · Ölé $ ¿Qué?',
    venue: 'Café Tacuba «El Güero»',
    support: [{ name: 'Mötley Crüe Tributo', origin: 'Saltillo' }, { name: 'Кино', origin: '' }, { name: '東京事変', origin: '' }, { name: 'Ελληνικά ★ ♥', origin: '' }],
  };
  ['poster', 'house', 'night', 'lineup', 'editorial'].forEach((t, k) => add(`${t} odd text`, { ...pick(k + 5), templateId: t, style: { ...pick(k + 5).style, useLogo: false } }, odd));
  // Comunicados (added 2026-12-25, after the first 92, so those keep their numbers and golden hashes): a short
  // statement in every backdrop, 3:4 and 9:16, and a long one as a carousel, every slide it has.
  const short = ['# Comunicado', '¿Qué tal, Monterrey? Queremos contarles que el 16 de enero será nuestro último show del año, en «Nodriza».', 'Gracias por cada canción compartida. Traigan a sus amigos.', '— BRAILLE'].join('\n\n');
  const long = ['# Un año en la carretera', ...Array.from({ length: 7 }, (_, i) => `${i + 1}. Este año tocamos en ciudades que nunca imaginamos, conocimos bandas increíbles y aprendimos a parar cuando hace falta. Gracias a quien compró un disco, una playera o un boleto.`), '— BRAILLE'].join('\n\n');
  const com = (k, backdrop, extra = {}) => {
    const src = pick(k).style;
    const onPhoto = backdrop === 'photo';
    return { ...pick(k), templateId: 'comunicado', style: { ...src, backdrop, density: 'full', placement: 'full', align: 'center', ...(onPhoto ? { fg: '#ffffff', accent: '#ffffff' } : {}), ...extra } };
  };
  ['plain', 'photo', 'split'].forEach((b, k) => {
    add(`comunicado ${b}`, com(k + 2, b), { ...st.show, comunicado: short });
    add(`comunicado ${b} 9:16`, { ...com(k + 4, b), format: 'portrait-9x16' }, { ...st.show, comunicado: short });
  });
  for (const b of ['plain', 'split']) {
    for (let slide = 0; slide < 3; slide++) {
      const r = com(b.length, b, { slide: slide || undefined });
      const show = { ...st.show, comunicado: long };
      const mark = f.buildFlyer(r, show, st.assets, env).elements.find((e) => e.bind === 'comSlide')?.text;
      if (mark && +mark.split('/')[0] === slide + 1) add(`comunicado ${b} long ${mark}`, r, show);
    }
  }
  window.__n1 = out.filter((v) => !v.skip);
  window.__n1skipped = out.filter((v) => v.skip).map((v) => v.label);
  return window.__n1.length;
}

/**
 * In the page: the flyer-render R2 set (flyer-render-plan.md §4), flyers with only what R2 ports: the background
 * and plain photos (crop, position, rotation, opacity; no filters, mirrored crops, soft fill or tape), so they can
 * be compared call for call before text is ported. Each takes a batch flyer and keeps only its photos, stripped.
 */
async function buildCoreSet() {
  const f = window.__flyer;
  const st = f.useProject.getState();
  const base = st.variants.filter((v) => v.recipe && v.doc.elements.some((e) => e.type === 'image'));
  const plain = (e) => {
    const c = { ...e };
    for (const k of ['grayscale', 'contrast', 'duotone', 'saturation', 'luminance', 'levels', 'tint', 'finish', 'outline', 'cutout', 'tape', 'mirrorPad', 'mirrorFaces', 'softFill']) delete c[k];
    return c;
  };
  const photosOf = (k) => base[k % base.length].doc.elements.filter((e) => e.type === 'image').map(plain);
  const docOf = (k, elements, artboard = {}) => {
    const d = base[k % base.length].doc;
    return { ...d, artboard: { ...d.artboard, ...artboard }, elements };
  };
  const out = [];
  const add = (label, doc, width) => out.push({ label, doc, ...(width ? { width } : {}) });
  add('background only', docOf(0, []));
  add('one photo', docOf(1, photosOf(1).slice(0, 1)));
  add('all photos', docOf(2, photosOf(2)));
  const main = photosOf(3)[0];
  add('rotated, see-through', docOf(3, [{ ...main, x: 0.2, y: 0.15, w: 0.6, rotation: 7.5, opacity: 0.6 }]));
  add('two overlapping', docOf(4, [{ ...main, w: 0.7 }, { ...photosOf(4)[0], x: 0.33, y: 0.41, w: 0.55, rotation: -12, crop: undefined }]));
  add('hidden and missing', docOf(5, [{ ...main, visible: false }, { ...main, assetId: 'no-such-asset', x: 0.1 }, { ...photosOf(5)[0], x: 0.05, y: 0.62, w: 0.45, opacity: 0.85 }]));
  add('9:16', docOf(6, photosOf(6), { width: 1080, height: 1920, presetId: 'ig-story' }));
  add('light background', docOf(7, [{ ...photosOf(7)[0], x: 0.1, y: 0.1, w: 0.8, rotation: 90 }], { background: '#f2e8d5' }));
  add('one photo 320', docOf(1, photosOf(1).slice(0, 1)), 320);
  add('rotated 320', docOf(3, [{ ...main, x: 0.2, y: 0.15, w: 0.6, rotation: 7.5, opacity: 0.6 }]), 320);
  add('9:16 333', docOf(6, photosOf(6), { width: 1080, height: 1920, presetId: 'ig-story' }), 333);
  // flyer-render R3 (added after the first 11, so they keep their numbers): whole batch flyers, texts as they are,
  // photos made plain, so shadowed and outlined text over photos (Konva's buffer canvas) is drawn before R4 ports
  // the photo filters. Then what no batch flyer has: labels (box, pill, starburst, full width), text on an arc
  // (both ways), rotated and see-through text.
  const step = Math.max(1, Math.floor(base.length / 16));
  for (let k = 0; k < 16; k++) {
    const v = base[(k * step) % base.length];
    add(`batch ${v.recipe.templateId} plain photos`, { ...v.doc, elements: v.doc.elements.map((e) => (e.type === 'image' ? plain(e) : e)) }, k % 4 === 3 ? 320 : undefined);
  }
  const textOf = (k) => base[k % base.length].doc.elements.filter((e) => e.type === 'text' && e.text);
  const t0 = textOf(0);
  const big = t0.reduce((a, e) => (e.fontSize > a.fontSize ? e : a), t0[0]);
  const small = t0.filter((e) => e !== big).slice(0, 2);
  const lbl = (e, label, extra = {}) => ({ ...e, label: { fill: '#e8402f', padding: 0.3, ...label }, ...extra });
  add('labels', docOf(0, [...photosOf(0).slice(0, 1),
    lbl(small[0] ?? big, { shape: 'box' }, { y: 0.1 }),
    lbl(small[1] ?? big, { shape: 'pill', fill: '#ffffff' }, { y: 0.25, fill: '#111111', shadow: false }),
    lbl({ ...big, text: '2x1' }, { shape: 'starburst', fill: '#ffd400' }, { x: 0.6, y: 0.55, w: 0.3, rotation: -8, fill: '#111111' }),
    lbl(small[0] ?? big, { shape: 'box', fullWidth: true, fill: '#202020' }, { y: 0.8, align: 'center' })]));
  add('text on an arc', docOf(0, [...photosOf(0).slice(0, 1), { ...big, arc: 0.6, y: 0.2 }, { ...big, arc: -0.4, y: 0.6, align: 'left' }, { ...(small[0] ?? big), arc: 1, y: 0.85, align: 'right' }]));
  add('rotated and see-through text', docOf(1, [...photosOf(1).slice(0, 1), ...textOf(1).map((e, i) => ({ ...e, rotation: [12, -7.5, 90, 0][i % 4], opacity: i % 3 === 1 ? 0.55 : e.opacity }))]));
  add('labels 320', docOf(0, [...photosOf(0).slice(0, 1), lbl(small[0] ?? big, { shape: 'pill' }, { y: 0.3, rotation: 5 })]), 320);
  // flyer-render R4: what no recorded flyer has: soft fill (the blurred copy behind a narrower photo) and the folds
  // and paper + folds finishes (Math.exp), each also at 320 px.
  const narrow = (e, extra = {}) => ({ ...e, x: 0.15, y: 0.12, w: 0.7, ...extra });
  const softDoc = (k) => { const p = photosOf(k)[0]; return docOf(k, [{ ...p, x: 0, y: 0, w: 1, softFill: true }, narrow(p)]); };
  add('soft fill', softDoc(2));
  add('folds finish', docOf(3, [{ ...photosOf(3)[0], finish: { kind: 'folds', seed: 4242 } }]));
  add('paper and folds finish', docOf(4, [{ ...photosOf(4)[0], finish: { kind: 'paper_folds', seed: 777 } }, narrow(photosOf(4)[0], { finish: { kind: 'folds', seed: 9 }, rotation: -4 })]));
  add('soft fill 320', softDoc(5), 320);
  add('paper and folds 320', docOf(6, [{ ...photosOf(6)[0], finish: { kind: 'paper_folds', seed: 31337 } }]), 320);
  window.__n1 = out;
  return out.length;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-n1r-'));
const app = spawn(path.join(ROOT, 'src-tauri/target/release/flyer-engine.exe'), [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222', FLYER_E2E_SAVE_DIR: tmp },
  stdio: 'ignore',
});
const rows = [];
try {
  await new Promise((r) => setTimeout(r, 3000));
  const { browser, page } = await attachDesktop();
  await page.waitForFunction(() => !!window.__flyer?.ab, { timeout: 30000 });
  let n = await page.evaluate(async (json, N) => {
    const f = window.__flyer;
    await f.openFromJson('braille.flyer', json);
    const vs = f.useProject.getState().variants.filter((v) => v.recipe);
    const step = Math.max(1, Math.floor(vs.length / N));
    window.__n1 = vs.filter((_, i) => i % step === 0).slice(0, N);
    return window.__n1.length;
  }, fs.readFileSync(project, 'utf8'), N);
  // SET=cover (stability test S5, native-ui-plan.md §7): instead of the project's batch, flyers built to cover what
  // the batch doesn't: every layout, treatment, finish and font pair, logo/no logo, minimal, left-aligned, the
  // mirror-face styles, zoomed in, 9:16, accents/ñ/·/$, glyphs the fonts lack, and print size (PRINT=1, at 1:1).
  if (process.env.SET === 'cover') n = await page.evaluate(buildCoverSet, !!process.env.PRINT);
  if (process.env.SET === 'core') n = await page.evaluate(buildCoreSet);
  if (process.env.SET === 'cover') console.error(JSON.stringify({ cover: n, skipped: await page.evaluate(() => window.__n1skipped ?? []) }));
  // TIME=1 (flyer-render R5): WebView2's time per flyer, without the recorder. renderThumbnail(doc, width, true) with
  // the JPEG encoding skipped (the native renderer doesn't encode yet), and the photos' decoding (createImageBitmap,
  // as renderBitmap) on its own. One warm-up, then RUNS timed runs each (default 7); medians, one JSON line a flyer.
  if (process.env.BATCH) {
    const RUNS = +(process.env.RUNS ?? 5);
    const row = await page.evaluate(async (n, WIDTH, RUNS) => {
      const f = window.__flyer;
      const docs = window.__n1.slice(0, n).map((v) => [v.doc, v.width ?? WIDTH]);
      const atOnce = f.outputsAtOnce();
      const pass = async () => {
        let next = 0;
        const t = performance.now();
        await Promise.all(
          Array.from({ length: atOnce }, async () => {
            while (next < docs.length) {
              const [doc, width] = docs[next++];
              await f.thumbOf(doc, width);
            }
          }),
        );
        return performance.now() - t;
      };
      const first = await pass(); // warm-up: the workers load their photos
      const wall = [];
      for (let k = 0; k < RUNS; k++) wall.push(await pass());
      return { flyers: docs.length, atOnce, firstMs: first, wallMs: [...wall].sort((a, b) => a - b)[wall.length >> 1], allMs: wall };
    }, n, WIDTH, RUNS);
    console.log(JSON.stringify(row));
    n = 0;
  }
  if (process.env.ENCODED) {
    const out = path.join(dir, 'encoded');
    fs.mkdirSync(out, { recursive: true });
    for (let i = 0; i < n; i++) {
      if (process.env.ONLY && +process.env.ONLY !== i) continue;
      const { jpg, png } = await page.evaluate(async (i, WIDTH) => {
        const f = window.__flyer;
        const v = window.__n1[i];
        const url = await f.thumbOf(v.doc, v.width ?? WIDTH);
        const png = new Uint8Array(await (await f.pngOf(v.doc)).arrayBuffer());
        let bin = '';
        for (let k = 0; k < png.length; k += 0x8000) bin += String.fromCharCode(...png.subarray(k, k + 0x8000));
        return { jpg: url.slice(url.indexOf(',') + 1), png: btoa(bin) };
      }, i, WIDTH);
      const name = `flyer-${String(i).padStart(2, '0')}`;
      fs.writeFileSync(path.join(out, `${name}.jpg`), Buffer.from(jpg, 'base64'));
      fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(png, 'base64'));
    }
    console.log(JSON.stringify({ encoded: out }));
    n = 0;
  }
  if (process.env.TIME) {
    const RUNS = +(process.env.RUNS ?? 7);
    for (let i = 0; i < n; i++) {
      if (process.env.ONLY && +process.env.ONLY !== i) continue;
      const row = await page.evaluate(async (i, WIDTH, RUNS) => {
        const f = window.__flyer;
        const v = window.__n1[i];
        const width = v.width ?? WIDTH;
        const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
        const C = HTMLCanvasElement.prototype;
        const toDataURL = C.toDataURL;
        C.toDataURL = () => 'data:,';
        try {
          await f.renderThumbnail(v.doc, width, true);
          const total = [];
          for (let k = 0; k < RUNS; k++) {
            const t = performance.now();
            await f.renderThumbnail(v.doc, width, true);
            total.push(performance.now() - t);
          }
          const ids = [...new Set(v.doc.elements.flatMap((e) => (e.type === 'image' && e.visible !== false ? [e.assetId, ...(e.cutout ? [e.cutout.maskId] : [])] : [])))];
          const blobs = ids.map((id) => f.ab.getBlob(id)).filter((b) => b && b.type !== 'image/svg+xml');
          const decode = [];
          for (let k = 0; k < RUNS; k++) {
            const t = performance.now();
            for (const b of blobs) (await createImageBitmap(b)).close();
            decode.push(performance.now() - t);
          }
          return { i, layout: v.label ?? v.recipe?.templateId, width, totalMs: median(total), decodeMs: median(decode), drawMs: median(total) - median(decode) };
        } finally {
          C.toDataURL = toDataURL;
        }
      }, i, WIDTH, RUNS);
      console.log(JSON.stringify(row));
    }
    n = 0; // nothing to record
  }
  await page.evaluate(installRecorder);
  // CHECKS=1: a hash of the canvas after every drawing call, so the replayer names the first one that differs.
  if (process.env.CHECKS) await page.evaluate(() => (window.__n1checks = true));
  if (process.env.DUMP) await page.evaluate((d) => (window.__n1dump = d), +process.env.DUMP);
  // Each flyer's document and the photos/logos it draws, so the native renderer can draw it from the document
  // (flyer-render-plan.md §3): flyer-XX.doc.json ({ doc, width, assets: { id: mime type } }) and assets/<id>.
  // DOCS=1: only these, the recorded traces stay as they are.
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  for (let i = 0; i < n; i++) {
    if (process.env.ONLY && +process.env.ONLY !== i) continue;
    const name = `flyer-${String(i).padStart(2, '0')}`;
    const docInfo = JSON.parse(
      await page.evaluate(async (i, WIDTH) => {
        const f = window.__flyer;
        const v = window.__n1[i];
        const ids = [...new Set(v.doc.elements.flatMap((e) => (e.type === 'image' ? [e.assetId, ...(e.cutout ? [e.cutout.maskId] : [])] : [])))];
        const assets = {};
        for (const id of ids) {
          const b = f.ab.getBlob(id);
          if (b) assets[id] = b.type;
        }
        return JSON.stringify({ doc: v.doc, width: v.width ?? WIDTH, assets });
      }, i, WIDTH),
    );
    fs.writeFileSync(path.join(dir, `${name}.doc.json`), JSON.stringify(docInfo));
    for (const id of Object.keys(docInfo.assets)) {
      const file = path.join(dir, 'assets', id);
      if (fs.existsSync(file)) continue;
      const b64 = await page.evaluate(async (id) => {
        const b = new Uint8Array(await window.__flyer.ab.getBlob(id).arrayBuffer());
        let s = '';
        for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode(...b.subarray(k, k + 0x8000));
        return btoa(s);
      }, id);
      fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    }
    if (process.env.DOCS) {
      console.log(JSON.stringify({ i, doc: name, assets: Object.keys(docInfo.assets).length }));
      continue;
    }
    const rec = await page.evaluate(async (i, WIDTH) => {
      const f = window.__flyer;
      const v = window.__n1[i];
      // Fonts and photos load before recording starts, so the trace is drawing only.
      const width = v.width ?? WIDTH;
      await f.renderThumbnail(v.doc, width, true);
      window.__n1rec.start();
      await f.renderThumbnail(v.doc, width, true);
      const r = window.__n1rec.stop();
      return JSON.stringify({ layout: v.label ?? v.recipe.templateId, ...r });
    }, i, WIDTH);
    const r = JSON.parse(rec);
    for (const key of r.bitmapKeys) {
      const file = path.join(dir, `bm-${key}.png`);
      if (!fs.existsSync(file)) fs.writeFileSync(file, Buffer.from(await page.evaluate((k) => window.__n1rec.bitmapPng(k), key), 'base64'));
    }
    fs.writeFileSync(path.join(dir, `${name}.web.rgba`), Buffer.from(r.final.data, 'base64'));
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ ops: r.ops, blobs: r.blobs, final: { id: r.final.id, w: r.final.w, h: r.final.h } }));
    let report;
    try {
      report = JSON.parse(execFileSync(REPLAY, [path.join(dir, `${name}.json`), dir, path.join(ROOT, 'public/fonts'), path.join(dir, `${name}.skia.rgba`)], { maxBuffer: 1 << 26 }).toString());
    } catch (e) {
      report = { error: String(e.stderr ?? e).slice(0, 400) };
    }
    let diff = -1;
    let max = 0;
    if (!report.error) {
      const a = fs.readFileSync(path.join(dir, `${name}.web.rgba`));
      const b = fs.readFileSync(path.join(dir, `${name}.skia.rgba`));
      diff = 0;
      for (let p = 0; p < a.length; p += 4) {
        const d = Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]), Math.abs(a[p + 3] - b[p + 3]));
        if (d) diff++;
        max = Math.max(max, d);
      }
    }
    const row = { i, layout: r.layout, ops: r.ops.length, identical: diff === 0, differing: diff, maxLevels: max, ...report };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
  await browser.disconnect();
} finally {
  try {
    execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' });
  } catch {
    /* gone */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
const summary = { project: path.relative(ROOT, project), width: WIDTH, flyers: rows.length, identical: rows.filter((r) => r.identical).length, errors: rows.filter((r) => r.error).length };
if (!process.env.TIME && !process.env.BATCH && !process.env.ENCODED) console.log(JSON.stringify(summary));
if (!process.env.ONLY && !process.env.DOCS && !process.env.TIME && !process.env.BATCH && !process.env.ENCODED) fs.writeFileSync(path.join(ROOT, 'bench/results', `${new Date().toLocaleDateString('sv')}-${os.arch()}-n1-replay${process.env.SET ? `-${process.env.SET}${process.env.PRINT ? '-print' : ''}` : ''}${WIDTH === 320 ? "" : `-${WIDTH}`}.json`), JSON.stringify({ summary, rows }, null, 2) + '\n');
