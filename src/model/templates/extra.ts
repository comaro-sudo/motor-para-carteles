/**
 * More layouts from the flyer research (flyer-research.md §2), added 2026-11-22:
 *
 *   grid        D — modular grid: 2×2 photo grid, headline and details below
 *   collage     E — portrait collage: three or four photos scattered like prints, no overlaps
 *   promo       G — promo badge: big photo, starburst badge (FREE W/ RSVP, price, 18+) in the corner
 *                   that covers no face, headline and details below
 *   admat       I — tour admat: photo, headline, every tour stop as its own line
 *   centerpiece B — illustration centerpiece: the band logo as the artwork, photo strip on top
 *
 * They only place text and badges outside photos or in corners checked against faces, so the
 * never-cover-a-face rule (plan P4) holds for every layout (property test in faceLayout.test.ts).
 * Except the tour admat, they are made by sampled batches only (`inFirstBatch: false`): the first
 * batch already puts every photo in every layout.
 */
import { coveredFaceArea } from '../faceLayout';
import { SUBJECT_H, SUBJECT_W, subjectIn } from '../subject';
import { tapeFor } from '../tape';
import { cityText, fansOfText, formatShowDate, headlineOf, supportActs, ticketsText, timeText, tourLines, venueName } from '../showLayout';
import type { Asset, FlyerElement, ImageElement } from '../types';
import { bandLogo, fitStretch, logoHeadline, logoStrip, photoBox, writer, type BuildCtx, type Template, type Writer } from './common';

/** Up to `n` other photos of the pool (not the flyer's own, not "don't use"), picked by the seed. */
function otherPhotos(ctx: BuildCtx, n: number): Asset[] {
  const unused = new Set(ctx.show.unusedPhotoIds ?? []);
  const ids = ctx.show.photoIds.filter((id) => id !== ctx.photo?.id && !unused.has(id) && ctx.assets[id] && !ctx.assets[id].mirrorOf);
  const shuffled = [...ids].sort((a, b) => (a < b ? -1 : 1)).sort(() => ctx.rng() - 0.5);
  return shuffled.slice(0, n).map((id) => ctx.assets[id]);
}

/** The headline (band logo or name / event name) at y; returns its element and height. */
function headline(ctx: BuildCtx, w: Writer, y: number, maxH: number, widthShare = 0.92): { el: FlyerElement | null; h: number } {
  const { f } = w;
  const head = headlineOf(ctx.show);
  const logo = head.bind === 'headliner' ? bandLogo(ctx) : undefined;
  if (logo) return logoHeadline(ctx, logo, y, f.sw * widthShare, maxH, ctx.style.fg, 'center');
  if (!head.text) return { el: null, h: 0 };
  const s = fitStretch(w, head.text.toUpperCase(), ctx.fonts.display, Math.min(maxH, f.sw * 0.16), f.sw * widthShare);
  const el = w.text(head.bind, 'headliner', 'Headline', head.text.toUpperCase(), ctx.fonts.display, s.px, y, { align: 'center', stretch: s.stretch, lineHeight: 0.9 });
  return { el, h: s.px * 0.95 };
}

