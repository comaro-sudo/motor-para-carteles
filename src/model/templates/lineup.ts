/**
 * C — Typographic lineup, equal billing (flyer-research.md §2 C).
 *
 *   PRESENTER PRESENTA                    (small)
 *   ┌──────── photo strip ────────┐
 *   BRAILLE                    ← every act on its own line, stretched edge to edge;
 *   IMPERIOS                     the headliner line is 1.5× taller, colours alternate
 *   FUNERAL HYMN
 *   213 QUINTAS
 *   16 ENE 2027 · 8PM           (bold, stretched)
 *   NODRIZA ESTUDIO             (bold, stretched)
 *   address · tickets · logos
 */
import { subjectTop } from '../mirror';
import { facesWithHeads } from '../heads';
import { addressText, cityText, formatShowDate, headlineOf, ticketsText, timeText, venueName } from '../showLayout';
import type { FlyerElement } from '../types';
import { bandLogo, fitStretch, logoHeadline, logoStrip, photoBox, writer, type Template } from './common';

const HEAD_WEIGHT = 1.5;
const LINE_HEIGHT = 0.92;

export const lineupTemplate: Template = {
  id: 'lineup',
  name: 'Typographic lineup',
  description: 'Every act on its own stretched line, alternating colours, photo strip on top.',
  fontKinds: ['condensed', 'heavy'],
  placements: ['inset'],
  photoAspect: 0.6,
  preference: 1.2,
  treatments: { color: 4, bw: 3, duotone: 3 },
  applies: (show) => !!show.headliner.trim() && show.support.some((a) => a.name.trim()),

  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { show, fonts, style } = ctx;
    const { display, meta } = fonts;
    const heavy = { family: meta.family, weight: Math.max(meta.weight, 700) };
    const els: FlyerElement[] = [];
    const bottom: FlyerElement[] = [];
    const colorOf = (i: number) => (i % 2 === 0 ? style.fg : style.accent);

    // --- Top: presenter + photo strip ------------------------------------------------
    let y = f.sy;
    if (show.presenter.trim()) {
      const v = `${show.presenter.trim()} ${copy.presents}`.toUpperCase();
      const px = f.sw * 0.026;
      els.push(w.text('presenter', 'meta', 'Presenter', v, meta, px, y, { align: 'center', letterSpacing: 0.15 }));
      y += px + f.gap;
    }
    // Default photo strip is 0.27 of safe height; when faces (or the band's subject top + a face,
    // BRAILLE 409–412) span vertically, grow the strip up to 0.36 so both faces fit cleanly with
    // minimal horizontal mirror overhang (no duplicated faces/bodies at the edges).
    let stripShare = 0.27;
    const faces = facesWithHeads(ctx.photo);
    if (faces.length >= 1 && ctx.photo) {
      const subTop = subjectTop(ctx.photo);
      const y0 = Math.min(...faces.map((fc) => fc.y), ...(subTop !== undefined ? [subTop] : []));
      const y1 = Math.max(...faces.map((fc) => fc.y + fc.h));
      if (faces.length >= 2 || (subTop !== undefined && y1 - y0 > 0.3)) {
        const needH = (y1 - y0 + 0.08) * ctx.photo.aspect * f.sw;
        stripShare = Math.min(0.36, Math.max(0.27, needH / f.sh));
      }
    }
    const stripH = f.sh * stripShare;
    const photo = photoBox(ctx, { x: f.sx, y, w: f.sw, h: stripH });
    if (photo) {
      els.push(photo);
      y += stripH + f.gap * 1.5;
    }

    // --- Bottom block, upwards ------------------------------------------------------------
    const logos = logoStrip(ctx, f.sy + f.sh);
    let cursor = logos.top;
    const small = [ticketsText(show, copy), show.address.trim() ? addressText(show) : ''].filter(Boolean).join(' · ');
    if (small) {
      const px = w.fit(small, meta, 0.08, f.sw * 0.95, f.sw * 0.026, f.sw * 0.018);
      cursor -= px * w.lines(small, meta, px, 0.08);
      bottom.push(w.text('tickets', 'meta', 'Tickets', small, meta, px, cursor, { align: 'center', letterSpacing: 0.08 }));
      cursor -= f.gap;
    }
    const venue = [venueName(show), show.address.trim() ? '' : cityText(show)].filter(Boolean).join(' · ').toUpperCase();
    if (venue) {
      const s = fitStretch(w, venue, heavy, f.sw * 0.07, f.sw);
      cursor -= s.px;
      bottom.push(w.text('venue', 'meta', 'Venue', venue, heavy, s.px, cursor, { align: 'center', stretch: s.stretch, fill: style.accent }));
      cursor -= f.gap * 0.4;
    }
    const date = [formatShowDate(show.date, ctx.locale, 'plain', show.dateStyle), timeText(show, copy)].filter(Boolean).join(' · ');
    if (date) {
      const s = fitStretch(w, date, heavy, f.sw * 0.07, f.sw);
      cursor -= s.px;
      bottom.push(w.text('date', 'meta', 'Date', date, heavy, s.px, cursor, { align: 'center', stretch: s.stretch }));
      cursor -= f.gap * 2;
    }

    // --- Lineup: one stretched line per act -------------------------------------------
    const head = headlineOf(show);
    const acts = show.support.filter((a) => a.name.trim()).map((a) => a.name.trim().toUpperCase());
    const logo = bandLogo(ctx);
    const avail = Math.max(f.sh * 0.15, cursor - y);
    const units = HEAD_WEIGHT + acts.length;
    const unit = Math.min(f.sw * 0.16, avail / units / LINE_HEIGHT);

    let ly = y;
    if (logo) {
      const { el, h } = logoHeadline(ctx, logo, ly, f.sw, unit * HEAD_WEIGHT * LINE_HEIGHT, style.fg);
      els.push(el);
      ly += Math.max(h, unit * HEAD_WEIGHT * LINE_HEIGHT * 0.6) + f.gap * 0.3;
    } else if (head.text) {
      const s = fitStretch(w, head.text.toUpperCase(), display, unit * HEAD_WEIGHT, f.sw);
      els.push(w.text(head.bind, 'headliner', 'Headline', head.text.toUpperCase(), display, s.px, ly, { align: 'center', stretch: s.stretch, fill: colorOf(0), lineHeight: LINE_HEIGHT }));
      ly += s.px * LINE_HEIGHT;
    }
    acts.forEach((name, i) => {
      const s = fitStretch(w, name, display, unit, f.sw);
      els.push(w.text(`support:${i}`, 'support', `Support ${i + 1}`, name, display, s.px, ly, { align: 'center', stretch: s.stretch, fill: colorOf(i + 1), lineHeight: LINE_HEIGHT }));
      ly += s.px * LINE_HEIGHT;
    });

    return { background: style.bg, elements: [...els, ...bottom.reverse(), ...logos.elements] };
  },
};
