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
  openShowDialog: (mode: ShowDialogMode) => void;
  closeShowDialog: () => void;
}

export const useUi = create<UiState>((set) => ({
  showDialog: null,
  showFaces: false,
  setShowFaces: (v) => set({ showFaces: v }),
  faceMode: false,
  setFaceMode: (v) => set({ faceMode: v, ...(v ? { showFaces: true } : {}) }),
  openShowDialog: (mode) => set({ showDialog: mode }),
  closeShowDialog: () => set({ showDialog: null }),
}));