/** Support acts, date · time, venue · city, tickets, bottom-up from `bottom`; returns the elements and the top. */
function details(ctx: BuildCtx, w: Writer, bottom: number, opts: { accentDate?: boolean; tickets?: boolean; support?: boolean } = {}): { elements: FlyerElement[]; top: number } {
  const { f, copy } = w;
  const { show, fonts, style } = ctx;
  const heavy = { family: fonts.meta.family, weight: Math.max(fonts.meta.weight, 700) };
  const out: FlyerElement[] = [];
  let cursor = bottom;
  const center = { align: 'center' as const };
  if (opts.tickets !== false) {
    const t = [ticketsText(show, copy), show.ageLimit.trim().toUpperCase()].filter(Boolean).join(' · ');
    if (t) {
      const px = w.fit(t, fonts.meta, 0.06, f.sw * 0.9, f.sw * 0.026, f.sw * 0.018);
      cursor -= px * w.lines(t, fonts.meta, px, 0.06);
      out.push(w.text('tickets', 'meta', 'Tickets', t, fonts.meta, px, cursor, { ...center, letterSpacing: 0.06 }));
      cursor -= f.gap;
    }
  }
  const venue = [venueName(show), cityText(show)].filter(Boolean).join(' · ').toUpperCase();
  if (venue) {
    const px = w.fit(venue, heavy, 0.04, f.sw * 0.9, f.sw * 0.045, f.sw * 0.024);
    cursor -= px * w.lines(venue, heavy, px, 0.04);
    out.push(w.text('venue', 'meta', 'Venue', venue, heavy, px, cursor, { ...center, letterSpacing: 0.04 }));
    cursor -= f.gap * 0.5;
  }
  const date = [formatShowDate(show.date, ctx.locale, 'long', show.dateStyle), timeText(show, copy)].filter(Boolean).join(' · ').toUpperCase();
  if (date) {
    const px = w.fit(date, heavy, 0.04, f.sw * 0.9, f.sw * 0.05, f.sw * 0.026);
    cursor -= px;
    out.push(w.text('date', 'meta', 'Date', date, heavy, px, cursor, { ...center, letterSpacing: 0.04, ...(opts.accentDate ? { fill: style.accent } : {}) }));
    cursor -= f.gap;
  }
  const fans = fansOfText(show, copy);
  if (fans) {
    const px = w.fit(fans, fonts.meta, 0.06, f.sw * 0.86, f.sw * 0.024, f.sw * 0.016);
    cursor -= px * w.lines(fans, fonts.meta, px, 0.06);
    out.push(w.text('fansOf', 'meta', 'For fans of', fans, fonts.meta, px, cursor, { ...center, letterSpacing: 0.06, fill: style.accent }));
    cursor -= f.gap * 0.6;
  }
  const acts = opts.support === false ? [] : supportActs(show.support).map((a) => a.toUpperCase());
  if (acts.length) {
    const v = `${show.supportLabel.trim() || copy.with} ${acts.join(' · ')}`;
    const px = w.fit(v, fonts.meta, 0.02, f.sw * 0.9, f.sw * 0.038, f.sw * 0.022);
    cursor -= px * w.lines(v, fonts.meta, px, 0.02);
    out.push(w.text('support', 'support', 'Support acts', v, fonts.meta, px, cursor, { ...center, letterSpacing: 0.02 }));
    cursor -= f.gap;
  }
  return { elements: out, top: cursor };
}

// --- D: modular grid ------------------------------------------------------------------------------

export const gridTemplate: Template = {
  id: 'grid',
  name: 'Photo grid',
  description: 'Four photos in a grid, headline and details below.',
  fontKinds: ['condensed', 'heavy'],
  placements: ['inset'],
  photoAspect: 1.0,
  preference: 1,
  treatments: { bw: 4, color: 4, duotone: 2 },
  inFirstBatch: false,
  applies: (show) => show.photoIds.length >= 2,
  build(ctx) {
    const w = writer(ctx);
    const { f } = w;
    const logos = logoStrip(ctx, f.sy + f.sh);
    const block = details(ctx, w, logos.top);
    const headH = f.sh * 0.14;
    const head = headline(ctx, w, block.top - headH - f.gap * 0.5, headH);
    const gridBottom = block.top - head.h - f.gap * 1.5;
    const gut = f.gap * 0.6;
    const cell = Math.min((f.sw - gut) / 2, (gridBottom - f.sy - gut) / 2);
    const gx = f.sx + (f.sw - (cell * 2 + gut)) / 2;
    const others = otherPhotos(ctx, 3);
    const photos = [ctx.photo, ...others];
    while (photos.length < 4) photos.push(ctx.photo); // small pools repeat the main photo (other crop)
    const els: FlyerElement[] = [];
    photos.forEach((p, i) => {
      if (!p) return;
      const box = { x: gx + (i % 2) * (cell + gut), y: f.sy + Math.floor(i / 2) * (cell + gut), w: cell, h: cell };
      const el = photoBox({ ...ctx, photo: p }, box, i === 0 ? 'mainPhoto' : `photo:${i}`, { zoom: p === ctx.photo && i > 0 ? 1.4 : 1 });
      if (el) els.push(el);
    });
    if (head.el) {
      // Headline sits right under the grid.
      head.el.y = (gridBottom + f.gap) / f.H;
      els.push(head.el);
    }
    return { background: ctx.style.bg, elements: [...els, ...block.elements.reverse(), ...logos.elements] };
  },
};

