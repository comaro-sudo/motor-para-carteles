/**
 * The Flyer Generator: show info + a pool of photos → a batch of different
 * flyers. Pure and deterministic: the same recipe always builds the same flyer.
 *
 * planRecipes()  chooses template × photo × style for N new variants
 * buildFlyer()   turns one recipe into a FlyerDoc
 */
import { contrast, shade, textOn, hexToHsl, luminance } from './color';
import { findPair, type FontPair } from './fontPairs';
import { photoWeight } from './photoMetrics';
import { artboardFromPreset } from './presets';
import type { Measure } from './showLayout';
import { pickOne, pickWeighted, rngFrom, type Template } from './templates/common';
import { getTemplate, TEMPLATES } from './templates';
import type { Asset, FlyerDoc, Recipe, ShowInfo, Style } from './types';

/** Used when a photo has no saturated colours (e.g. black-and-white photos). */
const FALLBACK_COLORS = ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#e9c46a', '#8338ec', '#ff006e', '#3a86ff', '#90be6d'];

/** Classic two-ink duotones seen on the reference flyers (dark, light). */
const DUOTONES: [string, string][] = [
  ['#120208', '#ff4d6d'], // red
  ['#00140b', '#5dfc8d'], // green
  ['#060a2a', '#8ab4ff'], // blue
  ['#1a1200', '#ffd23f'], // yellow
  ['#14001f', '#d29bff'], // purple
  ['#111111', '#efe6d2'], // newsprint
];

export interface PlanInput {
  show: ShowInfo;
  assets: Record<string, Asset>;
  fontPairs: FontPair[];
  count: number;
  seed: number;
  /** Recipes already in the project: never repeated. */
  existing: Recipe[];
  /** "More like this": keep the template and/or photo fixed. */
  lock?: { templateId?: string; photoId?: string };
  /**
   * 'every' = every photo in every layout that fits the show (one flyer each; `count` is ignored).
   * 'sample' (default) = `count` flyers spread over templates and photos, favouring strong photos.
   */
  mode?: 'every' | 'sample';
  /** In 'every' mode: also make each flyer without the band name (when the event name already has it). */
  alsoWithoutBandName?: boolean;
  /**
   * In 'every' mode: every flyer gets a twin in the other look: a black-and-white twin of every flyer
   * that isn't B&W (user, 2026-11-17), and a colour twin of every B&W one (user, 2026-11-19).
   */
  alsoBlackAndWhite?: boolean;
  templates?: Template[];
}

const recipeKey = (r: Recipe) =>
  [r.templateId, r.photoId, r.style.treatment, r.style.fontPairId, r.style.bg, r.style.duotone.join(''), r.style.density, r.style.useLogo ? 'logo' : '', r.style.hideBandName ? 'noband' : ''].join('|');

/** No band name (logo or text) when the style hides it and the event name already carries it. */
export function showForBandName(show: ShowInfo, style: Style): ShowInfo {
  if (!style.hideBandName || !show.eventName.trim()) return show;
  return { ...show, headliner: '', headlinerOrigin: '', bandLogoId: null };
}

/** The show as a flyer of this density shows it: minimal keeps band, date, venue, city/state and support. */
export function showForDensity(show: ShowInfo, density: Style['density'] | undefined): ShowInfo {
  if (density !== 'minimal') return show;
  return {
    ...show,
    presenter: '',
    doorsTime: '',
    showTime: '',
    ageLimit: '',
    address: '',
    headlinerOrigin: '',
    supportLabel: '',
    tickets: '',
    pricePresale: '',
    priceDoor: '',
    logoIds: [],
  };
}

function photoColors(photo: Asset | undefined): string[] {
  const pal = photo?.analysis?.palette ?? [];
  return pal.length ? pal : FALLBACK_COLORS;
}

/** A vivid version of `base` that reads on `bg` (contrast ≥ 3.5), else the text colour. */
function readableAccent(base: string, bg: string, fg: string): string {
  const darkBg = hexToHsl(bg).l < 0.5;
  for (const l of darkBg ? [0.6, 0.7, 0.8] : [0.4, 0.3, 0.22]) {
    const c = shade(base, l, 0.85);
    if (contrast(c, bg) >= 3.5) return c;
  }
  return fg;
}

