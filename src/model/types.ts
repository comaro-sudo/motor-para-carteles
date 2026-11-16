/**
 * Flyer document model.
 *
 * Geometry is stored relative to the artboard so a design can be reflowed
 * onto other formats later (see plan.md, Phase 2):
 *   x, w      → fraction of artboard width
 *   y         → fraction of artboard height
 *   fontSize  → fraction of artboard width
 *   letterSpacing, strokeWidth → em (multiples of fontSize)
 * Images keep their aspect ratio, so only `w` is stored (height = w * aspect).
 */

export const SCHEMA_VERSION = 3;

export type Role = 'headliner' | 'support' | 'opener' | 'meta' | 'free';

/**
 * Links an element to a line generated from the show info. Bound elements are
 * created by the Show details dialog and refreshed when the info changes.
 * `photo:N` = Nth additional photo, `logo:N` = Nth logo in the strip.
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
}

export interface ImageElement extends BaseElement {
  type: 'image';
  assetId: string;
  aspect: number; // natural height / natural width
  grayscale?: boolean;
  contrast?: number; // -100..100, 0 = unchanged
}

export type FlyerElement = TextElement | ImageElement;

/** An embedded image. Shared by elements and show info; unused ones are pruned on save. */
export interface Asset {
  id: string;
  name: string;
  src: string; // data URL (keeps .flyer files self-contained)
  aspect: number;
}

export interface Act {
  name: string;
  origin: string; // e.g. "LA", "Perú", "Mexicali, B.C.N."; '' if unset
}

/** Everything the Show details dialog asks for. Only mainPhotoId, date, venue and headliner are required. */
export interface ShowInfo {
  // Event
  eventName: string; // tour / event / series name
  presenter: string; // "Negative Days" → "NEGATIVE DAYS PRESENTA"
  date: string; // YYYY-MM-DD
  doorsTime: string; // HH:MM (24h), '' if unset
  showTime: string;
  ageLimit: string; // "+18", "TODAS LAS EDADES", …
  // Venue
  venue: string;
  address: string;
  city: string;
  state: string;
  // Lineup
  headliner: string;
  headlinerOrigin: string;
  supportLabel: string; // "Invitados especiales", "Junto a", …
  support: Act[];
  // Tickets
  tickets: string; // platform or URL
  pricePresale: string; // free text, e.g. "$150"
  priceDoor: string;
  // Images (asset ids)
  mainPhotoId: string | null;
  photoIds: string[];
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

export interface FlyerDoc {
  schemaVersion: number;
  artboard: Artboard;
  show: ShowInfo;
  assets: Record<string, Asset>;
  elements: FlyerElement[]; // bottom → top
}
