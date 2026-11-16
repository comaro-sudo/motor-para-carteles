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

/** Single PNG via a save dialog. Returns the saved file name, or null if cancelled. */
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

/** Reads one image of the open project (desktop). */
export async function readProjectAsset(name: string, mime: string): Promise<Blob> {
  const buf = await invoke<ArrayBuffer>('read_project_asset', { name });
  return new Blob([buf], { type: mime });
}

export async function newProject(): Promise<void> {
  if (inTauri) await invoke('new_project');
}
