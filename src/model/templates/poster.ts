/**
 * A — Photo poster (flyer-research.md §2 A).
 *
 *   top      presenter                                       age limit
 *            event / tour name   (if the headline is the band)
 *            HEADLINE (huge)  or band logo
 *            headliner origin
 *   bottom   support label · support acts · date · VENUE / TIME
 *            address · tickets · logo strip
 *   behind   the photo, full bleed
 *
 * Faces (plan P4): text and the logo never cover a face. The template tries
 * layouts in order of least change and keeps the first that covers no face:
 * move the photo (crop/zoom) so faces sit between the blocks, move the
 * headline/logo down to the bottom block, set a block in a half-width column
 * beside the faces (e.g. over a shirt), shrink it. If nothing is clean,
 * the one covering the least face area wins (the gallery then marks it).
 */
import { coveredBoxArea, coveredFaceArea, textBox, type Rect } from '../faceLayout';
import { posterSoftFaces } from '../mirror';
import { facesWithHeads } from '../heads';
import { subjectCovered } from '../subject';

/** Face-safe layouts compared for how much text sits on the band (subject mask). */
const SUBJECT_CHOICES = 6;
import { leveledLuma, regionLuma, textColorForLuma, treatedLuma } from '../photoMetrics';
import {
  addressText,
  formatShowDate,
  headlineOf,
  STACK_MAX,
  SUPPORT_SEPARATOR,
  supportText,
  ticketsText,
  venueText,
} from '../showLayout';
import { GRID_H, GRID_W, type FlyerElement, type ImageElement, type TextElement } from '../types';
import { actLines, bandLogo, logoHeadline, logoStrip, photoBox, behindSlices, logoOutlineFor, withSubtleOutline, writer, type BuildCtx, type Template, type TemplateResult, actsFlow } from './common';

const TRACK = 0.12; // em, fine print

interface PosterOptions {
  /** Headline/logo above the lineup at the bottom instead of at the top. */
  headAtBottom: boolean;
  /** 1 = full size; smaller to clear faces. */
  headScale: number;
  /** Photo zoom (1 = fill exactly); more zoom = more room to move faces. */
  zoom: number;
  /** Where the faces sit in the photo window, as a fraction of its height (0.4 = a bit above the middle). */
  faceY: number;
  /** Top / bottom block across the safe area, or in a column on one side (faces on the other side). */
  topCol: Column;
  bottomCol: Column;
  /**
   * Support acts on one or two joined lines ("Punkis • Dependientes • …") instead of the big stacked
   * column. The column stays the default; the joined line wins when the column would cover a face or
   * clearly more of the band (user, 2026-12-14: "now it's only a big column of bands, I think this
   * worked better for some photos", I-liked-these-the-best/old but gold 001, 007, 221, 327, 409, 519–522, 661).
   */
  flow: boolean;
}

type Column = 'full' | 'left' | 'right';
/** Width of a side column, as a share of the safe area. */
const COLUMN_W = 0.56;

const DEFAULT: PosterOptions = { headAtBottom: false, headScale: 1, zoom: 1, faceY: 0.4, topCol: 'full', bottomCol: 'full', flow: false };

/** How far an option set is from the standard design (lower = closer). */
const penalty = (o: PosterOptions) =>
  (o.headAtBottom ? 0.6 : 0) +
  (1 - o.headScale) * 3 +
  (o.zoom - 1) * 4 +
  Math.abs(o.faceY - 0.4) * 2 +
  (o.topCol !== 'full' ? 0.45 : 0) +
  (o.bottomCol !== 'full' ? 0.7 : 0) +
  // Joined lineup: tried before side columns, after the full-size standard.
  (o.flow ? 0.3 : 0);

const COLUMNS: Column[] = ['full', 'left', 'right'];

/** The same flyer, with the safe area narrowed to one side (text helpers then lay out inside the column). */
function inColumn(ctx: BuildCtx, col: Column): BuildCtx {
  if (col === 'full') return ctx;
  const ab = ctx.artboard;
  const sw = ab.width - 2 * ab.bleed - ab.safe.left - ab.safe.right;
  const cut = sw * (1 - COLUMN_W);
  const safe = col === 'left' ? { ...ab.safe, right: ab.safe.right + cut } : { ...ab.safe, left: ab.safe.left + cut };
  // Left column: text aligned left; right column: centred in it.
  const align = col === 'left' ? 'left' : 'center';
  return { ...ctx, artboard: { ...ab, safe }, style: { ...ctx.style, align } };
}

