/**
 * Comunicados: a band's written statement as an image (docs/plans/flyers/comunicado-plan.md). Pure, unit-tested.
 *
 *   parseComunicado(text)          the band's text → title, paragraphs, sign-off (never reworded)
 *   fitComunicado(paragraphs, …)   the largest body size that fits, split into carousel slides only when the
 *                                  text doesn't fit one image at a size that reads on a phone
 *
 * Accepted text: plain or the Markdown bands send. `# Title` or a short first line without end punctuation is the
 * title; blank lines separate paragraphs (single line breaks are soft wraps); a closing "— BRAILLE" (em/en dash or
 * hyphen), on its own line or at the end of the last paragraph, is the sign-off. Emphasis markers (`**`, `__`,
 * `*`, `_`) and quote markers (`> `) are dropped; the words stay as written.
 */
import { wrapCount, type MeasureWidth } from './wrap';

export interface Comunicado {
  title?: string;
  paragraphs: string[];
  /** With its dash, as written ("— BRAILLE"). */
  signOff?: string;
}

/** Words a band's statement starts with when its title is glued to the text (copied from a chat or a post). */
const TITLE_WORDS = ['comunicado oficial', 'comunicado', 'aviso importante', 'aviso', 'anuncio', 'statement', 'announcement'];

const SIGN_OFF = /^\s*[—–-]\s*(\S.*)$/;
/** A sign-off at the end of a paragraph: sentence end, a space, a dash, a short name. */
const TRAILING_SIGN_OFF = /^(.*[.!?…:)"»])\s+([—–]\s*\S.{0,40})$/;

function clean(line: string): string {
  return line
    .replace(/^\s*>\s?/, '')
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => a ?? b)
    .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .trim();
}

/** A first line that reads as a title: short, no sentence or greeting punctuation at the end. */
function looksLikeTitle(line: string): boolean {
  const words = line.split(/\s+/).filter(Boolean);
  return line.length <= 40 && words.length <= 5 && !/[.,:;!?…]$/.test(line);
}

