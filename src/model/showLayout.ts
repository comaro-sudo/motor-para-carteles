/**
 * Builds the default flyer layout from the show info and merges it into a
 * document. Pure: text measurement is injected so this stays testable.
 *
 * Default "photo poster" layout (archetype A in docs/flyer-research.md):
 *
 *   top      presenter ("X PRESENTA")                         age limit (right)
 *            event / tour name
 *            HEADLINER (huge, 90% of safe width)
 *            headliner origin
 *            extra photos row
 *   bottom   support label
 *            support acts (stacked, with origin)
 *            date
 *            VENUE / TIME
 *            address, city, state
 *            tickets · prices
 *            logo strip
 *   behind   main photo, full bleed, black & white
 *
 * Every optional field that is empty is simply left out.
 */
import { makeImage, makeText } from './doc';
import type { Act, Binding, FlyerDoc, FlyerElement, ShowInfo, TextElement } from './types';

/** Width of `text` at font size 1px. */
export type Measure = (text: string, family: string, weight: number, italic: boolean) => number;

export interface LayoutFonts {
  display: { family: string; weight: number };
  meta: { family: string; weight: number };
}

type Font = LayoutFonts['display'];

export const SUPPORT_SEPARATOR = ' • ';
const STACK_MAX = 4;
const META_TRACKING = 0.12; // em

/** Fixed words the layout writes, in the flyer's language. */
export interface Copy {
  presents: string;
  doors: string;
  show: string;
  ticketsAt: string;
  presale: string;
  door: string;
  cover: string;
}

const COPY_ES: Copy = {
  presents: 'PRESENTA',
  doors: 'PUERTAS',
  show: 'SHOW',
  ticketsAt: 'BOLETOS EN',
  presale: 'PREVENTA',
  door: 'TAQUILLA',
  cover: 'COVER',
};
const COPY_EN: Copy = {
  presents: 'PRESENTS',
  doors: 'DOORS',
  show: 'SHOW',
  ticketsAt: 'TICKETS AT',
  presale: 'PRESALE',
  door: 'DOOR',
  cover: 'COVER',
};

export const copyFor = (locale?: string): Copy => (locale?.toLowerCase().startsWith('es') ? COPY_ES : COPY_EN);

// --- Text formatting ---------------------------------------------------------

/** "2026-11-27" → "27 . NOV . 2026" (month abbreviation follows the locale). */
export function formatShowDate(iso: string, locale?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const mon = d.toLocaleString(locale, { month: 'short' }).replace(/\./g, '').toUpperCase();
  return `${m[3]} . ${mon} . ${m[1]}`;
}

/** "20:00" → "8PM", "21:30" → "9:30PM" (the style used on the reference flyers). */
export function formatTime(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm.trim().toUpperCase();
  const h = Number(m[1]);
  const h12 = h % 12 || 12;
  return `${h12}${m[2] === '00' ? '' : `:${m[2]}`}${h < 12 ? 'AM' : 'PM'}`;
}

export function timeText(show: ShowInfo, copy: Copy): string {
  const doors = show.doorsTime ? formatTime(show.doorsTime) : '';
  const start = show.showTime ? formatTime(show.showTime) : '';
  if (doors && start) return `${copy.doors} ${doors} / ${copy.show} ${start}`;
  return doors || start;
}

const actText = (a: Act) => (a.origin.trim() ? `${a.name.trim()} (${a.origin.trim()})` : a.name.trim());

export function supportText(acts: Act[]): string {
  const list = acts.filter((a) => a.name.trim()).map(actText);
  return list.join(list.length <= STACK_MAX ? '\n' : SUPPORT_SEPARATOR);
}

export function venueText(show: ShowInfo, copy: Copy): string {
  return [show.venue.trim(), timeText(show, copy)].filter(Boolean).join(' / ').toUpperCase();
}

export function addressText(show: ShowInfo): string {
  return [show.address, show.city, show.state]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ')
    .toUpperCase();
}

export function ticketsText(show: ShowInfo, copy: Copy): string {
  const parts: string[] = [];
  if (show.tickets.trim()) parts.push(`${copy.ticketsAt} ${show.tickets.trim()}`);
  const pre = show.pricePresale.trim();
  const door = show.priceDoor.trim();
  if (pre && door) parts.push(`${copy.presale} ${pre} / ${copy.door} ${door}`);
  else if (pre) parts.push(`${copy.presale} ${pre}`);
  else if (door) parts.push(`${copy.cover} ${door}`);
  return parts.join(' · ').toUpperCase();
}

// --- Layout --------------------------------------------------------------------

