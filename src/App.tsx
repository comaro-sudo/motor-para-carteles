import { useEffect, useState } from 'react';
import './App.css';
import { FlyerStage } from './canvas/FlyerStage';
import { Inspector } from './components/Inspector';
import { LayerPanel } from './components/LayerPanel';
import { ShowDialog } from './components/ShowDialog';
import { Toolbar } from './components/Toolbar';
import { actions, setNotifier } from './lib/actions';
import { useFonts } from './lib/fonts';
import { useUi } from './store/uiStore';
import { useDoc } from './store/docStore';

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
      if (ctrl && k === 'e') return e.preventDefault(), void actions.exportPng();

      if (isTyping(e.target)) return;

      if (ctrl && k === 'z' && !e.shiftKey) return e.preventDefault(), s.undo();
      if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) return e.preventDefault(), s.redo();
      if (!ctrl && k === 't') return e.preventDefault(), s.addText();
      if (k === 'escape') return s.select(null);

      const id = s.selectedId;
      if (!id) return;
      const el = s.doc.elements.find((x) => x.id === id);
      if (!el) return;

      if (k === 'delete' || k === 'backspace') return e.preventDefault(), s.removeElement(id);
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
      if (d && !el.locked) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const { width, height } = s.doc.artboard;
        s.updateElement(id, { x: el.x + (d[0] * step) / width, y: el.y + (d[1] * step) / height }, `${id}:nudge`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export default function App() {
  const initFonts = useFonts((s) => s.init);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);

  useEffect(() => {
    void initFonts();
    // Start every new session by asking for the show details.
    if (useDoc.getState().doc.elements.length === 0) useUi.getState().openShowDialog('create');
    setNotifier((msg, kind = 'ok') => setToast({ msg, kind }));
  }, [initFonts]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [toast]);

  useShortcuts();

  return (
    <div className="app">
      <Toolbar />
      <LayerPanel />
      <main className="canvas-area">
        <FlyerStage />
      </main>
      <Inspector />
      <ShowDialog />
      {toast && <div className={`toast ${toast.kind}`}>{toast.msg}</div>}
    </div>
  );
}
