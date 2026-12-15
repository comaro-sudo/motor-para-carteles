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
import type { Asset, Recipe, ShowInfo, Variant } from '../model/types';

export type View = 'gallery' | 'editor';

/** A generated flyer kept out of the gallery until the user marks its photo's band faces. */
export interface HeldBack {
  recipe: Recipe;
  photoId: string;
  /** Why it would be dropped, e.g. "a band member would be cut off in this layout". */
  reason: string;
}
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
  /**
   * Flyers held back for a face reason, waiting for the user to mark the band's faces
   * (band-faces-plan.md §3.3b; runtime only). Saving a photo's faces rebuilds its held-back flyers.
   */
  heldBack: HeldBack[];
  /** The user chose "Skip them": the bar hides, a small "Check faces" chip stays while flyers are held back. */
  heldBackDismissed: boolean;
  /** Photo ids the Faces dialog walks through (null = closed). */
  facesQueue: string[] | null;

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
  heldBack: [] as HeldBack[],
  heldBackDismissed: false,
  facesQueue: null as string[] | null,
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
