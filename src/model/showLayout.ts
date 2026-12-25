/**
 * Shared text formatting for show info + merging generated layers into an
 * existing (edited) flyer. The layouts themselves live in model/templates/.
 */
import type { Act, DateStyle, FlyerDoc, FlyerElement, ShowInfo, TextElement } from './types';

export type { LayoutFonts } from './fontPairs';

/** Width of `text` at font size 1px. */
export type Measure = (text: string, family: string, weight: number, italic: boolean) => number;

export const SUPPORT_SEPARATOR = ' • ';
export const STACK_MAX = 4;

/** Fixed words the layouts write, in the flyer's language. */
export interface Copy {
  presents: string;
  doors: string;
  show: string;
  ticketsAt: string;
  presale: string;
  door: string;
  cover: string;
  with: string;
  freeWithRsvp: string;
  fansOf: string;
  setTimes: string;
  /** Comunicado title when the band's text has none. */
  comunicado: string;
}

const COPY_ES: Copy = {
  presents: 'PRESENTA',
  doors: 'PUERTAS',
  show: 'SHOW',
  ticketsAt: 'BOLETOS EN',
  presale: 'PREVENTA',
  door: 'TAQUILLA',
  cover: 'COVER',
  with: 'CON',
  freeWithRsvp: 'ENTRADA LIBRE C/ RSVP',
  fansOf: 'PARA FANS DE',
  setTimes: 'HORARIOS',
  comunicado: 'COMUNICADO',
};
const COPY_EN: Copy = {
  presents: 'PRESENTS',
  doors: 'DOORS',
  show: 'SHOW',
  ticketsAt: 'TICKETS AT',
  presale: 'ADV',
  door: 'DOS',
  cover: 'COVER',
  with: 'W/',
  freeWithRsvp: 'FREE W/ RSVP',
  fansOf: 'FOR FANS OF',
  setTimes: 'SET TIMES',
  comunicado: 'STATEMENT',
};

export const isSpanish = (locale?: string) => !!locale?.toLowerCase().startsWith('es');
export const copyFor = (locale?: string): Copy => (isSpanish(locale) ? COPY_ES : COPY_EN);

/** The saved override wins; missing or `auto` keeps following the system language. */
export const localeFor = (show: Pick<ShowInfo, 'language'>, systemLocale: string): string =>
  show.language && show.language !== 'auto' ? show.language : systemLocale;

// --- Dates & times -------------------------------------------------------------------

function parseIso(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

const monthShort = (d: Date, locale?: string) =>
  d.toLocaleString(locale, { month: 'short' }).replace(/\./g, '').toUpperCase();

/**
 * Date styles seen on the reference flyers:
 * - 'dots':  "27 . NOV . 2026"
 * - 'plain': "OCT 16 2026" (en) / "16 OCT 2026" (es)
 * - 'long':  "SATURDAY, NOVEMBER 14" (en) / "SÁBADO 14 DE NOVIEMBRE" (es)
 */
export function formatShowDate(iso: string, locale?: string, style: 'dots' | 'plain' | 'long' = 'dots', options?: DateStyle): string {
  const d = parseIso(iso);
  if (!d) return iso;
  if (options && options.preset !== 'template') {
    const es = isSpanish(locale);
    const preset = options.preset;
    const numeric = preset === 'numeric';
    const ordinal = !es && options.ordinals && !numeric;
    const dayNumber = d.getDate();
    const suffix = dayNumber % 100 >= 11 && dayNumber % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[dayNumber % 10] ?? 'th');
    const day = String(dayNumber).padStart(numeric || preset === 'dots' ? 2 : 1, '0') + (ordinal ? suffix : '');
    const month = numeric ? String(d.getMonth() + 1).padStart(2, '0') : d.toLocaleString(locale, { month: options.month ?? (preset === 'long' ? 'long' : 'short') }).replace(/\./g, '');
    const sep = options.separator ?? (numeric ? '/' : preset === 'dots' ? ' . ' : ' ');
    const parts = es || preset === 'dots' ? [day, month] : [month, day];
    if (options.year ?? preset !== 'long') parts.push(String(d.getFullYear()));
    let text = parts.join(sep);
    if (options.weekday ?? preset === 'long') text = `${d.toLocaleString(locale, { weekday: 'long' })}, ${text}`;
    return options.case === 'title' ? text : text.toUpperCase();
  }
  const day = String(d.getDate()).padStart(2, '0');
  const year = d.getFullYear();
  if (style === 'dots') return `${day} . ${monthShort(d, locale)} . ${year}`;
  if (style === 'plain') return isSpanish(locale) ? `${day} ${monthShort(d, locale)} ${year}` : `${monthShort(d, locale)} ${day} ${year}`;
  const weekday = d.toLocaleString(locale, { weekday: 'long' }).toUpperCase();
  const month = d.toLocaleString(locale, { month: 'long' }).toUpperCase();
  return isSpanish(locale) ? `${weekday} ${d.getDate()} DE ${month}` : `${weekday}, ${month} ${d.getDate()}`;
}