// --- E: portrait collage ----------------------------------------------------------------------------

export const collageTemplate: Template = {
  id: 'collage',
  name: 'Photo collage',
  description: 'Three or four photos taped on like prints, headline on top, details below.',
  fontKinds: ['heavy', 'serif', 'condensed'],
  placements: ['inset'],
  photoAspect: 1.2,
  preference: 1,
  treatments: { color: 5, bw: 3, duotone: 2 },
  inFirstBatch: false,
  applies: (show) => show.photoIds.length >= 3,
  build(ctx) {
    const w = writer(ctx);
    const { f } = w;
    const els: FlyerElement[] = [];
    const head = headline(ctx, w, f.sy, f.sh * 0.15);
    if (head.el) els.push(head.el);
    const top = f.sy + head.h + f.gap * 1.5;
    const logos = logoStrip(ctx, f.sy + f.sh);
    const block = details(ctx, w, logos.top, { accentDate: true });
    const bottom = block.top - f.gap;
    const photos = [ctx.photo, ...otherPhotos(ctx, 3)].filter((p): p is Asset => !!p);
    // Two staggered columns; each print a little rotated (±4°), never overlapping another.
    // Prints fill their column; their shape (square to 4:5 portrait) follows the space left.
    const colW = f.sw * 0.47;
    const rows = Math.ceil(photos.length / 2);
    const stagger = 0.18;
    const rowH = (bottom - top) / (rows + stagger);
    const ph = Math.min(rowH * 0.94, colW * 0.94 * 1.25);
    const pw = Math.min(colW * 0.94, ph / 0.85);
    photos.forEach((p, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = f.sx + col * (f.sw - colW) + (colW - pw) / 2;
      const y = top + row * rowH + (col === 1 ? rowH * stagger : 0) + (rowH * 0.94 - ph) / 2;
      const angle = (ctx.rng() * 2 - 1) * 3;
      const el = photoBox({ ...ctx, photo: p }, { x, y, w: pw, h: ph }, i === 0 ? 'mainPhoto' : `photo:${i}`);
      // Taped on like prints on a wall (two corners, never over a face).
      if (el) {
        const tape = tapeFor(el, p, f.W, Math.floor(ctx.rng() * 1e6));
        els.push({ ...el, rotation: angle, ...(tape ? { tape } : {}) });
      }
    });
    return { background: ctx.style.bg, elements: [...els, ...block.elements.reverse(), ...logos.elements] };
  },
};

// --- G: promo badge ------------------------------------------------------------------------------------

/** The badge's words: free with RSVP, else the door price, else the age limit, else the extras line. */
export function promoText(ctx: BuildCtx, w: Writer): string {
  const s = ctx.show;
  if (s.freeWithRsvp) return w.copy.freeWithRsvp;
  if (s.priceDoor.trim()) return s.priceDoor.trim().toUpperCase();
  if (s.pricePresale.trim()) return s.pricePresale.trim().toUpperCase();
  if (s.ageLimit.trim()) return s.ageLimit.trim().toUpperCase();
  return (s.extras ?? '').trim().toUpperCase();
}

