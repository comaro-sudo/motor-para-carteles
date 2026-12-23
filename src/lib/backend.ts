/**
 * Thin wrappers over the Tauri commands, with browser fallbacks so the UI
 * also works in `npm run dev` without the desktop shell.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';

export const inTauri = isTauri();

export interface FontFaceInfo {
  id: number;
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  /** Fonts shipped with the app (public/fonts/): loaded from this same-origin URL, not from Rust. */
  url?: string;
}

export async function listFonts(): Promise<FontFaceInfo[]> {
  if (!inTauri) return [];
  return invoke<FontFaceInfo[]>('list_fonts');
}

export async function fontBytes(id: number): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('font_bytes', { id });
}

/** File names must be plain (Rust rejects anything else): keep letters, digits, - _ . space ( ). */
export const safeFileName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._ ()-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-. ]+|[-. ]+$/g, '')
    .slice(0, 120) || 'flyer';

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const raw = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

// --- Export ------------------------------------------------------------------------------

/** Single PNG (or PDF, by the name's extension) via a save dialog. Returns the saved file name, or null if cancelled. */
export async function exportPng(blob: Blob, suggestedName: string): Promise<string | null> {
  const name = safeFileName(suggestedName);
  if (!inTauri) {
    downloadBlob(blob, name);
    return name;
  }
  return invoke<string | null>('export_png', await raw(blob), { headers: { 'x-file-name': name } });
}

/** Asks for a folder for batch export. Returns its name, or null if cancelled. */
export async function pickExportDir(): Promise<string | null> {
  if (!inTauri) return 'Downloads';
  return invoke<string | null>('pick_export_dir');
}

export async function writeExport(blob: Blob, name: string): Promise<void> {
  const safe = safeFileName(name);
  if (!inTauri) return downloadBlob(blob, safe);
  await invoke('write_export', await raw(blob), { headers: { 'x-file-name': safe } });
}

// --- Project files ---------------------------------------------------------------------------

/**
 * Desktop save: choose the target, write the image files it doesn't have yet,
 * then the JSON. Returns the saved file name, or null if cancelled.
 */
export async function saveProjectFiles(
  saveAs: boolean,
  files: { name: string; blob: () => Blob | undefined }[],
  json: string,
): Promise<string | null> {
  const name = await invoke<string | null>('choose_project_path', { saveAs });
  if (!name) return null;
  const present = new Set(await invoke<string[]>('list_project_assets'));
  for (const f of files) {
    if (present.has(f.name)) continue;
    const blob = f.blob();
    if (blob) await invoke('write_project_asset', await raw(blob), { headers: { 'x-file-name': f.name } });
  }
  return invoke<string>('write_project', { json, keep: files.map((f) => f.name) });
}

/** Browser save: one self-contained JSON download. */
export function downloadProject(json: string, name = 'untitled.flyer') {
  downloadBlob(new Blob([json], { type: 'application/json' }), name);
}

export async function openProject(): Promise<{ name: string; json: string } | null> {
  if (!inTauri) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.flyer,application/json';
      input.onchange = async () => {
        const f = input.files?.[0];
        resolve(f ? { name: f.name, json: await f.text() } : null);
      };
      input.click();
    });
  }
  return invoke('open_project');
}

/** The .flyer the desktop app was started with (double-click in Explorer), if any. */
export async function startupProject(): Promise<{ name: string; json: string } | null> {
  if (!inTauri) return null;
  return invoke('startup_project');
}

/** Reads one image of the open project (desktop). */
export async function readProjectAsset(name: string, mime: string): Promise<Blob> {
  const buf = await invoke<ArrayBuffer>('read_project_asset', { name });
  return new Blob([buf], { type: mime });
}

export async function newProject(): Promise<void> {
  if (inTauri) await invoke('new_project');
}

// --- Folder of images (relink missing photos) ---------------------------------------------

export interface FolderImage {
  /** Desktop: index in Rust's `ProjectState::relink_files` (never a path). */
  index?: number;
  name: string;
  size: number;
  read: () => Promise<Blob>;
  /** Pixel size, decoded on demand (for matching renamed files by shape). */
  dimensions: () => Promise<{ w: number; h: number } | null>;
}