/** "20:00" → "8PM", "21:30" → "9:30PM" (the style used on the reference flyers). */
export function formatTime(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm.trim().toUpperCase();
  const h = Number(m[1]);
  const h12 = h % 12 || 12;
  return `${h12}${m[2] === '00' ? '' : `:${m[2]}`}${h < 12 ? 'AM' : 'PM'}`;
}

// --- Lines built from the show info ---------------------------------------------------

export function timeText(show: ShowInfo, copy: Copy): string {
  const doors = show.doorsTime ? formatTime(show.doorsTime) : '';
  const start = show.showTime ? formatTime(show.showTime) : '';
  if (doors && start) return `${copy.doors} ${doors} / ${copy.show} ${start}`;
  return doors || start;
}

const actText = (a: Act) => (a.origin.trim() ? `${a.name.trim()} (${a.origin.trim()})` : a.name.trim());

export const supportActs = (acts: Act[]) => acts.filter((a) => a.name.trim()).map(actText);

/** Stacked one per line up to STACK_MAX acts, otherwise joined on one line. */
export function supportText(acts: Act[]): string {
  const list = supportActs(acts);
  return list.join(list.length <= STACK_MAX ? '\n' : SUPPORT_SEPARATOR);
}

export function venueName(show: ShowInfo): string {
  const v = show.venue.trim();
  const r = show.room?.trim();
  if (!v) return r ? `(${r})` : '';
  if (!r) return v;
  if (v.toLowerCase().includes(r.toLowerCase())) return v;
  return `${v} (${r})`;
}

export function venueText(show: ShowInfo, copy: Copy): string {
  return [venueName(show), timeText(show, copy)].filter(Boolean).join(' / ').toUpperCase();
}

export function addressText(show: ShowInfo): string {
  return [show.address, show.city, show.state]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ')
    .toUpperCase();
}

export function cityText(show: ShowInfo): string {
  return [show.city, show.state]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ')
    .toUpperCase();
}

/**
 * Price wording per language, as on the reference flyers:
 *   es: "PREVENTA $150 / TAQUILLA $200", "COVER $100", "ENTRADA LIBRE C/ RSVP"
 *   en: "$20 ADV / $25 DOS", "$20 ADV", "COVER $20", "FREE W/ RSVP"
 */
export function priceText(show: ShowInfo, copy: Copy): string {
  const pre = show.pricePresale.trim();
  const door = show.priceDoor.trim();
  const freeRsvp = !!show.freeWithRsvp;
  const labelFirst = copy === COPY_ES;
  const fmt = (label: string, v: string) => (labelFirst ? `${label} ${v}` : `${v} ${label}`);
  if (freeRsvp) {
    if (door) return `${copy.freeWithRsvp} / ${fmt(copy.door, door)}`;
    return copy.freeWithRsvp;
  }
  if (pre && door) return `${fmt(copy.presale, pre)} / ${fmt(copy.door, door)}`;
  if (pre) return fmt(copy.presale, pre);
  if (door) return `${copy.cover} ${door}`;
  return '';
}

