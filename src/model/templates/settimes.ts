/**
 * Set times for fans ("HORARIOS" / "SET TIMES"; docs/plans/flyers/set-times-plan.md). Not a flyer: it follows the
 * flyer in an Instagram carousel, so it carries no date, venue or doors (user, 2026-12-12), only the
 * title and one row per act in playing order:
 *
 *        HORARIOS
 *    8:00 PM  DEPENDIENTES
 *    8:50 PM  PUNKIS
 *    9:40 PM  FUNERAL HYMN (altamira)
 *   10:30 PM  [BRAILLE logo, bigger]
 *   11:15 PM  213 QUINTAS
 *   12:05 AM  IMPERIO (monclova)
 *
 * Start times only, right-aligned so they line up; cities small in the note font, as on the flyers.
 * Three backdrops (`style.backdrop`): the band photo darkened behind the list (faces kept above it),
 * a plain colour, or the photo on the top part with the list below.
 */
import { uid } from '../doc';
import { facesOfPhoto } from '../faceLayout';
import { memberFaces, subjectTop } from '../mirror';
import { formatSetTime, setTimeRows } from '../setTimes';
import type { Asset, FlyerElement, ImageElement } from '../types';
import { showsSideDoubles, wholeBandStrip } from '../wholeBandStrip';
import { bandLogo, logoHeadline, ORIGIN_SCALE, photoBox, writer, type Template } from './common';

/** The main band's row is this many rows tall. */
const MAIN_ROWS = 1.8;
/** Row pitch, in row font sizes. */
const ROW_PITCH = 1.42;
/** Photo backdrop: darkened so white text reads anywhere on it. */
export const SET_TIMES_DARKEN = -0.5;

/**
 * A strip whose mirrored sides repeat a member (the bodies still read as extra people with their faces hidden) shows
 * the photo once instead: narrower, the background colour at its sides, or (`sides`) the photo itself, blurred (user,
 * 2026-12-19: "I like A better, but lets have B as an option"; docs/plans/mirror/set-times-doubles-plan.md).
 */
function withoutDoubles(p: ImageElement, photo: Asset, sides: 'blur' | undefined): ImageElement[] {
  const faces = memberFaces(photo.analysis?.faces, photo);
  if (!p.mirrorPad || !p.crop || !showsSideDoubles(p.crop, faces)) return [p];
  const fit = wholeBandStrip(photo.aspect, p.aspect, faces, subjectTop(photo));
  if (!fit) return [p];
  const { mirrorPad: _pad, mirrorFaces: _hidden, ...once } = p;
  const main: ImageElement = { ...once, x: (1 - fit.width) / 2, w: fit.width, aspect: p.aspect / fit.width, crop: fit.crop };
  if (sides !== 'blur') return [main];
  // The middle of the same part of the photo, in the strip's shape.
  const h = fit.crop.h * fit.width;
  const behind: ImageElement = { ...once, id: uid(), name: 'Photo sides', bind: 'photoSides', crop: { x: 0, y: fit.crop.y + (fit.crop.h - h) / 2, w: 1, h }, softFill: true };
  return [behind, main];
}