export const promoTemplate: Template = {
  id: 'promo',
  name: 'Promo badge',
  description: 'Big photo with a starburst badge (free, price, 18+) in a corner that covers no face.',
  fontKinds: ['heavy', 'condensed'],
  placements: ['inset'],
  photoAspect: 1.0,
  preference: 1,
  treatments: { color: 6, duotone: 2, bw: 2 },
  inFirstBatch: false,
  applies: (show) => !!(show.freeWithRsvp || show.priceDoor.trim() || show.pricePresale.trim() || show.ageLimit.trim() || (show.extras ?? '').trim()),
  build(ctx) {
    const w = writer(ctx);
    const { f } = w;
    const logos = logoStrip(ctx, f.sy + f.sh);
    const block = details(ctx, w, logos.top);
    const headH = f.sh * 0.13;
    const head = headline(ctx, w, 0, headH);
    const photoBottom = block.top - head.h - f.gap * 1.5;
    const els: FlyerElement[] = [];
    const p = photoBox(ctx, { x: f.sx, y: f.sy, w: f.sw, h: photoBottom - f.sy });
    if (p) els.push(p);
    if (head.el) {
      head.el.y = (photoBottom + f.gap) / f.H;
      els.push(head.el);
    }
    // Badge in the corner of the photo that covers the least face area (usually none).
    const text = promoText(ctx, w);
    if (text) {
      const px = w.fit(text, ctx.fonts.display, 0, f.sw * 0.22, f.sw * 0.06, f.sw * 0.028);
      const bw = f.sw * 0.3;
      const corners = [
        { x: f.sx + f.sw - bw - f.gap, y: f.sy + f.gap * 2, r: -12 },
        { x: f.sx + f.gap, y: f.sy + f.gap * 2, r: 10 },
        { x: f.sx + f.sw - bw - f.gap, y: photoBottom - px * 3, r: 8 },
        { x: f.sx + f.gap, y: photoBottom - px * 3, r: -8 },
      ];
      const badgeAt = (c: (typeof corners)[number]) =>
        w.text('extras', 'meta', 'Badge', text, ctx.fonts.display, px, c.y, {
          align: 'center',
          x: c.x / f.W,
          w: bw / f.W,
          rotation: c.r,
          fill: '#111111',
          stroke: '#111111',
          strokeWidth: 0,
          label: { shape: 'starburst', fill: ctx.style.accent === ctx.style.fg ? '#facc15' : ctx.style.accent, padding: 0.5 },
        });
      const doc = (b: FlyerElement) => ({ artboard: ctx.artboard, show: ctx.show, assets: ctx.assets, elements: [...els, b] });
      // The first corner that covers no face; none free (faces everywhere) → no badge, the price is in the ticket line anyway.
      const free = corners.map((c) => badgeAt(c)).find((b) => coveredFaceArea(doc(b), ctx.measure) === 0);
      if (free) els.push(free);
    }
    return { background: ctx.style.bg, elements: [...els, ...block.elements.reverse(), ...logos.elements] };
  },
};

// --- I: tour admat ---------------------------------------------------------------------------------------

