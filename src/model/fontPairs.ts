/**
 * Font pairings the generator can use. Each pair lists candidate families in
 * order of preference; the first one available wins. Fonts shipped with the app
 * (public/fonts/: Bebas Neue, Archivo Black, Zilla Slab) come first, so flyers
 * look the same on every PC; Windows' own fonts follow.
 * Kinds follow the type looks found in docs/flyer-research.md §5.
 */

export type FontKind = 'condensed' | 'heavy' | 'serif' | 'mono';

export interface FontRef {
  family: string;
  weight: number;
}

export interface LayoutFonts {
  display: FontRef;
  meta: FontRef;
  /** Light secondary face for asides like a band's city: "Imperio (monclova)". Falls back to meta. */
  note?: FontRef;
}

export interface FontPair extends LayoutFonts {
  id: string;
  kind: FontKind;
}

interface PairSpec {
  id: string;
  kind: FontKind;
  display: string[];
  displayWeight: number;
  meta: string[];
  metaWeight: number;
}

const SPECS: PairSpec[] = [
  { id: 'condensed', kind: 'condensed', display: ['Bebas Neue', 'Anton', 'League Gothic', 'Oswald', 'Impact'], displayWeight: 400, meta: ['Bahnschrift', 'Barlow Condensed', 'Inter', 'Arial'], metaWeight: 700 },
  { id: 'impact-arial', kind: 'condensed', display: ['Impact', 'Anton', 'Oswald', 'Haettenschweiler', 'Arial Narrow'], displayWeight: 400, meta: ['Arial', 'Inter'], metaWeight: 700 },
  { id: 'heavy', kind: 'heavy', display: ['Archivo Black', 'Arial Black', 'Segoe UI Black', 'Franklin Gothic Heavy', 'Arial'], displayWeight: 900, meta: ['Arial', 'Inter', 'Segoe UI'], metaWeight: 700 },
  { id: 'grotesk', kind: 'heavy', display: ['Bahnschrift', 'Space Grotesk', 'Franklin Gothic Medium', 'Trebuchet MS', 'Arial'], displayWeight: 700, meta: ['Bahnschrift', 'Space Grotesk', 'Inter', 'Arial'], metaWeight: 400 },
  { id: 'serif', kind: 'serif', display: ['Georgia', 'Playfair Display', 'Cambria', 'Times New Roman'], displayWeight: 400, meta: ['Georgia', 'Playfair Display', 'Times New Roman'], metaWeight: 400 },
  { id: 'serif-bold', kind: 'serif', display: ['Zilla Slab', 'Playfair Display', 'Rockwell', 'Georgia', 'Times New Roman'], displayWeight: 700, meta: ['Arial', 'Inter', 'Segoe UI'], metaWeight: 400 },
  { id: 'mono', kind: 'mono', display: ['Consolas', 'JetBrains Mono', 'Courier New', 'Lucida Console'], displayWeight: 700, meta: ['Consolas', 'JetBrains Mono', 'Courier New'], metaWeight: 400 },
];

export interface AvailableFamily {
  name: string;
  weights: number[]; // empty = unknown (browser fallback), any weight allowed
}

const nearest = (ws: number[], want: number) =>
  ws.length ? ws.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), ws[0]) : want;

/** Resolves the catalogue against installed fonts. Pairs with no installed display font are dropped. */
export function resolveFontPairs(families: AvailableFamily[]): FontPair[] {
  const byName = new Map(families.map((f) => [f.name.toLowerCase(), f]));
  const pick = (names: string[]) => names.map((n) => byName.get(n.toLowerCase())).find(Boolean);
  const out: FontPair[] = [];
  for (const s of SPECS) {
    const d = pick(s.display);
    if (!d) continue;
    const m = pick(s.meta) ?? d;
    out.push({
      id: s.id,
      kind: s.kind,
      display: { family: d.name, weight: nearest(d.weights, s.displayWeight) },
      meta: { family: m.name, weight: nearest(m.weights, s.metaWeight) },
    });
  }
  // One light sans for asides, shared by every pair.
  const note = pick(['Segoe UI', 'Calibri', 'Helvetica Neue', 'Helvetica', 'Inter', 'Arial']);
  if (note) for (const p of out) p.note = { family: note.name, weight: nearest(note.weights, 400) };
  if (!out.length) {
    out.push({ id: 'fallback', kind: 'heavy', display: { family: 'Arial', weight: 700 }, meta: { family: 'Arial', weight: 400 } });
  }
  return out;
}

export function findPair(pairs: FontPair[], id: string): FontPair {
  return pairs.find((p) => p.id === id) ?? pairs[0];
}
