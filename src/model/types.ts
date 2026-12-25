import type { Finish } from './effects/grit';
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
  | 'photoSides' // set-times image: blurred copy of the photo behind a narrower main photo
  | 'presenter'
  | 'eventName'
  | 'ageLimit'
  | 'headliner'
  | 'headlinerOrigin'
  | 'releaseNote'
  | 'extras'
  | 'supportLabel'
  | 'support'
  | 'date'
  | 'venue' // venue + time
  | 'address' // address, city, state
  | 'tickets' // ticket platform + prices
  | 'tour' // the other tour dates, one per line
  | 'fansOf' // "for fans of" list of similar bands
  | `photo:${number}`
  | `logo:${number}`
  | `support:${number}` // one act per line
  | `origin:${number}` // that act's city, set smaller in a lighter font
  | 'setTitle' // set-times image: "HORARIOS" / "SET TIMES"
  | `setTime:${number}` // set-times row N (playing order): start time
  | `setAct:${number}` // row N: act name, or the main band's logo
  | `setOrigin:${number}` // row N: the act's city
  | 'runTitle' // bands' running order: "ITINERARIO"
  | 'runSub' // event name subtitle
  | 'runInfo' // date · first start – last end
  | 'runFooter' // venue · address · doors · city
  | 'runNotes' // optional band notes (load-in, backline, soundcheck)
  | 'runHeadTime' // table header: HORARIO
  | 'runHeadAct' // table header: BANDA / BLOQUE
  | 'runHeadLen' // table header: DURACIÓN
  | `runTime:${number}` // running-order row N: time range
  | `runAct:${number}` // running-order row N: act or crew block
  | `runLen:${number}` // running-order row N: duration
  | 'comTitle' // comunicado: its title ("COMUNICADO" when the text has none)
  | `comPara:${number}` // comunicado: paragraph N of the band's text
  | 'comSign' // comunicado: the sign-off ("— BRAILLE")
  | 'comSlide'; // comunicado carousel: "1/2"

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
  /** A shape behind the text: sticker/box label, pill, or starburst badge (FREE, 18+, 2x1). */
  label?: TextLabel;
  /** Text along an arc: −1…1 (negative bends down, like a smile; 0 or missing = straight). */
  arc?: number;
}

export interface TextLabel {
  shape: 'box' | 'pill' | 'starburst';
  fill: string;
  /** Space around the text, as a fraction of the font size. */
  padding: number;
  /** Span the element's full `w` instead of wrapping tightly around the characters (table stripes). */
  fullWidth?: boolean;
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
  /** Saturation change, 0 = unchanged, 1 ≈ twice as saturated (Konva HSL). */
  saturation?: number;
  /** Brightness lift, -1..1 (0 = unchanged). */
  luminance?: number;
  /** Auto-levels (B&W / duotone of dark or flat photos): black and white points 0–1, then gamma (< 1 brightens). */
  levels?: Levels;
  /** Recolour a logo: its shape (from alpha or luminance) filled with one colour. */
  tint?: { color: string; key: LogoKey };
  /** Grit finish on this photo (seeded, so it looks the same every time). */
  finish?: { kind: Exclude<Finish, 'clean'>; seed: number };
  /** Thin outline around a tinted logo's shape (user 2026-11-21: white logo over light photos). Width: fraction of the element's width. */
  outline?: { color: string; width: number; opacity: number };
  /** Background removed: the photo's cut-out mask (asset id) becomes its alpha. */
  cutout?: { maskId: string };
  /** Masking-tape strips over these corners (model/tape.ts); seeded torn ends and angles. */
  tape?: { corners: TapeCorner[]; seed: number };
  /** Virtual 3×3 seamless mirror fill when `crop` extends outside [0, 1]×[0, 1] (docs/plans/mirror/mirror-3x3-plan.md). */
  mirrorPad?: boolean;
  /**
   * Upside-down face copies in the mirrored floor reflection, hidden with a style (mirror-guards-plan.md):
   * boxes in photo coordinates (`floorBlurBoxes`), drawn by `model/effects/mirrorFaces.ts` / Rust `mirror_faces`.
   */
  mirrorFaces?: { boxes: Crop[]; style: MirrorFaceStyle; seed: number };
  /** Drawn heavily blurred and darker (`model/effects/softFill.ts`), as a background for a narrower photo. */
  softFill?: boolean;
}

/** How mirrored floor faces are hidden (user, 2026-12-13): light VHS by default; medium VHS and soft blur as variations. */
export type MirrorFaceStyle = 'vhs-light' | 'vhs-medium' | 'blur-soft';

export type TapeCorner = 'tl' | 'tr' | 'bl' | 'br';

export interface Levels {
  black: number;
  white: number;
  gamma: number;
}