export function ticketsText(show: ShowInfo, copy: Copy): string {
  const parts: string[] = [];
  if (show.tickets.trim()) parts.push(`${copy.ticketsAt} ${show.tickets.trim()}`);
  const price = priceText(show, copy);
  if (price) parts.push(price);
  if (show.extras?.trim()) parts.push(show.extras.trim().toUpperCase());
  return parts.join(' · ').toUpperCase();
}

/** The biggest text on the flyer: the main band, or the event name for themed nights. */
export function headlineOf(show: ShowInfo): { text: string; bind: 'headliner' | 'eventName' } {
  const band = show.headliner.trim();
  return band ? { text: band, bind: 'headliner' } : { text: show.eventName.trim(), bind: 'eventName' };
}

// --- Merging -------------------------------------------------------------------------------

/**
 * Merges freshly generated elements into a flyer.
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
      if (e.type === 'text' && g.type === 'text') {
        const next: TextElement = { ...e, text: g.text };
        if (e.bind === 'headliner' || e.role === 'headliner' || e.bind === 'eventName') {
          if (g.fontSize) next.fontSize = g.fontSize;
          if (g.stretch !== undefined) next.stretch = g.stretch;
        }
        return [next];
      }
      if (e.type === 'image' && g.type === 'image') {
        // A crop made for another frame shape would stretch the photo (a set-times photo is narrower when its band
        // doesn't fit the strip): the same photo keeps its crop, another one brings its own frame.
        if (g.crop && Math.abs(g.aspect - e.aspect) > 1e-3 * e.aspect) {
          if (g.assetId === e.assetId) return [e];
          if (g.bind === 'mainPhoto') return [{ ...e, assetId: g.assetId, crop: g.crop, x: g.x, y: g.y, w: g.w, aspect: g.aspect, mirrorPad: g.mirrorPad, mirrorFaces: g.mirrorFaces }];
        }
        return [{ ...e, assetId: g.assetId, crop: g.crop }];
      }
      return [e];
    });
  }

  const toAdd = relayout ? generated : generated.filter((g) => byBind.has(g.bind!));
  const isBottom = (g: FlyerElement) => g.bind === 'mainPhoto' || g.bind === 'photoSides';
  const bottomLayer = toAdd.filter(isBottom);
  // The photo's blurred sides stay under a main photo that is added back.
  const under = bottomLayer.some((g) => g.bind === 'mainPhoto') ? elements.filter((e) => e.bind === 'photoSides') : [];
  const above = elements.filter((e) => !under.includes(e));
  return { ...doc, show, elements: [...under, ...bottomLayer, ...above, ...toAdd.filter((g) => !isBottom(g))] };
}

/**
 * Every stop of a tour, first the show's own date/venue/city, then `tourDates` sorted by date:
 * "12 NOV · SAN ANTONIO · PAPER TIGER". Empty when the show has no extra dates.
 */
export function tourLines(show: ShowInfo, locale?: string): string[] {
  const extra = (show.tourDates ?? []).filter((t) => t.date && (t.venue.trim() || t.city.trim()));
  if (!extra.length) return [];
  const stops = [{ date: show.date, venue: show.venue, city: show.city }, ...extra].sort((a, b) => a.date.localeCompare(b.date));
  const short = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`);
    if (Number.isNaN(d.getTime())) return iso;
    const loc = locale ?? 'en-US';
    const month = d.toLocaleDateString(loc, { month: 'short' }).replace('.', '').toUpperCase();
    return `${d.getDate()} ${month}`;
  };
  return stops.map((t) => [short(t.date), t.city.trim().toUpperCase(), t.venue.trim().toUpperCase()].filter(Boolean).join(' · '));
}

/** "FOR FANS OF A · B · C" from the show's list (commas or · between names); '' when empty. */
export function fansOfText(show: Pick<ShowInfo, 'fansOf'>, copy: Copy): string {
  const names = (show.fansOf ?? '').split(/[,·;/]+/).map((n) => n.trim().toUpperCase()).filter(Boolean);
  return names.length ? `${copy.fansOf} ${names.join(' · ')}` : '';
}
