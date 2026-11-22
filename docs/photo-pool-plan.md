# Plan: photo pool controls and the low-resolution warning

Status: **part A built 2026-11-21** (done.md); part B planned. TODO "Next up" items 4 and 5.

## Part A — Remove a photo from the pool, or keep it but "don't use"
**Why:** a photo that suits no flyer (the cluttered BRAILLE drummer shot) can only be removed today in Show details, and the lineup strip keeps picking it because it is the one wide photo.

**What the user gets:**
- **On a gallery card, in a "Photo" menu next to ◐:**
  - **Don't use this photo**: no new flyers from it; existing ones stay, dimmed with a "photo not used" label, until rejected.
  - **Remove photo and its flyers**: removes it from `show.photoIds` and rejects its untouched flyers. Starred or edited flyers stay, with a warning first.
- **In Show details**, each photo thumbnail gets a "not used" toggle.
- **The gallery photo filter** shows "(not used)" after such photos.

**Model:**
- `ShowInfo.unusedPhotoIds?: string[]` (optional; older files = none).
- `planRecipes` skips those photos in every mode.
- Ranking (`scoreVariant`) multiplies by 0.5 for flyers of an unused photo, so they sink when "Best first" is on.

**Tests:**
- unit: planRecipes never picks an unused photo;
- unit: removing keeps starred flyers;
- e2e generator: card menu → don't use → Generate more makes no flyer from that photo.

## Part B — Low-resolution warning
**Why:** Punkis (720 px wide) looks soft printed. The engine already lowers such photos' weight, but says nothing.

**Rule:** compare the photo's pixels with the pixels its frame needs on the flyer at the **chosen preset**. Frame size comes from the main photo element (`w × artboard width`, and the crop's share of the photo). Effective scale = shown source pixels / frame pixels:
- ≥ 1: fine.
- 0.75–1: "a little soft", only mentioned for print presets.
- < 0.75: "will look soft".

For print presets (A5/A4/tabloid at 300 dpi), use the preset's pixel size.

**Where it shows:**
- On the card: a small "⚠ low-res" badge, only when < 0.75, with a tooltip like "Photo is 720 px wide; this frame needs ~1080 px."
- In Show details: next to the photo thumbnail, "720 × 1280: fine for Instagram, soft for print".
- On export (PNG): one notice line if any exported flyer has the badge.

**Model:** pure `photoResolution(doc): { scale: number; needW: number; haveW: number } | undefined` in `photoMetrics.ts`, next to `photoWeight`.

**Tests:**
- unit: Punkis-sized photo on the 1080×1440 poster → badge;
- unit: the same photo in the house frame (smaller) → none;
- unit: print preset → badge;
- e2e: the badge appears for a small fixture photo.

## Docs to update when built
`generator.md` (pool controls), `file-format.md` (`unusedPhotoIds`), `todo.md` → `done.md`.