const mimeOf = (name: string) =>
  ({ png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' })[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/jpeg';

function withDimensions(f: Omit<FolderImage, 'dimensions'>): FolderImage {
  let dims: Promise<{ w: number; h: number } | null> | null = null;
  return {
    ...f,
    dimensions: () =>
      (dims ??= f
        .read()
        .then(createImageBitmap)
        .then((b) => {
          const d = { w: b.width, h: b.height };
          b.close();
          return d;
        })
        .catch(() => null)),
  };
}

/** Lets the user pick a folder; returns its image files (null if cancelled). */
/**
 * Desktop: the images of the folder this project was started from (remembered by Rust next to the
 * project; P3), for Relink… and "Add new photos from the folder". Null when none is remembered.
 */
export async function rescanSourceFolder(): Promise<FolderImage[] | null> {
  if (!inTauri) return null;
  const list = await invoke<{ index: number; name: string; size: number }[] | null>('rescan_source_folder');
  if (!list) return null;
  return list.map((f) =>
    withDimensions({
      index: f.index,
      name: f.name,
      size: f.size,
      read: async () => new Blob([await invoke<ArrayBuffer>('read_relink_file', { index: f.index })], { type: mimeOf(f.name) }),
    }),
  );
}

export async function pickImageFolder(): Promise<FolderImage[] | null> {
  if (inTauri) {
    const list = await invoke<{ index: number; name: string; size: number }[] | null>('pick_relink_dir');
    if (!list) return null;
    return list.map((f) =>
      withDimensions({
        index: f.index,
        name: f.name,
        size: f.size,
        read: async () => new Blob([await invoke<ArrayBuffer>('read_relink_file', { index: f.index })], { type: mimeOf(f.name) }),
      }),
    );
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.dataset.testid = 'relink-input';
    input.onchange = () => {
      const files = [...(input.files ?? [])].filter((f) => f.type.startsWith('image/'));
      resolve(files.map((f) => withDimensions({ name: f.name, size: f.size, read: async () => f })));
    };
    input.click();
  });
}

export interface SourceFolder {
  folder: string;
  images: FolderImage[];
  texts: { name: string; read: () => Promise<string> }[];
}

/** New project from a folder: its images and text files (null if cancelled). */
export async function pickSourceFolder(): Promise<SourceFolder | null> {
  if (inTauri) {
    type Entry = { index: number; name: string; size: number };
    const r = await invoke<{ folder: string; images: Entry[]; texts: Entry[] } | null>('pick_source_folder');
    if (!r) return null;
    return {
      folder: r.folder,
      images: r.images.map((f) =>
        withDimensions({
          index: f.index,
          name: f.name,
          size: f.size,
          read: async () => new Blob([await invoke<ArrayBuffer>('read_relink_file', { index: f.index })], { type: mimeOf(f.name) }),
        }),
      ),
      texts: r.texts.map((t) => ({ name: t.name, read: () => invoke<string>('read_folder_text', { index: t.index }) })),
    };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.onchange = () => {
      const all = [...(input.files ?? [])].filter((f) => !f.webkitRelativePath || f.webkitRelativePath.split('/').length <= 2);
      const folder = all[0]?.webkitRelativePath?.split('/')[0] ?? 'folder';
      resolve({
        folder,
        images: all.filter((f) => f.type.startsWith('image/')).map((f) => withDimensions({ name: f.name, size: f.size, read: async () => f })),
        texts: all.filter((f) => /\.(txt|md)$/i.test(f.name)).map((f) => ({ name: f.name, read: () => f.text() })),
      });
    };
    input.click();
  });
}

// --- CMYK print PDF (desktop only; src-tauri/src/print.rs) --------------------------------------------------

/** Name of the CMYK print profile in use (the user's, else Windows' SWOP), or null. */
export async function printProfileName(): Promise<string | null> {
  if (!inTauri) return null;
  return invoke<string | null>('print_profile_name');
}

/** "Print profile…": Rust opens the dialog and keeps a copy; returns the profile's name, or null if cancelled. */
export async function choosePrintProfile(): Promise<string | null> {
  return invoke<string | null>('choose_print_profile');
}