export const admatTemplate: Template = {
  id: 'admat',
  name: 'Tour admat',
  description: 'Photo, headline, and every tour stop on its own line.',
  fontKinds: ['condensed', 'heavy'],
  placements: ['inset'],
  photoAspect: 0.65,
  preference: 1.5,
  treatments: { color: 4, bw: 4, duotone: 2 },
  applies: (show) => (show.tourDates ?? []).some((t) => t.date),
  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { show, fonts } = ctx;
    const heavy = { family: fonts.meta.family, weight: Math.max(fonts.meta.weight, 700) };
    const els: FlyerElement[] = [];
    const logos = logoStrip(ctx, f.sy + f.sh);
    let cursor = logos.top;
    const stops = tourLines(show, ctx.locale);
    if (!stops.length) {
      // No tour stops (yet): the usual date / venue block.
      const block = details(ctx, w, cursor);
      els.push(...block.elements.reverse());
      cursor = block.top;
    }
    // Tickets, then the stops (bottom-up so the list ends just above the tickets).
    const t = stops.length ? [ticketsText(show, copy), show.ageLimit.trim().toUpperCase()].filter(Boolean).join(' · ') : '';
    if (t) {
      const px = w.fit(t, fonts.meta, 0.06, f.sw * 0.9, f.sw * 0.024, f.sw * 0.016);
      cursor -= px * w.lines(t, fonts.meta, px, 0.06);
      els.push(w.text('tickets', 'meta', 'Tickets', t, fonts.meta, px, cursor, { align: 'center', letterSpacing: 0.06 }));
      cursor -= f.gap;
    }
    if (stops.length) {
      const list = stops.join('\n');
      const px = w.fit(list, heavy, 0.02, f.sw * 0.92, f.sw * 0.042, f.sw * 0.02);
      const h = px * 1.25 * stops.length;
      cursor -= h;
      els.push(w.text('tour', 'meta', 'Tour dates', list, heavy, px, cursor, { align: 'center', lineHeight: 1.25, letterSpacing: 0.02 }));
      cursor -= f.gap;
    }
    const acts = stops.length ? supportActs(show.support).map((a) => a.toUpperCase()) : [];
    if (acts.length) {
      const v = `${show.supportLabel.trim() || copy.with} ${acts.join(' · ')}`;
      const px = w.fit(v, fonts.meta, 0.02, f.sw * 0.9, f.sw * 0.034, f.sw * 0.02);
      cursor -= px * w.lines(v, fonts.meta, px, 0.02);
      els.push(w.text('support', 'support', 'Support acts', v, fonts.meta, px, cursor, { align: 'center', letterSpacing: 0.02 }));
      cursor -= f.gap;
    }
    const headH = f.sh * 0.13;
    const head = headline(ctx, w, 0, headH);
    cursor -= head.h;
    if (head.el) {
      head.el.y = cursor / f.H;
      els.push(head.el);
    }
    cursor -= f.gap * 1.2;
    const p = photoBox(ctx, { x: f.sx, y: f.sy, w: f.sw, h: Math.max(f.sh * 0.2, cursor - f.sy) });
    return { background: ctx.style.bg, elements: [...(p ? [p] : []), ...els, ...logos.elements] };
  },
};

// --- B: illustration centerpiece (the band logo as the artwork) -------------------------------------------

export const centerpieceTemplate: Template = {
  id: 'centerpiece',
  name: 'Logo centerpiece',
  description: 'The band logo as the big artwork in the middle, a photo strip on top, details below.',
  fontKinds: ['condensed', 'serif', 'heavy'],
  placements: ['inset'],
  photoAspect: 0.4,
  preference: 1,
  treatments: { duotone: 4, bw: 4, color: 2 },
  inFirstBatch: false,
  applies: (show) => !!show.bandLogoId,
  build(ctx) {
    const w = writer(ctx);
    const { f } = w;
    const els: FlyerElement[] = [];
    const stripH = f.sh * 0.26;
    const p: ImageElement | null = photoBox(ctx, { x: f.sx, y: f.sy, w: f.sw, h: stripH });
    if (p) els.push(p);
    const logos = logoStrip(ctx, f.sy + f.sh);
    const block = details(ctx, w, logos.top, { accentDate: true });
    const logo = bandLogo(ctx);
    const space = block.top - (f.sy + stripH) - f.gap * 3;
    if (logo) {
      const r = logoHeadline(ctx, logo, 0, f.sw, space * 0.92, ctx.style.accent, 'center');
      r.el.y = (f.sy + stripH + f.gap * 1.5 + (space - r.h) / 2) / f.H;
      els.push(r.el);
    } else {
      const head = headline(ctx, w, f.sy + stripH + f.gap * 2, space * 0.6);
      if (head.el) els.push(head.el);
    }
    return { background: ctx.style.bg, elements: [...els, ...block.elements.reverse(), ...logos.elements] };
  },
};

