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