/** The flyer PNG → CMYK PDF/X-1a through the save dialog. Returns the file, profile and total ink, or null if cancelled. */
export async function exportCmykPdf(png: Blob, suggestedName: string, bleedPx: number, dpi: number): Promise<{ file: string; profile: string; tac: number } | null> {
  return invoke('export_cmyk_pdf', await raw(png), { headers: { 'x-file-name': safeFileName(suggestedName), 'x-bleed': String(bleedPx), 'x-dpi': String(dpi) } });
}

/** The flyer JPEG → RGB PDF 1.4 through the save dialog (desktop; shares print.rs with CMYK PDF). */
export async function exportRgbPdf(
  jpeg: Uint8Array,
  suggestedName: string,
  width: number,
  height: number,
  bleedPx: number,
  dpi: number,
  title: string,
): Promise<string | null> {
  return invoke<string | null>('export_rgb_pdf', jpeg, {
    headers: {
      'x-file-name': safeFileName(suggestedName),
      'x-width': String(width),
      'x-height': String(height),
      'x-bleed': String(bleedPx),
      'x-dpi': String(dpi),
      'x-title': title,
    },
  });
}

// --- Native photo import & mirrors (desktop only; src-tauri/src/imaging.rs) ---------------------

import type { PhotoAnalysis } from '../model/types';

export interface NativeImportedPhoto {
  index: number;
  token: number;
  width: number;
  height: number;
  mime: string;
  analysis: PhotoAnalysis;
}

export interface NativeMirrorResult {
  token: number;
  width: number;
  height: number;
  mime: string;
  analysis: PhotoAnalysis;
}

/** Desktop: decodes, downscales and analyzes picked-folder images in parallel in Rust (`rayon`). */
export async function importFolderPhotosNative(indices: number[]): Promise<NativeImportedPhoto[]> {
  return invoke<NativeImportedPhoto[]>('import_folder_photos', { indices });
}

/** Desktop: pops binary image bytes cached by `importFolderPhotosNative` or `makeMirrorNative`. */
export async function takeImportedBytes(token: number, mime: string): Promise<Blob> {
  const buf = await invoke<ArrayBuffer>('take_imported_bytes', { token });
  return new Blob([buf], { type: mime });
}

/** Desktop: builds a 3×-tall `_mirrors` companion and its analysis in Rust. */
export async function makeMirrorNative(blob: Blob): Promise<NativeMirrorResult> {
  return invoke<NativeMirrorResult>('make_mirror_native', await raw(blob), {
    headers: { 'x-mime': blob.type || 'image/jpeg' },
  });
}

// --- Native ONNX AI inference (desktop only; src-tauri/src/ai.rs) -------------------------------

export async function aiSubjectBackend(): Promise<'ort-directml' | 'ort-cpu' | null> {
  if (!inTauri) return null;
  return invoke<'ort-directml' | 'ort-cpu' | null>('ai_subject_backend');
}

/** Frees the native u2netp session (about 0.7 GB with DirectML); the next mask loads it again. */
export async function aiReleaseSubject(): Promise<void> {
  if (inTauri) await invoke('ai_release_subject');
}

/** Runs `u2netp.onnx` natively on 320×320 RGBA bytes; returns 320×320 float32 output. */
export async function aiSubjectMask(rgba: Uint8ClampedArray): Promise<Float32Array> {
  const buf = await invoke<ArrayBuffer>('ai_subject_mask', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
  return new Float32Array(buf);
}

/** Runs `ultraface-RFB-320.onnx` natively on 320×240 RGBA bytes; returns `[x1, y1, x2, y2, score]` detections. */
export async function aiUltraface(rgba: Uint8ClampedArray, minScore: number): Promise<[number, number, number, number, number][]> {
  return invoke('ai_ultraface', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    headers: { 'x-min-score': String(minScore) },
  });
}

/** Runs YuNet natively on 640×640 RGBA; returns `[score, x0, y0, … x4, y4]` rows (640 px) scoring over 0.5. */
export async function aiYunet(rgba: Uint8ClampedArray): Promise<number[][]> {
  return invoke('ai_yunet', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
}

/** Runs SFace (int8) natively on a 112×112 RGBA face; returns its 128 numbers. */
export async function aiSface(rgba: Uint8ClampedArray): Promise<Float32Array> {
  return new Float32Array(await invoke<ArrayBuffer>('ai_sface', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength)));
}

