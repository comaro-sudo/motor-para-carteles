/**
 * Set times for fans (docs/plans/flyers/set-times-plan.md): who plays when, in playing order.
 *
 * - `setTimeRows(show)`: the acts that have a start time, sorted by the clock of the night
 *   (12:05 AM comes after 11:15 PM).
 * - `parseRunningOrder(text)`: reads a pasted running order (a table copied from a doc or chat, even
 *   with its cells glued together) into rows with start/end times, marking crew rows (stage changes,
 *   closing, soundcheck…) that fans don't need.
 * - `applyRunningOrder(show, text)`: puts the start times on the lineup's acts; acts that aren't in
 *   the lineup yet are added as support acts.
 */
import { addressText, cityText, formatShowDate, venueName } from './showLayout';
import type { Act, RunningOrderItem, ShowInfo } from './types';

export interface SetRow {
  name: string;
  origin: string;
  /** "HH:MM", 24 h. */
  start: string;
  /** The main band (shown bigger, as its logo). */
  main: boolean;
}

/** "HH:MM" → minutes since midnight, or null. */
export function toMinutes(hhmm: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

const hhmm = (minutes: number) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** A night runs from noon to noon: times before 12:00 belong after midnight. */
const nightOrder = (minutes: number) => (minutes < 12 * 60 ? minutes + 1440 : minutes);

/** Acts with a start time (main band included), in playing order. */
export function setTimeRows(show: Pick<ShowInfo, 'headliner' | 'headlinerOrigin' | 'headlinerStart' | 'support'>): SetRow[] {
  const rows: SetRow[] = [];
  if (show.headliner.trim() && toMinutes(show.headlinerStart) !== null)
    rows.push({ name: show.headliner.trim(), origin: show.headlinerOrigin.trim(), start: show.headlinerStart!.trim(), main: true });
  for (const a of show.support)
    if (a.name.trim() && toMinutes(a.start) !== null) rows.push({ name: a.name.trim(), origin: a.origin.trim(), start: a.start!.trim(), main: false });
  return rows.map((r, i) => ({ r, i })).sort((a, b) => nightOrder(toMinutes(a.r.start)!) - nightOrder(toMinutes(b.r.start)!) || a.i - b.i).map(({ r }) => r);
}

/** "20:00" → "8:00 PM", "00:05" → "12:05 AM" (the style of the user's running order). */
export function formatSetTime(time: string): string {
  const m = toMinutes(time);
  if (m === null) return time.trim();
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// --- Parsing a pasted running order ------------------------------------------------------------

export interface RunningRow {
  name: string;
  start: string;
  end?: string;
  /** Stage change, closing, soundcheck, header…: not shown to fans. */
  crew: boolean;
}

/** Rows fans don't need (Spanish and English). An act of the lineup is never dropped by these. */
const CREW =
  /\b(cambios?\s+de\s+(escenario|banda|equipo)|cambio|changeover|change\s?over|set\s?change|stage\s?change|line\s?check|sound\s?check|prueba\s+de\s+sonido|margen|cierre|closing|close|curfew|break|intermedio|descanso|load[\s-]?(in|out)|montaje|desmontaje|transici[oó]n|puertas|doors|apertura|itinerario|horario|duraci[oó]n|banda\s*\/\s*bloque)\b/i;

export const isCrewRow = (label: string) => CREW.test(label);

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Same act? Exact after normalising, or one name contains the other (3+ characters). */
export function sameAct(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  return s.length >= 3 && ` ${l} `.includes(` ${s} `);
}

const TIME = String.raw`(\d{1,2})(?!\d)(?:[:.h](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?|hrs?\.?|h\b)?`;
const RANGE = new RegExp(`${TIME}\\s*(?:[–—-]|a\\b|to\\b)\\s*${TIME}`, 'gi');
const SINGLE = new RegExp(`(?<![\\d:])${TIME}`, 'gi');

type Clock = { h: number; m: number; ap: 'am' | 'pm' | '24' | null };

function clockOf(h: string, m: string | undefined, suffix: string | undefined): Clock | null {
  const hour = Number(h);
  const min = m ? Number(m) : 0;
  if (hour > 24 || min > 59) return null;
  const s = (suffix ?? '').toLowerCase().replace(/[\s.]/g, '');
  const ap = s.startsWith('a') ? 'am' : s.startsWith('p') ? 'pm' : s.startsWith('h') || hour > 12 || hour === 0 ? '24' : null;
  return { h: hour, m: min, ap };
}

/** The 24 h readings a clock time can have. */
function readings(c: Clock): number[] {
  if (c.ap === '24') return [(c.h % 24) * 60 + c.m];
  const am = (c.h % 12) * 60 + c.m;
  if (c.ap === 'am') return [am];
  if (c.ap === 'pm') return [am + 720];
  return [am, am + 720];
}

/** Reading closest after `prev` (going forward through the night); evening first when there is no `prev`. */
function pick(c: Clock, prev: number | null): number {
  const opts = readings(c);
  if (opts.length === 1) return opts[0];
  if (prev === null) return opts.find((m) => m >= 12 * 60) ?? opts[0];
  return opts.sort((a, b) => ((a - prev + 1440) % 1440) - ((b - prev + 1440) % 1440))[0];
}

/** Cleans a row's label: trailing duration ("35 min", the range's own length first), separators. */
function label(text: string, minutes: number | null): string {
  let t = text.replace(/\s+/g, ' ').trim();
  if (minutes !== null) t = t.replace(new RegExp(`\\s*${minutes}\\s*(min(utos|s|\\.)?|m)\\s*$`, 'i'), '');
  t = t.replace(/\s*\d+\s*(min(utos|s|\.)?)\s*$/i, '');
  return t.replace(/^[\s|·•:,;–—-]+|[\s|·•:,;–—-]+$/g, '').trim();
}

/**
 * Reads a running order: either time ranges ("8:00 – 8:35 PM Dependientes 35 min", cells may be glued
 * together) or one act per line with one time ("8:00 PM Dependientes", "Dependientes 20:00").
 * A range in parentheses is a heading ("Itinerario (8:00 PM – 1:00 AM)") and is skipped.
 */
export function parseRunningOrder(text: string): RunningRow[] {
  const ranges = [...text.matchAll(RANGE)].filter((m) => !/\(\s*$/.test(text.slice(0, m.index)));
  const rows: RunningRow[] = [];
  let prev: number | null = null;
  if (ranges.length >= 2) {
    for (const [k, m] of ranges.entries()) {
      const a = clockOf(m[1], m[2], m[3]);
      const b = clockOf(m[4], m[5], m[6]);
      if (!a || !b) continue;
      // "8:00 – 8:35 PM": the start takes the end's half of the day unless that makes the set negative.
      const end: number = pick(b, prev);
      const start: number = a.ap ? pick(a, prev) : readings(a).sort((x, y) => ((end - x + 1440) % 1440) - ((end - y + 1440) % 1440))[0];
      prev = start;
      const after = text.slice(m.index! + m[0].length, ranges[k + 1]?.index ?? text.length);
      const dur = (end - start + 1440) % 1440;
      const name = label(after, dur);
      if (!name) continue;
      rows.push({ name, start: hhmm(start), end: hhmm(end), crew: isCrewRow(name) });
    }
    return rows;
  }
  for (const line of text.split(/\r?\n/)) {
    // The first real time on the line (a bare number like "213" isn't one).
    const m = [...line.matchAll(SINGLE)].find((x) => x[2] || x[3]);
    if (!m || m.index === undefined) continue;
    const c = clockOf(m[1], m[2], m[3]);
    if (!c) continue;
    const start = pick(c, prev);
    prev = start;
    const name = label(line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length), null);
    if (name) rows.push({ name, start: hhmm(start), crew: isCrewRow(name) });
  }
  return rows;
}

export interface AppliedOrder<T> {
  show: T;
  /** Rows given to fans: name as in the lineup, start, and whether the act was added to the lineup. */
  kept: { name: string; start: string; added: boolean }[];
  /** Crew rows left out (their labels). */
  dropped: string[];
}

/**
 * Puts the running order's start times on the lineup (replacing earlier ones). Rows that match an act
 * keep that act's spelling; rows that match no act and aren't crew rows become new support acts.
 */
export function applyRunningOrder<T extends Pick<ShowInfo, 'headliner' | 'headlinerStart' | 'headlinerEnd' | 'support' | 'runningOrder'>>(show: T, text: string): AppliedOrder<T> {
  const rows = parseRunningOrder(text);
  let headlinerStart: string | undefined;
  let headlinerEnd: string | undefined;
  const support: Act[] = show.support.map((a) => ({ ...a, start: undefined, end: undefined }));
  const kept: AppliedOrder<T>['kept'] = [];
  const dropped: string[] = [];
  const stored: RunningOrderItem[] = [];
  for (const r of rows) {
    if (show.headliner.trim() && sameAct(r.name, show.headliner)) {
      headlinerStart = r.start;
      headlinerEnd = r.end;
      const name = show.headliner.trim();
      kept.push({ name, start: r.start, added: false });
      stored.push({ name, start: r.start, ...(r.end ? { end: r.end } : {}), crew: false });
      continue;
    }
    const i = support.findIndex((a) => a.name.trim() && sameAct(r.name, a.name));
    if (i >= 0) {
      support[i] = { ...support[i], start: r.start, end: r.end };
      const name = support[i].name.trim();
      kept.push({ name, start: r.start, added: false });
      stored.push({ name, start: r.start, ...(r.end ? { end: r.end } : {}), crew: false });
    } else if (r.crew) {
      dropped.push(r.name);
      stored.push({ name: r.name, start: r.start, ...(r.end ? { end: r.end } : {}), crew: true });
    } else {
      support.push({ name: r.name, origin: '', start: r.start, ...(r.end ? { end: r.end } : {}) });
      kept.push({ name: r.name, start: r.start, added: true });
      stored.push({ name: r.name, start: r.start, ...(r.end ? { end: r.end } : {}), crew: false });
    }
  }
  const clean = support.map(({ start, end, ...a }) => ({ ...a, ...(start ? { start } : {}), ...(end ? { end } : {}) }));
  return {
    show: {
      ...show,
      headlinerStart,
      headlinerEnd,
      support: clean,
      runningOrder: stored.length ? stored : undefined,
    },
    kept,
    dropped,
  };
}

// --- Running order for the bands ("ITINERARIO"; docs/plans/flyers/band-schedule-plan.md) --------------------

export interface RunRow extends RunningOrderItem {
  /** Duration in minutes (through midnight), when both start and end are known. */
  durationMin?: number;
}

/** Minutes between `start` and `end`, wrapping through midnight (null if either is missing/invalid). */
export function diffMinutes(start: string | undefined, end: string | undefined): number | null {
  const a = toMinutes(start);
  const b = toMinutes(end);
  if (a === null || b === null) return null;
  const d = (b - a + 1440) % 1440;
  return d > 0 ? d : null;
}

/**
 * All rows for the bands' running order:
 * - When the show has a pasted `runningOrder`, uses it (refreshing act names to match the lineup's spelling).
 * - Otherwise derives rows from hand-typed start/end times on the lineup; gaps between one act's end and the
 *   next act's start automatically become "Cambio de escenario N" rows.
 */
export function runningOrderRows(
  show: Pick<ShowInfo, 'headliner' | 'headlinerStart' | 'headlinerEnd' | 'support' | 'runningOrder'>,
): RunRow[] {
  const lineupNames = [show.headliner.trim(), ...show.support.map((a) => a.name.trim())].filter(Boolean);
  const lineupSpelling = (name: string) => lineupNames.find((n) => sameAct(n, name)) ?? name;

  if (show.runningOrder?.length) {
    return show.runningOrder
      .filter((r) => r.name.trim() && toMinutes(r.start) !== null)
      .map((r) => {
        const dur = diffMinutes(r.start, r.end);
        return {
          name: r.crew ? r.name.trim() : lineupSpelling(r.name.trim()),
          start: r.start.trim(),
          ...(r.end && toMinutes(r.end) !== null ? { end: r.end.trim() } : {}),
          crew: !!r.crew,
          ...(dur !== null ? { durationMin: dur } : {}),
        };
      });
  }

  // Hand-typed times on the lineup (headliner + support), sorted in playing order through midnight.
  const acts: { name: string; start: string; end?: string }[] = [];
  if (show.headliner.trim() && toMinutes(show.headlinerStart) !== null) {
    acts.push({
      name: show.headliner.trim(),
      start: show.headlinerStart!.trim(),
      ...(toMinutes(show.headlinerEnd) !== null ? { end: show.headlinerEnd!.trim() } : {}),
    });
  }
  for (const a of show.support) {
    if (a.name.trim() && toMinutes(a.start) !== null) {
      acts.push({
        name: a.name.trim(),
        start: a.start!.trim(),
        ...(toMinutes(a.end) !== null ? { end: a.end!.trim() } : {}),
      });
    }
  }
  acts.sort((a, b) => nightOrder(toMinutes(a.start)!) - nightOrder(toMinutes(b.start)!));

  const out: RunRow[] = [];
  let changes = 0;
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i];
    const next = acts[i + 1];
    // Without an explicit end time, an act runs until the next act starts.
    const end = a.end ?? next?.start;
    const dur = diffMinutes(a.start, end);
    out.push({ name: a.name, start: a.start, ...(end ? { end } : {}), crew: false, ...(dur !== null ? { durationMin: dur } : {}) });
    // Explicit end time with a gap before the next act → automatic "Cambio de escenario N".
    if (a.end && next) {
      const gap = nightOrder(toMinutes(next.start)!) - nightOrder(toMinutes(a.end)!);
      if (gap > 0) {
        changes++;
        out.push({ name: `Cambio de escenario ${changes}`, start: a.end, end: next.start, crew: true, durationMin: gap });
      }
    }
  }
  return out;
}

