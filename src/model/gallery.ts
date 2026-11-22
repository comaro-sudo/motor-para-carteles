/**
 * Gallery view of a big batch (BRAILLE: 588 flyers): filters by photo, layout, look and
 * band name; twins (colour/B&W, dark palette) collapsed into one card; grouping by photo or
 * layout; and "best first" ranking. Pure: no DOM, the measure function is passed in.
 */
import { contrast, luminance } from './color';
import { facesOfPhoto, faceOverlaps, textBox, type Rect } from './faceLayout';
import { leveledLuma, photoWeight, regionLuma, treatedLuma } from './photoMetrics';
import type { Measure } from './showLayout';
import { knownFinish, type Finish } from './effects/grit';
import type { Asset, ImageElement, Treatment, Variant } from './types';

export type Look = Treatment | 'dark';
export type BandShown = 'logo' | 'text' | 'none';

export interface GalleryFacets {
  format: string;
  photo: string; // asset id or 'all'
  finish: Finish | 'all';
  layout: string; // template id or 'all'
  look: Look | 'all';
  band: BandShown | 'all';
  /** One card per flyer, its twins (colour/B&W, dark) switchable on the card. */
  collapseTwins: boolean;
  sort: 'batch' | 'best';
  group: 'none' | 'photo' | 'layout';
}

export const DEFAULT_FACETS: GalleryFacets = { format: 'all', finish: 'all', photo: 'all', layout: 'all', look: 'all', band: 'all', collapseTwins: false, sort: 'batch', group: 'none' };

export const lookOf = (v: Variant): Look | undefined => (v.recipe ? (v.recipe.style.darkTwin ? 'dark' : v.recipe.style.treatment) : undefined);
export const bandOf = (v: Variant): BandShown | undefined =>
  v.recipe ? (v.recipe.style.hideBandName ? 'none' : v.recipe.style.useLogo ? 'logo' : 'text') : undefined;

/** Flyers that are the same layout, photo, seed and band name in another look share this key. */
export function twinKey(v: Variant): string {
  const r = v.recipe;
  return r ? `${r.templateId}|${r.photoId}|${r.seed}|${!!r.style.hideBandName}|${!!r.style.useLogo}` : `id:${v.id}`;
}

export function matchesFacets(v: Variant, f: GalleryFacets): boolean {
  const r = v.recipe;
  if (f.format && f.format !== 'all' && v.doc.artboard.presetId !== f.format) return false;
  if (f.photo !== 'all' && r?.photoId !== f.photo) return false;
  if (f.layout !== 'all' && r?.templateId !== f.layout) return false;
  if (f.look !== 'all' && lookOf(v) !== f.look) return false;
  if (f.band !== 'all' && bandOf(v) !== f.band) return false;
  if (f.finish !== 'all' && knownFinish(r?.style.finish) !== f.finish) return false;
  return true;
}

export interface Card {
  /** The flyer shown. */
  v: Variant;
  /** It and its twins, batch order (only when twins are collapsed; else just [v]). */
  twins: Variant[];
}

export interface Section {
  key: string;
  title: string;
  cards: Card[];
}

/**
 * The cards to show, in sections. `list` is already filtered by the star/rejected tab.
 * `score` (from rankScores) is needed only for sort 'best'.
 */
export function galleryView(
  list: Variant[],
  f: GalleryFacets,
  names: { photo: (id: string) => string; layout: (id: string) => string },
  score?: Map<string, number>,
): Section[] {
  const shown = list.filter((v) => matchesFacets(v, f));
  let cards: Card[];
  if (f.collapseTwins) {
    // Siblings come from the whole tab list (a B&W filter still lets the card switch to colour).
    const all = new Map<string, Variant[]>();
    for (const v of list) all.set(twinKey(v), [...(all.get(twinKey(v)) ?? []), v]);
    const seen = new Set<string>();
    cards = [];
    for (const v of shown) {
      const k = twinKey(v);
      if (seen.has(k)) continue;
      seen.add(k);
      cards.push({ v, twins: all.get(k) ?? [v] });
    }
  } else cards = shown.map((v) => ({ v, twins: [v] }));

  if (f.sort === 'best' && score) cards = diverseOrder(cards, score);

  if (f.group === 'none') return [{ key: 'all', title: '', cards }];
  const keyOf = (c: Card) => (f.group === 'photo' ? c.v.recipe?.photoId : c.v.recipe?.templateId) ?? 'custom';
  const sections = new Map<string, Section>();
  for (const c of cards) {
    const k = keyOf(c);
    if (!sections.has(k)) sections.set(k, { key: k, title: k === 'custom' ? 'Custom' : f.group === 'photo' ? names.photo(k) : names.layout(k), cards: [] });
    sections.get(k)!.cards.push(c);
  }
  return [...sections.values()];
}

/**
 * Best first, but varied: each pick is the highest score after a small penalty for every
 * card already picked with the same photo or layout, so the top isn't one photo 20 times.
 */