// --- Cut-out: the band in front of its own name ---------------------------------------------------------

/** Share (0–1) of a flyer box covered by the band, from the photo's subject grid through the element's crop. */
function bandShareIn(photoEl: ImageElement, photo: Asset, box: { x: number; y: number; w: number; h: number }, W: number, H: number): number {
  const fx = photoEl.x * W;
  const fy = photoEl.y * H;
  const fw = photoEl.w * W;
  const fh = fw * photoEl.aspect;
  const x0 = Math.max(box.x, fx);
  const y0 = Math.max(box.y, fy);
  const x1 = Math.min(box.x + box.w, fx + fw);
  const y1 = Math.min(box.y + box.h, fy + fh);
  if (x1 <= x0 || y1 <= y0) return 0;
  const c = photoEl.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const r = { x: c.x + ((x0 - fx) / fw) * c.w, y: c.y + ((y0 - fy) / fh) * c.h, w: ((x1 - x0) / fw) * c.w, h: ((y1 - y0) / fh) * c.h };
  const inside = subjectIn(photo.analysis?.subject, r) ?? 0;
  return (inside * (x1 - x0) * (y1 - y0)) / (box.w * box.h);
}

/**
 * Whether a cut-out of this crop looks clean: the band doesn't touch the top edge (a straight cut
 * through a head or a guitar looks broken once the background is gone) and the mask is confident
 * (mostly clearly band or clearly background, not a blurry in-between).
 */
export function cleanCutout(photo: Asset, crop: { x: number; y: number; w: number; h: number }): boolean {
  const grid = photo.analysis?.subject;
  if (!grid || grid.length !== SUBJECT_W * SUBJECT_H) return false;
  // Along the top edge, cell by cell: one head cut flat is enough to look broken. The 24 × 32 grid
  // smears a head just below the edge upwards a little, so the bar is 0.55, not 0.
  const row = Math.min(SUBJECT_H - 1, Math.max(0, Math.floor((crop.y + crop.h * 0.02) * SUBJECT_H)));
  const c0 = Math.max(0, Math.floor(crop.x * SUBJECT_W));
  const c1 = Math.min(SUBJECT_W, Math.ceil((crop.x + crop.w) * SUBJECT_W));
  for (let c = c0; c < c1; c++) if (grid[row * SUBJECT_W + c] > 0.55) return false;
  let some = 0;
  let sure = 0;
  for (const v of grid) {
    if (v > 0.25) some++;
    if (v > 0.75) sure++;
  }
  return some > 0 && sure / some >= 0.5 && bodiesUnderFaces(photo, grid, crop);
}

/**
 * Every main face has a body under it in the mask. u2netp can drop a black shirt on a dark photo; the
 * cut-out then shows a head and arms floating (invisible on a dark flyer, obvious on a light one).
 * Main faces: band (face mostly in the mask, so not wall posters) and at least a quarter the size of
 * the biggest. Body: from just under the chin down two face heights, 1.6 face widths wide, mean ≥ 0.4,
 * checked only when most of that area is inside the crop. Measured on BRAILLE: the singer 0.28, group
 * shots 0.55–1.0.
 */
export function bodiesUnderFaces(photo: Asset, grid: number[], crop: { x: number; y: number; w: number; h: number }): boolean {
  const faces = photo.analysis?.faces ?? [];
  if (!faces.length) return true;
  const biggest = Math.max(...faces.map((f) => f.w * f.h));
  for (const f of faces) {
    if (f.w * f.h < biggest * 0.25) continue;
    if ((subjectIn(grid, f) ?? 0) < 0.5) continue;
    const cx = f.x + f.w / 2;
    const body = { x: cx - f.w * 0.8, y: f.y + f.h * 1.1, w: f.w * 1.6, h: f.h * 2 };
    // Visible part of the body area (inside the photo and the crop).
    const x0 = Math.max(body.x, crop.x, 0);
    const y0 = Math.max(body.y, crop.y, 0);
    const x1 = Math.min(body.x + body.w, crop.x + crop.w, 1);
    const y1 = Math.min(body.y + body.h, crop.y + crop.h, 1);
    if ((x1 - x0) * (y1 - y0) < body.w * body.h * 0.5) continue; // mostly cropped away: nothing to float
    if ((subjectIn(grid, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }) ?? 0) < 0.4) return false;
  }
  return true;
}