/** How to cut a logo's shape out of its image: transparency, light-on-dark or dark-on-light. */
export type LogoKey = 'alpha' | 'light' | 'dark';

export type FlyerElement = TextElement | ImageElement;

/** Simple facts about one face box, for learning which faces are band members (face-learning-plan.md §2.2). */
export interface FaceFeatures {
  /** Area relative to the biggest face in the photo (0–1). */
  relSize: number;
  /** Share of the box inside the band outline (subject mask), or −1 without a mask. */
  inMask: number;
  /** Centre of the box (fractions of the photo). */
  cx: number;
  cy: number;
  /** Distance from the box to the nearest photo edge (fraction). */
  edge: number;
  /** Faces in the photo (detected + drawn, not counting removed ones). */
  faceCount: number;
}

/** One face as the user labelled it in the Faces dialog. */
export interface FaceLabel {
  box: Crop;
  /** member = band member, other = crowd / poster face, notFace = a detected box the user removed. */
  label: 'member' | 'other' | 'notFace';
  /** detected = the detector found it; drawn = the user added it (the detector missed it). */
  source: 'detected' | 'drawn';
  /** The engine's own guess for a detected face, before the user's choice. */
  guess?: 'member' | 'other';
  /** The detector's score for this box, when it saw it at all (≥ 0.5): a drawn face with a score was a near miss. */
  score?: number;
  features: FaceFeatures;
}

/** Measured once at import; lets templates pick colours and text placement without pixels. */
export interface PhotoAnalysis {
  avg: string; // hex
  palette: string[]; // dominant saturated colours, most common first
  lumaTop: number; // 0–1 average luminance of the top third
  lumaMid: number;
  lumaBottom: number;
  /** What surrounds the image content (used to cut logos out). */
  background?: 'transparent' | 'dark' | 'light';
  /** Bounding box of the content that differs from the background (fractions). */
  content?: Crop;
  /** Luminance (0–1) on a GRID_W × GRID_H grid, row-major: lets layouts measure any area of the photo. */
  grid?: number[];
  /** Image quality signals, used to rank photos in the generator. */
  quality?: PhotoQuality;
  /** Detected faces, fractions of the image, biggest first. Crops aim for these. */
  faces?: Crop[];
  /** The face list was corrected by hand (editor "Mark faces", or the Faces dialog): exactly the band members; never replaced by detection. */
  facesManual?: boolean;
  /**
   * Faces the user marked as NOT band members (crowd, wall posters, album art) in the Faces dialog
   * (band-faces-plan.md). Text ignores them; the 3×3 mirror still hides their copies.
   */
  otherFaces?: Crop[];
  /** What the detector found, kept from the first time the user set the faces (face-learning-plan.md). */
  detectedFaces?: Crop[];
  /** Every detection down to a score of 0.5, with its score (faces = those at the threshold; face-learning-plan.md §2.3). */
  faceCandidates?: { box: Crop; score: number }[];
  /**
   * Faces cut by the photo's edge that only show up when the photo is extended with its mirror image
   * (edge-faces-plan.md). Never members: only their mirrored copies are hidden.
   */
  edgeFaces?: Crop[];
  /**
   * Face fingerprints (SFace on a YuNet-aligned crop; int8 base64, 128 numbers) per face box, to recognise
   * the same person in the show's other photos (face-learning-plan.md §2.1). Local to the project.
   */
  faceIds?: { box: Crop; id: string }[];
  /** The user's latest face choices on this photo as labelled examples (face-learning-plan.md §5.1). */
  faceLabels?: FaceLabel[];
  /** dHash (16 hex digits) for spotting near-duplicate photos. */
  hash?: string;
  /** Which dHash bits noise can't flip (16 hex digits, 1 = reliable); missing on older imports = all reliable. */
  hashMask?: string;
  /** Pixel counts of the palette's hue buckets (same order as `palette`): tells when the top two are tied. */
  paletteCounts?: number[];
  /** Subject mask (24 × 32, row-major, 0–1): how much each cell is the band (u2netp at import). */
  subject?: number[];
  /**
   * Head boxes of the people the pose model (RTMO-s) found, fractions of the image, with the person's score
   * (0.3–1), surest first; [] when it found nobody (model/heads.ts). Sure heads with no face over them count as
   * members whose face isn't visible.
   */
  heads?: Head[];
  /**
   * Instruments found at import (D-FINE small Objects365, 8-bit; model/instruments.ts), surest first. With the
   * heads' hands they say who plays: on crowd photos, people much smaller than the players aren't members.
   */
  instruments?: Instrument[];
}

/** One person found by the pose model: a head box (fractions of the image) and how sure it is. */
export interface Head {
  box: Crop;
  score: number;
  /** Visible wrists (x, y fractions of the image); saved since 2026-12-23. Says who holds an instrument. */
  hands?: [number, number][];
}

