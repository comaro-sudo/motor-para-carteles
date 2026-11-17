/**
 * A — Photo poster (flyer-research.md §2 A).
 *
 *   top      presenter                                       age limit
 *            event / tour name   (if the headline is the band)
 *            HEADLINE (huge)
 *            headliner origin
 *   bottom   support label · support acts · date · VENUE / TIME
 *            address · tickets · logo strip
 *   behind   the photo, full bleed
 */
import {
  addressText,
  headlineOf,
  STACK_MAX,
  supportText,
  ticketsText,
  venueText,
  formatShowDate,
} from '../showLayout';
import { regionLuma, textColorForLuma, treatedLuma } from '../photoMetrics';
import type { FlyerElement, TextElement } from '../types';
import { actLines, bandLogo, logoHeadline, logoStrip, photoBox, writer, type Template } from './common';

const TRACK = 0.12; // em, fine print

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
    const w = writer(ctx);
    const { f, copy } = w;
    const { show, fonts, style } = ctx;
    const { display, meta } = fonts;
    const photos: FlyerElement[] = [];
    const top: FlyerElement[] = [];
    const bottom: FlyerElement[] = []; // collected bottom-up

    const p = photoBox(ctx, { x: 0, y: 0, w: f.W, h: f.H });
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

    // --- Top block ---------------------------------------------------------------
    let y = f.sy;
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
      top.push(w.text('presenter', 'meta', 'Presenter', v, meta, px, y, metaStyle));
      y += px + f.gap * 0.6;
    }
    const head = headlineOf(show);
    // Band name hidden: the event name stays the small tracked line on top, nothing big under it (user's BRAILLE v3).
    const eventOnly = !!style.hideBandName && head.bind === 'eventName';
    if ((head.bind === 'headliner' || eventOnly) && show.eventName.trim()) {
      const v = show.eventName.trim().toUpperCase();
      const px = w.fit(v, meta, TRACK, f.sw * 0.7, f.sw * 0.06, f.sw * 0.03);
      top.push(w.text('eventName', 'meta', 'Event name', v, meta, px, y, metaStyle));
      y += px * w.lines(v, meta, px, TRACK) + f.gap * 0.6;
    }
    let headPx = f.sw * 0.15;
    const logo = head.bind === 'headliner' ? bandLogo(ctx) : undefined;
    if (eventOnly) {
      // no headline
    } else if (logo) {
      const { el, h } = logoHeadline(ctx, logo, y, f.sw * 0.92, f.sh * 0.26, topFg, style.align);
      top.push(el);
      y += h + f.gap * 0.6;
    } else if (head.text) {
      headPx = w.fit(head.text, display, 0, f.sw * 0.92, f.sw * 0.24, f.sw * 0.07);
      top.push(w.text(head.bind, 'headliner', 'Headline', head.text, display, headPx, y, { shadow: dark, fill: topFg }));
      y += headPx * w.lines(head.text, display, headPx) + f.gap * 0.4;
    }
    if (show.headlinerOrigin.trim() && head.bind === 'headliner') {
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
    if (listed.length && listed.length <= STACK_MAX) {
      // One act per line: band name, plus its city smaller in a lighter font.
      const block = actLines(ctx, w, listed, display, 0, { targetW: f.sw * 0.8, maxPx: headPx * 0.45, minPx: f.sw * 0.04, align: style.align, fill: bottomFg, shadow: bottomDark });
      cursor -= block.height;
      for (const el of block.elements) bottom.push({ ...el, y: el.y + cursor / f.H });
      cursor -= f.gap * 0.5;
    } else if (sup) {
      const px = w.fit(sup, display, 0, f.sw * 0.8, headPx * 0.45, f.sw * 0.04);
      cursor -= px * w.lines(sup, display, px);
      bottom.push(w.text('support', 'support', 'Support acts', sup, display, px, cursor, { shadow: bottomDark, fill: bottomFg }));
      cursor -= f.gap * 0.5;
    }
    if (listed.length) {
      if (show.supportLabel.trim()) {
        const lpx = f.sw * 0.028;
        cursor -= lpx;
        bottom.push(w.text('supportLabel', 'meta', 'Support label', show.supportLabel.trim().toUpperCase(), meta, lpx, cursor, bottomMeta));
      }
    }

    return {
      background: '#000000',
      elements: [...photos, ...top, ...bottom.reverse(), ...logos.elements],
    };
  },
};

