/**
 * H — House template (flyer-research.md §2 H, the "Resound Presents" layout).
 *
 *   PRESENTER PRESENTS                       (small, top)
 *   HEADLINE stretched edge to edge          (1–2 lines, condensed)
 *   tour / event name
 *   ┌──────── photo, inset with margins ────────┐
 *   W/ SUPPORT, SUPPORT
 *   DATE                                      (heavy)
 *   VENUE                                     (heavy)
 *   time · tickets · age · address            (small footer)
 * on a single solid background colour taken from the photo.
 */
import {
  cityText,
  formatShowDate,
  headlineOf,
  supportActs,
  ticketsText,
  timeText,
  venueName,
} from '../showLayout';
import type { FlyerElement } from '../types';
import { bandLogo, logoHeadline, logoStrip, photoBox, writer, type Template, actsFlow } from './common';

const MIN_STRETCH = 0.42;
const MAX_STRETCH = 1.9;

/** Splits a name into two lines of similar length at a space. */
function balance(text: string): string {
  const words = text.split(/\s+/);
  if (words.length < 2) return text;
  let best = text;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const d = Math.abs(a.length - b.length);
    if (d < bestDiff) {
      bestDiff = d;
      best = `${a}\n${b}`;
    }
  }
  return best;
}

export const houseTemplate: Template = {
  id: 'house',
  name: 'House template',
  description: 'Solid colour, stretched band name, inset photo, heavy date + venue.',
  fontKinds: ['condensed', 'heavy'],
  placements: ['inset'],
  photoAspect: 0.8,
  preference: 1.6,
  treatments: { color: 7, bw: 2, duotone: 1 },

  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { show, fonts, style } = ctx;
    const { display, meta } = fonts;
    const heavy = { family: meta.family, weight: Math.max(meta.weight, 700) };
    const els: FlyerElement[] = [];
    const bottom: FlyerElement[] = [];

    // --- Top -----------------------------------------------------------------------
    const tallFormat = ctx.artboard.presetId === 'portrait-9x16';
    let y = f.sy * (tallFormat ? 1 : 0.6);
    if (show.presenter.trim()) {
      const v = `${show.presenter.trim()} ${copy.presents}`.toUpperCase();
      const px = f.sw * 0.026;
      els.push(w.text('presenter', 'meta', 'Presenter', v, meta, px, y, { align: 'center' }));
      y += px + f.gap;
    }

    const head = headlineOf(show);
    const edgeX = tallFormat ? f.sx : f.W * 0.02;
    const edgeW = tallFormat ? f.sw : f.W - 2 * edgeX;
    const logo = head.bind === 'headliner' ? bandLogo(ctx) : undefined;
    if (logo) {
      const { el, h } = logoHeadline(ctx, logo, y, f.sw, f.H * 0.2, style.fg);
      els.push(el);
      y += h + f.gap * 0.8;
    } else if (head.text) {
      let value = head.text.toUpperCase();
      let px = f.sw * 0.2;
      let stretch = edgeW / (w.widest(value, display) * px);
      if (stretch < 0.62 && value.includes(' ')) {
        value = balance(value);
        px = f.sw * 0.16;
        stretch = edgeW / (w.widest(value, display) * px);
      }
      if (stretch < MIN_STRETCH) {
        px *= stretch / MIN_STRETCH;
        stretch = MIN_STRETCH;
      }
      stretch = Math.min(MAX_STRETCH, stretch) * 0.99;
      const lines = value.split('\n').length;
      els.push(
        w.text(head.bind, 'headliner', 'Headline', value, display, px, y, {
          align: 'center',
          x: edgeX / f.W,
          w: edgeW / f.W,
          stretch,
          lineHeight: 0.9,
        }),
      );
      y += px * 0.9 * lines + f.gap * 0.6;
    }
    if (head.bind === 'headliner' && show.eventName.trim()) {
      const v = show.eventName.trim().toUpperCase();
      const px = w.fit(v, display, 0.04, f.sw * 0.6, f.sw * 0.055, f.sw * 0.03);
      els.push(w.text('eventName', 'meta', 'Event name', v, display, px, y, { align: 'center', letterSpacing: 0.04 }));
      y += px + f.gap;
    }
    if (show.releaseNote?.trim()) {
      const v = show.releaseNote.trim().toUpperCase();
      const px = w.fit(v, display, 0.02, f.sw * 0.7, f.sw * 0.038, f.sw * 0.022);
      els.push(w.text('releaseNote', 'meta', 'Release note', v, display, px, y, { align: 'center', letterSpacing: 0.02 }));
      y += px + f.gap * 0.8;
    }
    y += f.gap * 0.5;

    // --- Bottom, stacked upwards -----------------------------------------------------
    const logos = logoStrip(ctx, f.sy + f.sh + (tallFormat ? 0 : f.sy * 0.4));
    let cursor = logos.top;

    const footer = [timeText(show, copy), ticketsText(show, copy), show.ageLimit.trim().toUpperCase()].filter(Boolean).join(' · ');
    if (footer) {
      const px = w.fit(footer, meta, 0.02, f.sw * 0.95, f.sw * 0.028, f.sw * 0.018);
      cursor -= px * w.lines(footer, meta, px, 0.02);
      bottom.push(w.text('tickets', 'meta', 'Footer', footer, meta, px, cursor, { align: 'center', letterSpacing: 0.02 }));
      cursor -= f.gap * 1.2;
    }

    const venueLine = venueName(show).toUpperCase();
    if (venueLine) {
      const px = w.fit(venueLine, heavy, 0, f.sw * 0.8, f.sw * 0.09, f.sw * 0.045);
      cursor -= px * w.lines(venueLine, heavy, px);
      // The accent (same as the text colour unless the palette has one, e.g. the dark twin) on the venue and support acts.
      bottom.push(w.text('venue', 'meta', 'Venue', venueLine, heavy, px, cursor, { align: 'center', lineHeight: 0.95, fill: style.accent }));
      cursor -= f.gap * 0.2;
    }
    const city = cityText(show);
    const date = [formatShowDate(show.date, ctx.locale, 'plain', show.dateStyle), city].filter(Boolean).join(city ? ' · ' : '');
    if (date) {
      const px = w.fit(date, heavy, 0, f.sw * 0.8, f.sw * 0.09, f.sw * 0.04);
      cursor -= px;
      bottom.push(w.text('date', 'meta', 'Date', date, heavy, px, cursor, { align: 'center', lineHeight: 0.95 }));
      cursor -= f.gap * 0.6;
    }
    if (supportActs(show.support).length) {
      const label = show.supportLabel.trim() ? show.supportLabel.trim().toUpperCase() : copy.with;
      // Names and their (smaller) cities as separate pieces on a flowing line.
      const block = actsFlow(ctx, w, show.support, display, 0, { label, sep: ', ', upper: true, maxW: f.sw * 0.88, maxPx: f.sw * 0.065, minPx: f.sw * 0.038, maxLines: 2, align: 'center', fill: style.accent, letterSpacing: 0.02, lineHeight: 1.05 });
      // A 3+ line lineup needs a little more air above the date line (BRAILLE house flyers).
      if (block.lines >= 3) cursor -= f.gap * 0.5;
      cursor -= block.height;
      for (const el of block.elements) bottom.push({ ...el, y: el.y + cursor / f.H });
      cursor -= f.gap;
    }

    // --- Photo fills the space between -------------------------------------------------
    const boxH = Math.max(f.sh * 0.2, cursor - y);
    const photo = photoBox(ctx, { x: f.sx, y, w: f.sw, h: boxH });

    return {
      background: style.bg,
      elements: [...(photo ? [photo] : []), ...els, ...bottom.reverse(), ...logos.elements],
    };
  },
};
