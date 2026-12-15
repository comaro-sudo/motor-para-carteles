import { artboardFromPreset, DEFAULT_PRESET_ID } from './presets';
import {
  SCHEMA_VERSION,
  type Asset,
  type FlyerDoc,
  type ImageElement,
  type ProjectFile,
  type ShowInfo,
  type TextElement,
  type Variant,
} from './types';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const emptyShow = (): ShowInfo => ({
  eventName: '',
  presenter: '',
  date: '',
  doorsTime: '',
  showTime: '',
  ageLimit: '',
  extras: '',
  venue: '',
  room: '',
  address: '',
  city: '',
  state: '',
  headliner: '',
  headlinerOrigin: '',
  releaseNote: '',
  bandLogoId: null,
  supportLabel: '',
  support: [],
  tickets: '',
  pricePresale: '',
  priceDoor: '',
  freeWithRsvp: false,
  photoIds: [],
  logoIds: [],
});

export function newDoc(presetId = DEFAULT_PRESET_ID): FlyerDoc {
  return { artboard: artboardFromPreset(presetId), show: emptyShow(), assets: {}, elements: [] };
}

/** Metadata-only asset (pixels are registered separately in lib/assets.ts). */
export function makeAsset(partial: Partial<Asset> & Pick<Asset, 'width' | 'height'>): Asset {
  return {
    id: uid(),
    name: 'Image',
    mime: 'image/jpeg',
    aspect: partial.height / partial.width,
    ...partial,
  };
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

/** Asset ids referenced by the show info or by any element. */
export function usedAssetIds(show: ShowInfo, docs: { elements: FlyerDoc['elements'] }[], assets?: Record<string, Asset>): Set<string> {
  const used = new Set<string>([...show.photoIds, ...show.logoIds]);
  if (show.bandLogoId) used.add(show.bandLogoId);
  for (const a of show.support) if (a.logoId) used.add(a.logoId);
  for (const d of docs)
    for (const el of d.elements)
      if (el.type === 'image') {
        used.add(el.assetId);
        if (el.cutout) used.add(el.cutout.maskId);
      }
  // Cut-out masks of the show's photos stay, so the cut-out layout works after reopening.
  if (assets) for (const id of show.photoIds) if (assets[id]?.cutoutId && assets[assets[id].cutoutId!]) used.add(assets[id].cutoutId!);
  // Originals of cleaned copies stay in the project, so Revert works after reopening.
  if (assets) for (const id of [...used]) for (let a = assets[id]; a?.derivedFrom && !used.has(a.derivedFrom); a = assets[a.derivedFrom]) used.add(a.derivedFrom);
  return used;
}

// --- File format -------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */

const mimeOfDataUrl = (src: unknown) =>
  typeof src === 'string' && src.startsWith('data:') ? src.slice(5, src.indexOf(';')) || 'image/png' : 'image/jpeg';

/** Fills fields older files lack. */
function normalizeAsset(a: any): Asset {
  const aspect = typeof a.aspect === 'number' && a.aspect > 0 ? a.aspect : 1;
  const width = typeof a.width === 'number' ? a.width : 1000;
  return {
    ...a,
    aspect,
    width,
    height: typeof a.height === 'number' ? a.height : Math.round(width * aspect),
    mime: a.mime ?? mimeOfDataUrl(a.src),
    name: a.name ?? 'Image',
  };
}

/** v1 → v2: image `src` moves into `assets`. */
function migrateV1(raw: any): any {
  const assets: Record<string, any> = {};
  const elements = raw.elements.map((el: any) => {
    if (el.type !== 'image' || typeof el.src !== 'string') return el;
    const { src, ...rest } = el;
    const id = uid();
    assets[id] = { id, name: el.name ?? 'Image', src, aspect: el.aspect };
    return { ...rest, assetId: id };
  });
  return { ...raw, schemaVersion: 2, elements, assets, show: {} };
}

/** v2 → v3: support acts become {name, origin}. */
function migrateV2(raw: any): any {
  const old = raw.show ?? {};
  const support = (old.support ?? []).map((a: any) => (typeof a === 'string' ? { name: a, origin: '' } : a));
  return { ...raw, schemaVersion: 3, show: { ...old, support } };
}

/** v3 single flyer → v4 project with one (edited) variant; main + extra photos become the pool. */
function migrateV3(raw: any): ProjectFile {
  const old = raw.show ?? {};
  const photoIds = [old.mainPhotoId, ...(old.photoIds ?? [])].filter(Boolean);
  const { mainPhotoId: _drop, ...rest } = old;
  void _drop;
  const show: ShowInfo = { ...emptyShow(), ...rest, photoIds, logoIds: old.logoIds ?? [] };
  return {
    schemaVersion: SCHEMA_VERSION,
    presetId: raw.artboard.presetId ?? DEFAULT_PRESET_ID,
    show,
    assets: raw.assets ?? {},
    variants: [
      {
        id: uid(),
        recipe: null,
        starred: false,
        rejected: false,
        edited: true,
        artboard: raw.artboard,
        elements: raw.elements,
      },
    ],
  };
}

/** Parses any .flyer file version into a v4 project. Throws on invalid input. */
export function parseProject(json: string): ProjectFile {
  let raw = JSON.parse(json);
  if (!raw || typeof raw !== 'object' || typeof raw.schemaVersion !== 'number') {
    throw new Error('Not a flyer project file.');
  }
  if (raw.schemaVersion > SCHEMA_VERSION) {
    throw new Error(`File was made with a newer version (schema ${raw.schemaVersion}).`);
  }
  if (raw.schemaVersion < 4) {
    if (!raw.artboard || !Array.isArray(raw.elements)) throw new Error('Project file is incomplete.');
    if (raw.schemaVersion < 2) raw = migrateV1(raw);
    if (raw.schemaVersion < 3) raw = migrateV2(raw);
    raw = migrateV3(raw);
  }
  if (!raw.show || !Array.isArray(raw.variants)) throw new Error('Project file is incomplete.');
  const assets: Record<string, Asset> = {};
  for (const [id, a] of Object.entries(raw.assets ?? {})) assets[id] = normalizeAsset({ ...(a as any), id });
  return { ...raw, show: { ...emptyShow(), ...raw.show }, assets } as ProjectFile;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Builds the JSON for a project. `ref` decides how each asset's pixels are referenced (file or embedded src). */
export function serializeProject(
  p: { presetId: string; show: ShowInfo; assets: Record<string, Asset>; variants: Variant[]; heldBack?: ProjectFile['heldBack'] },
  ref: (a: Asset) => { file?: string; src?: string },
): string {
  const used = usedAssetIds(p.show, p.variants.map((v) => v.doc), p.assets);
  const assets: Record<string, Asset> = {};
  for (const [id, a] of Object.entries(p.assets)) {
    if (!used.has(id)) continue;
    const { file: _f, src: _s, ...meta } = a;
    void _f;
    void _s;
    assets[id] = { ...meta, ...ref(a) };
  }
  const file: ProjectFile = {
    schemaVersion: SCHEMA_VERSION,
    presetId: p.presetId,
    show: p.show,
    assets,
    variants: p.variants.map((v) => ({
      id: v.id,
      recipe: v.recipe,
      starred: v.starred,
      rejected: v.rejected,
      edited: v.edited,
      artboard: v.doc.artboard,
      elements: v.doc.elements,
    })),
    ...(p.heldBack?.length ? { heldBack: p.heldBack } : {}),
  };
  return JSON.stringify(file);
}

/** File name for an asset inside the project's assets folder. */
export function assetFileName(a: Asset): string {
  const ext =
    { 'image/png': 'png', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/gif': 'gif' }[a.mime] ?? 'jpg';
  return `${a.id}.${ext}`;
}
