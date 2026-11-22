/**
 * Reads a free-form event info text (e.g. the "event info.txt" a band sends) into show fields.
 * Pure, so it can be unit-tested. The dialog shows the result for the user to confirm or fix.
 *
 * Understands (Spanish or English, any order, blank lines optional):
 *   Sabado 16 de Enero | 16 de enero 2027 | Jan 16 | 01/16/2027 | 2027-01-16   → date (next one if no year)
 *   Nodriza | Paper Tiger                                                    → venue (+ address/city/state if known)
 *   BRAILLE y amigos                                                         → event name (+ main band = the word in CAPS)
 *   Nos acompañan: / Bandas invitadas: / With: / Support:                   → the following lines are support acts
 *   Imperio (monclova),                                                      → act with its city
 *   100 mxn | $15 adv / $20 dos | preventa $150 | taquilla $200              → prices
 *   8pm | 20:00 | puertas 8pm / show 9pm | doors 7 / music 8                 → doors / show time
 */
import type { Act, ShowInfo } from './types';

export interface Venue {
  name: string;
  aliases: string[];
  address: string;
  city: string;
  state: string;
}

/** Venues the user books often (from the reference flyers). */
export const VENUES: Venue[] = [
  { name: 'Nodriza Estudio', aliases: ['nodriza', 'foro nodriza', 'nodriza estudio'], address: 'C. Mariano Matamoros 534, Centro', city: 'Monterrey', state: 'N.L.' },
  { name: 'Paper Tiger', aliases: ['paper tiger', 'papertiger'], address: "2410 N St Mary's St", city: 'San Antonio', state: 'TX' },
];

const MONTHS: Record<string, number> = {
  enero: 1, ene: 1, january: 1, jan: 1,
  febrero: 2, feb: 2, february: 2,
  marzo: 3, mar: 3, march: 3, mzo: 3,
  abril: 4, abr: 4, april: 4, apr: 4,
  mayo: 5, may: 5,
  junio: 6, jun: 6, june: 6,
  julio: 7, jul: 7, july: 7,
  agosto: 8, ago: 8, august: 8, aug: 8,
  septiembre: 9, setiembre: 9, sep: 9, sept: 9, september: 9,
  octubre: 10, oct: 10, october: 10,
  noviembre: 11, nov: 11, november: 11,
  diciembre: 12, dic: 12, december: 12, dec: 12,
};

const SUPPORT_HEADERS = /^(nos acompañan|nos acompanan|bandas invitadas|invitados( especiales)?|junto a|con|with( special guests)?|support( acts?)?|w\/)\s*:?\s*$/i;

/** Lowercase, no accents, single spaces. */
export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** A saved venue matching its display name or one of its aliases. */
export const findVenue = (value: string): Venue | undefined => {
  const venue = norm(value);
  return VENUES.find((v) => v.aliases.some((alias) => venue === alias || venue.startsWith(`${alias} `) || venue.endsWith(` ${alias}`)));
};

const pad = (n: number) => String(n).padStart(2, '0');

