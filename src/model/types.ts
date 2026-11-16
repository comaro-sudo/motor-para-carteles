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

export const SCHEMA_VERSION = 1;

export type Role = 'headliner' | 'support' | 'opener' | 'meta' | 'free';

interface BaseElement {
  id: string;
  name: string;
  role: Role;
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
  src: string; // data URL (keeps .flyer files self-contained)
  aspect: number; // natural height / natural width
}

export type FlyerElement = TextElement | ImageElement;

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
  elements: FlyerElement[]; // bottom → top
}