/** An instrument found in a photo: kind ('guitar' covers bass, 'mic', 'drum', 'cymbal'…), box, score. */
export interface Instrument {
  kind: string;
  box: Crop;
  score: number;
}

export const GRID_W = 12;
export const GRID_H = 16;

export interface PhotoQuality {
  /** Variance of the Laplacian on a 160 px greyscale copy (higher = sharper). */
  sharpness: number;
  /** Fraction of pixels blown to white (bad). */
  blown: number;
  /** Fraction of pixels crushed to black (normal for stage photos; not penalised). */
  crushed: number;
  /** Average brightness 0–1. */
  mean: number;
  /** 2nd and 98th percentile of brightness (0–1): the photo's real black and white points. */
  levels?: [number, number];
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
  /** Id of this photo's `_mirrors` companion (flipped copies above and below; see model/mirror.ts). */
  mirrorId?: string;
  /** Id of this photo's horizontal `_mirrors_h` companion (flipped copies left and right for wide strips). */
  mirrorHId?: string;
  /** Set on a `_mirrors` / `_mirrors_h` asset: the photo it was made from (it can be rebuilt from it). */
  mirrorOf?: string;
  /** Axis of a mirrored companion: `'v'` (default, 3× tall) or `'h'` (3× wide). */
  mirrorAxis?: 'v' | 'h';
  /** Id of this photo's cut-out mask (320 × 320 grey PNG from u2netp: white = band). */
  cutoutId?: string;
  /** Set on a cut-out mask asset: the photo it belongs to. */
  cutoutOf?: string;
  /** A cleaned copy (image-cleanup-plan.md): the original asset's id, kept for Revert. */
  derivedFrom?: string;
  /** What the clean-up did (shown on the badge). */
  edits?: CleanEdits;
}

/** Automatic clean-up applied to an imported image (image-cleanup-plan.md M1). */
export interface CleanEdits {
  fills?: { box: Crop; method: 'twin' | 'patch' | 'ai'; twinId?: string }[];
  gradientKey?: boolean;
  /** Flat strips cut off the edges (page background, letterbox bars). */
  crop?: Crop;
  /** Instagram grid hover darkening undone. */
  undarken?: boolean;
  /** Boxes still covered by app UI (e.g. the ♥/💬 counts), for a later fill-in. */
  overlays?: Crop[];
  /** Logo background keyed out to transparency (the background colour). */
  key?: string;
}

export interface Act {
  name: string;
  origin: string; // e.g. "LA", "Perú"; '' if unset
  /** Asset id of this act's logo (optional): the logo-wall layout shows it instead of the name. */
  logoId?: string;
  /** Start time of this act's set, "HH:MM" 24 h (set-times / running-order image; optional). */
  start?: string;
  /** End time of this act's set, "HH:MM" 24 h (running-order image; optional). */
  end?: string;
}

/** One row of a pasted running order (acts + stage changes, closing, soundcheck…). */
export interface RunningOrderItem {
  name: string;
  start: string;
  end?: string;
  crew: boolean;
}

/** Everything the Show details dialog asks for. Required: ≥1 photo, date, venue, and main band or event name. */
/** First-batch versions (user rules 2026-11-17/19/21: all on by default; batch-plan.md part A). */
export interface BatchOptions {
  /** Colour ↔ B&W twin of every flyer. */
  twins: boolean;
  /** Dark-palette twin of light house/editorial colour flyers. */
  dark: boolean;
  /** Every flyer also without the band name (only when the event name contains it). */
  noBand: boolean;
  /** Posters use film grain by default (user, 2026-12-03); uncheck for clean (no-grain) posters. */
  grain?: boolean;
  portrait916?: boolean;
  /** Photos whose top two colours are tied: colour flyers in both main colours (on when missing; user 2026-12-12). */
  secondColour?: boolean;
  /**
   * Layouts (template ids) left out of this show's batches, e.g. `['editorial']` for a punk/metal show
   * ("looks too indie", user 2026-12-14). A layout asked for on purpose (a lock, a dragged card) still works.
   */
  skipLayouts?: string[];
}

/** Language for printed flyer copy and date order. Missing or `auto` follows the system language. */
export type FlyerLanguage = 'auto' | 'es-MX' | 'en-US';

export interface DateStyle {
  preset: 'template' | 'dots' | 'plain' | 'long' | 'numeric';
  weekday?: boolean;
  year?: boolean;
  month?: 'short' | 'long';
  separator?: string;
  ordinals?: boolean;
  case?: 'upper' | 'title';
}

/** A saved look reused per show: fonts, colours, optionally one layout, and a footer line. */
export interface BrandKit {
  name: string;
  fontPairId: string;
  colors: Pick<Style, 'bg' | 'fg' | 'accent' | 'duotone'>;
  /** The layout it came from; used only when `onlyLayout` is set. */
  templateId: string;
  onlyLayout?: boolean;
  /** Footer line (tickets, links) put in the show's ticket line when that is empty. */
  footer?: string;
}