/** A date found in a line, as YYYY-MM-DD; without a year, the next such date on/after `today`. */
export function parseDate(line: string, today: Date): string | null {
  const l = norm(line);
  const iso = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(l);
  if (iso) return `${iso[1]}-${pad(+iso[2])}-${pad(+iso[3])}`;
  let day: number | undefined;
  let month: number | undefined;
  let year: number | undefined;
  const numeric = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/.exec(l);
  if (numeric) {
    // Spanish order D/M unless the first number can't be a month... and vice versa.
    const a = +numeric[1];
    const b = +numeric[2];
    [day, month] = a > 12 ? [a, b] : b > 12 ? [b, a] : [a, b];
    if (numeric[3]) year = +numeric[3] < 100 ? 2000 + +numeric[3] : +numeric[3];
  } else {
    const words = l.replace(/[,.]/g, ' ').split(' ');
    for (let i = 0; i < words.length; i++) {
      const m = MONTHS[words[i]];
      if (!m) continue;
      month = m;
      // "16 de enero", "enero 16", "jan 16th", "16 jan"
      const near = [words[i - 1], words[i - 2], words[i + 1]].map((w) => (w ? parseInt(w, 10) : NaN));
      day = near.find((n) => n >= 1 && n <= 31);
      const y = words.slice(i + 1).map((w) => parseInt(w, 10)).find((n) => n >= 2000 && n < 2100);
      if (y) year = y;
      break;
    }
  }
  if (!day || !month || month > 12 || day > 31) return null;
  if (!year) {
    year = today.getFullYear();
    const candidate = new Date(year, month - 1, day);
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (candidate < t0) year++;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

const MONEY = /(\$\s*\d[\d.,]*|\d[\d.,]*\s*(mxn|usd|pesos|dlls|dls))/i;

function money(s: string): string {
  const m = MONEY.exec(s);
  if (!m) return '';
  const amount = m[0].replace(/[^\d.,]/g, '');
  const cur = /mxn|pesos/i.test(m[0]) ? ' MXN' : /usd|dlls|dls/i.test(m[0]) ? ' USD' : '';
  return `$${amount}${cur}`;
}

/** "8pm", "20:00", "8:30 pm" → "HH:MM" (24 h). */
function time(s: string): string {
  const m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|hrs|h)?\b/i.exec(s);
  if (!m) return '';
  let h = +m[1];
  const min = m[2] ?? '00';
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (!ap && !m[2] && h <= 12) h += 12; // "doors 8" at a gig = 20:00
  return h <= 23 ? `${pad(h)}:${min}` : '';
}

function act(line: string): Act | null {
  const clean = line.replace(/[,;.]+\s*$/, '').trim();
  if (!clean) return null;
  const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(clean);
  return m ? { name: m[1].trim(), origin: m[2].trim() } : { name: clean, origin: '' };
}

/** The main band hidden in an event name: the word(s) written in capitals ("BRAILLE y amigos" → "BRAILLE"). */
export function bandFromEventName(eventName: string): string {
  const caps = eventName.match(/\b[A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜ0-9'&.-]{1,}(?:\s+[A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜ0-9'&.-]{1,})*\b/);
  return caps ? caps[0] : '';
}

/** Whether the event name already says the band's name (then flyers without the band name make sense). */
export function bandInEventName(show: Pick<ShowInfo, 'headliner' | 'eventName'>): boolean {
  const band = norm(show.headliner);
  return band.length > 1 && norm(show.eventName).includes(band);
}

export type ParsedShow = Partial<Omit<ShowInfo, 'photoIds' | 'logoIds' | 'bandLogoId'>>;

