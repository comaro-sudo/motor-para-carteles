/**
 * App-level commands shared by the toolbar, gallery, dialogs and shortcuts.
 * Orchestrates the project store (variants), the editor (docStore), the
 * generator (model/generator.ts), rendering and the backend.
 */
import { renderPng, renderThumbnail } from '../canvas/render';
import { assetFileName, newDoc, parseProject, serializeProject, uid, usedAssetIds } from '../model/doc';
import { resolveFontPairs, type FontPair } from '../model/fontPairs';
import { autoVariations, buildFlyer, deriveRecipe, planRecipes, type BuildEnv } from '../model/generator';
import { applyShowToDoc, headlineOf } from '../model/showLayout';
import type { Asset, FlyerDoc, Recipe, ShowInfo, Style, Variant } from '../model/types';
import { useDoc } from '../store/docStore';
import { initialProject, useProject } from '../store/projectStore';
import { useUi } from '../store/uiStore';
import { blobToDataUrl, clearAssets, dataUrlToBlob, getBlob, importImageFiles, registerBlob } from './assets';
import * as backend from './backend';
import { ensureFamily, familyWeights, useFonts, whenFontsReady } from './fonts';
import { measureText } from './measure';

export const BATCH_SIZE = 24;

/** Seed for a new batch. Tests can pin it (window.__flyerSeed) so a run is reproducible. */
const newSeed = () => (globalThis as { __flyerSeed?: number }).__flyerSeed ?? Date.now() % 2 ** 31;
export const MORE_SIZE = 12;
export const SIMILAR_SIZE = 8;

type Notify = (msg: string, kind?: 'ok' | 'error') => void;
let notify: Notify = (m) => console.log(m);
export const setNotifier = (fn: Notify) => (notify = fn);