/**
 * Formats a time range for the running-order table:
 * - Same half of day: "8:00 – 8:35 PM"
 * - Crossing AM/PM:   "11:50 PM – 12:05 AM"
 * - Start only:       "8:00 PM"
 */
export function formatTimeRange(start: string, end?: string): string {
  const a = toMinutes(start);
  if (a === null) return start.trim();
  const b = toMinutes(end);
  if (b === null) return formatSetTime(start);
  const ha = Math.floor(a / 60);
  const hb = Math.floor(b / 60);
  const sa = `${ha % 12 || 12}:${String(a % 60).padStart(2, '0')}`;
  const sb = `${hb % 12 || 12}:${String(b % 60).padStart(2, '0')}`;
  const apA = ha < 12 ? 'AM' : 'PM';
  const apB = hb < 12 ? 'AM' : 'PM';
  return apA === apB ? `${sa} – ${sb} ${apB}` : `${sa} ${apA} – ${sb} ${apB}`;
}

/** Duration label: "35 min" (or empty when unknown). */
export function formatDuration(mins: number | undefined): string {
  return mins && mins > 0 ? `${mins} min` : '';
}

/** Header title, event subtitle, and date · span line (always Spanish: user decision 2026-12-12). */
export function runningOrderHeader(show: ShowInfo, rows: RunRow[]): { title: string; subtitle: string; info: string } {
  const event = (show.eventName.trim() || show.headliner.trim()).toUpperCase();
  const title = 'ITINERARIO';
  const date = show.date ? formatShowDate(show.date, 'es-MX', 'plain', { preset: 'plain', weekday: true, year: true }).toUpperCase() : '';
  const first = rows[0]?.start;
  const last = rows[rows.length - 1]?.end ?? rows[rows.length - 1]?.start;
  const span = first && last && first !== last ? `${formatSetTime(first)} – ${formatSetTime(last)}` : first ? formatSetTime(first) : '';
  return { title, subtitle: event, info: [date, span].filter(Boolean).join(' · ') };
}