export function diverseOrder(cards: Card[], score: Map<string, number>): Card[] {
  const left = [...cards];
  const out: Card[] = [];
  const byPhoto = new Map<string, number>();
  const byLayout = new Map<string, number>();
  while (left.length) {
    let bi = 0;
    let bs = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const v = left[i].v;
      const p = byPhoto.get(v.recipe?.photoId ?? '') ?? 0;
      const l = byLayout.get(v.recipe?.templateId ?? '') ?? 0;
      const s = (score.get(v.id) ?? 0) * 0.92 ** p * 0.97 ** l;
      if (s > bs) (bs = s), (bi = i);
    }
    const [c] = left.splice(bi, 1);
    out.push(c);
    const v = c.v;
    byPhoto.set(v.recipe?.photoId ?? '', (byPhoto.get(v.recipe?.photoId ?? '') ?? 0) + 1);
    byLayout.set(v.recipe?.templateId ?? '', (byLayout.get(v.recipe?.templateId ?? '') ?? 0) + 1);
  }
  return out;
}

/** Faces that matter in a photo: at least a quarter of the biggest one. */
const mainFaceCount = (a: Asset | undefined) => {
  const fs = a?.analysis?.faces ?? [];
  if (!fs.length) return 0;
  const big = Math.max(...fs.map((f) => f.w * f.h));
  return fs.filter((f) => f.w * f.h >= big * 0.25).length;
};

export interface ScoreParts {
  photo: number;
  faces: number;
  members: number;
  legibility: number;
  look: number;
  total: number;
}

/**
 * How good a flyer is likely to look, 0–1: photo quality for its frame, no face covered,
 * every member in view, text that reads against what is behind it, and no near-black B&W.
 */
export function scoreVariant(v: Variant, pool: Asset[], measure: Measure): ScoreParts {
  const doc = v.doc;
  const { width: W, height: H } = doc.artboard;
  const main = doc.elements.find((e): e is ImageElement => e.type === 'image' && e.bind === 'mainPhoto' && e.visible);
  const shown = main ? doc.assets[main.assetId] : undefined;
  const original = v.recipe ? doc.assets[v.recipe.photoId] : shown;
  const photo = original && main ? photoWeight(original, pool.length ? pool : [original], main.aspect) : 0.5;

  const covered = faceOverlaps(doc, measure).reduce((s, o) => s + o.share, 0);
  const faces = covered > 0 ? Math.max(0.2, 0.6 - covered) : 1;

  const want = mainFaceCount(original);
  const seen = main && shown ? facesOfPhoto(main, shown, W, H).length : 0;
  const members = want ? 0.6 + 0.4 * Math.min(1, seen / want) : 1;

  // Text over the photo: contrast between the text and the photo behind its box.
  let legibility = 1;
  if (main && shown?.analysis) {
    const frame: Rect = { x: main.x * W, y: main.y * H, w: main.w * W, h: main.w * W * main.aspect };
    const style = v.recipe?.style ?? { treatment: 'color' as const, duotone: ['#000000', '#ffffff'] as [string, string] };
    for (const e of doc.elements) {
      if (e.type !== 'text' || !e.visible || !e.text.trim()) continue;
      const b = textBox(e, W, H, measure);
      const x0 = Math.max(b.x, frame.x);
      const y0 = Math.max(b.y, frame.y);
      const x1 = Math.min(b.x + b.w, frame.x + frame.w);
      const y1 = Math.min(b.y + b.h, frame.y + frame.h);
      if (x1 <= x0 || y1 <= y0) continue;
      const l = regionLuma(shown.analysis, main.crop, { x: (x0 - frame.x) / frame.w, y: (y0 - frame.y) / frame.h, w: (x1 - x0) / frame.w, h: (y1 - y0) / frame.h });
      if (l === undefined) continue;
      const bg = treatedLuma(leveledLuma(l, main.levels), style);
      const grey = Math.round(Math.max(0, Math.min(1, bg)) * 255).toString(16).padStart(2, '0');
      let c = contrast(e.fill, `#${grey}${grey}${grey}`);
      if (e.shadow) c *= 1.5;
      if (e.strokeWidth > 0 && luminance(e.stroke) !== luminance(e.fill)) c *= 1.1;
      legibility = Math.min(legibility, Math.max(0.5, Math.min(1, c / 4.5)));
    }
  }

  const mean = original?.analysis?.quality?.mean ?? 0.3;
  const look = v.recipe && v.recipe.style.treatment !== 'color' && v.recipe.style.treatment !== 'neon' && mean < 0.2 ? 0.85 : 1;

  return { photo, faces, members, legibility, look, total: photo * faces * members * legibility * look };
}

/** Score of every flyer by id (for sort 'best'). Flyers of a photo marked "don't use" sink (× 0.5). */
export function rankScores(variants: Variant[], assets: Record<string, Asset>, photoIds: string[], measure: Measure, unusedPhotoIds: string[] = []): Map<string, number> {
  const pool = photoIds.map((id) => assets[id]).filter(Boolean);
  const unused = new Set(unusedPhotoIds);
  return new Map(variants.map((v) => [v.id, scoreVariant(v, pool, measure).total * (v.recipe && unused.has(v.recipe.photoId) ? 0.5 : 1)]));
}
