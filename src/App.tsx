import { useEffect, useState } from 'react';
import './App.css';
import { FlyerStage } from './canvas/FlyerStage';
import { Gallery } from './components/Gallery';
import { Inspector } from './components/Inspector';
import { LayerPanel } from './components/LayerPanel';
import { ShowDialog } from './components/ShowDialog';
import { FacesDialog } from './components/FacesDialog';
import { Toolbar } from './components/Toolbar';
import { actions, ask, setNotifier } from './lib/actions';
import { useFonts } from './lib/fonts';
import { inTauri, startupProject } from './lib/backend';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useUi } from './store/uiStore';
import { useDoc } from './store/docStore';
import { useProject } from './store/projectStore';

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useUi.getState().showDialog) return; // the dialog handles its own keys
      const s = useDoc.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      // File commands work everywhere.
      if (ctrl && k === 's') return e.preventDefault(), void actions.save(e.shiftKey);
      if (ctrl && k === 'o') return e.preventDefault(), void actions.open();
      if (ctrl && k === 'n') return e.preventDefault(), void actions.newFile();
      const editing = useProject.getState().view === 'editor';
      if (ctrl && k === 'e') return e.preventDefault(), void (editing ? actions.exportPng() : actions.exportStarred());

      if (isTyping(e.target)) return;
      if (!editing) return; // the rest are editor shortcuts

      if (ctrl && k === 'z' && !e.shiftKey) return e.preventDefault(), s.undo();
      if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) return e.preventDefault(), s.redo();
      if (!ctrl && k === 't') return e.preventDefault(), s.addText();
      if (k === 'escape') return s.selectedId ? s.select(null) : actions.backToGallery();

      const id = s.selectedId;
      if (!id) return;
      const el = s.doc.elements.find((x) => x.id === id);
      if (!el) return;

      if (k === 'delete' || k === 'backspace') return e.preventDefault(), s.selectedIds.length > 1 ? s.removeSelected() : s.removeElement(id);
      if (ctrl && k === 'd') return e.preventDefault(), s.duplicateElement(id);
      if (ctrl && e.key === ']') return e.preventDefault(), s.moveElement(id, e.shiftKey ? 'top' : 1);
      if (ctrl && e.key === '[') return e.preventDefault(), s.moveElement(id, e.shiftKey ? 'bottom' : -1);
      if (k === 'enter' && el.type === 'text') {
        e.preventDefault();
        document.getElementById('text-content')?.focus();
        return;
      }

      const arrows: Record<string, [number, number]> = {
        arrowleft: [-1, 0],
        arrowright: [1, 0],
        arrowup: [0, -1],
        arrowdown: [0, 1],
      };
      const d = arrows[k];
      if (d) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const { width, height } = s.doc.artboard;
        // Every selected (unlocked) layer moves together.
        const moving = s.doc.elements.filter((x) => (s.selectedIds.length ? s.selectedIds : [id]).includes(x.id) && !x.locked);
        if (moving.length === 1) s.updateElement(moving[0].id, { x: moving[0].x + (d[0] * step) / width, y: moving[0].y + (d[1] * step) / height }, `${moving[0].id}:nudge`);
        else if (moving.length) s.moveMany(moving.map((x) => ({ id: x.id, x: x.x + (d[0] * step) / width, y: x.y + (d[1] * step) / height })));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Unsaved changes (the project or the flyer open in the editor). */
export const hasUnsavedChanges = () => useProject.getState().dirty || useDoc.getState().dirty;
const CLOSE_MSG = 'You have unsaved changes. Close Flyer Engine without saving?';

/** Ask before the window closes with unsaved changes (desktop: Tauri close request; browser: beforeunload). */
function useCloseGuard() {
  useEffect(() => {
    if (inTauri) {
      let unlisten: (() => void) | undefined;
      void getCurrentWindow()
        .onCloseRequested(async (e) => {
          if (hasUnsavedChanges() && !(await ask(CLOSE_MSG))) e.preventDefault();
        })
        .then((u) => (unlisten = u));
      return () => unlisten?.();
    }
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges()) return;
      e.preventDefault();
      e.returnValue = CLOSE_MSG;
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);
}

export default function App() {
  const initFonts = useFonts((s) => s.init);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);

  useEffect(() => {
    void initFonts();
    setNotifier((msg, kind = 'ok') => setToast({ msg, kind }));
    // Started by double-clicking a .flyer: open it. Otherwise start by asking for the show details.
    void startupProject()
      .catch(() => null)
      .then((res) => {
        if (res) return actions.openStartup(res.name, res.json);
        if (useProject.getState().variants.length === 0) useUi.getState().openShowDialog('create');
      });
    // macOS: double-clicking a .flyer while the app is already open emits flyer://open-file.
    let unlisten: (() => void) | undefined;
    if (inTauri) {
      void import('@tauri-apps/api/event').then(({ listen }) =>
        listen('flyer://open-file', () => {
          void startupProject()
            .catch(() => null)
            .then((res) => res && actions.openStartup(res.name, res.json));
        }).then((fn) => {
          unlisten = fn;
        }),
      );
    }
    return () => {
      unlisten?.();
    };
  }, [initFonts]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [toast]);

  useShortcuts();
  useCloseGuard();
  const view = useProject((s) => s.view);

  return (
    <div className={`app view-${view}`}>
      <Toolbar />
      {view === 'editor' ? (
        <>
          <LayerPanel />
          <main className="canvas-area">
            <FlyerStage />
          </main>
          <Inspector />
        </>
      ) : (
        <Gallery />
      )}
      <ShowDialog />
      <FacesDialog />
      {toast && <div className={`toast ${toast.kind}`}>{toast.msg}</div>}
    </div>
  );
}