/** Footer info for band members: venue + address, doors + city, and optional band notes (load-in/backline). */
export function runningOrderFooter(show: ShowInfo): { venueLine: string; metaLine: string; notesLine: string } {
  const venue = venueName(show).toUpperCase();
  const addr = show.address.trim() ? addressText(show).toUpperCase() : '';
  const city = !addr && cityText(show) ? cityText(show).toUpperCase() : '';
  const doors = toMinutes(show.doorsTime) !== null ? `PUERTAS ${formatSetTime(show.doorsTime)}` : '';
  const venueLine = [venue, addr].filter(Boolean).join(' · ');
  const metaLine = [doors, city].filter(Boolean).join(' · ');
  const notesLine = (show.bandNotes ?? '').trim();
  return { venueLine, metaLine, notesLine };
}

/** Plain-text running order for pasting into the bands' WhatsApp group (always Spanish). */
export function runningOrderText(show: ShowInfo): string {
  const rows = runningOrderRows(show);
  if (!rows.length) return '';
  const { title, subtitle, info } = runningOrderHeader(show, rows);
  const { venueLine, metaLine, notesLine } = runningOrderFooter(show);
  const lines = [subtitle ? `${title} · ${subtitle}` : title];
  if (info) lines.push(info);
  if (venueLine) lines.push(venueLine);
  if (metaLine) lines.push(metaLine);
  lines.push('');
  for (const r of rows) {
    const time = formatTimeRange(r.start, r.end);
    const label = r.crew ? r.name : r.name.toUpperCase();
    const dur = formatDuration(r.durationMin);
    lines.push(`${time} · ${label}${dur ? ` (${dur})` : ''}`);
  }
  if (notesLine) {
    lines.push('');
    lines.push(notesLine);
  }
  return lines.join('\n');
}