/** Picks the visual style for one variant. */
export function pickStyle(template: Template, photo: Asset | undefined, pairs: FontPair[], rng: () => number, hasLogo = false): Style {
  // Very dark photos turn near-black in B&W or duotone (dark ink): keep their own colours.
  const dark = (photo?.analysis?.quality?.mean ?? 0.3) < 0.2;
  // (Neon is offered through Variations only, so existing seeds keep producing the same flyers.)
  const weights = dark ? { color: 1 } : template.treatments;
  const treatment = pickWeighted(rng, Object.values(weights).some((w) => w) ? weights : { color: 1 });
  const placement = pickOne(rng, template.placements);
  const colors = photoColors(photo);
  const base = pickOne(rng, colors);
  const kindPairs = pairs.filter((p) => template.fontKinds.includes(p.kind));
  const fontPairId = pickOne(rng, kindPairs.length ? kindPairs : pairs).id;

  // Duotone: half the time from the photo's own colour, otherwise a classic ink pair.
  const duotone: [string, string] =
    rng() < 0.5 ? [shade(base, 0.08, 0.6), shade(base, 0.72, 0.85)] : pickOne(rng, DUOTONES);

  let bg = '#000000';
  let fg = '#ffffff';
  let accent = base;
  if (template.id === 'poster') {
    // Text sits over the photo: pick black or white from how bright the top of the photo is.
    const luma = photo?.analysis?.lumaTop ?? 0.3;
    const effective = treatment === 'duotone' ? (luma + hexToHsl(duotone[1]).l) / 2 : luma;
    fg = effective > 0.62 ? '#111111' : '#ffffff';
    accent = treatment === 'color' ? shade(base, 0.6, 0.9) : fg;
  } else if (template.id === 'house') {
    bg = shade(base, pickOne(rng, [0.5, 0.6, 0.7, 0.8]), pickOne(rng, [0.45, 0.6, 0.75]));
    fg = textOn(bg);
    accent = fg;
  } else if (template.id === 'lineup') {
    // Dark stage or light paper, with a contrasting accent for every other line.
    bg = rng() < 0.55 ? pickOne(rng, ['#0d0d0d', shade(base, 0.1, 0.5)]) : pickOne(rng, ['#f2ece0', shade(base, 0.88, 0.5)]);
    fg = textOn(bg);
    accent = readableAccent(base, bg, fg);
  } else if (template.id === 'night') {
    bg = shade(base, pickOne(rng, [0.08, 0.12, 0.16]), 0.6);
    fg = '#ffffff';
    accent = readableAccent(pickOne(rng, colors), bg, fg);
  } else {
    bg = rng() < 0.5 ? pickOne(rng, ['#f6f1e7', '#ffffff', '#efece6']) : shade(base, 0.93, 0.35);
    fg = '#1a1a1a';
    accent = shade(base, 0.35, 0.6);
  }
  const align: Style['align'] = template.id === 'poster' && rng() < 0.3 ? 'left' : 'center';
  const density: Style['density'] = rng() < 0.5 ? 'minimal' : 'full';
  // With a band logo, flyers show it instead of the typed name (user, 2026-11-17); the typed name is a variation.
  const useLogo = hasLogo;
  return { treatment, placement, bg, fg, accent, duotone, fontPairId, align, density, useLogo };
}

/** Photos are left out of a template's picks when they score below this share of its best photo (pools of 6+). */
const WEAK_PHOTO = 0.45;

/**
 * Plans `count` new recipes. Spreads across templates (round-robin) and
 * photos, skipping anything already in `existing`. Photos are handed out in
 * proportion to how well they suit each template (sharpness, exposure, fit
 * to the frame shape), so strong photos get more flyers and weak ones few or none.
 */
export function planRecipes(input: PlanInput): Recipe[] {
  // Only layouts that suit this show (e.g. themed night needs an event name).
  const all = input.templates ?? TEMPLATES;
  const fitting = all.filter((t) => !t.applies || t.applies(input.show));
  const templates = fitting.length ? fitting : all;
  const rng = rngFrom(input.seed);
  const photos = input.show.photoIds.filter((id) => input.assets[id]);
  const seen = new Set(input.existing.map(recipeKey));
  const out: Recipe[] = [];

  const shuffled = [...photos].sort(() => rng() - 0.5);
  const pool = shuffled.map((id) => input.assets[id]);
  // Per template: weight of every photo for that template's frame shape.
  const weights = new Map(
    templates.map((t) => {
      const ws = pool.map((p) => photoWeight(p, pool, t.photoAspect));
      const best = Math.max(0, ...ws);
      return [t.id, ws.map((w) => (pool.length >= 6 && w < best * WEAK_PHOTO ? 0 : w))];
    }),
  );
  if (input.mode === 'every') {
    // Photo by photo (in the order given), each through every fitting layout.
    const hasLogo = !!(input.show.bandLogoId && input.assets[input.show.bandLogoId]);
    const every: Recipe[] = [];
    for (const photoId of photos) {
      for (const template of templates) {
        const seed = Math.floor(rng() * 2 ** 31);
        const r: Recipe = { templateId: template.id, photoId, seed, style: pickStyle(template, input.assets[photoId], input.fontPairs, rngFrom(seed), hasLogo) };
        const versions = [r];
        if (input.alsoWithoutBandName) versions.push(deriveRecipe(r, { hideBandName: true, useLogo: false }));
        for (const v of versions) {
          every.push(v);
          if (input.alsoBlackAndWhite) every.push(deriveRecipe(v, { treatment: v.style.treatment === 'bw' ? 'color' : 'bw' }));
        }
      }
    }
    return every;
  }

  const used = new Map<string, number>();
  /** Fair share by weight: the photo with the highest weight / (times used + 1). */
  const pickPhoto = (t: Template): string => {
    const ws = weights.get(t.id) ?? pool.map(() => 1);
    let bestI = -1;
    let bestScore = -1;
    ws.forEach((w, i) => {
      const score = w / (1 + (used.get(shuffled[i]) ?? 0));
      if (w > 0 && score > bestScore) {
        bestScore = score;
        bestI = i;
      }
    });
    return bestI >= 0 ? shuffled[bestI] : (shuffled[0] ?? '');
  };
  const tOffset = Math.floor(rng() * templates.length);
  // Layouts by the user's preference, fair-shared (a liked layout gets more flyers, none is starved).
  const tUsed = new Map<string, number>();
  const pickTemplate = (i: number): Template => {
    let best = templates[(i + tOffset) % templates.length];
    let bestScore = -1;
    templates.forEach((t, k) => {
      const score = (t.preference ?? 1) / (1 + (tUsed.get(t.id) ?? 0)) + ((k + tOffset) % templates.length) * 1e-6;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    });
    tUsed.set(best.id, (tUsed.get(best.id) ?? 0) + 1);
    return best;
  };
  let attempts = 0;
  let i = 0;
  while (out.length < input.count && attempts < input.count * 30) {
    attempts++;
    const template = input.lock?.templateId ? (getTemplate(input.lock.templateId) ?? templates[0]) : pickTemplate(i);
    const photoId = input.lock?.photoId ?? pickPhoto(template);
    used.set(photoId, (used.get(photoId) ?? 0) + 1);
    const seed = Math.floor(rng() * 2 ** 31);
    const hasLogo = !!(input.show.bandLogoId && input.assets[input.show.bandLogoId]);
    const style = pickStyle(template, input.assets[photoId], input.fontPairs, rngFrom(seed), hasLogo);
    const recipe: Recipe = { templateId: template.id, photoId, seed, style };
    i++;
    const key = recipeKey(recipe);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(recipe);
  }
  return out;
}