async function run(label: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(e);
    notify(`${label} failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
  } finally {
    useProject.getState().set({ busy: null });
  }
}

const busy = (msg: string) => useProject.getState().set({ busy: msg });

// --- Environment for the generator ----------------------------------------------------

async function buildEnv(): Promise<BuildEnv> {
  await whenFontsReady();
  const families = useFonts.getState().families;
  const fontPairs: FontPair[] = resolveFontPairs(
    families.map((f) => ({ name: f.name, weights: f.faces.length ? familyWeights(families, f.name) : [] })),
  );
  // Make sure every family the generator may use is loaded before measuring text.
  await Promise.all(fontPairs.flatMap((p) => [ensureFamily(p.display.family), ensureFamily(p.meta.family), ...(p.note ? [ensureFamily(p.note.family)] : [])]));
  await document.fonts.ready;
  return { presetId: useProject.getState().presetId, fontPairs, measure: measureText, locale: navigator.language };
}

const newVariant = (recipe: Recipe | null, doc: FlyerDoc): Variant => ({
  id: uid(),
  recipe,
  doc,
  starred: false,
  rejected: false,
  edited: false,
});

/** Renders thumbnails one after another (keeps the UI responsive). */
async function refreshThumbs(ids: string[]) {
  for (const id of ids) {
    const v = useProject.getState().variants.find((x) => x.id === id);
    if (!v) continue;
    try {
      useProject.getState().setThumb(id, await renderThumbnail(v.doc));
    } catch (e) {
      console.warn('thumbnail failed', e);
    }
  }
}

/** Creates `count` new variants from recipes and adds them (after `afterId`, or at the end). */
async function addGenerated(recipes: Recipe[], afterId?: string) {
  const env = await buildEnv();
  const { show, assets } = useProject.getState();
  const fresh = recipes.map((r) => newVariant(r, buildFlyer(r, show, assets, env)));
  useProject.setState((s) => {
    const list = [...s.variants];
    const at = afterId ? list.findIndex((v) => v.id === afterId) + 1 : list.length;
    list.splice(at > 0 ? at : list.length, 0, ...fresh);
    return { variants: list, dirty: true };
  });
  await refreshThumbs(fresh.map((v) => v.id));
  return fresh;
}

// --- Editor ⇄ gallery ----------------------------------------------------------------------

/** Copies editor changes back into the variant being edited. */
function syncEditor() {
  const p = useProject.getState();
  if (p.view !== 'editor' || !p.editingId) return;
  const d = useDoc.getState();
  if (d.past.length === 0 && !d.dirty) return;
  p.patchVariant(p.editingId, { doc: d.doc, edited: true });
  useProject.setState((s) => ({ assets: { ...s.assets, ...d.doc.assets } }));
  useDoc.setState({ dirty: false, past: [], future: [] });
}

const confirmDiscard = () => !useProject.getState().dirty && !useDoc.getState().dirty || window.confirm('Discard unsaved changes?');

// --- Show details ------------------------------------------------------------------------------

/** Rebuilds every variant for new show info: untouched ones fully, edited ones only their bound text. */
async function rebuildAll(env: BuildEnv) {
  const { show, assets, variants } = useProject.getState();
  const firstPhoto = show.photoIds[0] ?? '';
  const next = variants.map((v): Variant => {
    if (v.recipe && !v.edited) return { ...v, doc: buildFlyer(v.recipe, show, assets, env) };
    const recipe: Recipe = v.recipe ?? planRecipes({ show, assets, fontPairs: env.fontPairs, count: 1, seed: 1, existing: [], lock: { templateId: 'poster', photoId: firstPhoto } })[0];
    const generated = recipe ? buildFlyer(recipe, show, assets, env).elements : [];
    return { ...v, doc: applyShowToDoc({ ...v.doc, assets }, show, generated, false) };
  });
  useProject.setState({ variants: next, dirty: true });
  await refreshThumbs(next.map((v) => v.id));
}

export const actions = {
  /** Show details dialog submitted. */
  applyShow: (show: ShowInfo, newAssets: Asset[], mode: 'create' | 'edit') =>
    run('Show details', async () => {
      syncEditor();
      const assets = { ...useProject.getState().assets };
      for (const a of newAssets) assets[a.id] = a;
      useProject.setState({ show, assets, dirty: true });
      const generatedCount = useProject.getState().variants.filter((v) => v.recipe).length;
      if (mode === 'create' || generatedCount === 0) {
        busy(`Generating every photo in every layout…`);
        useProject.setState({ view: 'gallery', editingId: null, thumbs: {}, variants: useProject.getState().variants.filter((v) => v.edited) });
        const env = await buildEnv();
        // First batch: every photo in every layout that fits the show.
        const recipes = planRecipes({ show, assets, fontPairs: env.fontPairs, count: BATCH_SIZE, seed: newSeed(), existing: [], mode: 'every' });
        const layouts = new Set(recipes.map((r) => r.templateId)).size;
        busy(`Rendering ${recipes.length} flyers (${show.photoIds.length} photos × ${layouts} layouts)…`);
        await addGenerated(recipes);
        notify(`Generated ${recipes.length} flyers: ${show.photoIds.length} photos × ${layouts} layouts`);
      } else {
        busy('Updating flyers…');
        await rebuildAll(await buildEnv());
        const { view, editingId, variants } = useProject.getState();
        if (view === 'editor' && editingId) {
          const v = variants.find((x) => x.id === editingId);
          if (v) useDoc.getState().loadDoc(v.doc, null);
        }
        notify('Flyers updated');
      }
    }),

  generateMore: () =>
    run('Generate', async () => {
      const { show, assets, variants } = useProject.getState();
      if (!show.photoIds.length) {
        useUi.getState().openShowDialog('edit');
        return;
      }
      busy(`Generating ${MORE_SIZE} more…`);
      const env = await buildEnv();
      const existing = variants.flatMap((v) => (v.recipe ? [v.recipe] : []));
      const recipes = planRecipes({ show, assets, fontPairs: env.fontPairs, count: MORE_SIZE, seed: newSeed(), existing });
      await addGenerated(recipes);
    }),

  /** Half keep template + photo (new style), half keep only the template. */
  moreLikeThis: (id: string) =>
    run('More like this', async () => {
      const { show, assets, variants } = useProject.getState();
      const src = variants.find((v) => v.id === id);
      if (!src?.recipe) return;
      busy('Generating similar…');
      const env = await buildEnv();
      const existing = variants.flatMap((v) => (v.recipe ? [v.recipe] : []));
      const half = SIMILAR_SIZE / 2;
      const seed = newSeed();
      const a = planRecipes({ show, assets, fontPairs: env.fontPairs, count: half, seed, existing, lock: { templateId: src.recipe.templateId, photoId: src.recipe.photoId } });
      const b = planRecipes({ show, assets, fontPairs: env.fontPairs, count: half, seed: seed + 1, existing: [...existing, ...a], lock: { templateId: src.recipe.templateId } });
      await addGenerated([...a, ...b], id);
    }),

  /** A variation of one flyer: same layout + photo, some style choices changed (logo, treatment). Inserted next to it. */
  deriveVariant: (id: string, patch: Partial<Style>) =>
    run('Variation', async () => {
      const src = useProject.getState().variants.find((v) => v.id === id);
      if (!src?.recipe) return;
      busy('Making variation…');
      await addGenerated([deriveRecipe(src.recipe, patch)], id);
    }),

  toggleStar: (id: string) => {
    const { variants, show, autoVariations: auto } = useProject.getState();
    const v = variants.find((x) => x.id === id);
    if (!v) return;
    useProject.getState().patchVariant(id, { starred: !v.starred, rejected: false });
    // Starring = "I like this": the engine adds its variations by itself.
    if (!v.starred && auto && v.recipe) {
      const extra = autoVariations(v.recipe, show, variants.flatMap((x) => (x.recipe ? [x.recipe] : [])));
      if (extra.length)
        void run('Variations', async () => {
          busy(`Adding ${extra.length} variations of the starred flyer…`);
          await addGenerated(extra, id);
          notify(`Added ${extra.length} variations next to the starred flyer`);
        });
    }
  },

  toggleReject: (id: string) => {
    const v = useProject.getState().variants.find((x) => x.id === id);
    if (v) useProject.getState().patchVariant(id, { rejected: !v.rejected, starred: false });
  },

  openVariant: (id: string) => {
    syncEditor();
    const v = useProject.getState().variants.find((x) => x.id === id);
    if (!v) return;
    useDoc.getState().loadDoc({ ...v.doc, assets: useProject.getState().assets }, null);
    useProject.setState({ view: 'editor', editingId: id });
  },

  backToGallery: () => {
    const id = useProject.getState().editingId;
    syncEditor();
    useProject.setState({ view: 'gallery', editingId: null });
    if (id) void refreshThumbs([id]);
  },

  /** "Skip" in the first dialog: one blank flyer, straight to the editor. */
  startBlank: () => {
    const v = newVariant(null, newDoc(useProject.getState().presetId));
    v.edited = true;
    useProject.setState((s) => ({ variants: [...s.variants, v] }));
    actions.openVariant(v.id);
  },

  // --- Files -------------------------------------------------------------------------------------

  newFile: () =>
    run('New', async () => {
      if (!confirmDiscard()) return;
      await backend.newProject();
      clearAssets();
      useProject.setState(initialProject());
      useDoc.getState().loadDoc(newDoc(), null);
      useUi.getState().openShowDialog('create');
    }),

  open: () =>
    run('Open', async () => {
      if (!confirmDiscard()) return;
      const res = await backend.openProject();
      if (!res) return;
      busy('Opening…');
      const file = parseProject(res.json);
      clearAssets();
      const missing: string[] = [];
      for (const a of Object.values(file.assets)) {
        try {
          if (a.src) registerBlob(a.id, await dataUrlToBlob(a.src));
          else if (a.file && backend.inTauri) registerBlob(a.id, await backend.readProjectAsset(a.file, a.mime));
          else missing.push(a.name);
        } catch {
          missing.push(a.name);
        }
      }
      const assets = Object.fromEntries(Object.entries(file.assets).map(([id, a]) => [id, { ...a, src: undefined }]));
      const variants: Variant[] = file.variants.map((v) => ({
        id: v.id,
        recipe: v.recipe,
        starred: v.starred,
        rejected: v.rejected,
        edited: v.edited,
        doc: { artboard: v.artboard, elements: v.elements, show: file.show, assets },
      }));
      useProject.setState({ ...initialProject(), presetId: file.presetId, show: file.show, assets, variants, fileName: res.name });
      notify(missing.length ? `Opened ${res.name}, ${missing.length} image(s) missing` : `Opened ${res.name}`, missing.length ? 'error' : 'ok');
      await refreshThumbs(variants.map((v) => v.id));
    }),

  save: (saveAs = false) =>
    run('Save', async () => {
      syncEditor();
      const p = useProject.getState();
      const project = { presetId: p.presetId, show: p.show, assets: p.assets, variants: p.variants };
      let name: string | null;
      if (backend.inTauri) {
        const used = usedAssetIds(p.show, p.variants.map((v) => v.doc));
        const files = Object.values(p.assets)
          .filter((a) => used.has(a.id))
          .map((a) => ({ name: assetFileName(a), blob: () => getBlob(a.id) }));
        const json = serializeProject(project, (a) => ({ file: assetFileName(a) }));
        name = await backend.saveProjectFiles(saveAs, files, json);
      } else {
        const embedded: Record<string, string> = {};
        for (const a of Object.values(p.assets)) {
          const b = getBlob(a.id);
          if (b) embedded[a.id] = await blobToDataUrl(b);
        }
        const json = serializeProject(project, (a) => ({ src: embedded[a.id] }));
        name = p.fileName ?? 'untitled.flyer';
        backend.downloadProject(json, name);
      }
      if (!name) return;
      useProject.setState({ fileName: name, dirty: false });
      notify(`Saved ${name}`);
    }),

  /** Exports the flyer open in the editor (save dialog). */
  exportPng: () =>
    run('Export', async () => {
      syncEditor();
      const doc = useDoc.getState().doc;
      const blob = await renderPng(doc);
      const saved = await backend.exportPng(blob, `${exportBase(doc)}-${doc.artboard.presetId}.png`);
      if (saved) notify(`Exported ${saved} (${doc.artboard.width}×${doc.artboard.height})`);
    }),

  /** Exports starred flyers (or the given ids) into one folder. */
  exportStarred: (ids?: string[]) =>
    run('Export', async () => {
      syncEditor();
      const { variants } = useProject.getState();
      const list = ids ? variants.filter((v) => ids.includes(v.id)) : variants.filter((v) => v.starred && !v.rejected);
      if (!list.length) {
        notify('Star some flyers first (☆ on each card).', 'error');
        return;
      }
      const dir = await backend.pickExportDir();
      if (!dir) return;
      for (const [i, v] of list.entries()) {
        busy(`Exporting ${i + 1}/${list.length}…`);
        await backend.writeExport(await renderPng(v.doc), `${exportBase(v.doc)}-${String(i + 1).padStart(2, '0')}-${v.recipe?.templateId ?? 'custom'}.png`);
      }
      notify(`Exported ${list.length} flyer${list.length > 1 ? 's' : ''} to ${dir}`);
    }),

  /** Adds images to the flyer open in the editor. */
  addImageFiles: (files: FileList | File[]) =>
    run('Add image', async () => {
      const { addImage, doc } = useDoc.getState();
      for (const asset of await importImageFiles(files)) {
        const w = 0.6;
        const hFrac = (w * doc.artboard.width * asset.aspect) / doc.artboard.height;
        addImage(asset, { w, x: (1 - w) / 2, y: Math.max(0, (1 - hFrac) / 2) });
      }
    }),
};

function exportBase(doc: FlyerDoc): string {
  const head = headlineOf(doc.show).text || useProject.getState().fileName?.replace(/\.flyer$/i, '') || 'flyer';
  return [head, doc.show.date].filter(Boolean).join(' ');
}
