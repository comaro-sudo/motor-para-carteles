/**
 * The Flyer Generator: show info + a pool of photos → a batch of different
 * flyers. Pure and deterministic: the same recipe always builds the same flyer.
 *
 * planRecipes()  chooses template × photo × style for N new variants
 * buildFlyer()   turns one recipe into a FlyerDoc
 */
import { cropCutReason, cropCutsFaces, bandFacelessShare, memberFaces, softFaces, softFacesEnabled, zoomedInCrop } from './mirror';
import { contrast, shade, textOn, hexToHsl, luminance } from './color';
import { coveredBoxArea, coveredFaceArea, faceOverlaps } from './faceLayout';
import { findPair, type FontPair } from './fontPairs';
import { photoWeight } from './photoMetrics';
import { artboardFromPreset } from './presets';
import type { Measure } from './showLayout';
import { pickOne, pickWeighted, rngFrom, type Template } from './templates/common';
import { getTemplate, TEMPLATES } from './templates';
import { runningOrderRows, setTimeRows } from './setTimes';
import { paletteFor, topColoursTied } from './palette';
import { bandInEventName } from './eventInfo';
import { parseComunicado } from './comunicado';
import type { Asset, BatchOptions, BrandKit, FlyerDoc, Recipe, ShowInfo, Style } from './types';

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
  /** In 'every' mode: light house/editorial colour flyers also get a dark-palette twin (user, 2026-11-21). */
  alsoDarkTwin?: boolean;
  /** Posters use film grain by default (user, 2026-12-03); false gives clean posters. */
  grainPosters?: boolean;
  /**
   * Photos whose top two colours are tied also get each colour flyer with those two colours exchanged
   * (`Style.mainColor: 2`; user 2026-12-12, hash-and-palette-ties-plan.md). Not with a brand kit or a colour lock.
   */
  secondColour?: boolean;
  templates?: Template[];
}

const recipeKey = (r: Recipe) =>
  [r.format ?? 'ig-3x4', r.templateId, r.photoId, r.style.treatment, r.style.fontPairId, r.style.bg, r.style.duotone.join(''), r.style.density, r.style.useLogo ? 'logo' : '', r.style.hideBandName ? 'noband' : '', r.style.finish && r.style.finish !== 'clean' ? r.style.finish : '', r.style.backdrop ?? '', r.style.mainColor ?? '', r.style.mirrorFaces ?? '', r.style.zoomIn ? 'zoomin' : '', r.style.photoSides ?? '', r.style.slide ? `slide${r.style.slide}` : ''].join('|');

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
    releaseNote: '',
    extras: '',
    fansOf: '',
    supportLabel: '',
    tickets: '',
    pricePresale: '',
    priceDoor: '',
    freeWithRsvp: false,
    logoIds: [],
  };
}

/** The photo's colours; `mainColor` 2 exchanges its top two when they're tied (the second version). */
function photoColors(photo: Asset | undefined, mainColor?: Style['mainColor']): string[] {
  const pal = photo?.analysis?.palette ?? [];
  if (!pal.length) return FALLBACK_COLORS;
  return mainColor === 2 && topColoursTied(photo?.analysis) ? paletteFor(pal, 2) : pal;
}

const sameColours = (a: Style, b: Style) => a.bg === b.bg && a.fg === b.fg && a.accent === b.accent && a.duotone.join() === b.duotone.join();

/**
 * The second colour version of a recipe (same layout, photo and seed, the photo's two tied main colours
 * exchanged), or undefined: photo not tied, B&W flyer, or a style the swap doesn't change.
 */
function secondColourOf(r: Recipe, template: Template, photo: Asset | undefined, pairs: FontPair[], hasLogo: boolean, opts: { neon?: boolean; duotone?: boolean; finish?: Style['finish'] }): Recipe | undefined {
  if (!topColoursTied(photo?.analysis) || r.style.treatment === 'bw') return undefined;
  const style = pickStyle(template, photo, pairs, rngFrom(r.seed), hasLogo, { ...opts, mainColor: 2 });
  if (sameColours(style, r.style)) return undefined;
  // Keep what was derived from the first version (band name shown or not, and its look: a B&W pick
  // turned to colour when there are no B&W twins must not come back as B&W here).
  return { ...r, style: { ...style, treatment: r.style.treatment, hideBandName: r.style.hideBandName, useLogo: r.style.useLogo } };
}

