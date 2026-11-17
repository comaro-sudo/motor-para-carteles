import { create } from 'zustand';

export type ShowDialogMode = 'create' | 'edit';

interface UiState {
  showDialog: ShowDialogMode | null;
  /** Editor: outline the faces found in the photos. */
  showFaces: boolean;
  setShowFaces: (v: boolean) => void;
  openShowDialog: (mode: ShowDialogMode) => void;
  closeShowDialog: () => void;
}

export const useUi = create<UiState>((set) => ({
  showDialog: null,
  showFaces: false,
  setShowFaces: (v) => set({ showFaces: v }),
  openShowDialog: (mode) => set({ showDialog: mode }),
  closeShowDialog: () => set({ showDialog: null }),
}));
