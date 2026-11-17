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
 * headline/logo down to the bottom block, shrink it. If nothing is clean,
 * the one covering the least face area wins (the gallery then marks it).
 */
import { coveredFaceArea } from '../faceLayout';
import { regionLuma, textColorForLuma, treatedLuma } from '../photoMetrics';
import {
  addressText,
  formatShowDate,
  headlineOf,
  STACK_MAX,
  supportText,
  ticketsText,
  venueText,
} from '../showLayout';
import type { FlyerElement, TextElement } from '../types';
import { actLines, bandLogo, logoHeadline, logoStrip, photoBox, writer, type BuildCtx, type Template, type TemplateResult } from './common';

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
}

const DEFAULT: PosterOptions = { headAtBottom: false, headScale: 1, zoom: 1, faceY: 0.4 };

/** How far an option set is from the standard design (lower = closer). */
const penalty = (o: PosterOptions) => (o.headAtBottom ? 0.6 : 0) + (1 - o.headScale) * 3 + (o.zoom - 1) * 4 + Math.abs(o.faceY - 0.4) * 2;

const CANDIDATES: PosterOptions[] = (() => {
  const out: PosterOptions[] = [];
  for (const headAtBottom of [false, true])
    for (const headScale of [1, 0.8, 0.62])
      for (const zoom of [1, 1.15, 1.3])
        for (const faceY of [0.4, 0.55, 0.7]) out.push({ headAtBottom, headScale, zoom, faceY });
  return out.sort((a, b) => penalty(a) - penalty(b));
})();

