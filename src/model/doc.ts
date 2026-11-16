import { artboardFromPreset, DEFAULT_PRESET_ID } from './presets';
import { SCHEMA_VERSION, type FlyerDoc, type ImageElement, type TextElement } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10);

export function newDoc(): FlyerDoc {
  return { schemaVersion: SCHEMA_VERSION, artboard: artboardFromPreset(DEFAULT_PRESET_ID), elements: [] };
}

export function makeText(partial: Partial<TextElement> = {}): TextElement {
  return {
    id: uid(),
    type: 'text',
    name: 'Text',
    role: 'free',
    x: 0.1,
    y: 0.4,
    w: 0.8,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    text: 'BAND NAME',
    fontFamily: 'Arial',
    fontWeight: 700,
    italic: false,
    fontSize: 0.1,
    fill: '#ffffff',
    align: 'center',
    lineHeight: 1,
    letterSpacing: 0,
    stroke: '#000000',
    strokeWidth: 0,
    ...partial,
  };
}

export function makeImage(src: string, aspect: number, partial: Partial<ImageElement> = {}): ImageElement {
  return {
    id: uid(),
    type: 'image',
    name: 'Image',
    role: 'free',
    x: 0.2,
    y: 0.2,
    w: 0.6,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    src,
    aspect,
    ...partial,
  };
}

/** Parses a .flyer file and upgrades older schema versions. Throws on invalid input. */
export function parseDoc(json: string): FlyerDoc {
  const raw = JSON.parse(json);
  if (!raw || typeof raw !== 'object' || typeof raw.schemaVersion !== 'number') {
    throw new Error('Not a flyer project file.');
  }
  if (raw.schemaVersion > SCHEMA_VERSION) {
    throw new Error(`File was made with a newer version (schema ${raw.schemaVersion}).`);
  }
  // Future migrations: if (raw.schemaVersion < 2) { ... }
  if (!raw.artboard || !Array.isArray(raw.elements)) throw new Error('Project file is incomplete.');
  return raw as FlyerDoc;
}

export const serializeDoc = (doc: FlyerDoc) => JSON.stringify(doc);