export interface BuildEnv {
  presetId: string;
  fontPairs: FontPair[];
  measure: Measure;
  locale?: string;
}

/**
 * Black and white means the whole flyer, not only the photo (user, 2026-11-17): the
 * background becomes white or black (whichever is closer), text black or white, and the
 * accent a grey that still reads on the background.
 */
export function monoStyle(style: Style): Style {
  if (style.treatment !== 'bw') return style;
  const gray = (hex: string) => shade(hex, hexToHsl(hex).l, 0);
  const bg = luminance(style.bg) > 0.18 ? '#ffffff' : '#000000';
  const fg = textOn(bg);
  let accent = gray(style.accent);
  if (contrast(accent, bg) < 3) accent = bg === '#ffffff' ? '#555555' : '#a6a6a6';
  return { ...style, bg, fg, accent };
}

/** Builds the flyer a recipe describes. */
export function buildFlyer(recipe: Recipe, show: ShowInfo, assets: Record<string, Asset>, env: BuildEnv): FlyerDoc {
  const template = getTemplate(recipe.templateId) ?? TEMPLATES[0];
  const artboard = artboardFromPreset(env.presetId);
  const fonts = findPair(env.fontPairs, recipe.style.fontPairId);
  const style = monoStyle(recipe.style);
  const result = template.build({
    artboard,
    show: showForBandName(showForDensity(show, style.density), style),
    assets,
    photo: assets[recipe.photoId],
    style,
    fonts,
    measure: env.measure,
    locale: env.locale,
    rng: rngFrom(recipe.seed),
  });
  return { artboard: { ...artboard, background: result.background }, show, assets, elements: result.elements };
}

/**
 * A variation of an existing flyer: same template, photo, seed and layout,
 * with some style choices changed (e.g. no logo, B&W, neon colours).
 */
export function deriveRecipe(recipe: Recipe, patch: Partial<Style>): Recipe {
  return { ...recipe, style: { ...recipe.style, ...patch } };
}

/**
 * The variations the engine makes by itself when a flyer is starred: the other
 * treatments, and the band-name alternatives (no band name when there is an
 * event name; logo <-> typed name when there is a logo). Skips ones in `existing`.
 */
export function autoVariations(recipe: Recipe, show: ShowInfo, existing: Recipe[]): Recipe[] {
  const st = recipe.style;
  const patches: Partial<Style>[] = [];
  for (const t of ['color', 'neon', 'bw', 'duotone'] as const) if (t !== st.treatment) patches.push({ treatment: t });
  if (show.eventName.trim() && !st.hideBandName) patches.push({ hideBandName: true, useLogo: false });
  if (show.bandLogoId && !st.hideBandName) patches.push({ useLogo: !st.useLogo });
  const same = (a: Recipe, b: Recipe) =>
    a.templateId === b.templateId &&
    a.photoId === b.photoId &&
    a.seed === b.seed &&
    a.style.treatment === b.style.treatment &&
    !!a.style.useLogo === !!b.style.useLogo &&
    !!a.style.hideBandName === !!b.style.hideBandName;
  return patches.map((p) => deriveRecipe(recipe, p)).filter((r) => !existing.some((e) => same(e, r)));
}