export function buildShowElements(
  doc: FlyerDoc,
  show: ShowInfo,
  fonts: LayoutFonts,
  measure: Measure,
  locale?: string,
): FlyerElement[] {
  const { width: W, height: H, bleed, safe } = doc.artboard;
  const sx = bleed + safe.left;
  const sy = bleed + safe.top;
  const sw = W - 2 * bleed - safe.left - safe.right;
  const sh = H - 2 * bleed - safe.top - safe.bottom;
  const gap = sw * 0.02;
  const copy = copyFor(locale);
  const { display, meta } = fonts;

  const photos: FlyerElement[] = [];
  const top: FlyerElement[] = [];
  const bottom: FlyerElement[] = []; // collected bottom-up, reversed at the end

  /** Font px so the widest line spans targetW (tracking included), clamped. */
  const fit = (text: string, f: Font, trackEm: number, targetW: number, maxPx: number, minPx: number) => {
    const widest = Math.max(...text.split('\n').map((l) => measure(l, f.family, f.weight, false) + trackEm * l.length));
    const px = widest > 0 ? targetW / widest : maxPx;
    return Math.max(minPx, Math.min(maxPx, px));
  };
  const lineCount = (text: string, f: Font, px: number, trackEm = 0) =>
    text
      .split('\n')
      .reduce(
        (n, l) =>
          n + Math.max(1, Math.ceil(((measure(l, f.family, f.weight, false) + trackEm * l.length) * px) / sw - 1e-6)),
        0,
      );

  const text = (bind: Binding, role: TextElement['role'], name: string, value: string, f: Font, px: number, yPx: number, extra: Partial<TextElement> = {}) =>
    makeText({
      name,
      bind,
      role,
      text: value,
      fontFamily: f.family,
      fontWeight: f.weight,
      fontSize: px / W,
      x: sx / W,
      y: yPx / H,
      w: sw / W,
      lineHeight: 1,
      ...extra,
    });

  const metaStyle: Partial<TextElement> = { letterSpacing: META_TRACKING, stroke: '#000000', strokeWidth: 0.03 };

  // --- Main photo: full bleed, B&W ------------------------------------------------
  const main = show.mainPhotoId ? doc.assets[show.mainPhotoId] : undefined;
  if (main) {
    const wPx = Math.max(W, H / main.aspect); // "cover"
    photos.push(
      makeImage(main, {
        name: 'Main photo',
        bind: 'mainPhoto',
        x: (W - wPx) / 2 / W,
        y: (H - wPx * main.aspect) / 2 / H,
        w: wPx / W,
        grayscale: true,
        contrast: 15,
      }),
    );
  }

  // --- Top block -------------------------------------------------------------------
  let y = sy;

  if (show.ageLimit.trim()) {
    const value = show.ageLimit.trim().toUpperCase();
    const px = sw * 0.035;
    top.push(
      text('ageLimit', 'meta', 'Age limit', value, meta, px, sy, {
        ...metaStyle,
        align: 'right',
        x: (sx + sw * 0.7) / W,
        w: (sw * 0.3) / W,
      }),
    );
  }

  if (show.presenter.trim()) {
    const value = `${show.presenter.trim()} ${copy.presents}`.toUpperCase();
    const px = fit(value, meta, META_TRACKING, sw * 0.6, sw * 0.03, sw * 0.02);
    top.push(text('presenter', 'meta', 'Presenter', value, meta, px, y, metaStyle));
    y += px + gap * 0.6;
  }

  if (show.eventName.trim()) {
    const value = show.eventName.trim().toUpperCase();
    const px = fit(value, meta, META_TRACKING, sw * 0.7, sw * 0.06, sw * 0.03);
    top.push(text('eventName', 'meta', 'Event name', value, meta, px, y, metaStyle));
    y += px * lineCount(value, meta, px, META_TRACKING) + gap * 0.6;
  }

  let headPx = sw * 0.15;
  if (show.headliner.trim()) {
    headPx = fit(show.headliner, display, 0, sw * 0.9, sw * 0.24, sw * 0.07);
    top.push(text('headliner', 'headliner', 'Main band', show.headliner, display, headPx, y, { strokeWidth: 0 }));
    y += headPx * lineCount(show.headliner, display, headPx) + gap * 0.4;
  }

  if (show.headlinerOrigin.trim()) {
    const value = show.headlinerOrigin.trim().toUpperCase();
    const px = sw * 0.03;
    top.push(text('headlinerOrigin', 'meta', 'Main band origin', value, meta, px, y, metaStyle));
    y += px + gap;
  }

  // --- Extra photos: row under the headliner ------------------------------------
  const extras = show.photoIds.map((id) => doc.assets[id]).filter(Boolean);
  if (extras.length) {
    const n = extras.length;
    let thumbW = Math.min(sw * 0.3, (sw - gap * (n - 1)) / n);
    thumbW = Math.min(thumbW, (sh * 0.2) / Math.max(...extras.map((a) => a.aspect)));
    const rowW = thumbW * n + gap * (n - 1);
    extras.forEach((a, i) =>
      photos.push(
        makeImage(a, {
          name: `Photo ${i + 1}`,
          bind: `photo:${i}`,
          x: (sx + (sw - rowW) / 2 + i * (thumbW + gap)) / W,
          y: y / H,
          w: thumbW / W,
        }),
      ),
    );
  }

  // --- Bottom block, stacked from the bottom of the safe area up ----------------
  let cursor = sy + sh;

  const logos = show.logoIds.map((id) => doc.assets[id]).filter(Boolean);
  if (logos.length) {
    let rowH = sw * 0.07;
    const logoGap = gap * 1.5;
    const totalW = (h: number) => logos.reduce((s, a) => s + h / a.aspect, 0) + logoGap * (logos.length - 1);
    if (totalW(rowH) > sw) rowH *= (sw - logoGap * (logos.length - 1)) / (totalW(rowH) - logoGap * (logos.length - 1));
    let x = sx + (sw - totalW(rowH)) / 2;
    cursor -= rowH;
    const row = logos.map((a, i) => {
      const w = rowH / a.aspect;
      const el = makeImage(a, { name: `Logo ${i + 1}`, bind: `logo:${i}`, x: x / W, y: cursor / H, w: w / W });
      x += w + logoGap;
      return el;
    });
    bottom.push(...row.reverse()); // `bottom` is reversed at the end

    cursor -= gap;
  }

  const small = (bind: Binding, name: string, value: string) => {
    if (!value) return;
    const px = fit(value, meta, META_TRACKING, sw * 0.95, sw * 0.03, sw * 0.02);
    cursor -= px * lineCount(value, meta, px, META_TRACKING);
    bottom.push(text(bind, 'meta', name, value, meta, px, cursor, metaStyle));
    cursor -= gap * 0.5;
  };
  small('tickets', 'Tickets', ticketsText(show, copy));
  small('address', 'Address', addressText(show));

  const venue = venueText(show, copy);
  if (venue) {
    const px = fit(venue, meta, META_TRACKING, sw * 0.9, sw * 0.045, sw * 0.025);
    cursor -= px * lineCount(venue, meta, px, META_TRACKING);
    bottom.push(text('venue', 'meta', 'Venue', venue, meta, px, cursor, metaStyle));
    cursor -= gap * 0.6;
  }

  const dateText = formatShowDate(show.date, locale);
  if (dateText) {
    const px = fit(dateText, meta, META_TRACKING, sw * 0.6, sw * 0.06, sw * 0.03);
    cursor -= px;
    bottom.push(text('date', 'meta', 'Date', dateText, meta, px, cursor, metaStyle));
    cursor -= gap * 2;
  }

  const sup = supportText(show.support);
  if (sup) {
    const px = fit(sup, display, 0, sw * 0.8, headPx * 0.45, sw * 0.04);
    cursor -= px * lineCount(sup, display, px);
    bottom.push(text('support', 'support', 'Support acts', sup, display, px, cursor, { stroke: '#000000', strokeWidth: 0.04 }));
    cursor -= gap * 0.5;

    if (show.supportLabel.trim()) {
      const value = show.supportLabel.trim().toUpperCase();
      const lpx = sw * 0.028;
      cursor -= lpx;
      bottom.push(text('supportLabel', 'meta', 'Support label', value, meta, lpx, cursor, metaStyle));
    }
  }

  return [...photos, ...top, ...bottom.reverse()];
}

