/** App-level commands shared by the toolbar and keyboard shortcuts. */
import { renderArtboardPng } from '../canvas/exporter';
import { makeAsset, newDoc, parseDoc, serializeDoc } from '../model/doc';
import { applyShowToDoc, buildShowElements, type LayoutFonts } from '../model/showLayout';
import type { Asset, ShowInfo } from '../model/types';
import { useDoc } from '../store/docStore';
import * as backend from './backend';
import { ensureFamily, useFonts } from './fonts';
import { isImageFile, readImageFile } from './images';
import { measureText } from './measure';
import { useUi } from '../store/uiStore';

type Notify = (msg: string, kind?: 'ok' | 'error') => void;
let notify: Notify = (m) => console.log(m);
export const setNotifier = (fn: Notify) => (notify = fn);

const confirmDiscard = () =>
  !useDoc.getState().dirty || window.confirm('Discard unsaved changes?');

async function run(label: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    notify(`${label} failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
  }
}

export const actions = {
  newFile: () =>
    run('New', async () => {
      if (!confirmDiscard()) return;
      await backend.newProject();
      useDoc.getState().loadDoc(newDoc(), null);
      useUi.getState().openShowDialog('create');
    }),

  open: () =>
    run('Open', async () => {
      if (!confirmDiscard()) return;
      const res = await backend.openProject();
      if (!res) return;
      useDoc.getState().loadDoc(parseDoc(res.json), res.name);
      notify(`Opened ${res.name}`);
    }),

  save: (saveAs = false) =>
    run('Save', async () => {
      const name = await backend.saveProject(serializeDoc(useDoc.getState().doc), saveAs);
      if (!name) return;
      useDoc.getState().markSaved(name);
      notify(`Saved ${name}`);
    }),

  exportPng: () =>
    run('Export', async () => {
      const { doc, fileName } = useDoc.getState();
      await document.fonts.ready;
      const blob = await renderArtboardPng(doc.artboard.width, doc.artboard.height);
      const base = (fileName ?? 'flyer').replace(/\.flyer$/i, '');
      const saved = await backend.exportPng(blob, `${base}-${doc.artboard.presetId}.png`);
      if (saved) notify(`Exported ${saved} (${doc.artboard.width}×${doc.artboard.height})`);
    }),

  addImageFiles: (files: FileList | File[]) =>
    run('Add image', async () => {
      const { addImage, doc } = useDoc.getState();
      for (const file of [...files].filter(isImageFile)) {
        const img = await readImageFile(file);
        const w = 0.6;
        const hFrac = (w * doc.artboard.width * img.aspect) / doc.artboard.height;
        addImage(makeAsset(img.src, img.aspect, img.name), { w, x: (1 - w) / 2, y: Math.max(0, (1 - hFrac) / 2) });
      }
    }),

  /** Writes the show info into the doc and (re)builds the bound layers as one undo step. */
  applyShow: (show: ShowInfo, newAssets: Asset[], relayout: boolean) =>
    run('Show details', async () => {
      const fonts = pickLayoutFonts();
      await Promise.all([ensureFamily(fonts.display.family), ensureFamily(fonts.meta.family)]);
      await document.fonts.ready;
      const { doc, apply } = useDoc.getState();
      const assets = { ...doc.assets };
      for (const a of newAssets) assets[a.id] = a;
      const withAssets = { ...doc, assets };
      const generated = buildShowElements(withAssets, show, fonts, measureText, navigator.language);
      apply(applyShowToDoc(withAssets, show, generated, relayout));
      useDoc.getState().select(null);
    }),
};

// Condensed display faces first: they dominate the reference flyers (docs/flyer-research.md).
const DISPLAY_FONTS = ['Bebas Neue', 'Anton', 'Oswald', 'League Gothic', 'Impact', 'Bahnschrift', 'Arial Black', 'Arial'];

function pickLayoutFonts(): LayoutFonts {
  const names = new Set(useFonts.getState().families.map((f) => f.name));
  const display = DISPLAY_FONTS.find((f) => names.has(f)) ?? 'Impact';
  return {
    display: { family: display, weight: display === 'Arial' ? 700 : 400 },
    meta: { family: names.has('Bahnschrift') ? 'Bahnschrift' : names.has('Arial') || names.size === 0 ? 'Arial' : display, weight: names.has('Bahnschrift') ? 400 : 700 },
  };
}