export const setTimesTemplate: Template = {
  id: 'settimes',
  name: 'Set times',
  description: 'Who plays when, for fans: title and one row per act in playing order; the main band as its logo.',
  fontKinds: ['condensed', 'heavy', 'serif', 'mono'],
  placements: ['full'],
  photoAspect: 1.33,
  preference: 0,
  inFirstBatch: false,
  applies: (show) => setTimeRows(show).length >= 2,
  treatments: { color: 1 },

  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { fonts, style } = ctx;
    const backdrop = style.backdrop ?? 'photo';
    const rows = setTimeRows(ctx.show);
    const els: FlyerElement[] = [];
    let top = f.sy;
    const bottom = f.sy + f.sh;
    // Colours come from the recipe (setTimesRecipes picks white text and a bright accent for the photo backdrop).
    const { fg, accent } = style;
    let background = style.bg;
    let shadow = false;
    let anchor: 'center' | 'bottom' = 'center';

    // --- Backdrop ---------------------------------------------------------------------------
    if (backdrop === 'photo' && ctx.photo) {
      // Faces high in the frame, the list below them.
      const p = photoBox(ctx, { x: 0, y: 0, w: f.W, h: f.H }, 'mainPhoto', { faceY: 0.2 });
      if (p) {
        const darker: ImageElement = { ...p, luminance: (p.luminance ?? 0) + SET_TIMES_DARKEN };
        els.push(darker);
        const faces = facesOfPhoto(darker, ctx.assets[darker.assetId], f.W, f.H);
        const below = Math.max(0, ...faces.map((r) => r.y + r.h)) + f.gap;
        // Keep clear of the faces when that leaves room for the list; otherwise the darkened photo is only texture.
        if (bottom - below >= f.sh * 0.5) top = Math.max(top, below);
        anchor = 'bottom';
      }
      background = '#000000';
      shadow = true;
    } else if (backdrop === 'split' && ctx.photo) {
      const h = f.H * 0.4;
      const p = photoBox(ctx, { x: 0, y: 0, w: f.W, h });
      if (p) {
        els.push(...withoutDoubles(p, ctx.photo, style.photoSides));
        top = Math.max(top, h + f.gap * 2);
      }
    }

    // --- Sizes ------------------------------------------------------------------------------
    const timeFont = { family: fonts.meta.family, weight: Math.max(fonts.meta.weight, 700) };
    const nameFont = fonts.display;
    const note = fonts.note ?? fonts.meta;
    const m = (t: string, fr: { family: string; weight: number }) => ctx.measure(t, fr.family, fr.weight, false);
    const title = copy.setTimes;
    const logo = bandLogo(ctx);
    const items = rows.map((r) => ({
      ...r,
      time: formatSetTime(r.start),
      text: r.name.toUpperCase(),
      city: r.origin ? `(${r.origin.toLowerCase()})` : '',
    }));
    const units = items.reduce((s, r) => s + (r.main ? MAIN_ROWS : 1), 0);
    const titleShare = 1.6; // title height in row units
    const gapUnits = 0.9;
    const avail = bottom - top;
    const TIME_SCALE = 0.72;
    const cityPx = (px: number) => Math.min(px * 0.8, Math.max(px * ORIGIN_SCALE, f.sw * 0.018));
    /** Width of a row at row size px (time column excluded). */
    const rightW = (r: (typeof items)[number], px: number) => {
      if (r.main && logo) {
        const c = logo.analysis?.content ?? { w: 1, h: 1 };
        const aspect = (c.h * logo.height) / (c.w * logo.width);
        return Math.min(f.sw * 0.62, (px * MAIN_ROWS * 0.92) / aspect);
      }
      const p = r.main ? px * 1.3 : px;
      return m(r.text, nameFont) * p + (r.city ? p * 0.22 + m(r.city, note) * cityPx(p) : 0);
    };
    const timeColW = (px: number) => Math.max(...items.map((r) => m(r.time, timeFont) * px * TIME_SCALE * (r.main ? 1.2 : 1)));
    const blockW = (px: number) => timeColW(px) + px * 0.55 + Math.max(...items.map((r) => rightW(r, px)));
    let px = Math.min(f.sw * 0.075, avail / ((units + titleShare + gapUnits) * ROW_PITCH));
    while (px > f.sw * 0.025 && blockW(px) > f.sw * 0.96) px *= 0.96;

    // --- Title ------------------------------------------------------------------------------
    const titlePx = Math.min(px * titleShare, (f.sw * 0.7) / Math.max(1e-6, m(title, nameFont) + 0.08 * title.length));
    const listH = units * px * ROW_PITCH;
    const blockH = titlePx * 1.05 + px * gapUnits + listH;
    let y = anchor === 'bottom' ? bottom - blockH : top + Math.max(0, (avail - blockH) / 2);
    y = Math.max(top, y);
    els.push(w.text('setTitle', 'meta', 'Set times title', title, nameFont, titlePx, y, { align: 'center', letterSpacing: 0.08, fill: accent, shadow }));
    y += titlePx * 1.05 + px * gapUnits;

    // --- Rows -------------------------------------------------------------------------------
    const tw = timeColW(px);
    const gap = px * 0.55;
    const x0 = f.sx + (f.sw - blockW(px)) / 2;
    const nameX = x0 + tw + gap;
    items.forEach((r, k) => {
      const rowH = (r.main ? MAIN_ROWS : 1) * px * ROW_PITCH;
      const cy = y + rowH / 2; // the row's middle
      const tpx = px * TIME_SCALE * (r.main ? 1.2 : 1);
      const common = { shadow };
      if (r.main && logo) {
        const c = logo.analysis?.content ?? { w: 1, h: 1 };
        const aspect = (c.h * logo.height) / (c.w * logo.width);
        const lw = rightW(r, px);
        const { el, h } = logoHeadline(ctx, logo, 0, lw, lw * aspect, fg, 'left');
        els.push({ ...el, bind: `setAct:${k}`, name: `Set ${k + 1} logo`, x: nameX / f.W, y: (cy - h / 2) / f.H });
      } else {
        const npx = r.main ? px * 1.3 : px;
        const nameW = m(r.text, nameFont) * npx;
        const ny = cy - npx * 0.5;
        els.push(w.text(`setAct:${k}`, r.main ? 'headliner' : 'support', `Set ${k + 1} act`, r.text, nameFont, npx, ny, { ...common, align: 'left', x: nameX / f.W, w: (nameW * 1.04 + 2) / f.W, fill: r.main ? accent : fg }));
        if (r.city) {
          const opx = cityPx(npx);
          const cw = m(r.city, note) * opx;
          const cx = nameX + nameW + npx * 0.22;
          els.push(w.text(`setOrigin:${k}`, 'meta', `Set ${k + 1} city`, r.city, note, opx, ny + (npx - opx) * 0.75, { ...common, align: 'left', x: cx / f.W, w: (cw * 1.1 + 2) / f.W, fill: fg }));
        }
      }
      // The time, right-aligned on the column, its middle on the row's middle.
      els.push(w.text(`setTime:${k}`, 'meta', `Set ${k + 1} time`, r.time, timeFont, tpx, cy - tpx * 0.5, { ...common, align: 'right', x: (x0 - tw * 0.05) / f.W, w: (tw * 1.05) / f.W, fill: accent }));
      y += rowH;
    });
    return { background, elements: els };
  },
};
