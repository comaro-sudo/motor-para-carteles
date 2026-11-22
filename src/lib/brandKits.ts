/**
 * Brand kits saved on this PC (localStorage of the app). A show keeps a copy of the kit it uses
 * (`show.brandKit`), so projects don't depend on this list.
 */
import type { BrandKit } from '../model/types';

const KEY = 'flyer-engine.brand-kits';

export function loadBrandKits(): BrandKit[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((k) => k && typeof k.name === 'string' && k.colors && k.fontPairId) : [];
  } catch {
    return [];
  }
}

/** Saves (or replaces, by name) a kit. Returns the new list. */
export function saveBrandKit(kit: BrandKit): BrandKit[] {
  const list = [...loadBrandKits().filter((k) => k.name !== kit.name), kit].sort((a, b) => a.name.localeCompare(b.name));
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: the kit still applies to this show */
  }
  return list;
}

export function deleteBrandKit(name: string): BrandKit[] {
  const list = loadBrandKits().filter((k) => k.name !== name);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
  return list;
}