export const cutoutTemplate: Template = {
  id: 'cutout',
  name: 'Cut-out',
  description: 'Background removed: the band stands in front of its huge name; details below.',
  fontKinds: ['condensed', 'heavy'],
  placements: ['inset'],
  photoAspect: 0.9,
  preference: 1,
  treatments: { color: 4, bw: 4, duotone: 3 },
  inFirstBatch: false,
  build(ctx) {
    const w = writer(ctx);
    const { f } = w;
    const logos = logoStrip(ctx, f.sy + f.sh);
    const block = details(ctx, w, logos.top);
    const photoBottom = block.top - f.gap;
    const mask = ctx.photo?.cutoutId && ctx.assets[ctx.photo.cutoutId] ? ctx.photo.cutoutId : undefined;
    // The name (or logo): as big as the width allows (up to a quarter of the height), at the top.
    const name = headline(ctx, w, f.sy, f.sh * 0.25, 1);
    if (name.el?.type === 'text' && ctx.style.accent !== ctx.style.bg) name.el.fill = ctx.style.accent;
    const nameH = name.h;
    const text = !!name.el;
    // With a cut-out the photo starts high, so heads rise in front of the lower part of the letters;
    // without one it starts below the name (no overlap, never over a face).
    // Faces a little lower in the frame (0.55) give heads room when the usual crop cuts one.
    const tries = mask ? [0.45, 0.6, 0.75, 0.9, 1.05].flatMap((k) => [0.4, 0.55].map((faceY) => ({ k, faceY }))) : [{ k: 1.05, faceY: 0.4 }];
    let chosen: { photo: ImageElement | null; top: number } = { photo: null, top: f.sy };
    for (const { k, faceY } of tries) {
      const top = f.sy + nameH * k;
      const p = photoBox(ctx, { x: f.sx, y: top, w: f.sw, h: Math.max(f.sh * 0.2, photoBottom - top) }, 'mainPhoto', { faceY });
      chosen = { photo: p, top };
      // Readable (the band hides at most a third of the name) and a clean cut along the top.
      if (!p || !ctx.photo || !text || p.assetId !== ctx.photo.id) break;
      const share = bandShareIn(p, ctx.photo, { x: f.sx, y: f.sy, w: f.sw, h: nameH }, f.W, f.H);
      if (share <= 0.33 && cleanCutout(ctx.photo, p.crop ?? { x: 0, y: 0, w: 1, h: 1 })) break;
    }
    const els: FlyerElement[] = [];
    // Name first (underneath), then the photo: the band is drawn over the letters.
    if (name.el) els.push(name.el);
    const p = chosen.photo;
    if (p) {
      const clean = !!mask && p.assetId === ctx.photo?.id && cleanCutout(ctx.photo, p.crop ?? { x: 0, y: 0, w: 1, h: 1 });
      if (clean) els.push({ ...p, cutout: { maskId: mask! } });
      else {
        // No clean cut-out: the plain photo below the name.
        const top = f.sy + nameH + f.gap;
        const plain = photoBox(ctx, { x: f.sx, y: top, w: f.sw, h: Math.max(f.sh * 0.2, photoBottom - top) });
        if (plain) els.push(plain);
      }
    }
    return { background: ctx.style.bg, elements: [...els, ...block.elements.reverse(), ...logos.elements] };
  },
};