/**
 * Runs RTMO-s (8-bit pose model) natively on the 640×640 RGBA input picture with the photo in its top-left
 * `nw × nh`; returns `[n, dets (n×5), keypoints (n×17×3)]` in input px (model/heads.ts makes the head boxes).
 */
export async function aiRtmo(rgba: Uint8ClampedArray, nw: number, nh: number): Promise<Float32Array> {
  const buf = await invoke<ArrayBuffer>('ai_rtmo', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    headers: { 'x-nw': String(nw), 'x-nh': String(nh) },
  });
  return new Float32Array(buf);
}

/**
 * Runs the instrument model (D-FINE small Objects365, 8-bit) natively on the 640×640 stretched RGBA picture;
 * returns `[q, c, logits (q×c), boxes (q×4)]` as float32.
 */
export async function aiDfine(rgba: Uint8ClampedArray): Promise<Float32Array> {
  const buf = await invoke<ArrayBuffer>('ai_dfine', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
  return new Float32Array(buf);
}

/** Lets go of the native pose and instrument models (about 80 + 90 MB) when no photo is waiting. */
export async function aiReleasePose(): Promise<void> {
  await invoke('ai_release_pose');
}

/** Runs `ppocr-det.onnx` natively on `w × h` RGBA bytes; returns float32 probability map. */
export async function aiPpocrDet(rgba: Uint8ClampedArray, width: number, height: number): Promise<Float32Array> {
  const buf = await invoke<ArrayBuffer>('ai_ppocr_det', new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    headers: { 'x-width': String(width), 'x-height': String(height) },
  });
  return new Float32Array(buf);
}

/** Runs `migan-pipeline-v2.onnx` natively on RGBA + mask bytes; returns filled RGBA bytes. */
export async function aiMiganInpaint(rgba: Uint8ClampedArray, mask: Uint8Array, width: number, height: number): Promise<Uint8ClampedArray> {
  const body = new Uint8Array(rgba.byteLength + mask.byteLength);
  body.set(rgba, 0);
  body.set(mask, rgba.byteLength);
  const buf = await invoke<ArrayBuffer>('ai_migan_inpaint', body, {
    headers: { 'x-width': String(width), 'x-height': String(height) },
  });
  return new Uint8ClampedArray(buf);
}

// --- Native parallel gallery thumbnails (desktop only; src-tauri/src/thumbs.rs) -----------------

import type { FlyerDoc } from '../model/types';

const thumbUploaded = new Set<string>();

export async function thumbCacheAsset(id: string, blob: Blob): Promise<void> {
  if (!inTauri || thumbUploaded.has(id)) return;
  await invoke('thumb_cache_asset', await raw(blob), { headers: { 'x-asset-id': id } });
  thumbUploaded.add(id);
}

export async function thumbClearCache(): Promise<void> {
  thumbUploaded.clear();
  if (!inTauri) return;
  await invoke('thumb_clear_cache');
}

export async function renderThumbsBatchNative(docs: FlyerDoc[], width = 320): Promise<(string | null)[]> {
  return invoke<(string | null)[]>('render_thumbs_batch', {
    docs: docs.map((d) => ({ artboard: d.artboard, elements: d.elements })),
    width,
  });
}

// --- Native parallel full-res batch PNG export (desktop only; src-tauri/src/thumbs.rs) ----------

export async function exportCacheAsset(id: string, blob: Blob): Promise<boolean> {
  if (!inTauri) return false;
  return invoke<boolean>('export_cache_asset', await raw(blob), { headers: { 'x-asset-id': id } });
}

export async function exportClearCache(): Promise<void> {
  if (!inTauri) return;
  await invoke('export_clear_cache');
}

export async function exportBatchPngsNative(items: { fileName: string; doc: FlyerDoc }[]): Promise<number[]> {
  return invoke<number[]>('export_batch_pngs', {
    items: items.map((it) => ({
      fileName: safeFileName(it.fileName),
      doc: { artboard: it.doc.artboard, elements: it.doc.elements },
    })),
  });
}
