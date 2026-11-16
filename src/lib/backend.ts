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

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Returns the saved file name, or null if the user cancelled. */
export async function exportPng(blob: Blob, suggestedName: string): Promise<string | null> {
  if (!inTauri) {
    downloadBlob(blob, suggestedName);
    return suggestedName;
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return invoke<string | null>('export_png', bytes, { headers: { 'x-file-name': suggestedName } });
}

export async function saveProject(json: string, saveAs: boolean): Promise<string | null> {
  if (!inTauri) {
    downloadBlob(new Blob([json], { type: 'application/json' }), 'untitled.flyer');
    return 'untitled.flyer';
  }
  return invoke<string | null>('save_project', { json, saveAs });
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

export async function newProject(): Promise<void> {
  if (inTauri) await invoke('new_project');
}