export function parseEventInfo(text: string, today = new Date()): ParsedShow {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: ParsedShow = {};
  const support: Act[] = [];
  const leftovers: string[] = [];
  let inSupport = false;

  for (const raw of lines) {
    if (!raw) {
      inSupport = false;
      continue;
    }
    const l = norm(raw);
    if (SUPPORT_HEADERS.test(raw) || /^(nos acompanan|bandas invitadas|support|with special guests)\b.*:/.test(l)) {
      inSupport = true;
      const after = raw.split(':').slice(1).join(':').trim();
      if (after) for (const part of after.split(',')) { const a = act(part); if (a) support.push(a); }
      continue;
    }
    if (inSupport && !MONEY.test(raw) && !parseDate(raw, today) && !/\b(free|gratis|cover|doors|puertas|show|vip|album|release)\b/i.test(l)) {
      const a = act(raw);
      if (a) support.push(a);
      continue;
    }
    inSupport = false;

    const date = !out.date ? parseDate(raw, today) : null;
    if (date) {
      out.date = date;
      continue;
    }
    if (/\b(free\s*(w\/|with)\s*rsvp|gratis\s*(c\/|con)\s*rsvp|entrada\s*libre\s*(c\/|con)\s*rsvp)\b/i.test(raw)) {
      out.freeWithRsvp = true;
      if (MONEY.test(raw) || /taquilla|door|dos|day of/i.test(raw)) {
        out.priceDoor = money(raw);
      }
      continue;
    }
    if (MONEY.test(raw) || /\b(gratis|free|cover)\b/i.test(raw)) {
      if (/preventa|presale|adv|anticipad/i.test(raw)) {
        const parts = raw.split(/\/|\|/);
        for (const p of parts) {
          if (/preventa|presale|adv|anticipad/i.test(p)) out.pricePresale = money(p);
          else if (MONEY.test(p)) out.priceDoor = money(p);
        }
      } else if (/taquilla|door|dos|day of/i.test(raw)) out.priceDoor = money(raw);
      else out.priceDoor = money(raw) || raw.toUpperCase();
      continue;
    }
    if (/\b(presentando(\s+su)?\s+nuevo\s+albu?m|new\s+album|album\s+release|ep\s+release|playing\s+["'].*?["']\s+in\s+full)\b/i.test(l)) {
      out.releaseNote = raw;
      continue;
    }
    if (/\b(vip(\s+meet\s*&\s*greet)?|meet\s*&\s*greet|costume\s+contest|matinee|giveaways?|concurso\s+de\s+disfraces|trae\s+tu\s+cosplay)\b/i.test(l)) {
      out.extras = raw;
      continue;
    }
    if (/\b(puertas|doors|acceso|inicio|show|music|musica|hora|hrs)\b/i.test(l) || /^\d{1,2}(:\d{2})?\s*(am|pm|hrs)$/i.test(raw)) {
      const parts = raw.split(/\/|\|/);
      for (const p of parts) {
        const t = time(p);
        if (!t) continue;
        if (/show|music|musica/i.test(p) && out.doorsTime) out.showTime = t;
        else if (!out.doorsTime) out.doorsTime = t;
        else out.showTime = t;
      }
      continue;
    }
    const venue = findVenue(raw);
    if (venue && !out.venue) {
      Object.assign(out, { venue: venue.name, address: venue.address, city: venue.city, state: venue.state });
      const mRoom = /\(([^)]+)\)/.exec(raw);
      if (mRoom) out.room = mRoom[1].trim();
      continue;
    }
    if (!out.room && /\b(side room|small room|main stage|escenario principal)\b/i.test(l)) {
      out.room = raw.replace(/[()]/g, '').trim();
      continue;
    }
    leftovers.push(raw);
  }

  // Remaining lines: event name first; a lone short line after the date may be an unknown venue.
  for (const line of leftovers) {
    if (!out.eventName && (/y amigos|& friends|and friends|presenta|presents|fest|tour|night|nite|vol\.?\s*\d/i.test(line) || bandFromEventName(line))) {
      out.eventName = line;
    } else if (!out.venue) {
      out.venue = line;
    } else if (!out.eventName) {
      out.eventName = line;
    }
  }
  if (out.eventName && !out.headliner) {
    const band = bandFromEventName(out.eventName);
    if (band) out.headliner = band;
  }
  if (support.length) out.support = support;
  return out;
}

/** A file in the project folder that is the band logo: `logo.png`, `braille-logo.svg`, `Logo Braille.jpg`. */
export const isLogoFileName = (name: string) => /(^|[^a-z])logo([^a-z]|$)/i.test(name.replace(/\.[^.]+$/, ''));

/** App screenshots carry UI on top of the photo; they are skipped (see image-cleanup-plan.md). */
export const isScreenshotFileName = (name: string) => /^(screenshot|screen shot|captura|img_\d+_screenshot)/i.test(name);

/** A `<photo>_mirrors.*` file: a mirrored copy of another photo (the engine makes its own; model/mirror.ts), not a photo of its own. */
export const isMirrorFileName = (name: string) => /_mirrors\.[a-z0-9]+$/i.test(name);

/** The event info text file in a folder. */
export const isEventInfoFileName = (name: string) => /\.(txt|md)$/i.test(name);