function layout(ctx: BuildCtx, o: PosterOptions): TemplateResult {
  const w = writer(ctx);
  const { f, copy } = w;
  const { show, fonts, style } = ctx;
  const { display, meta } = fonts;
  const photos: FlyerElement[] = [];
  const top: FlyerElement[] = [];
  const bottom: FlyerElement[] = []; // collected bottom-up

  const p = photoBox(ctx, { x: 0, y: 0, w: f.W, h: f.H }, 'mainPhoto', { zoom: o.zoom, faceY: o.faceY });
  if (p) photos.push(p);

  // Text colour per block, from the brightness of the photo actually visible behind it (after the treatment).
  const behind = (y0: number, y1: number) => {
    const l = regionLuma(ctx.photo?.analysis, p?.crop, { x: 0.1, y: y0, w: 0.8, h: y1 - y0 });
    return l === undefined ? style.fg : textColorForLuma(treatedLuma(l, style));
  };
  const topFg = behind(0.03, 0.32);
  const bottomFg = behind(0.6, 0.97);
  const dark = topFg !== '#111111';
  const bottomDark = bottomFg !== '#111111';
  const metaStyle: Partial<TextElement> = { letterSpacing: TRACK, shadow: dark, fill: topFg };
  const bottomMeta: Partial<TextElement> = { letterSpacing: TRACK, shadow: bottomDark, fill: bottomFg };

  // --- Top block (or, with headAtBottom, collected and stacked above the lineup later) ---
  let y = f.sy;
  const upper: { make: (yAt: number) => FlyerElement; h: number }[] = []; // headAtBottom: built bottom-up later
  if (show.ageLimit.trim()) {
    top.push(
      w.text('ageLimit', 'meta', 'Age limit', show.ageLimit.trim().toUpperCase(), meta, f.sw * 0.035, f.sy, {
        ...metaStyle,
        align: 'right',
        x: (f.sx + f.sw * 0.7) / f.W,
        w: (f.sw * 0.3) / f.W,
      }),
    );
  }
  if (show.presenter.trim()) {
    const v = `${show.presenter.trim()} ${copy.presents}`.toUpperCase();
    const px = w.fit(v, meta, TRACK, f.sw * 0.6, f.sw * 0.03, f.sw * 0.02);
    if (o.headAtBottom) upper.push({ h: px + f.gap * 0.6, make: (yAt) => w.text('presenter', 'meta', 'Presenter', v, meta, px, yAt, bottomMeta) });
    else top.push(w.text('presenter', 'meta', 'Presenter', v, meta, px, y, metaStyle));
    y += px + f.gap * 0.6;
  }
  const head = headlineOf(show);
  // Band name hidden: the event name stays the small tracked line on top, nothing big under it (user's BRAILLE v3).
  const eventOnly = !!style.hideBandName && head.bind === 'eventName';
  if ((head.bind === 'headliner' || eventOnly) && show.eventName.trim()) {
    const v = show.eventName.trim().toUpperCase();
    const px = w.fit(v, meta, TRACK, f.sw * 0.7, f.sw * 0.06, f.sw * 0.03);
    const h = px * w.lines(v, meta, px, TRACK) + f.gap * 0.6;
    if (o.headAtBottom) upper.push({ h, make: (yAt) => w.text('eventName', 'meta', 'Event name', v, meta, px, yAt, bottomMeta) });
    else top.push(w.text('eventName', 'meta', 'Event name', v, meta, px, y, metaStyle));
    y += h;
  }

  // The headline (logo or text), sized by headScale; placed on top, or later above the lineup.
  const logo = head.bind === 'headliner' ? bandLogo(ctx) : undefined;
  const headPx = head.text && !logo ? w.fit(head.text, display, 0, f.sw * 0.92, f.sw * 0.24, f.sw * 0.07) * o.headScale : f.sw * 0.15;
  const placeHead = (yAt: number, fill: string, shadow: boolean, fromBottom: boolean): { el: FlyerElement | null; h: number } => {
    if (eventOnly) return { el: null, h: 0 };
    if (logo) {
      const maxH = f.sh * 0.26 * o.headScale;
      const r = logoHeadline(ctx, logo, yAt, f.sw * 0.92 * o.headScale, maxH, fill, style.align);
      if (fromBottom) r.el.y = (yAt - r.h) / f.H;
      return r;
    }
    if (!head.text) return { el: null, h: 0 };
    const h = headPx * w.lines(head.text, display, headPx);
    const el = w.text(head.bind, 'headliner', 'Headline', head.text, display, headPx, fromBottom ? yAt - h : yAt, { shadow, fill });
    return { el, h };
  };
  if (!o.headAtBottom) {
    const r = placeHead(y, topFg, dark, false);
    if (r.el) top.push(r.el);
    y += r.h + f.gap * 0.5;
  }
  if (show.headlinerOrigin.trim() && head.bind === 'headliner' && !o.headAtBottom) {
    const px = f.sw * 0.03;
    top.push(w.text('headlinerOrigin', 'meta', 'Main band origin', show.headlinerOrigin.trim().toUpperCase(), meta, px, y, metaStyle));
  }

  // --- Bottom block ------------------------------------------------------------
  const logos = logoStrip(ctx, f.sy + f.sh);
  let cursor = logos.top;

  const small = (bind: 'tickets' | 'address', name: string, value: string) => {
    if (!value) return;
    const px = w.fit(value, meta, TRACK, f.sw * 0.95, f.sw * 0.03, f.sw * 0.02);
    cursor -= px * w.lines(value, meta, px, TRACK);
    bottom.push(w.text(bind, 'meta', name, value, meta, px, cursor, bottomMeta));
    cursor -= f.gap * 0.5;
  };
  small('tickets', 'Tickets', ticketsText(show, copy));
  small('address', 'Address', addressText(show));

  const venue = venueText(show, copy);
  if (venue) {
    const px = w.fit(venue, meta, TRACK, f.sw * 0.9, f.sw * 0.045, f.sw * 0.025);
    cursor -= px * w.lines(venue, meta, px, TRACK);
    bottom.push(w.text('venue', 'meta', 'Venue', venue, meta, px, cursor, bottomMeta));
    cursor -= f.gap * 0.6;
  }
  const date = formatShowDate(show.date, ctx.locale, 'dots');
  if (date) {
    const px = w.fit(date, meta, TRACK, f.sw * 0.6, f.sw * 0.06, f.sw * 0.03);
    cursor -= px;
    bottom.push(w.text('date', 'meta', 'Date', date, meta, px, cursor, bottomMeta));
    cursor -= f.gap * 2;
  }
  const listed = show.support.filter((a) => a.name.trim());
  const sup = supportText(show.support);
  const supMax = (logo ? f.sw * 0.15 : headPx / o.headScale) * 0.45;
  if (listed.length && listed.length <= STACK_MAX) {
    // One act per line: band name, plus its city smaller in a lighter font.
    const block = actLines(ctx, w, listed, display, 0, { targetW: f.sw * 0.8, maxPx: supMax, minPx: f.sw * 0.04, align: style.align, fill: bottomFg, shadow: bottomDark });
    cursor -= block.height;
    for (const el of block.elements) bottom.push({ ...el, y: el.y + cursor / f.H });
    cursor -= f.gap * 0.5;
  } else if (sup) {
    const px = w.fit(sup, display, 0, f.sw * 0.8, supMax, f.sw * 0.04);
    cursor -= px * w.lines(sup, display, px);
    bottom.push(w.text('support', 'support', 'Support acts', sup, display, px, cursor, { shadow: bottomDark, fill: bottomFg }));
    cursor -= f.gap * 0.5;
  }
  if (listed.length && show.supportLabel.trim()) {
    const lpx = f.sw * 0.028;
    cursor -= lpx;
    bottom.push(w.text('supportLabel', 'meta', 'Support label', show.supportLabel.trim().toUpperCase(), meta, lpx, cursor, bottomMeta));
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
    elements: [...photos, ...top, ...bottom.reverse(), ...logos.elements],
  };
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
    if (!ctx.photo?.analysis?.faces?.length) return layout(ctx, DEFAULT);
    // Faces known: the first layout (least change) that covers no face; else the least covering one.
    const covered = (r: TemplateResult) =>
      coveredFaceArea({ artboard: ctx.artboard, show: ctx.show, assets: ctx.assets, elements: r.elements }, ctx.measure);
    let best: TemplateResult | null = null;
    let bestArea = Infinity;
    for (const o of CANDIDATES) {
      const r = layout(ctx, o);
      const a = covered(r);
      if (a === 0) return r;
      if (a < bestArea) {
        bestArea = a;
        best = r;
      }
    }
    return best ?? layout(ctx, DEFAULT);
  },
};
