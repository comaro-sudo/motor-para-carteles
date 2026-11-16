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
} from '../showLayout';
import type { FlyerElement } from '../types';
import { bandLogo, logoHeadline, logoStrip, photoBox, writer, type Template } from './common';

const TRACK = 0.18;

export const editorialTemplate: Template = {
  id: 'editorial',
  name: 'Minimal editorial',
  description: 'Light background, framed photo, small centred serif type.',
  fontKinds: ['serif', 'mono'],
  placements: ['inset'],
  photoAspect: 1.1,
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
    const subParts: string[] = [];
    if (head.bind === 'headliner' && show.eventName.trim()) subParts.push(show.eventName.trim());
    const acts = supportActs(show.support);
    if (acts.length) {
      const label = show.supportLabel.trim() || (copy.with === 'W/' ? 'with' : 'con');
      const oneLine = `${label} ${acts.join(' · ')}`;
      // Long lineups read better stacked than shrunk onto one line.
      subParts.push(oneLine.length > 48 ? [label, ...acts].join('\n') : oneLine);
    }
    if (subParts.length) {
      const v = subParts.join('\n');
      const px = w.fit(v, display, 0, f.sw * 0.8, f.sw * 0.034, f.sw * 0.022);
      top.push(w.text('support', 'support', 'Support acts', v, display, px, y, { ...center, lineHeight: 1.3, italic: false }));
      y += px * 1.3 * w.lines(v, display, px) + f.gap;
    }
    y += f.gap;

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

    const venue = [show.venue.trim(), cityText(show)].filter(Boolean).join(' · ').toUpperCase();
    if (venue) {
      const px = w.fit(venue, meta, TRACK, f.sw * 0.85, f.sw * 0.03, f.sw * 0.02);
      cursor -= px * w.lines(venue, meta, px, TRACK);
      bottom.push(w.text('venue', 'meta', 'Venue', venue, meta, px, cursor, { ...center, letterSpacing: TRACK }));
      cursor -= f.gap * 0.7;
    }
    const date = [formatShowDate(show.date, ctx.locale, 'long'), timeText(show, copy)].filter(Boolean).join(' · ');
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
