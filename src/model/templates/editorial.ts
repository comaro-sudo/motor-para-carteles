/**
 * F — Minimal editorial (flyer-research.md §2 F).
 *
 *   presenter (small, tracked)
 *   Headline (serif, medium)
 *   event name · with support acts
 *        ┌──── photo, framed, centred ────┐
 *   DATE (long, tracked)
 *   VENUE · CITY
 *   address · tickets
 * on a light, quiet background with lots of space.
 */
import {
  addressText,
  cityText,
  formatShowDate,
  headlineOf,
  supportActs,
  ticketsText,
  timeText,
  venueName,
} from '../showLayout';
import type { FlyerElement } from '../types';
import { actLines, bandLogo, logoHeadline, logoStrip, photoBox, writer, type Template, actsFlow } from './common';

const TRACK = 0.18;

export const editorialTemplate: Template = {
  id: 'editorial',
  name: 'Minimal editorial',
  description: 'Light background, framed photo, small centred serif type.',
  fontKinds: ['serif', 'mono'],
  placements: ['inset'],
  photoAspect: 1.1,
  preference: 0.3,
  treatments: { color: 6, bw: 4 },

  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { show, fonts, style } = ctx;
    const { display, meta } = fonts;
    const center = { align: 'center' as const };
    const top: FlyerElement[] = [];
    const bottom: FlyerElement[] = [];

    // --- Top -----------------------------------------------------------------------------
    let y = f.sy + f.gap;
    if (show.presenter.trim()) {
      const v = `${show.presenter.trim()} ${copy.presents}`.toUpperCase();
      const px = f.sw * 0.022;
      top.push(w.text('presenter', 'meta', 'Presenter', v, meta, px, y, { ...center, letterSpacing: TRACK }));
      y += px + f.gap * 1.5;
    }
    const head = headlineOf(show);
    const logo = head.bind === 'headliner' ? bandLogo(ctx) : undefined;
    if (logo) {
      const { el, h } = logoHeadline(ctx, logo, y, f.sw * 0.62, f.sh * 0.13, style.fg);
      top.push(el);
      y += h + f.gap * 1.2;
    } else if (head.text) {
      const px = w.fit(head.text, display, 0, f.sw * 0.82, f.sw * 0.12, f.sw * 0.06);
      top.push(w.text(head.bind, 'headliner', 'Headline', head.text, display, px, y, { ...center, lineHeight: 1.05 }));
      y += px * 1.05 * w.lines(head.text, display, px) + f.gap * 0.8;
    }
    const smallPx = f.sw * 0.03;
    if (head.bind === 'headliner' && show.eventName.trim()) {
      const v = show.eventName.trim();
      const px = w.fit(v, display, 0, f.sw * 0.8, smallPx, f.sw * 0.022);
      top.push(w.text('eventName', 'meta', 'Event name', v, display, px, y, { ...center }));
      y += px * 1.3;
    }
    if (show.releaseNote?.trim()) {
      const v = show.releaseNote.trim();
      const px = w.fit(v, display, 0, f.sw * 0.8, smallPx * 0.9, f.sw * 0.02);
      top.push(w.text('releaseNote', 'meta', 'Release note', v, display, px, y, { ...center, italic: true }));
      y += px * 1.3;
    }
    const acts = supportActs(show.support);
    if (acts.length) {
      const label = show.supportLabel.trim() || (copy.with === 'W/' ? 'with' : 'con');
      const oneLine = `${label} ${acts.join(' · ')}`;
      if (oneLine.length <= 48) {
        const block = actsFlow(ctx, w, show.support, display, y, { label, sep: ' · ', maxW: f.sw * 0.84, maxPx: smallPx, minPx: f.sw * 0.028, maxLines: 2, align: 'center', lineHeight: 1.25 });
        top.push(...block.elements);
        y += block.height;
      } else {
        // Long lineups stack: label, then each act with its city smaller in a lighter font.
        top.push(w.text('supportLabel', 'meta', 'Support label', label, display, smallPx * 0.85, y, { ...center }));
        y += smallPx * 1.25;
        const block = actLines(ctx, w, show.support, display, y, { targetW: f.sw * 0.7, maxPx: smallPx * 1.15, minPx: f.sw * 0.022, align: 'center', fill: style.fg, lineHeight: 1.3 });
        top.push(...block.elements);
        y += block.height;
      }
    }
    y += f.gap * 2;

    // --- Bottom (stacked upwards) ---------------------------------------------------------
    const logos = logoStrip(ctx, f.sy + f.sh);
    let cursor = logos.top;
    const small = (bind: 'tickets' | 'address', name: string, value: string) => {
      if (!value) return;
      const px = w.fit(value, meta, TRACK, f.sw * 0.9, f.sw * 0.022, f.sw * 0.016);
      cursor -= px * w.lines(value, meta, px, TRACK);
      bottom.push(w.text(bind, 'meta', name, value, meta, px, cursor, { ...center, letterSpacing: TRACK }));
      cursor -= f.gap * 0.7;
    };
    small('tickets', 'Tickets', [ticketsText(show, copy), show.ageLimit.trim().toUpperCase()].filter(Boolean).join(' · '));
    small('address', 'Address', show.address.trim() ? addressText(show) : '');

    const venue = [venueName(show), cityText(show)].filter(Boolean).join(' · ').toUpperCase();
    if (venue) {
      const px = w.fit(venue, meta, TRACK, f.sw * 0.85, f.sw * 0.03, f.sw * 0.02);
      cursor -= px * w.lines(venue, meta, px, TRACK);
      bottom.push(w.text('venue', 'meta', 'Venue', venue, meta, px, cursor, { ...center, letterSpacing: TRACK }));
      cursor -= f.gap * 0.7;
    }
    const date = [formatShowDate(show.date, ctx.locale, 'long', show.dateStyle), timeText(show, copy)].filter(Boolean).join(' · ');
    if (date) {
      const px = w.fit(date, meta, TRACK, f.sw * 0.85, f.sw * 0.032, f.sw * 0.02);
      cursor -= px;
      bottom.push(w.text('date', 'meta', 'Date', date, meta, px, cursor, { ...center, letterSpacing: TRACK, fill: style.accent }));
      cursor -= f.gap * 2;
    }

    // --- Framed photo, centred in the remaining space -------------------------------------------
    const elements: FlyerElement[] = [];
    if (ctx.photo) {
      const avail = cursor - y;
      const aspect = Math.max(0.8, Math.min(1.3, ctx.photo.aspect));
      let pw = f.sw * 0.72;
      let ph = pw * aspect;
      if (ph > avail) {
        ph = Math.max(f.sh * 0.15, avail);
        pw = ph / aspect;
      }
      const p = photoBox(ctx, { x: f.sx + (f.sw - pw) / 2, y: y + (avail - ph) / 2, w: pw, h: ph });
      if (p) elements.push(p);
    }

    return { background: style.bg, elements: [...elements, ...top, ...bottom.reverse(), ...logos.elements] };
  },
};