export function parseComunicado(text: string): Comunicado {
  let lines = text.replace(/\r\n?/g, '\n').split('\n');
  let title: string | undefined;
  const first = lines.findIndex((l) => l.trim());
  if (first < 0) return { paragraphs: [] };
  const head = lines[first].trim();
  if (/^#{1,6}\s/.test(head)) {
    title = clean(head.replace(/^#{1,6}\s+/, ''));
    lines = lines.slice(first + 1);
  } else {
    const glued = TITLE_WORDS.find((w) => head.toLowerCase().startsWith(w) && head.length > w.length && /[A-ZÁÉÍÓÚÑ¡¿]/.test(head[w.length]));
    if (glued) {
      title = clean(head.slice(0, glued.length));
      lines = [head.slice(glued.length), ...lines.slice(first + 1)];
    } else if (looksLikeTitle(clean(head)) && lines.slice(first + 1).some((l) => l.trim())) {
      title = clean(head);
      lines = lines.slice(first + 1);
    } else lines = lines.slice(first);
  }

  // Paragraphs: blank lines split, single breaks join (soft wraps).
  const paragraphs: string[] = [];
  let cur: string[] = [];
  const flush = () => {
    if (cur.length) paragraphs.push(cur.join(' ').replace(/\s+/g, ' ').trim());
    cur = [];
  };
  let signOff: string | undefined;
  for (const raw of lines) {
    const line = clean(raw);
    if (!line) {
      flush();
      continue;
    }
    cur.push(line);
  }
  flush();

  // The sign-off: a last paragraph that is only "— name", or a dash and a short name ending the last paragraph.
  const last = paragraphs[paragraphs.length - 1];
  if (last !== undefined) {
    const own = SIGN_OFF.exec(last);
    const trailing = TRAILING_SIGN_OFF.exec(last);
    if (own && own[1].length <= 40) {
      signOff = last;
      paragraphs.pop();
    } else if (trailing) {
      paragraphs[paragraphs.length - 1] = trailing[1];
      signOff = trailing[2];
    }
  }
  return { ...(title ? { title } : {}), paragraphs, ...(signOff ? { signOff } : {}) };
}

export interface FitOptions {
  /** Width of the text box, px. */
  boxW: number;
  /** Height of the text box on a middle slide, px. */
  boxH: number;
  /** Room the title (and logo) take on the first slide, and the sign-off on the last, px. */
  firstReserve: number;
  lastReserve: number;
  /** Text width at 1 px font size (tracking included). */
  measure: MeasureWidth;
  lineHeight: number;
  /** Space between paragraphs, in lines. */
  paragraphGap: number;
  /** Body size limits, px: never above `maxPx`; below `minPx` the text goes to another slide instead. */
  minPx: number;
  maxPx: number;
  maxSlides: number;
}

export interface Fit {
  px: number;
  /** Paragraph indexes on each slide, in order. */
  slides: number[][];
  /** True when even `maxSlides` slides at `minPx` can't hold the text: it is set at `minPx` and overflows. */
  overflow: boolean;
}

/** Height of paragraphs set at `px`. */
function blockHeight(paras: string[], px: number, o: FitOptions): number {
  if (!paras.length) return 0;
  const lines = paras.reduce((n, p) => n + wrapCount(p, o.measure, px, o.boxW), 0);
  return px * o.lineHeight * (lines + o.paragraphGap * (paras.length - 1));
}

/** Packs paragraphs in order onto `k` slides at `px`, or null when they don't fit. */
function pack(paras: string[], px: number, k: number, o: FitOptions): number[][] | null {
  const slides: number[][] = [];
  let i = 0;
  for (let s = 0; s < k; s++) {
    const room = (k === 1 ? o.boxH - o.firstReserve - o.lastReserve : s === 0 ? o.boxH - o.firstReserve : s === k - 1 ? o.boxH - o.lastReserve : o.boxH) + 1e-6;
    const on: number[] = [];
    while (i < paras.length && blockHeight([...on, i].map((j) => paras[j]), px, o) <= room) on.push(i++);
    // A slide never stays empty: a paragraph too tall for a whole slide doesn't fit at this size.
    if (!on.length && i < paras.length) return null;
    slides.push(on);
  }
  return i === paras.length && slides.every((s) => s.length) ? slides : null;
}

/** The largest size in [minPx, maxPx], in 1/4 px steps, at which the paragraphs pack onto `k` slides. */
function largestFit(paras: string[], k: number, o: FitOptions): { px: number; slides: number[][] } | null {
  let lo = Math.ceil(o.minPx * 4);
  let hi = Math.floor(o.maxPx * 4);
  if (!pack(paras, lo / 4, k, o)) return null;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (pack(paras, mid / 4, k, o)) lo = mid;
    else hi = mid - 1;
  }
  return { px: lo / 4, slides: pack(paras, lo / 4, k, o)! };
}

/**
 * One slide when the text fits at a readable size; else the fewest slides that hold it at `minPx` or more
 * (each slide then sets the text as large as the fullest one allows, so all slides share one size).
 */
export function fitComunicado(paragraphs: string[], o: FitOptions): Fit {
  if (!paragraphs.length) return { px: o.maxPx, slides: [[]], overflow: false };
  for (let k = 1; k <= Math.min(o.maxSlides, paragraphs.length); k++) {
    const f = largestFit(paragraphs, k, o);
    if (f) return { ...f, overflow: false };
  }
  // Too long even then: the minimum size, paragraphs spread over the slides, the last one overflowing.
  const k = Math.min(o.maxSlides, paragraphs.length);
  const per = Math.ceil(paragraphs.length / k);
  const slides = Array.from({ length: k }, (_, s) => paragraphs.map((_, i) => i).slice(s * per, (s + 1) * per)).filter((s) => s.length);
  return { px: o.minPx, slides, overflow: true };
}
