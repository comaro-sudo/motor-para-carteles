import { create } from 'zustand';

export type ShowDialogMode = 'create' | 'edit';

interface UiState {
  showDialog: ShowDialogMode | null;
  /** Editor: outline the faces found in the photos. */
  showFaces: boolean;
  setShowFaces: (v: boolean) => void;
  /** Editor: drag a box to mark a face the detector missed; ✕ on a face box removes it. */
  faceMode: boolean;
  setFaceMode: (v: boolean) => void;
  /** Snap guide lines while dragging (artboard px). */
  guides: { xs: number[]; ys: number[] };
  setGuides: (g: { xs: number[]; ys: number[] }) => void;
  /** Editor view: zoom relative to "fit" (1 = fit) and pan offset (screen px). */
  view: { zoom: number; panX: number; panY: number };
  setView: (v: Partial<{ zoom: number; panX: number; panY: number }>) => void;
  /** The text layer being typed into on the canvas (double-click), or null. */
  editingTextId: string | null;
  setEditingTextId: (id: string | null) => void;
  openShowDialog: (mode: ShowDialogMode) => void;
  closeShowDialog: () => void;
}

export const useUi = create<UiState>((set) => ({
  showDialog: null,
  showFaces: false,
  setShowFaces: (v) => set({ showFaces: v }),
  guides: { xs: [], ys: [] },
  setGuides: (guides) => set({ guides }),
  view: { zoom: 1, panX: 0, panY: 0 },
  setView: (v) => set((s) => ({ view: { ...s.view, ...v } })),
  editingTextId: null,
  setEditingTextId: (editingTextId) => set({ editingTextId }),
  faceMode: false,
  setFaceMode: (v) => set({ faceMode: v, ...(v ? { showFaces: true } : {}) }),
  openShowDialog: (mode) => set({ showDialog: mode }),
  closeShowDialog: () => set({ showDialog: null }),
}));
