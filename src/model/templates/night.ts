/**
 * J — Themed night / event headline (flyer-research.md §2 J).
 *
 *   PRESENTER PRESENTS
 *   EMO NITE / BRAILLE Y AMIGOS   ← the event name is the headline, stretched, 1–2 lines
 *        ┌── photo, framed, tilted like a pasted print ──┐
 *   BRAILLE                       ← main band (or logo)
 *   con IMPERIOS · FUNERAL HYMN · 213 QUINTAS
 *   SÁBADO 16 DE ENERO · 8PM
 *   NODRIZA ESTUDIO · MONTERREY, N.L.
 *   tickets · logos
 * on a deep solid colour with a bright accent.
 */
import { cityText, formatShowDate, supportActs, ticketsText, timeText, venueName, fansOfText } from '../showLayout';
import type { FlyerElement } from '../types';
import { balanceLines, bandLogo, fitStretch, logoHeadline, logoStrip, photoBox, writer, type Template, actsFlow } from './common';

export const nightTemplate: Template = {
  id: 'night',
  name: 'Themed night',
  description: 'Event name as the giant headline, tilted framed photo, performers below.',
  fontKinds: ['condensed', 'heavy', 'serif'],
  placements: ['inset'],
  photoAspect: 0.9,
  preference: 0.6,
  treatments: { color: 4, duotone: 4, bw: 2 },
  applies: (show) => !!show.eventName.trim(),

  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { show, fonts, style, rng } = ctx;
    const { display, meta } = fonts;
    const heavy = { family: meta.family, weight: Math.max(meta.weight, 700) };
    const center = { align: 'center' as const };
    const els: FlyerElement[] = [];
    const bottom: FlyerElement[] = [];

    // --- Top: presenter + event headline ----------------------------------------------
    let y = f.sy;
    if (show.presenter.trim()) {
      const v = `${show.presenter.trim()} ${copy.presents}`.toUpperCase();
      const px = f.sw * 0.026;
      els.push(w.text('presenter', 'meta', 'Presenter', v, meta, px, y, { ...center, letterSpacing: 0.15, fill: style.accent }));
      y += px + f.gap;
    }
    // Headline: the event name; falls back to the band for shows without one.
    const eventName = show.eventName.trim();
    const band = show.headliner.trim();
    const headText = (eventName || band).toUpperCase();
    const headBind = eventName ? 'eventName' : 'headliner';
    const headLogo = !eventName ? bandLogo(ctx) : undefined;
    if (headLogo) {
      const { el, h } = logoHeadline(ctx, headLogo, y, f.sw, f.sh * 0.2, style.accent);
      els.push(el);
      y += h + f.gap * 1.5;
    } else {
      let value = headText;
      let s = fitStretch(w, value, display, f.sw * 0.2, f.sw);
      if (s.stretch < 0.7 && value.includes(' ')) {
        value = balanceLines(value);
        s = fitStretch(w, value, display, f.sw * 0.16, f.sw);
      }
      els.push(w.text(headBind, 'headliner', 'Event', value, display, s.px, y, { ...center, stretch: s.stretch, lineHeight: 0.9, fill: style.accent }));
      y += s.px * 0.9 * value.split('\n').length + f.gap * 1.5;
    }

    // --- Bottom block, upwards ------------------------------------------------------------
    const logos = logoStrip(ctx, f.sy + f.sh);
    let cursor = logos.top;
    const tickets = [ticketsText(show, copy), show.ageLimit.trim().toUpperCase()].filter(Boolean).join(' · ');
    if (tickets) {
      const px = w.fit(tickets, meta, 0.08, f.sw * 0.9, f.sw * 0.026, f.sw * 0.018);
      cursor -= px * w.lines(tickets, meta, px, 0.08);
      bottom.push(w.text('tickets', 'meta', 'Tickets', tickets, meta, px, cursor, { ...center, letterSpacing: 0.08 }));
      cursor -= f.gap;
    }
    const venue = [venueName(show), cityText(show)].filter(Boolean).join(' · ').toUpperCase();
    if (venue) {
      const px = w.fit(venue, heavy, 0.04, f.sw * 0.9, f.sw * 0.045, f.sw * 0.025);
      cursor -= px * w.lines(venue, heavy, px, 0.04);
      bottom.push(w.text('venue', 'meta', 'Venue', venue, heavy, px, cursor, { ...center, letterSpacing: 0.04 }));
      cursor -= f.gap * 0.5;
    }
    const date = [formatShowDate(show.date, ctx.locale, 'long', show.dateStyle), timeText(show, copy)].filter(Boolean).join(' · ');
    if (date) {
      const px = w.fit(date, heavy, 0.04, f.sw * 0.9, f.sw * 0.05, f.sw * 0.025);
      cursor -= px;
      bottom.push(w.text('date', 'meta', 'Date', date, heavy, px, cursor, { ...center, letterSpacing: 0.04, fill: style.accent }));
      cursor -= f.gap * 1.5;
    }
    if (supportActs(show.support).length) {
      const label = show.supportLabel.trim() || (copy.with === 'W/' ? 'with' : 'con');
      // Names and their (smaller) cities as separate pieces on a flowing line.
      const block = actsFlow(ctx, w, show.support, meta, 0, { label, sep: ' · ', upper: true, maxW: f.sw * 0.9, maxPx: f.sw * 0.044, minPx: f.sw * 0.028, maxLines: 2, align: 'center', letterSpacing: 0.02, lineHeight: 1.08 });
      cursor -= block.height;
      for (const el of block.elements) bottom.push({ ...el, y: el.y + cursor / f.H });
      cursor -= f.gap * 0.6;
    }
    const fans = fansOfText(show, copy);
    if (fans) {
      const px = w.fit(fans, meta, 0.06, f.sw * 0.86, f.sw * 0.026, f.sw * 0.016);
      cursor -= px * w.lines(fans, meta, px, 0.06);
      bottom.push(w.text('fansOf', 'meta', 'For fans of', fans, meta, px, cursor, { ...center, letterSpacing: 0.06, fill: style.accent }));
      cursor -= f.gap * 0.6;
    }
    if (eventName && band) {
      const logo = bandLogo(ctx);
      const maxH = f.sh * 0.1;
      if (logo) {
        const crop = logo.analysis?.content ?? { x: 0, y: 0, w: 1, h: 1 };
        const aspect = (crop.h * logo.height) / (crop.w * logo.width);
        const h = Math.min(maxH, f.sw * 0.6 * aspect);
        cursor -= h;
        bottom.push(logoHeadline(ctx, logo, cursor, f.sw * 0.6, maxH, style.fg).el);
      } else {
        const px = w.fit(band, display, 0, f.sw * 0.7, f.sw * 0.11, f.sw * 0.05);
        cursor -= px * w.lines(band, display, px);
        bottom.push(w.text('headliner', 'headliner', 'Main band', band, display, px, cursor, { ...center }));
      }
      cursor -= f.gap;
    }

    // --- Framed, slightly tilted photo in the space between ---------------------------------
    if (ctx.photo) {
      const avail = cursor - y - f.gap;
      const aspect = Math.max(0.75, Math.min(1.15, ctx.photo.aspect));
      let pw = f.sw * 0.8;
      let ph = pw * aspect;
      if (ph > avail) {
        ph = Math.max(f.sh * 0.15, avail);
        pw = ph / aspect;
      }
      const angle = (rng() * 2 - 1) * 3; // ±3°
      // Rotation is around the top-left corner: shift so the frame stays centred.
      const rad = (angle * Math.PI) / 180;
      const cx = f.sx + f.sw / 2;
      const cy = y + avail / 2;
      const x0 = cx - (pw / 2) * Math.cos(rad) + (ph / 2) * Math.sin(rad);
      const y0 = cy - (pw / 2) * Math.sin(rad) - (ph / 2) * Math.cos(rad);
      const p = photoBox(ctx, { x: x0, y: y0, w: pw, h: ph });
      if (p) els.unshift({ ...p, rotation: angle });
    }

    return { background: style.bg, elements: [...els, ...bottom.reverse(), ...logos.elements] };
  },
};
