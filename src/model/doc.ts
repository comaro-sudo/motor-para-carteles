import { artboardFromPreset, DEFAULT_PRESET_ID } from './presets';
import {
  SCHEMA_VERSION,
  type Asset,
  type FlyerDoc,
  type ImageElement,
  type ShowInfo,
  type TextElement,
} from './types';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const emptyShow = (): ShowInfo => ({
  eventName: '',
  presenter: '',
  date: '',
  doorsTime: '',
  showTime: '',
  ageLimit: '',
  venue: '',
  address: '',
  city: '',
  state: '',
  headliner: '',
  headlinerOrigin: '',
  supportLabel: '',
  support: [],
  tickets: '',
  pricePresale: '',
  priceDoor: '',
  mainPhotoId: null,
  photoIds: [],
  logoIds: [],
});

export function newDoc(): FlyerDoc {
  return {
    schemaVersion: SCHEMA_VERSION,
    artboard: artboardFromPreset(DEFAULT_PRESET_ID),
    show: emptyShow(),
    assets: {},
    elements: [],
  };
}

export function makeAsset(src: string, aspect: number, name: string): Asset {
  return { id: uid(), src, aspect, name };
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

export function makeImage(asset: Asset, partial: Partial<ImageElement> = {}): ImageElement {
  return {
    id: uid(),
    type: 'image',
    name: asset.name || 'Image',
    role: 'free',
    x: 0.2,
    y: 0.2,
    w: 0.6,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    assetId: asset.id,
    aspect: asset.aspect,
    ...partial,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** v1 → v2: image `src` moves into `assets`; show info added. */
function migrateV1(raw: any): any {
  const assets: Record<string, Asset> = {};
  const elements = raw.elements.map((el: any) => {
    if (el.type !== 'image' || typeof el.src !== 'string') return el;
    const { src, ...rest } = el;
    const asset = makeAsset(src, el.aspect, el.name ?? 'Image');
    assets[asset.id] = asset;
    return { ...rest, assetId: asset.id };
  });
  return { ...raw, schemaVersion: 2, elements, assets, show: emptyShow() };
}

/** v2 → v3: support acts become {name, origin}; new optional show fields. */
function migrateV2(raw: any): any {
  const old = raw.show ?? {};
  const support = (old.support ?? []).map((a: any) => (typeof a === 'string' ? { name: a, origin: '' } : a));
  return { ...raw, schemaVersion: 3, show: { ...emptyShow(), ...old, support } };
}

/** Parses a .flyer file and upgrades older schema versions. Throws on invalid input. */
export function parseDoc(json: string): FlyerDoc {
  let raw = JSON.parse(json);
  if (!raw || typeof raw !== 'object' || typeof raw.schemaVersion !== 'number') {
    throw new Error('Not a flyer project file.');
  }
  if (raw.schemaVersion > SCHEMA_VERSION) {
    throw new Error(`File was made with a newer version (schema ${raw.schemaVersion}).`);
  }
  if (!raw.artboard || !Array.isArray(raw.elements)) throw new Error('Project file is incomplete.');
  if (raw.schemaVersion < 2) raw = migrateV1(raw);
  if (raw.schemaVersion < 3) raw = migrateV2(raw);
  return raw as FlyerDoc;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Drops assets that nothing references any more. */
export function pruneAssets(doc: FlyerDoc): FlyerDoc {
  const used = new Set<string>([...doc.show.photoIds, ...doc.show.logoIds]);
  if (doc.show.mainPhotoId) used.add(doc.show.mainPhotoId);
  for (const el of doc.elements) if (el.type === 'image') used.add(el.assetId);
  const assets = Object.fromEntries(Object.entries(doc.assets).filter(([id]) => used.has(id)));
  return { ...doc, assets };
}

export const serializeDoc = (doc: FlyerDoc) => JSON.stringify(pruneAssets(doc));
