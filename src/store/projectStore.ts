/**
 * The open project: one show, its image pool, and the generated variants.
 * The canvas editor (docStore) edits one variant at a time; actions.ts keeps
 * the two in sync (openVariant / backToGallery).
 */
import { create } from 'zustand';
import { emptyShow } from '../model/doc';
import { DEFAULT_FACETS, type GalleryFacets } from '../model/gallery';
import type { StyleLocks } from '../model/generator';
import { DEFAULT_PRESET_ID } from '../model/presets';
import type { Asset, ShowInfo, Variant } from '../model/types';

export type View = 'gallery' | 'editor';
export type GalleryFilter = 'all' | 'starred' | 'rejected';

interface ProjectState {
  presetId: string;
  show: ShowInfo;
  assets: Record<string, Asset>;
  variants: Variant[];
  /** Runtime only: thumbnail data URLs by variant id. */
  thumbs: Record<string, string>;
  view: View;
  editingId: string | null;
  fileName: string | null;
  dirty: boolean;
  busy: string | null; // e.g. "Generating 24 flyers…"
  filter: GalleryFilter;
  /** Gallery filters, twin collapsing, grouping and sort (not saved). */
  facets: GalleryFacets;
  /** Style choices kept fixed in "Generate more" / "More like this" (gallery lock chips; not saved). */
  locks: StyleLocks;
  /** Starring a flyer also makes its variations (other treatments, band-name options). */
  autoVariations: boolean;
  /** Asset ids whose pixels could not be loaded when the project was opened (Relink… finds them). */
  missing: string[];

  set: (patch: Partial<ProjectState>) => void;
  patchVariant: (id: string, patch: Partial<Variant>) => void;
  setThumb: (id: string, url: string) => void;
}

export const initialProject = () => ({
  presetId: DEFAULT_PRESET_ID,
  show: emptyShow(),
  assets: {},
  variants: [],
  thumbs: {},
  view: 'gallery' as View,
  editingId: null,
  fileName: null,
  dirty: false,
  busy: null,
  filter: 'all' as GalleryFilter,
  facets: DEFAULT_FACETS,
  locks: {} as StyleLocks,
  autoVariations: true,
  missing: [] as string[],
});

export const useProject = create<ProjectState>((set) => ({
  ...initialProject(),
  set: (patch) => set(patch),
  patchVariant: (id, patch) =>
    set((s) => ({ variants: s.variants.map((v) => (v.id === id ? { ...v, ...patch } : v)), dirty: true })),
  setThumb: (id, url) => set((s) => ({ thumbs: { ...s.thumbs, [id]: url } })),
}));

export const visibleVariants = (variants: Variant[], filter: GalleryFilter) =>
  variants.filter((v) => (filter === 'rejected' ? v.rejected : !v.rejected && (filter === 'all' || v.starred)));