const CANDIDATES: PosterOptions[] = (() => {
  const out: PosterOptions[] = [];
  for (const headAtBottom of [false, true])
    for (const headScale of [1, 0.8, 0.62])
      for (const zoom of [1, 1.15, 1.3])
        for (const faceY of [0.4, 0.55, 0.7])
          for (const topCol of headAtBottom ? (['full'] as Column[]) : COLUMNS)
            for (const bottomCol of COLUMNS)
              for (const flow of [false, true]) out.push({ headAtBottom, headScale, zoom, faceY, topCol, bottomCol, flow });
  return out.sort((a, b) => penalty(a) - penalty(b));
})();

function layout(full: BuildCtx, o: PosterOptions): TemplateResult {
  const ctx = inColumn(full, o.topCol); // top block
  const bctx = inColumn(full, o.bottomCol); // bottom block
  const fullSw = writer(full).f.sw;
  const w = writer(ctx);
  const bw = writer(bctx);
  const { f, copy } = w;
  const bf = bw.f;
  const topFull = o.topCol === 'full';
  const botFull = o.bottomCol === 'full';
  const { show, fonts, style } = ctx;
  const { display, meta } = fonts;
  const photos: FlyerElement[] = [];
  const top: FlyerElement[] = [];
  const bottom: FlyerElement[] = []; // collected bottom-up

  const p = photoBox(full, { x: 0, y: 0, w: f.W, h: f.H }, 'mainPhoto', { zoom: o.zoom, faceY: o.faceY });
  if (p) photos.push(p);

  // Text colour per block, from the brightness of the photo actually visible behind it (after the treatment).
  const behind = (y0: number, y1: number, cf: typeof f) => {
    const x0 = Math.max(0.02, cf.sx / f.W);
    const x1 = Math.min(0.98, (cf.sx + cf.sw) / f.W);
    // The image actually shown (the `_mirrors` companion when the frame uses it).
    const shown = (p && ctx.assets[p.assetId]) || ctx.photo;
    const l = regionLuma(shown?.analysis, p?.crop, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    return l === undefined ? style.fg : textColorForLuma(treatedLuma(leveledLuma(l, p?.levels), style));
  };
  const topFg = behind(0.03, 0.32, f);
  const bottomFg = behind(0.6, 0.97, bf);
  const dark = topFg !== '#111111';
  const bottomDark = bottomFg !== '#111111';
  const metaStyle: Partial<TextElement> = { letterSpacing: TRACK, shadow: dark, fill: topFg };
  const bottomMeta: Partial<TextElement> = { letterSpacing: TRACK, shadow: bottomDark, fill: bottomFg };

  // --- Top block (or, with headAtBottom, collected and stacked above the lineup later) ---
  let y = f.sy;
  const upper: { make: (yAt: number) => FlyerElement; h: number }[] = []; // headAtBottom: built bottom-up later
  if (show.ageLimit.trim()) {
    top.push(
      w.text('ageLimit', 'meta', 'Age limit', show.ageLimit.trim().toUpperCase(), meta, fullSw * 0.035, f.sy, {
        ...metaStyle,
        align: 'right',
        x: (f.sx + f.sw * 0.7) / f.W,
        w: (f.sw * 0.3) / f.W,
      }),
    );
  }
  const clearsFaces = (el: FlyerElement) =>
    !p || coveredFaceArea({ artboard: full.artboard, show: full.show, assets: full.assets, elements: [p, el] }, full.measure) === 0;

  /**
   * Places a thin top-bar line (`presenter`, `eventName`) at the top even when `headAtBottom` moves
   * the big headline/logo down (docs/design-rules.md §1, BRAILLE 183/184 & 051/052), trying
   * full → left → right → compact top-left corner (wraps cleanly in narrow sky/wall corners) →
   * compact top-right corner, and only falling back to `upper` (bottom block) if every top slot hits a face.
   */
  const tryTopLine = (
    bind: 'presenter' | 'eventName',
    name: string,
    v: string,
    maxScale: number,
    minScale: number,
    fullFitShare: number,
  ): { placed: boolean; h: number } => {
    const ab = full.artboard;
    const baseSw = ab.width - 2 * ab.bleed - ab.safe.left - ab.safe.right;
    const makeCtx = (col: Column, widthShare: number, align: 'left' | 'center' | 'right'): BuildCtx => {
      if (col === 'full') return full;
      const cut = baseSw * (1 - widthShare);
      const safe = col === 'left' ? { ...ab.safe, right: ab.safe.right + cut } : { ...ab.safe, left: ab.safe.left + cut };
      return { ...full, artboard: { ...ab, safe }, style: { ...full.style, align: align === 'right' ? 'center' : align } };
    };
    const attempts: { tc: BuildCtx; isFull: boolean; align?: 'left' | 'center' | 'right'; allowWrap?: boolean }[] = o.headAtBottom
      ? [
          { tc: full, isFull: true },
          { tc: inColumn(full, 'left'), isFull: false },
          { tc: inColumn(full, 'right'), isFull: false },
          { tc: makeCtx('left', 0.32, 'left'), isFull: false, align: 'left', allowWrap: true },
          { tc: makeCtx('left', 0.26, 'left'), isFull: false, align: 'left', allowWrap: true },
          { tc: makeCtx('right', 0.32, 'right'), isFull: false, align: 'right', allowWrap: true },
          { tc: makeCtx('right', 0.26, 'right'), isFull: false, align: 'right', allowWrap: true },
        ]
      : [{ tc: ctx, isFull: topFull }];
    for (const a of attempts) {
      const tw = writer(a.tc);
      const tf = tw.f;
      const track = a.allowWrap ? 0.04 : TRACK;
      const px = a.allowWrap
        ? tw.fit(v.split(/\s+/).reduce((longest, word) => (word.length > longest.length ? word : longest), v), meta, track, tf.sw * 0.98, fullSw * maxScale, fullSw * minScale)
        : tw.fit(v, meta, track, a.isFull ? tf.sw * fullFitShare : tf.sw * 0.95, fullSw * maxScale, fullSw * minScale);
      const tfg = behind(0.03, 0.22, tf);
      const el = tw.text(bind, 'meta', name, v, meta, px, y, {
        letterSpacing: track,
        shadow: tfg !== '#111111',
        fill: tfg,
        ...(a.align ? { align: a.align } : {}),
      });
      if (!o.headAtBottom || clearsFaces(el)) {
        top.push(el);
        return { placed: true, h: px * tw.lines(v, meta, px, track) + f.gap * 0.6 };
      }
    }
    return { placed: false, h: 0 };
  };

  if (show.presenter.trim()) {
    const v = `${show.presenter.trim()} ${copy.presents}`.toUpperCase();
    const res = tryTopLine('presenter', 'Presenter', v, 0.03, 0.02, 0.6);
    if (res.placed) {
      y += res.h;
    } else {
      const bpx = bw.fit(v, meta, TRACK, botFull ? bf.sw * 0.6 : bf.sw * 0.95, fullSw * 0.03, fullSw * 0.02);
      upper.push({ h: bpx * bw.lines(v, meta, bpx, TRACK) + f.gap * 0.6, make: (yAt) => bw.text('presenter', 'meta', 'Presenter', v, meta, bpx, yAt, bottomMeta) });
    }
  }
  const head = headlineOf(show);
  // Band name hidden: the event name stays the small tracked line on top, nothing big under it (user's BRAILLE v3).
  const eventOnly = !!style.hideBandName && head.bind === 'eventName';
  if ((head.bind === 'headliner' || eventOnly) && show.eventName.trim()) {
    const v = show.eventName.trim().toUpperCase();
    // Learned from BRAILLE 051/052 & 257/258 (docs/design-rules.md §1): keep eventName >= 0.044 * fullSw so it never looks tiny in a top corner.
    const res = tryTopLine('eventName', 'Event name', v, 0.06, 0.044, 0.7);
    if (res.placed) {
      y += res.h;
    } else {
      const bpx = bw.fit(v, meta, TRACK, botFull ? bf.sw * 0.7 : bf.sw * 0.95, fullSw * 0.06, fullSw * 0.044);
      upper.push({ h: bpx * bw.lines(v, meta, bpx, TRACK) + f.gap * 0.6, make: (yAt) => bw.text('eventName', 'meta', 'Event name', v, meta, bpx, yAt, bottomMeta) });
    }
  }

  // The headline (logo or text), sized by headScale; placed on top, or later above the lineup.
  const logo = head.bind === 'headliner' ? bandLogo(ctx) : undefined;
  const headPx = head.text && !logo ? w.fit(head.text, display, 0, f.sw * 0.92, f.sw * 0.24, f.sw * 0.07) * o.headScale : f.sw * 0.15;
  const placeHead = (yAt: number, fill: string, shadow: boolean, fromBottom: boolean): { el: FlyerElement | null; h: number } => {
    if (eventOnly) return { el: null, h: 0 };
    const hc = fromBottom ? bctx : ctx;
    const hw = fromBottom ? bw : w;
    if (logo) {
      const maxH = f.sh * 0.26 * o.headScale;
      const place = (c: BuildCtx, width: number) => {
        const r = logoHeadline(c, logo, yAt, width * 0.92 * o.headScale, maxH, fill, c.style.align);
        if (fromBottom) r.el.y = (yAt - r.h) / f.H;
        return r;
      };
      const r = place(hc, hw.f.sw);
      // In a side column the logo gets small (BRAILLE 011): use the full width when that still clears every face.
      if (hc !== full) {
        const wide = place(full, writer(full).f.sw);
        if (wide.el.w > r.el.w && p && coveredFaceArea({ artboard: full.artboard, show: full.show, assets: full.assets, elements: [p, wide.el] }, full.measure) === 0) return wide;
      }
      return r;
    }
    if (!head.text) return { el: null, h: 0 };
    const px = hw === w ? headPx : hw.fit(head.text, display, 0, hw.f.sw * 0.92, hw.f.sw * 0.24, hw.f.sw * 0.07) * o.headScale;
    const h = px * hw.lines(head.text, display, px);
    const el = hw.text(head.bind, 'headliner', 'Headline', head.text, display, px, fromBottom ? yAt - h : yAt, { shadow, fill });
    return { el, h };
  };
  if (!o.headAtBottom) {
    const r = placeHead(y, topFg, dark, false);
    if (r.el) top.push(r.el);
    y += r.h + f.gap * 0.5;
  }
  if (show.headlinerOrigin.trim() && head.bind === 'headliner' && !o.headAtBottom) {
    const px = fullSw * 0.03;
    top.push(w.text('headlinerOrigin', 'meta', 'Main band origin', show.headlinerOrigin.trim().toUpperCase(), meta, px, y, metaStyle));
    y += px + f.gap * 0.3;
  }
  if (show.releaseNote?.trim() && !o.headAtBottom) {
    const v = show.releaseNote.trim().toUpperCase();
    const px = w.fit(v, meta, TRACK, topFull ? f.sw * 0.8 : f.sw * 0.95, fullSw * 0.03, fullSw * 0.02);
    top.push(w.text('releaseNote', 'meta', 'Release note', v, meta, px, y, metaStyle));
    y += px + f.gap * 0.4;
  }
  if (show.releaseNote?.trim() && o.headAtBottom) {
    const v = show.releaseNote.trim().toUpperCase();
    const bpx = bw.fit(v, meta, TRACK, botFull ? bf.sw * 0.8 : bf.sw * 0.95, fullSw * 0.03, fullSw * 0.02);
    upper.push({ h: bpx + f.gap * 0.4, make: (yAt) => bw.text('releaseNote', 'meta', 'Release note', v, meta, bpx, yAt, bottomMeta) });
  }

  // --- Bottom block ------------------------------------------------------------
  const logos = logoStrip(ctx, f.sy + f.sh);
  let cursor = logos.top;

  const small = (bind: 'tickets' | 'address', name: string, value: string) => {
    if (!value) return;
    const px = bw.fit(value, meta, TRACK, bf.sw * 0.96, fullSw * 0.032, fullSw * 0.022);
    cursor -= px * bw.lines(value, meta, px, TRACK);
    bottom.push(bw.text(bind, 'meta', name, value, meta, px, cursor, bottomMeta));
    cursor -= f.gap * 0.5;
  };
  small('tickets', 'Tickets', ticketsText(show, copy));
  small('address', 'Address', addressText(show));

  const venue = venueText(show, copy);
  if (venue) {
    const px = bw.fit(venue, meta, TRACK, botFull ? bf.sw * 0.9 : bf.sw * 0.96, fullSw * 0.048, fullSw * 0.028);
    cursor -= px * bw.lines(venue, meta, px, TRACK);
    bottom.push(bw.text('venue', 'meta', 'Venue', venue, meta, px, cursor, bottomMeta));
    cursor -= f.gap * 0.6;
  }
  const date = formatShowDate(show.date, ctx.locale, 'dots', show.dateStyle);
  if (date) {
    const px = bw.fit(date, meta, TRACK, botFull ? bf.sw * 0.65 : bf.sw * 0.96, fullSw * 0.062, fullSw * 0.034);
    cursor -= px;
    bottom.push(bw.text('date', 'meta', 'Date', date, meta, px, cursor, bottomMeta));
    cursor -= f.gap * 2;
  }
  const listed = show.support.filter((a) => a.name.trim());
  const sup = supportText(show.support);
  // Without a band name no headline is drawn, so it may not hold the lineup down (user, 2026-12-19).
  const headSize = logo ? fullSw * 0.15 : headPx / o.headScale;
  const supMax = (eventOnly ? Math.max(headSize, fullSw * 0.15) : headSize) * 0.45;
  const supMin = botFull ? fullSw * 0.044 : fullSw * 0.036;
  const supW = botFull ? bf.sw * 0.85 : bf.sw * 0.96;
  // Learned from I-liked-these-the-best (01/16/51): stack up to 5 acts big and bold; 6+ flows on 2 lines.
  if (listed.length && listed.length <= Math.max(STACK_MAX, 5) && !o.flow) {
    // One act per line: band name, plus its city smaller in a lighter font.
    const block = actLines(bctx, bw, listed, display, 0, { targetW: supW, maxPx: supMax, minPx: supMin, align: bctx.style.align, fill: bottomFg, shadow: bottomDark });
    cursor -= block.height;
    for (const el of block.elements) bottom.push({ ...el, y: el.y + cursor / f.H });
    cursor -= f.gap * 0.5;
  } else if (sup) {
    // More acts than fit stacked: flowing lines, cities smaller (user 2026-11-27).
    const block = actsFlow(bctx, bw, listed, display, 0, { sep: SUPPORT_SEPARATOR, maxW: supW, maxPx: supMax, minPx: supMin, maxLines: 2, align: bctx.style.align, fill: bottomFg, shadow: bottomDark, lineHeight: 1.1 });
    cursor -= block.height;
    for (const el of block.elements) bottom.push({ ...el, y: el.y + cursor / f.H });
    cursor -= f.gap * 0.5;
  }
  if (listed.length && show.supportLabel.trim()) {
    const lbl = show.supportLabel.trim().toUpperCase();
    const lpx = bw.fit(lbl, meta, TRACK, bf.sw * 0.96, fullSw * 0.03, fullSw * 0.022);
    cursor -= lpx;
    bottom.push(bw.text('supportLabel', 'meta', 'Support label', lbl, meta, lpx, cursor, bottomMeta));
    cursor -= f.gap;
  }
  if (o.headAtBottom) {
    // Headline (logo or text) just above the lineup, then the event name / presenter above it.
    const r = placeHead(cursor, bottomFg, bottomDark, true);
    if (r.el) {
      bottom.push(r.el);
      cursor -= r.h + f.gap * 0.5;
    }
    for (const u of upper.reverse()) {
      cursor -= u.h;
      bottom.push(u.make(cursor));
    }
  }

  return {
    background: '#000000',
    elements: [...photos, ...outlineLogos(full, p, textPerBox(full, p, [...top, ...bottom.reverse()])), ...logos.elements],
  };
}

/** White band logo over a light part of the photo: a very subtle black outline (user, 2026-11-21). */
function outlineLogos(ctx: BuildCtx, p: ImageElement | null, els: FlyerElement[]): FlyerElement[] {
  return els.map((e) => {
    if (e.type !== 'image' || e.bind !== 'headliner') return e;
    const outline = logoOutlineFor(ctx, e, p);
    return outline ? { ...e, outline } : e;
  });
}

/**
 * Text colour per text box, not per block (BRAILLE new photos 37/38: white "BRAILLE Y AMIGOS" over a
 * dark-left / bright-sky-right background, "AMIGOS" weak). Measures the photo behind each box (an act's
 * name and its origin together): a colour that clearly fails there flips; a box over a mixed background
 * (dark on one side, bright on the other) becomes white with the soft shadow, which reads on both.
 */
function textPerBox(ctx: BuildCtx, p: ImageElement | null, els: FlyerElement[]): FlyerElement[] {
  const shown = p && ctx.assets[p.assetId];
  if (!p || !shown?.analysis) return els;
  const { width: W, height: H } = ctx.artboard;
  const key = (e: FlyerElement) => (e.bind ?? e.id).replace(/^(support|origin):/, 'act:');
  const boxes = new Map<string, Rect>();
  for (const e of els) {
    if (e.type !== 'text') continue;
    const b = textBox(e, W, H, ctx.measure);
    const u = boxes.get(key(e));
    boxes.set(key(e), u ? { x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), w: Math.max(u.x + u.w, b.x + b.w) - Math.min(u.x, b.x), h: Math.max(u.y + u.h, b.y + b.h) - Math.min(u.y, b.y) } : b);
  }
  const verdict = new Map<string, { fill?: string; shadow?: boolean }>();
  for (const [k, b] of boxes) {
    const slices = behindSlices(ctx, p, b, 6);
    if (!slices.length) continue;
    const avg = slices.reduce((s, l) => s + l, 0) / slices.length;
    const lo = Math.min(...slices);
    const hi = Math.max(...slices);
    const spread = hi - lo;
    // Mixed dark + bright background (e.g. dark brick + white wall, BRAILLE 493): white + shadow reads on both.
    if (spread > 0.22 || (lo < 0.35 && hi > 0.65)) verdict.set(k, { fill: '#ffffff', shadow: true });
    else if (avg > 0.7) verdict.set(k, { fill: '#111111', shadow: false });
    else if (avg < 0.4) verdict.set(k, { fill: '#ffffff', shadow: true });
    // Mid-grey behind this very line (0.4–0.5): white with shadow, even when the whole block's average
    // said black (user, 2026-12-13, BRAILLE 515: "BRAILLE Y AMIGOS should be white" over grey brick, the
    // block average pulled up by a bright wall elsewhere). Only towards white: white + shadow reads on
    // mid tones, and a lone black line in a white block looks wrong (BRAILLE 687 "NODRIZA ESTUDIO").
    else if (avg < 0.5) verdict.set(k, { fill: '#ffffff', shadow: true });
  }
  return els.map((e) => {
    if (e.type !== 'text') return e;
    const v = verdict.get(key(e));
    if (!v?.fill || (v.fill === e.fill && v.shadow === !!e.shadow)) return e;
    return withSubtleOutline({ ...e, fill: v.fill, shadow: v.shadow }, e.fontSize * W, false);
  });
}

