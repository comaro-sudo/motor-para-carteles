import { create } from 'zustand';

export type ShowDialogMode = 'create' | 'edit';

interface UiState {
  showDialog: ShowDialogMode | null;
  openShowDialog: (mode: ShowDialogMode) => void;
  closeShowDialog: () => void;
}

export const useUi = create<UiState>((set) => ({
  showDialog: null,
  openShowDialog: (mode) => set({ showDialog: mode }),
  closeShowDialog: () => set({ showDialog: null }),
}));