/** One more stop of a tour: date, venue, city. */
export interface TourDate {
  date: string; // YYYY-MM-DD
  venue: string;
  city: string;
}

export interface ShowInfo {
  // Event
  eventName: string;
  presenter: string;
  date: string; // YYYY-MM-DD
  doorsTime: string; // HH:MM (24h), '' if unset
  showTime: string;
  ageLimit: string;
  extras?: string;
  // Venue
  venue: string;
  room?: string;
  address: string;
  city: string;
  state: string;
  // Lineup
  headliner: string;
  headlinerOrigin: string;
  /** Start time of the main band's set, "HH:MM" 24 h (set-times / running-order image; optional). */
  headlinerStart?: string;
  /** End time of the main band's set, "HH:MM" 24 h (running-order image; optional). */
  headlinerEnd?: string;
  /** Full pasted running order (acts + crew rows) for the bands' "ITINERARIO" image. */
  runningOrder?: RunningOrderItem[];
  /** Optional production notes for the bands (load-in, backline, soundcheck) on the ITINERARIO image/text. */
  bandNotes?: string;
  /** The band's statement, word for word, for comunicado images (plain text or Markdown; model/comunicado.ts). */
  comunicado?: string;
  releaseNote?: string;
  /** Asset id of the main band's logo; when set, flyers can show it instead of the typed name. */
  bandLogoId: string | null;
  supportLabel: string;
  support: Act[];
  /** Similar, better-known bands: "FOR FANS OF A · B · C" (optional, printed by some layouts). */
  fansOf?: string;
  // Tickets
  tickets: string;
  pricePresale: string;
  priceDoor: string;
  freeWithRsvp?: boolean;
  /** Overrides the system language for printed words and date order; independent of info density. */
  language?: FlyerLanguage;
  dateStyle?: DateStyle;
  // Images (asset ids)
  photoIds: string[]; // pool of main-band photos; the generator picks from these
  logoIds: string[];
  /** Which extra versions the first batch makes (show dialog "Versions"; all on when missing). */
  batch?: BatchOptions;
  /** Photos kept in the pool but not used for new flyers (gallery card → "Don't use this photo"). */
  unusedPhotoIds?: string[];
  /** Find the band's shape in each photo (subject mask, ~2 s per photo) so poster text stays off bodies and instruments. Off by default. */
  findSubject?: boolean;
  /** Brand kit chosen for this show (a copy, so the project works on other PCs too). */
  brandKit?: BrandKit;
  /** More dates of a tour (the main date/venue above is the first stop). */
  tourDates?: TourDate[];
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

export type Treatment = 'color' | 'bw' | 'duotone' | 'neon';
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
  /** Show the band logo instead of the typed name (only when a logo was given). */
  useLogo?: boolean;
  /**
   * No band name at all, neither logo nor text: the event name carries it
   * (e.g. "BRAILLE Y AMIGOS"). Only applies when the show has an event name.
   */
  hideBandName?: boolean;
  /** The dark-palette twin of a light house/editorial flyer (label only; the colours are in bg/fg/accent). */
  darkTwin?: boolean;
  /** Grit finish on the photo (grit-effects-plan.md): clean (none) or grain. Older files may name removed ones (halftone, dither): drawn clean. */
  finish?: Finish;
  /** 2 = the second version of a photo whose top two colours are tied: those two colours exchanged (model/palette.ts). */
  mainColor?: 2;
  /** How mirrored floor faces are hidden; missing = light VHS (the default). A ◐ Variation. */
  mirrorFaces?: MirrorFaceStyle;
  /** The "zoomed in" poster version: tight around the members (`zoomedInCrop`; user, 2026-12-13). */
  zoomIn?: boolean;
  /** Set-times and comunicado images: what is behind the text (band photo darkened, plain colour, or photo on the top part). */
  backdrop?: 'photo' | 'plain' | 'split' | 'dark' | 'paper' | 'black' | 'color';
  /** Set-times image whose photo is narrower than its strip: blurred photo at the sides; missing = the background colour. A ◐ Variation. */
  photoSides?: 'blur';
  /** Comunicado carousel: which slide this image is (0 = first); missing = 0. */
  slide?: number;
}

export interface Recipe {
  format?: 'ig-3x4' | 'portrait-9x16';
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
  /**
   * Flyers of the first batch held back for a face reason, waiting for the user to check the band's faces
   * (band-faces-plan.md §3.3b). Optional; rebuilt from their recipes when the photo's faces are saved.
   */
  heldBack?: { recipe: Recipe; photoId: string; reason: string }[];
}
