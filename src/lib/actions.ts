/** App-level commands shared by the toolbar and keyboard shortcuts. */
import { renderArtboardPng } from '../canvas/exporter';
import { newDoc, parseDoc, serializeDoc } from '../model/doc';
import { useDoc } from '../store/docStore';
import * as backend from './backend';
import { isImageFile, readImageFile } from './images';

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
        addImage(img.src, img.aspect, { name: img.name, w, x: (1 - w) / 2, y: Math.max(0, (1 - hFrac) / 2) });
      }
    }),
};