/** A vivid version of `base` that reads on `bg` (contrast ≥ 3.5), else the text colour. */
export function readableAccent(base: string, bg: string, fg: string): string {
  const darkBg = hexToHsl(bg).l < 0.5;
  for (const l of darkBg ? [0.6, 0.7, 0.8] : [0.4, 0.3, 0.22]) {
    const c = shade(base, l, 0.85);
    if (contrast(c, bg) >= 3.5) return c;
  }
  return fg;
}

/** Picks the visual style for one variant. */
/** Weight of Neon among a template's treatments in sampled batches (user, 2026-11-22): about 1 flyer in 10. */
export const NEON_WEIGHT = 1;

export function pickStyle(template: Template, photo: Asset | undefined, pairs: FontPair[], rng: () => number, hasLogo = false, opts: { neon?: boolean; duotone?: boolean; finish?: Style['finish']; mainColor?: Style['mainColor'] } = {}): Style {
  // Very dark photos turn near-black in B&W or duotone (dark ink): keep their own colours.
  const dark = (photo?.analysis?.quality?.mean ?? 0.3) < 0.2;
  // Neon only in sampled batches ("Generate more", "More like this"); first batches also omit duotone
  // so every photo × layout gets natural colour + B&W (user, 2026-12-13; duotone stays in Generate more / Variations).
  // Saved flyers never change: their recipes store the style.
  const baseWeights = opts.duotone === false ? { ...template.treatments, duotone: 0 } : template.treatments;
  const weights = dark ? { color: 1 } : opts.neon ? { ...baseWeights, neon: NEON_WEIGHT } : baseWeights;
  const treatment = pickWeighted(rng, Object.values(weights).some((w) => w) ? weights : { color: 1 });
  const placement = pickOne(rng, template.placements);
  const colors = photoColors(photo, opts.mainColor);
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
  const finish = opts.finish && opts.finish !== 'clean' ? opts.finish : undefined;
  return { treatment, placement, bg, fg, accent, duotone, fontPairId, align, density, useLogo, ...(finish ? { finish } : {}), ...(opts.mainColor === 2 ? { mainColor: 2 as const } : {}) };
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
  // Only layouts that suit this show (e.g. themed night needs an event name), minus the ones the user
  // left out of its batches (Show details → Layouts; a layout locked on purpose is still allowed).
  const skip = new Set(input.show.batch?.skipLayouts ?? []);
  const offered = input.templates ?? TEMPLATES;
  const kept = offered.filter((t) => !skip.has(t.id) || t.id === input.lock?.templateId);
  const all = kept.length ? kept : offered;
  const fitting = all.filter((t) => !t.applies || t.applies(input.show));
  const templates = fitting.length ? fitting : all;
  const rng = rngFrom(input.seed);
  // Photos marked "don't use" make no new flyers (photo-pool-plan.md part A).
  const unused = new Set(input.show.unusedPhotoIds ?? []);
  const photos = input.show.photoIds.filter((id) => input.assets[id] && !unused.has(id));
  const seen = new Set(input.existing.map(recipeKey));
  const out: Recipe[] = [];

  const shuffled = [...photos].sort(() => rng() - 0.5);
  const pool = shuffled.map((id) => input.assets[id]);
  // Per template: weight of every photo for that template's frame shape.
  const weights = new Map(
    templates.map((t) => {
      const ws = pool.map((p) => photoWeight(p, pool, t.photoAspect, t.id));
      const best = Math.max(0, ...ws);
      return [t.id, ws.map((w) => (pool.length >= 6 && w < best * WEAK_PHOTO ? 0 : w))];
    }),
  );
  const posterFinish = (input.grainPosters ?? input.show.batch?.grain !== false) ? ('grain' as const) : undefined;
  if (input.mode === 'every') {
    // Photo by photo (in the order given), each through every fitting layout of the first batch
    // (newer layouts come in sampled batches only; filtered before drawing seeds, so old flyers don't change).
    const firstTemplates = templates.filter((t) => t.inFirstBatch !== false);
    const hasLogo = !!(input.show.bandLogoId && input.assets[input.show.bandLogoId]);
    const every: Recipe[] = [];
    for (const photoId of photos) {
      for (const template of firstTemplates) {
        const seed = Math.floor(rng() * 2 ** 31);
        const finish = template.id === 'poster' ? posterFinish : undefined;
        const picked: Recipe = { templateId: template.id, photoId, seed, style: pickStyle(template, input.assets[photoId], input.fontPairs, rngFrom(seed), hasLogo, { finish, duotone: false }) };
        // Without colour/B&W twins every flyer comes in colour: a B&W pick would otherwise have no colour
        // version at all (user, 2026-12-14: "you are still rendering bw versions, and not the color versions").
        const r = !input.alsoBlackAndWhite && picked.style.treatment === 'bw' ? deriveRecipe(picked, { treatment: 'color' }) : picked;
        const versions = [r];
        if (input.alsoWithoutBandName) versions.push(deriveRecipe(r, { hideBandName: true, useLogo: false }));
        // Tied top colours: every colour version also with the two colours exchanged (no B&W twin of it: same look).
        const second = input.secondColour ? versions.flatMap((v) => secondColourOf(v, template, input.assets[photoId], input.fontPairs, hasLogo, { finish, duotone: false }) ?? []) : [];
        for (const v of versions) {
          every.push(v);
          const twin = input.alsoBlackAndWhite ? deriveRecipe(v, { treatment: v.style.treatment === 'bw' ? 'color' : 'bw' }) : undefined;
          if (twin) every.push(twin);
          // Light house/editorial colour flyers also get a dark-palette twin (user, 2026-11-21), from whichever is in colour.
          const dark = input.alsoDarkTwin && darkTwin(v.style.treatment === 'color' || !twin ? v : twin, input.assets[photoId]);
          if (dark) every.push(dark);
        }
        for (const v of second) {
          every.push(v);
          const dark = input.alsoDarkTwin && darkTwin(v, input.assets[photoId]);
          if (dark) every.push(dark);
        }
        // Posters of a photo flatter than the frame with 2+ members also get a "zoomed in" version
        // (user, 2026-12-13: "an additional more zoomed in version of 736 and 760, doesn't replace those").
        if (template.id === 'poster' && zoomInWorthIt(input.assets[photoId], template.photoAspect))
          for (const v of versions) {
            every.push(deriveRecipe(v, { zoomIn: true }));
            if (input.alsoBlackAndWhite) every.push(deriveRecipe(v, { zoomIn: true, treatment: v.style.treatment === 'bw' ? 'color' : 'bw' }));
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
    const finish = template.id === 'poster' ? posterFinish : undefined;
    const style = pickStyle(template, input.assets[photoId], input.fontPairs, rngFrom(seed), hasLogo, { neon: true, finish });
    const recipe: Recipe = { templateId: template.id, photoId, seed, style };
    i++;
    const key = recipeKey(recipe);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(recipe);
    const second = input.secondColour ? secondColourOf(recipe, template, input.assets[photoId], input.fontPairs, hasLogo, { neon: true, finish }) : undefined;
    if (second && !seen.has(recipeKey(second))) {
      seen.add(recipeKey(second));
      out.push(second);
    }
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

export const DEFAULT_BATCH: BatchOptions = { twins: true, dark: true, noBand: true, grain: true };
export const batchOptions = (show: ShowInfo): BatchOptions => ({ ...DEFAULT_BATCH, ...show.batch });

/**
 * The first batch: every photo in every fitting layout, plus the versions the show's batch options
 * ask for (without band name when the event name has it, colour/B&W twins, dark twins).
 */
export function firstBatch(show: ShowInfo, assets: Record<string, Asset>, fontPairs: FontPair[], seed: number): Recipe[] {
  const o = batchOptions(show);
  const kit = show.brandKit;
  const planned = planRecipes({
    show,
    assets,
    fontPairs,
    count: 0,
    seed,
    existing: [],
    mode: 'every',
    alsoWithoutBandName: o.noBand && bandInEventName(show),
    alsoBlackAndWhite: o.twins,
    // A brand kit brings its own colours: no dark-palette twins.
    alsoDarkTwin: o.dark && !kit,
    secondColour: o.secondColour !== false && !kit,
    grainPosters: o.grain !== false,
    ...(kit?.onlyLayout ? { templates: TEMPLATES.filter((t) => t.id === kit.templateId) } : {}),
  });
  const recipes = applyLocks(planned, kitLocks(kit));
  return o.portrait916 ? recipes.flatMap((r) => [r, { ...r, format: 'portrait-9x16' as const }]) : recipes;
}

/** Layouts on a plain background that get a dark-palette twin when their background is light. */
const DARK_TWIN_LAYOUTS = ['house', 'editorial'];

/**
 * The dark-palette twin of a light house/editorial colour flyer, as an extra version (user,
 * 2026-11-21: BRAILLE new-photos 57 in the colours of 65). Background = the photo's main colour
 * very dark, white text, the photo's most vivid colour as a bright accent (as lineup/night pick it).
 * Undefined when the flyer doesn't qualify.
 */
/**
 * Whether a poster of this photo gets a "zoomed in" version: the photo is flatter than the frame (so
 * the normal poster zooms out, often with a mirror), it shows 2+ members, and a tighter safe crop exists.
 */
export function zoomInWorthIt(photo: Asset | undefined, frameAspect: number): boolean {
  if (!photo || photo.mirrorOf || photo.aspect >= frameAspect) return false;
  const faces = memberFaces(photo.analysis?.faces, photo);
  return faces.length >= 2 && !!zoomedInCrop(photo.aspect, frameAspect, faces);
}

export function darkTwin(recipe: Recipe, photo: Asset | undefined): Recipe | undefined {
  const st = recipe.style;
  if (!DARK_TWIN_LAYOUTS.includes(recipe.templateId) || st.treatment !== 'color' || st.darkTwin) return undefined;
  if (luminance(st.bg) <= 0.18) return undefined; // already dark
  const colors = photoColors(photo, recipe.style.mainColor);
  const bg = shade(colors[0], 0.1, 0.5);
  const fg = '#ffffff';
  const vivid = [...colors].sort((a, b) => hexToHsl(b).s - hexToHsl(a).s)[0];
  return deriveRecipe(recipe, { bg, fg, accent: readableAccent(vivid, bg, fg), darkTwin: true });
}

/**
 * Sampled batches ("Generate more", "More like this", plan P4): a flyer that still covers a face
 * is swapped for one that doesn't, keeping what the batch locked: `keep: 'photo'` tries the
 * photo's other layouts, `keep: 'template'` tries the layout with other photos. A flyer with
 * no face-free alternative stays (the gallery marks it).
 */
export function avoidCoveredFaces(recipes: Recipe[], input: Pick<PlanInput, 'show' | 'assets' | 'fontPairs' | 'existing'>, env: BuildEnv, keep: 'photo' | 'template'): Recipe[] {
  const covers = (r: Recipe) => coveredFaceArea(buildFlyer(r, input.show, input.assets, env), env.measure) > 0;
  const seen = new Set([...input.existing, ...recipes].map(recipeKey));
  const hasLogo = !!(input.show.bandLogoId && input.assets[input.show.bandLogoId]);
  const fitting = TEMPLATES.filter((t) => !t.applies || t.applies(input.show));
  const photos = input.show.photoIds.filter((id) => input.assets[id] && !(input.show.unusedPhotoIds ?? []).includes(id));
  return recipes.map((r) => {
    if (!covers(r)) return r;
    const options =
      keep === 'photo'
        ? fitting.filter((t) => t.id !== r.templateId).map((t) => ({ template: t, photoId: r.photoId }))
        : photos.filter((id) => id !== r.photoId).map((photoId) => ({ template: getTemplate(r.templateId) ?? TEMPLATES[0], photoId }));
    for (const [i, o] of options.entries()) {
      const seed = (r.seed + 7919 * (i + 1)) % 2 ** 31;
      const alt: Recipe = { templateId: o.template.id, photoId: o.photoId, seed, style: pickStyle(o.template, input.assets[o.photoId], input.fontPairs, rngFrom(seed), hasLogo) };
      if (seen.has(recipeKey(alt)) || covers(alt)) continue;
      seen.add(recipeKey(alt));
      return alt;
    }
    return r;
  });
}

/** Builds the flyer a recipe describes. */
export function buildFlyer(recipe: Recipe, show: ShowInfo, assets: Record<string, Asset>, env: BuildEnv): FlyerDoc {
  const template = getTemplate(recipe.templateId) ?? TEMPLATES[0];
  const artboard = artboardFromPreset(recipe.format ?? env.presetId);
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
    !!a.style.hideBandName === !!b.style.hideBandName &&
    (a.style.finish ?? 'clean') === (b.style.finish ?? 'clean') &&
    (a.style.mirrorFaces ?? '') === (b.style.mirrorFaces ?? '') &&
    !!a.style.zoomIn === !!b.style.zoomIn &&
    (a.style.photoSides ?? '') === (b.style.photoSides ?? '');
  return patches.map((p) => deriveRecipe(recipe, p)).filter((r) => !existing.some((e) => same(e, r)));
}

/** Style choices kept fixed in "Generate more" / "More like this" (gallery lock chips). */
export interface StyleLocks {
  /** Look: colour, B&W, duotone, neon. */
  treatment?: Style['treatment'];
  fontPairId?: string;
  /** Colours: background, text, accent and duotone inks. */
  colors?: Pick<Style, 'bg' | 'fg' | 'accent' | 'duotone'>;
}

/** Applies the locks to freshly planned recipes (layout, photo and seed stay as planned). */
export function applyLocks(recipes: Recipe[], locks: StyleLocks | undefined): Recipe[] {
  if (!locks || (!locks.treatment && !locks.fontPairId && !locks.colors)) return recipes;
  return recipes.map((r) =>
    deriveRecipe(r, {
      ...(locks.treatment ? { treatment: locks.treatment } : {}),
      ...(locks.fontPairId ? { fontPairId: locks.fontPairId } : {}),
      ...(locks.colors ? { ...locks.colors, darkTwin: undefined } : {}),
    }),
  );
}

/**
 * A card dropped on another (gallery drag): the target flyer's layout, seed and style with the
 * dragged flyer's photo. Undefined when it would be the same flyer.
 */
export function photoOnLayout(source: Recipe, target: Recipe): Recipe | undefined {
  if (source.photoId === target.photoId) return undefined;
  return { ...target, photoId: source.photoId };
}

/** The style locks a brand kit implies (its fonts and colours). */
export function kitLocks(kit: BrandKit | undefined): StyleLocks {
  return kit ? { fontPairId: kit.fontPairId, colors: kit.colors } : {};
}

/** A brand kit from a flyer's recipe (◐ → Save as brand kit). */
export function kitFromRecipe(name: string, r: Recipe, footer?: string): BrandKit {
  const st = r.style;
  return { name: name.trim(), fontPairId: st.fontPairId, colors: { bg: st.bg, fg: st.fg, accent: st.accent, duotone: st.duotone }, templateId: r.templateId, ...(footer?.trim() ? { footer: footer.trim() } : {}) };
}

/**
 * An extra "zoomed in" poster that still puts text over a face is dropped: the original version is
 * there anyway, and the bigger faces of the zoomed one leave less room (user, 2026-12-13: BRAILLE
 * 461/463, IMPERIO zoomed in, "hide faces with text").
 */
export function extraCoversFace(recipe: Recipe | null | undefined, doc: FlyerDoc, measure: Measure): boolean {
  return !!recipe?.style.zoomIn && faceOverlaps(doc, measure).length > 0;
}

/**
 * A full-bleed poster of a photo where most of the band has no detected face (2+ faces found, but over
 * half the band outline faceless: more members than faces) is dropped. Its text can't avoid faces nobody
 * detected (user, 2026-12-14: BRAILLE 233–236, punkis 3, "covering a band member face"). Framed layouts
 * (house, night, lineup…) keep the photo; their text sits beside it.
 */
export function posterHidesUnseenMembers(recipe: Recipe | null | undefined, doc: FlyerDoc, measure?: Measure): boolean {
  if (recipe?.templateId !== 'poster') return false;
  const photo = doc.assets[recipe.photoId];
  // Faces the user picked are the members: nothing unseen to guess about.
  if (!photo || photo.analysis?.facesManual) return false;
  const faces = memberFaces(photo.analysis?.faces, photo);
  if (!(faces.length >= 2 && bandFacelessShare(photo, faces) >= 0.5)) return false;
  // Soft faces on (face-detection-plan.md §2.5): the poster's text avoided the faceless members' heads;
  // only a poster whose text still covers one is dropped.
  if (softFacesEnabled() && measure) {
    const soft = softFaces(photo, faces);
    return soft.length > 0 && coveredBoxArea(doc, measure, (a) => (a.id === photo.id ? soft : [])) > 0;
  }
  return true;
}

/** The flyer's main photo cuts off a band member (see `cropCutsFaces`); generated batches skip these. */
export function cutsFaces(doc: Pick<FlyerDoc, 'elements' | 'assets'>): boolean {
  return doc.elements.some((e) => e.type === 'image' && e.bind === 'mainPhoto' && cropCutsFaces(e, doc.assets));
}

/**
 * Why a generated flyer would be dropped for a face reason (a sentence for the user), or undefined.
 * Batches hold these back and ask the user to mark the band's faces first (band-faces-plan.md §3.3b;
 * user 2026-12-14: "ask the user to select band member faces before dropping photos or flyers").
 */
export function faceDropReason(recipe: Recipe | null | undefined, doc: FlyerDoc, measure: Measure): string | undefined {
  for (const e of doc.elements) {
    if (e.type !== 'image' || e.bind !== 'mainPhoto') continue;
    const r = cropCutReason(e, doc.assets);
    if (r) return r;
  }
  if (posterHidesUnseenMembers(recipe, doc, measure)) return "most of the band has no face found, so the poster's text could cover them";
  if (extraCoversFace(recipe, doc, measure)) return 'the zoomed-in version would put text over a face';
  return undefined;
}

// --- Set times (set-times-plan.md) -------------------------------------------------------------

export const SET_TIMES_BACKDROPS = ['plain', 'split'] as const;

/** How many photos a set-times batch made from scratch uses (each in every backdrop). */
export const SET_TIMES_PHOTOS = 3;

/**
 * Set-times images: every backdrop (photo behind the list, plain colour, photo on top) for a few photos,
 * or, `from` a flyer, that flyer's photo, fonts, colours and format, so it sits next to it in a carousel.
 * The 9:16 versions follow the show's 9:16 switch (only from scratch: from a flyer, its format wins).
 * Empty when fewer than two acts have a start time.
 */
export function setTimesRecipes(input: { show: ShowInfo; assets: Record<string, Asset>; fontPairs: FontPair[]; seed: number; from?: Recipe; existing?: Recipe[] }): Recipe[] {
  const { show, assets, fontPairs } = input;
  if (setTimeRows(show).length < 2) return [];
  const rng = rngFrom(input.seed);
  const hasLogo = !!(show.bandLogoId && assets[show.bandLogoId]);
  const unused = new Set(show.unusedPhotoIds ?? []);
  const pool = show.photoIds.filter((id) => assets[id] && !unused.has(id));
  const house = getTemplate('house')!;
  const photos = input.from
    ? [input.from.photoId]
    : [...pool].sort((a, b) => photoWeight(assets[b], pool.map((id) => assets[id]), 1.33, 'poster') - photoWeight(assets[a], pool.map((id) => assets[id]), 1.33, 'poster')).slice(0, SET_TIMES_PHOTOS);
  const seen = new Set((input.existing ?? []).map(recipeKey));
  const out: Recipe[] = [];
  for (const photoId of photos) {
    const photo = assets[photoId];
    for (const backdrop of SET_TIMES_BACKDROPS) {
      const seed = Math.floor(rng() * 2 ** 31);
      const base = input.from?.style ?? pickStyle(house, photo, fontPairs, rngFrom(seed), hasLogo);
      const bg = input.from && input.from.templateId === 'poster' ? '#0d0d0d' : base.bg;
      const fg = textOn(bg);
      // On a colour: a deeper (or lighter) shade of that colour, so title and times never clash with it.
      const tonal = luminance(bg) > 0.35 ? shade(bg, 0.25, 0.75) : shade(bg, 0.78, 0.7);
      const accent = contrast(tonal, bg) >= 3.5 ? tonal : fg;
      const style: Style = { ...base, bg, fg, accent, density: 'full', useLogo: hasLogo, hideBandName: false, darkTwin: undefined, backdrop, placement: 'full', align: 'center' };
      const r: Recipe = { templateId: 'settimes', photoId, seed, style, ...(input.from?.format ? { format: input.from.format } : {}) };
      const versions = !input.from && show.batch?.portrait916 ? [r, { ...r, format: 'portrait-9x16' as const }] : [r];
      for (const v of versions) {
        const key = recipeKey(v);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(v);
      }
    }
  }
  return out;
}

// --- Comunicados (comunicado-plan.md) ------------------------------------------------------------

export const COMUNICADO_BACKDROPS = ['plain', 'photo', 'split'] as const;
/** How many photos a comunicado batch made from scratch uses (each in every backdrop). */
export const COMUNICADO_PHOTOS = 3;

/**
 * Comunicado images: every backdrop (a letter on the show's colour, the photo darkened behind the text, the photo on
 * top) for a few photos, or, `from` a flyer, that flyer's photo, fonts, colours and format. A statement too long for
 * one image gives one recipe per carousel slide. The 9:16 versions follow the show's 9:16 switch (from scratch only).
 * Empty when the show has no statement.
 */
export function comunicadoRecipes(input: { show: ShowInfo; assets: Record<string, Asset>; env: BuildEnv; seed: number; from?: Recipe; existing?: Recipe[] }): Recipe[] {
  const { show, assets, env } = input;
  if (!parseComunicado(show.comunicado ?? '').paragraphs.length) return [];
  const rng = rngFrom(input.seed);
  const hasLogo = !!(show.bandLogoId && assets[show.bandLogoId]);
  const unused = new Set(show.unusedPhotoIds ?? []);
  const pool = show.photoIds.filter((id) => assets[id] && !unused.has(id));
  const house = getTemplate('house')!;
  const photos = input.from
    ? [input.from.photoId]
    : [...pool].sort((a, b) => photoWeight(assets[b], pool.map((id) => assets[id]), 1.33, 'poster') - photoWeight(assets[a], pool.map((id) => assets[id]), 1.33, 'poster')).slice(0, COMUNICADO_PHOTOS);
  const seen = new Set((input.existing ?? []).map(recipeKey));
  const out: Recipe[] = [];
  const slidesOf = (v: Recipe) => comunicadoSlideCount(v, show, assets, env);
  for (const photoId of photos) {
    const photo = assets[photoId];
    for (const backdrop of COMUNICADO_BACKDROPS) {
      const seed = Math.floor(rng() * 2 ** 31);
      const base = input.from?.style ?? pickStyle(house, photo, env.fontPairs, rngFrom(seed), hasLogo);
      const bg = input.from && input.from.templateId === 'poster' ? '#0d0d0d' : base.bg;
      const onPhoto = backdrop === 'photo';
      const fg = onPhoto ? '#ffffff' : textOn(bg);
      // The title and sign-off in a deeper (or lighter) shade of the colour, as on the set-times image.
      const tonal = luminance(bg) > 0.35 ? shade(bg, 0.25, 0.75) : shade(bg, 0.78, 0.7);
      const accent = onPhoto ? '#ffffff' : contrast(tonal, bg) >= 3.5 ? tonal : fg;
      const style: Style = { ...base, bg, fg, accent, density: 'full', useLogo: hasLogo, hideBandName: false, darkTwin: undefined, backdrop, placement: 'full', align: 'center', slide: undefined };
      const r: Recipe = { templateId: 'comunicado', photoId, seed, style, ...(input.from?.format ? { format: input.from.format } : {}) };
      const formats = !input.from && show.batch?.portrait916 ? [r, { ...r, format: 'portrait-9x16' as const }] : [r];
      for (const v of formats) {
        const slides = slidesOf(v);
        // Over the photo the text keeps below the faces; when that leaves too little room (more slides than the
        // plain letter needs), this photo has no photo-behind version.
        if (backdrop === 'photo' && slides > slidesOf({ ...v, style: { ...v.style, backdrop: 'plain' } })) continue;
        for (let k = 0; k < slides; k++) {
          const s: Recipe = k ? { ...v, style: { ...v.style, slide: k } } : v;
          const key = recipeKey(s);
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(s);
        }
      }
    }
  }
  return out;
}

/** How many carousel slides a comunicado recipe takes with the show's current statement. */
export function comunicadoSlideCount(r: Recipe, show: ShowInfo, assets: Record<string, Asset>, env: BuildEnv): number {
  const mark = buildFlyer({ ...r, style: { ...r.style, slide: undefined } }, show, assets, env).elements.find((e) => e.bind === 'comSlide');
  return mark?.type === 'text' ? +mark.text.split('/')[1] : 1;
}

/**
 * After the statement changes, a comunicado carousel can need more or fewer slides than it has. For each set (same
 * recipe but the slide), the missing slides are added after the set's last image, and slides past the new count
 * are dropped unless the user edited or starred them. Sets are left alone when the statement is now empty.
 */
export function resyncComunicadoSlides(
  variants: { id: string; recipe: Recipe | null; edited: boolean; starred: boolean }[],
  show: ShowInfo,
  assets: Record<string, Asset>,
  env: BuildEnv,
): { add: { after: string; recipe: Recipe }[]; drop: string[] } {
  const add: { after: string; recipe: Recipe }[] = [];
  const drop: string[] = [];
  if (!parseComunicado(show.comunicado ?? '').paragraphs.length) return { add, drop };
  const sets = new Map<string, { id: string; recipe: Recipe; keep: boolean }[]>();
  for (const v of variants) {
    if (v.recipe?.templateId !== 'comunicado') continue;
    const key = recipeKey({ ...v.recipe, style: { ...v.recipe.style, slide: undefined } });
    (sets.get(key) ?? sets.set(key, []).get(key)!).push({ id: v.id, recipe: v.recipe, keep: v.edited || v.starred });
  }
  for (const set of sets.values()) {
    const n = comunicadoSlideCount(set[0].recipe, show, assets, env);
    const has = new Set(set.map((m) => m.recipe.style.slide ?? 0));
    const kept = set.filter((m) => (m.recipe.style.slide ?? 0) < n || m.keep);
    for (const m of set) if (!kept.includes(m)) drop.push(m.id);
    const after = (kept.length ? kept : set)[(kept.length ? kept : set).length - 1].id;
    for (let k = 0; k < n; k++) {
      if (has.has(k)) continue;
      const base = set[0].recipe;
      add.push({ after, recipe: k ? { ...base, style: { ...base.style, slide: k } } : { ...base, style: { ...base.style, slide: undefined } } });
    }
  }
  return { add, drop };
}

export const RUNSHEET_STYLES = ['black', 'color'] as const;

/**
 * Plain 3:4 running-order images for the bands, styled like 02 (solid black + white) and 08 (solid
 * bold colour from the show's photo palette + dark ink). User decides later.
 */
export function runsheetRecipes(show: ShowInfo, assets: Record<string, Asset>, fontPairs: FontPair[]): Recipe[] {
  if (!runningOrderRows(show).length) return [];
  const condensed = fontPairs.find((p) => p.kind === 'condensed') ?? fontPairs[0];
  const fontPairId = condensed?.id ?? 'default';
  const unused = new Set(show.unusedPhotoIds ?? []);
  const firstPhoto = show.photoIds.map((id) => assets[id]).find((a) => a && !unused.has(a.id));
  const pal = firstPhoto?.analysis?.palette ?? [];
  const colorBg = pal.length ? shade(pal[0], 0.58, 0.65) : '#4fd47a';
  const colorFg = textOn(colorBg);
  const colorTonal = luminance(colorBg) > 0.35 ? shade(colorBg, 0.22, 0.72) : shade(colorBg, 0.8, 0.7);
  const colorAccent = contrast(colorTonal, colorBg) >= 3.5 ? colorTonal : colorFg;

  return [
    {
      templateId: 'runsheet',
      photoId: '',
      seed: 1,
      format: 'ig-3x4' as const,
      style: {
        treatment: 'bw',
        placement: 'full',
        bg: '#000000',
        fg: '#ffffff',
        accent: '#cccccc',
        duotone: ['#000000', '#ffffff'],
        fontPairId,
        align: 'center',
        density: 'full',
        useLogo: false,
        backdrop: 'black',
      },
    },
    {
      templateId: 'runsheet',
      photoId: '',
      seed: 2,
      format: 'ig-3x4' as const,
      style: {
        treatment: 'color',
        placement: 'full',
        bg: colorBg,
        fg: colorFg,
        accent: colorAccent,
        duotone: ['#111111', '#ffffff'],
        fontPairId,
        align: 'center',
        density: 'full',
        useLogo: false,
        backdrop: 'color',
      },
    },
  ];
}

/** Backwards-compatible single runsheet recipe helper (returns the black 02 style). */
export function runsheetRecipe(show: ShowInfo, fontPairs: FontPair[], assets: Record<string, Asset> = {}): Recipe | null {
  return runsheetRecipes(show, assets, fontPairs)[0] ?? null;
}