/**
 * Merges the generated elements into the doc.
 * - relayout: every bound element is replaced by a fresh default one.
 * - otherwise: existing bound elements keep position/styling and only get
 *   new content; missing ones are added; ones whose field is now empty are removed.
 */
export function applyShowToDoc(doc: FlyerDoc, show: ShowInfo, generated: FlyerElement[], relayout: boolean): FlyerDoc {
  const byBind = new Map(generated.map((g) => [g.bind!, g]));
  let elements: FlyerElement[];

  if (relayout) {
    elements = doc.elements.filter((e) => !e.bind);
  } else {
    elements = doc.elements.flatMap((e): FlyerElement[] => {
      if (!e.bind) return [e];
      const g = byBind.get(e.bind);
      if (!g || g.type !== e.type) return [];
      byBind.delete(e.bind);
      if (e.type === 'text' && g.type === 'text') return [{ ...e, text: g.text }];
      if (e.type === 'image' && g.type === 'image') return [{ ...e, assetId: g.assetId, aspect: g.aspect }];
      return [e];
    });
  }

  const toAdd = relayout ? generated : generated.filter((g) => byBind.has(g.bind!));
  const bottomLayer = toAdd.filter((g) => g.bind === 'mainPhoto');
  const rest = toAdd.filter((g) => g.bind !== 'mainPhoto');
  return { ...doc, show, elements: [...bottomLayer, ...elements, ...rest] };
}
