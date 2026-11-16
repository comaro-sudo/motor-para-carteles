/**
 * The Flyer Generator: show info + a pool of photos → a batch of different
 * flyers. Pure and deterministic: the same recipe always builds the same flyer.
 *
 * planRecipes()  chooses template × photo × style for N new variants
 * buildFlyer()   turns one recipe into a FlyerDoc
 */
import { shade, textOn, hexToHsl } from './color';
import { findPair, type FontPair } from './fontPairs';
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
  templates?: Template[];
}

const recipeKey = (r: Recipe) =>
  [r.templateId, r.photoId, r.style.treatment, r.style.fontPairId, r.style.bg, r.style.duotone.join(''), r.style.density].join('|');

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

/** Picks the visual style for one variant. */
export function pickStyle(template: Template, photo: Asset | undefined, pairs: FontPair[], rng: () => number): Style {
  const treatment = pickWeighted(rng, template.treatments);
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
  } else {
    bg = rng() < 0.5 ? pickOne(rng, ['#f6f1e7', '#ffffff', '#efece6']) : shade(base, 0.93, 0.35);
    fg = '#1a1a1a';
    accent = shade(base, 0.35, 0.6);
  }
  const align: Style['align'] = template.id === 'poster' && rng() < 0.3 ? 'left' : 'center';
  const density: Style['density'] = rng() < 0.5 ? 'minimal' : 'full';
  return { treatment, placement, bg, fg, accent, duotone, fontPairId, align, density };
}

/**
 * Plans `count` new recipes. Spreads across templates (round-robin) and
 * photos (shuffled round-robin), skipping anything already in `existing`.
 */
export function planRecipes(input: PlanInput): Recipe[] {
  const templates = input.templates ?? TEMPLATES;
  const rng = rngFrom(input.seed);
  const photos = input.show.photoIds.filter((id) => input.assets[id]);
  const seen = new Set(input.existing.map(recipeKey));
  const out: Recipe[] = [];

  const shuffled = [...photos].sort(() => rng() - 0.5);
  const tOffset = Math.floor(rng() * templates.length);
  let attempts = 0;
  let i = 0;
  while (out.length < input.count && attempts < input.count * 30) {
    attempts++;
    const template = input.lock?.templateId
      ? (getTemplate(input.lock.templateId) ?? templates[0])
      : templates[(i + tOffset) % templates.length];
    const photoId = input.lock?.photoId ?? (shuffled.length ? shuffled[Math.floor(i / templates.length) % shuffled.length] : '');
    const seed = Math.floor(rng() * 2 ** 31);
    const style = pickStyle(template, input.assets[photoId], input.fontPairs, rngFrom(seed));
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

/** Builds the flyer a recipe describes. */
export function buildFlyer(recipe: Recipe, show: ShowInfo, assets: Record<string, Asset>, env: BuildEnv): FlyerDoc {
  const template = getTemplate(recipe.templateId) ?? TEMPLATES[0];
  const artboard = artboardFromPreset(env.presetId);
  const fonts = findPair(env.fontPairs, recipe.style.fontPairId);
  const result = template.build({
    artboard,
    show: showForDensity(show, recipe.style.density),
    assets,
    photo: assets[recipe.photoId],
    style: recipe.style,
    fonts,
    measure: env.measure,
    locale: env.locale,
    rng: rngFrom(recipe.seed),
  });
  return { artboard: { ...artboard, background: result.background }, show, assets, elements: result.elements };
}