/**
 * Variance/standard deviation of an area in the photo brightness grid (0 = flat/calm, higher = busy).
 */
export function regionCalmness(grid: number[] | undefined, r: { x: number; y: number; w: number; h: number }): number {
  if (!grid || grid.length !== GRID_W * GRID_H) return 0.5;
  const x0 = Math.max(0, Math.floor(r.x * GRID_W));
  const x1 = Math.min(GRID_W, Math.ceil((r.x + r.w) * GRID_W));
  const y0 = Math.max(0, Math.floor(r.y * GRID_H));
  const y1 = Math.min(GRID_H, Math.ceil((r.y + r.h) * GRID_H));
  let sum = 0, count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      sum += grid[y * GRID_W + x];
      count++;
    }
  }
  if (count <= 1) return 0;
  const mean = sum / count;
  let variance = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      variance += (grid[y * GRID_W + x] - mean) ** 2;
    }
  }
  return Math.sqrt(variance / count);
}

export const posterTemplate: Template = {
  id: 'poster',
  name: 'Photo poster',
  description: 'Full-bleed photo, huge band name on top, info stacked at the bottom.',
  fontKinds: ['condensed', 'heavy'],
  placements: ['full'],
  photoAspect: 1.33,
  preference: 3,
  treatments: { bw: 4, color: 3, duotone: 3 },

  build(ctx) {
    const grid = ctx.photo?.analysis?.grid;
    if (!ctx.photo || !facesWithHeads(ctx.photo).length) {
      if (grid) {
        const topCalm = regionCalmness(grid, { x: 0, y: 0, w: 1, h: 0.35 });
        const bottomCalm = regionCalmness(grid, { x: 0, y: 0.65, w: 1, h: 0.35 });
        if (topCalm > bottomCalm + 0.1) {
          return layout(ctx, { ...DEFAULT, headAtBottom: true });
        }
      }
      return layout(ctx, DEFAULT);
    }
    // Faces known: the first layout (least change) that covers no face; else the least covering one.
    const covered = (r: TemplateResult) =>
      coveredFaceArea({ artboard: ctx.artboard, show: ctx.show, assets: ctx.assets, elements: r.elements }, ctx.measure);
    let best: TemplateResult | null = null;
    let bestArea = Infinity;
    // Among the first few layouts that clear every face, keep text off the band's bodies and instruments
    // when the photo has a subject mask: the least-change one unless another covers clearly less of it.
    const docOf = (r: TemplateResult) => ({ artboard: ctx.artboard, show: ctx.show, assets: ctx.assets, elements: r.elements });
    const hasMask = !!ctx.photo.analysis?.subject;
    // Soft faces (face-detection-plan.md §2.5, behind `setSoftFaces`): heads of members with no face
    // found. Text avoids them after the real faces: keep looking past SUBJECT_CHOICES until a layout
    // clears them too, then choose only among those.
    const photo = ctx.photo;
    const soft = posterSoftFaces(photo);
    const softHit = (r: TemplateResult) => (soft.length ? coveredBoxArea(docOf(r), ctx.measure, (a) => (a.id === photo.id ? soft : [])) : 0);
    const clear: { r: TemplateResult; o: PosterOptions; subj: number; soft: number }[] = [];
    for (const o of CANDIDATES) {
      const r = layout(ctx, o);
      const a = covered(r);
      if (a === 0) {
        if (!hasMask && !grid) return r;
        clear.push({ r, o, subj: hasMask ? subjectCovered(docOf(r), ctx.measure) : 0, soft: softHit(r) });
        if (clear.length >= SUBJECT_CHOICES && (!soft.length || clear.some((c) => c.soft === 0))) break;
        continue;
      }
      if (a < bestArea) {
        bestArea = a;
        best = r;
      }
    }
    if (clear.length && soft.length) {
      // Only layouts that clear the soft faces too (when any does); else the ones covering least of them.
      const least = Math.min(...clear.map((c) => c.soft));
      const keep = clear.filter((c) => c.soft === least).slice(0, SUBJECT_CHOICES);
      clear.splice(0, clear.length, ...keep);
    }
    if (clear.length) {
      // Learned from BRAILLE 257/258 (docs/design-rules.md §1): when a thin top-center eventName
      // already clears every face, don't push it off-center just to avoid grazing hair in the subject mask.
      const keepTopCentered = !!ctx.style.hideBandName && clear[0].o.topCol === 'full' && !clear[0].o.headAtBottom;
      const pool = keepTopCentered ? clear.filter((c) => c.o.topCol === 'full' && !c.o.headAtBottom) : clear;
      if (hasMask) {
        const least = pool.reduce((p, q) => (q.subj < p.subj ? q : p));
        if (least.subj < clear[0].subj * 0.7) return least.r;
      }
      if (grid) {
        const headlineCalm = (r: TemplateResult) => {
          const head = r.elements.find((e) => e.bind === 'headliner');
          if (!head) return 0.5;
          const h = head.type === 'text' ? head.fontSize : head.aspect ? head.w * head.aspect : 0.1;
          return regionCalmness(grid, { x: head.x, y: head.y, w: head.w, h });
        };
        const calmest = pool.reduce((p, q) => (headlineCalm(q.r) < headlineCalm(p.r) ? q : p));
        if (headlineCalm(calmest.r) < headlineCalm(clear[0].r) - 0.08) return calmest.r;
      }
      return clear[0].r;
    }
    return best ?? layout(ctx, DEFAULT);
  },
};
