/**
 * Flyer engine data model.
 *
 * A **project** holds one show (event info), a pool of images, and many
 * **variants**. Each variant is a FlyerDoc produced by a template from a
 * recipe (see plan.md → "Main workflow").
 *
 * Element geometry is stored relative to the artboard so a design can be
 * reflowed onto other formats:
 *   x, w      → fraction of artboard width
 *   y         → fraction of artboard height
 *   fontSize  → fraction of artboard width
 *   letterSpacing, strokeWidth → em (multiples of fontSize)
 * Images keep the aspect of their frame (`aspect` = frame h / w); `crop`
 * picks the part of the source shown in that frame.
 */

/** Project file format version. */
export const SCHEMA_VERSION = 4;

export type Role = 'headliner' | 'support' | 'opener' | 'meta' | 'free';

/**
 * Links an element to a line generated from the show info. Bound elements
 * are refreshed when the info changes. `logo:N` = Nth logo in the strip.
 */
export type Binding =
  | 'mainPhoto'
  | 'presenter'
  | 'eventName'
  | 'ageLimit'
  | 'headliner'
  | 'headlinerOrigin'
  | 'supportLabel'
  | 'support'
  | 'date'
  | 'venue' // venue + time
  | 'address' // address, city, state
  | 'tickets' // ticket platform + prices
  | `photo:${number}`
  | `logo:${number}`;

interface BaseElement {
  id: string;
  name: string;
  role: Role;
  bind?: Binding;
  x: number;
  y: number;
  w: number;
  rotation: number; // degrees, around the top-left corner
  opacity: number; // 0–1
  visible: boolean;
  locked: boolean;
}

export interface TextElement extends BaseElement {
  type: 'text';
  text: string;
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
  fill: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  stroke: string;
  strokeWidth: number;
  /** Horizontal scale of the glyphs (1 = normal). Used to stretch names edge to edge. */
  stretch?: number;
  /** Soft dark drop shadow for legibility over photos. */
  shadow?: boolean;
}

/** Fractions (0–1) of the source image. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageElement extends BaseElement {
  type: 'image';
  assetId: string;
  aspect: number; // frame height / frame width
  crop?: Crop;
  grayscale?: boolean;
  contrast?: number; // -100..100, 0 = unchanged
  /** Map luminance onto [dark, light] colours. */
  duotone?: [string, string];
}

export type FlyerElement = TextElement | ImageElement;

/** Measured once at import; lets templates pick colours and text placement without pixels. */
export interface PhotoAnalysis {
  avg: string; // hex
  palette: string[]; // dominant saturated colours, most common first
  lumaTop: number; // 0–1 average luminance of the top third
  lumaMid: number;
  lumaBottom: number;
}

/**
 * An image used by the project. The pixels live outside the JSON:
 * - desktop: `file` in the project's `<name>.assets/` folder
 * - browser / legacy files: `src` data URL embedded in the JSON
 * At runtime the pixels are held in lib/assets.ts as a Blob URL.
 */
export interface Asset {
  id: string;
  name: string;
  aspect: number; // height / width
  width: number; // px
  height: number;
  mime: string;
  analysis?: PhotoAnalysis;
  file?: string;
  src?: string;
}

export interface Act {
  name: string;
  origin: string; // e.g. "LA", "Perú"; '' if unset
}

/** Everything the Show details dialog asks for. Required: ≥1 photo, date, venue, and main band or event name. */
export interface ShowInfo {
  // Event
  eventName: string;
  presenter: string;
  date: string; // YYYY-MM-DD
  doorsTime: string; // HH:MM (24h), '' if unset
  showTime: string;
  ageLimit: string;
  // Venue
  venue: string;
  address: string;
  city: string;
  state: string;
  // Lineup
  headliner: string;
  headlinerOrigin: string;
  supportLabel: string;
  support: Act[];
  // Tickets
  tickets: string;
  pricePresale: string;
  priceDoor: string;
  // Images (asset ids)
  photoIds: string[]; // pool of main-band photos; the generator picks from these
  logoIds: string[];
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Artboard {
  presetId: string;
  width: number; // full canvas incl. bleed, px
  height: number;
  bleed: number; // px on every side (0 for screen formats)
  safe: Insets; // px measured from the trim edge
  background: string;
}

/** One flyer: what the canvas editor edits and the exporter renders. */
export interface FlyerDoc {
  artboard: Artboard;
  show: ShowInfo;
  assets: Record<string, Asset>;
  elements: FlyerElement[]; // bottom → top
}

// --- Generator ------------------------------------------------------------

export type Treatment = 'color' | 'bw' | 'duotone';
export type Placement = 'full' | 'inset';

/** Visual choices a template is built with. Picked by the generator, stored in the recipe. */
export interface Style {
  treatment: Treatment;
  placement: Placement;
  bg: string; // background colour
  fg: string; // main text colour
  accent: string;
  duotone: [string, string];
  fontPairId: string;
  align: 'left' | 'center';
  /** 'minimal' = band, date, venue, city only; 'full' = every filled-in field. Independent of language/region. */
  density: 'minimal' | 'full';
}

export interface Recipe {
  templateId: string;
  photoId: string;
  seed: number;
  style: Style;
}

export interface Variant {
  id: string;
  /** null = made by hand / imported from an old single-flyer file. */
  recipe: Recipe | null;
  doc: FlyerDoc;
  starred: boolean;
  rejected: boolean;
  /** Changed in the editor; regeneration only refreshes its bound text. */
  edited: boolean;
}

/** What a .flyer file holds (v4). */
export interface ProjectFile {
  schemaVersion: number;
  presetId: string;
  show: ShowInfo;
  assets: Record<string, Asset>;
  variants: {
    id: string;
    recipe: Recipe | null;
    starred: boolean;
    rejected: boolean;
    edited: boolean;
    artboard: Artboard;
    elements: FlyerElement[];
  }[];
}