// --- Logo wall: the support acts' logos in a grid --------------------------------------------------------

/** Support acts with a logo asset present. */
const actLogos = (ctx: BuildCtx) => ctx.show.support.map((a) => (a.logoId ? ctx.assets[a.logoId] : undefined));

export const logoWallTemplate: Template = {
  id: 'logowall',
  name: 'Logo wall',
  description: 'Photo, the main band, then every support act as its logo in a grid (names where an act has none).',
  fontKinds: ['condensed', 'heavy'],
  placements: ['inset'],
  photoAspect: 0.6,
  preference: 1.2,
  treatments: { bw: 4, color: 4, duotone: 2 },
  inFirstBatch: false,
  applies: (show) => show.support.filter((a) => a.name.trim() && a.logoId).length >= 2,
  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { show, fonts, style } = ctx;
    const els: FlyerElement[] = [];
    const logos = logoStrip(ctx, f.sy + f.sh);
    // Details without the support line (the wall is the support line).
    const block = details(ctx, w, logos.top, { accentDate: true, support: false });
    const acts = show.support.filter((a) => a.name.trim());
    const assetsOf = actLogos(ctx);
    const n = acts.length;
    const cols = n <= 2 ? n : n === 4 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const gap = f.gap * 0.8;
    const cellW = (f.sw - gap * (cols - 1)) / cols;
    const cellH = Math.min(cellW * 0.45, f.sh * 0.09);
    const wallH = rows * cellH + (rows - 1) * gap;
    let cursor = block.top - f.gap - wallH;
    const wallTop = cursor;
    // Label above the wall ("CON" / "W/" or the show's own label), small, in the accent.
    const label = (show.supportLabel.trim() || copy.with).toUpperCase();
    const lpx = f.sw * 0.026;
    cursor -= lpx * 1.2 + gap * 0.5;
    els.push(w.text('supportLabel', 'meta', 'Support label', label, fonts.meta, lpx, cursor, { align: 'center', letterSpacing: 0.12, fill: style.accent }));
    acts.forEach((a, i) => {
      const idx = show.support.indexOf(a);
      const col = i % cols;
      const row = Math.floor(i / cols);
      // Last row centred when it isn't full.
      const inRow = row === rows - 1 ? n - row * cols : cols;
      const rowX = f.sx + (f.sw - (inRow * cellW + (inRow - 1) * gap)) / 2;
      const cx = rowX + col * (cellW + gap);
      const cy = wallTop + row * (cellH + gap);
      const logo = assetsOf[idx];
      if (logo) {
        const r = logoHeadline(ctx, logo, 0, cellW * 0.9, cellH * 0.9, style.fg);
        const lw = r.el.w * f.W;
        els.push({ ...r.el, name: `Logo: ${a.name}`, bind: `support:${idx}`, role: 'support', x: (cx + (cellW - lw) / 2) / f.W, y: (cy + (cellH - r.h) / 2) / f.H });
      } else {
        const name = a.name.toUpperCase();
        const px = w.fit(name, fonts.display, 0, cellW * 0.9, cellH * 0.55, cellH * 0.25);
        els.push(w.text(`support:${idx}`, 'support', `Support ${idx + 1}`, name, fonts.display, px, cy + (cellH - px) / 2, { align: 'center', x: cx / f.W, w: cellW / f.W }));
      }
    });
    // Main band (logo or name) above the wall, the photo above that.
    const headH = f.sh * 0.12;
    const head = headline(ctx, w, 0, headH);
    cursor -= f.gap + head.h;
    if (head.el) {
      head.el.y = cursor / f.H;
      els.push(head.el);
    }
    cursor -= f.gap;
    const p = photoBox(ctx, { x: f.sx, y: f.sy, w: f.sw, h: Math.max(f.sh * 0.18, cursor - f.sy) });
    return { background: style.bg, elements: [...(p ? [p] : []), ...els, ...block.elements.reverse(), ...logos.elements] };
  },
};
