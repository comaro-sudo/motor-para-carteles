/**
 * Edge face search, measured (docs/plans/faces/edge-faces-plan.md): what do the windows along a photo's edges
 * find that the normal detector missed? Reads a project saved by the desktop app (photos in <name>.assets/),
 * never writes to it. Where the user checked the faces (facesManual), their boxes are the truth.
 *   node tests/e2e/run.mjs edge-faces-report      # PROJECT=<path to .flyer> for another show
 * Writes bench/tmp/edge-faces.json (for `npm run sheet -- edge-faces <out.png>`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, ROOT } from './lib.mjs';
import { newEdgeFaces, sameFace } from '../../src/model/edgeFaces.ts';

const PROJECT = process.env.PROJECT || path.join(ROOT, 'reference/test-shows/braille/user-faces-2026-12-15/braille.flyer');

export default async function () {
  const p = JSON.parse(fs.readFileSync(PROJECT, 'utf8'));
  const dir = PROJECT.replace(/\.flyer$/, '.assets');
  const { browser, page } = await openBrowser();
  const KINDS = ['tiles', 'mirrored', 'mirrored+tiles', 'yunet mirrored'];
  const photos = [];
  const ms = Object.fromEntries(KINDS.map((k) => [k, []]));
  for (const [i, id] of p.show.photoIds.entries()) {
    const a = p.assets[id];
    const an = a.analysis ?? {};
    const r = await page.evaluate(async (b64, mime) => {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: mime }));
      const { ab } = window.__flyer;
      const out = {};
      const time = async (k, fn) => {
        const t0 = performance.now();
        out[k] = { found: await fn(), ms: performance.now() - t0 };
      };
      const W = bmp.width, H = bmp.height, P = 0.25;
      await time('tiles', () => ab.searchEdges(bmp, W, H, 0.5, 2));
      // The photo with its own mirror image P of its size around it: a face cut by the edge becomes whole.
      const pad = new OffscreenCanvas(Math.round(W * (1 + 2 * P)), Math.round(H * (1 + 2 * P)));
      const g = pad.getContext('2d');
      for (const ty of [-1, 0, 1]) for (const tx of [-1, 0, 1]) {
        g.setTransform(tx ? -1 : 1, 0, 0, ty ? -1 : 1, W * P + (tx === 0 ? 0 : tx < 0 ? 0 : 2 * W), H * P + (ty === 0 ? 0 : ty < 0 ? 0 : 2 * H));
        g.drawImage(bmp, 0, 0);
      }
      // Back to photo fractions, keeping the part inside the photo; finds wholly in the mirror are copies.
      const back = (f) => {
        const x0 = f.box.x * (1 + 2 * P) - P, y0 = f.box.y * (1 + 2 * P) - P;
        const x1 = Math.min(1, x0 + f.box.w * (1 + 2 * P)), y1 = Math.min(1, y0 + f.box.h * (1 + 2 * P));
        const x = Math.max(0, x0), y = Math.max(0, y0);
        return x1 - x > 0.01 && y1 - y > 0.01 ? [{ box: { x, y, w: x1 - x, h: y1 - y }, score: f.score }] : [];
      };
      await time('mirrored', async () => (await ab.searchEdges(pad, pad.width, pad.height, 0.5, 1)).flatMap(back));
      await time('mirrored+tiles', async () => (await ab.searchEdges(pad, pad.width, pad.height, 0.5, 2)).flatMap(back));
      // YuNet on the mirrored photo: a box around its 5 points.
      const yunet = (window.__models ??= await ab.webFaceIdModels()).yunet;
      await time('yunet mirrored', async () => {
        const side = Math.max(pad.width, pad.height), ox = (side - pad.width) / 2, oy = (side - pad.height) / 2;
        const c = new OffscreenCanvas(640, 640), cg = c.getContext('2d', { willReadFrequently: true });
        cg.imageSmoothingQuality = 'high';
        cg.drawImage(pad, ox * 640 / side, oy * 640 / side, pad.width * 640 / side, pad.height * 640 / side);
        return (await yunet(cg.getImageData(0, 0, 640, 640).data)).flatMap((r) => {
          const xs = [1, 3, 5, 7, 9].map((k) => (r[k] * side / 640 - ox) / pad.width), ys = [2, 4, 6, 8, 10].map((k) => (r[k] * side / 640 - oy) / pad.height);
          const w = (Math.max(...xs) - Math.min(...xs)) * 2, h = (Math.max(...ys) - Math.min(...ys)) * 2;
          return back({ box: { x: (Math.max(...xs) + Math.min(...xs) - w) / 2, y: (Math.max(...ys) + Math.min(...ys) - h) / 2, w, h }, score: r[0] });
        });
      });
      bmp.close();
      return out;
    }, fs.readFileSync(path.join(dir, a.file)).toString('base64'), a.mime);
    for (const k of KINDS) ms[k].push(r[k].ms);
    photos.push({
      n: i + 1, id, name: a.name, file: path.join(dir, a.file), manual: !!an.facesManual,
      // What the detector alone had found, and the user's truth (members + other faces) where they checked.
      known: an.detectedFaces ?? (an.facesManual ? [] : (an.faces ?? [])),
      truth: an.facesManual ? [...(an.faces ?? []), ...(an.otherFaces ?? [])] : null,
      found: Object.fromEntries(KINDS.map((k) => [k, r[k].found])),
    });
  }
  await browser.close();
  const checked = photos.filter((x) => x.truth);
  const missed = checked.flatMap((x) => x.truth.filter((t) => !x.known.some((k) => sameFace(k, t))).map((t) => ({ n: x.n, t })));
  const nearEdge = missed.filter(({ t }) => newEdgeFaces([{ box: t, score: 1 }], [], 0).length);
  console.log(`${photos.length} photos, ${checked.length} checked by the user; faces the detector missed there: ${missed.length}, of them near an edge: ${nearEdge.length} (photos ${nearEdge.map((m) => m.n).join(', ')})`);
  const med = (v) => Math.round([...v].sort((a, b) => a - b)[v.length >> 1]);
  console.log('search          score | edge faces found (photos) | all missed faces found | finds that are no marked face, checked photos | new on unchecked | ms');
  for (const k of KINDS)
    for (const score of [0.6, 0.75, 0.9]) {
      const good = (x) => x.found[k].filter((f) => f.score >= score);
      const hits = (list) => list.filter((m) => good(photos[m.n - 1]).some((f) => sameFace(f.box, m.t)));
      const extra = photos.map((x) => [x, newEdgeFaces(x.found[k], [...x.known, ...(x.truth ?? [])], score)]);
      const bad = extra.filter(([x, e]) => x.truth && e.length);
      console.log(`${k.padEnd(15)} ${score} | ${hits(nearEdge).length}/${nearEdge.length} (${hits(nearEdge).map((m) => m.n).join(', ')}) | ${hits(missed).length}/${missed.length} | ${bad.map(([x, e]) => `${e.length} in ${x.n}`).join(', ') || 'none'} | ${extra.filter(([x]) => !x.truth).reduce((s, [, e]) => s + e.length, 0)} | ${med(ms[k])}`);
    }
  fs.mkdirSync(path.join(ROOT, 'bench/tmp'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'bench/tmp/edge-faces.json'), JSON.stringify(photos));
  return 0;
}
