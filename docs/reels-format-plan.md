# Optional 9:16 output

Status: **built 2026-11-22**. User-facing name: **9:16 output**. Show details → Versions → "Also as 9:16 (1080×1920)", off by default. The sections below preserve the original design proposal; the implementation uses `show.batch.portrait916`, `recipe.format: 'portrait-9x16'`, and `-9x16` PNG names. A conservative rectangular safe area (x 54…950, y 240…1480) excludes all proposed UI zones without adding a separate zone list. Collapsed cards offer labelled look/format buttons; Variations also offers 3:4 / 9:16. Broader Story/Square/Print generation remains declined.

## What the user gets
- **Show details → Versions:** a new checkbox **"Also as Instagram Reels (9:16)"**, **off by default**. Saved per project (`show.batch.reels`).
- When ticked, the first batch also makes a **9:16 version (1080×1920) of every flyer**, using the same recipe (layout, photo, look, seed) laid out again for the taller frame. Twins, dark versions and grain posters follow the same switches. BRAILLE would go from 688 to about 1,376 flyers, which is why it is off by default.
- **Gallery:** a **Format** filter (3:4 / Reels 9:16), and "Reels" in the card label. With "One card per flyer", the 3:4 and the Reels version of a flyer share one card, with a 3:4 / 9:16 switch next to the Colour / B&W / Dark one.
- **Export:** PNGs at 1080×1920, with `-reels` in the file name.
- Per flyer: ◐ Variations gets a "Format" row (3:4 / Reels), so one flyer can be made in 9:16 without ticking the whole batch.

## What makes a good Reels flyer (the rules)
Instagram puts things over a reel and crops it in places, so the layout must respect three zones on the 1080×1920 frame:
1. **Profile grid crop:** the grid shows a reel as a centred **3:4** crop (1080×1440, 240 px cut at the top and bottom). The band name/logo, date and venue must sit inside that centre area, so the flyer still reads in the grid.
2. **Bottom UI:** the caption, the username and the audio line cover roughly the **bottom 20%** (about 380 px). No text there; the photo can run under it.
3. **Right-hand buttons:** like, comment, share and more sit in a column on the **right ~12%**, in the lower half. No text there either.
4. **Top:** about 120 px for the "Reels" header and camera icon.

So the Reels **safe area** is: x 54…950 (keeping clear of the right-hand buttons in the lower half), y 240…1480 for text (inside the grid crop and above the bottom UI); the photo fills the whole frame.

The existing `story` preset (1080×1920, safe 250 top/bottom) is close, but its safe area doesn't model the grid crop or the right-hand buttons. A new preset **`reels`** gets these insets, plus an extra `uiZones` list (right column, bottom band) that the face/text checks treat like faces: no text over them.

## How the generator does it
- The artboard comes from the recipe's format instead of the project's single preset: `Recipe.format?: 'ig-3x4' | 'reels'` (missing = the project preset, so existing recipes don't change). `buildFlyer` picks `artboardFromPreset(recipe.format ?? env.presetId)`.
- Templates already lay out from the artboard's frame and safe area, so most of the work is choosing frames that fit 9:16:
  - **poster:** the photo fills 9:16 (more crop on wide photos; `_mirrors` companions help, since 9:16 is taller still); text blocks stay inside the safe area; the face, block-overlap and subject checks run as for 3:4, plus the UI zones.
  - **house / editorial / lineup / night:** more vertical room, so the photo frame grows (house, editorial) or the lineup gets bigger type (lineup, night); the layouts already fit text to the frame.
- `firstBatch`: when `batch.reels` is on, every recipe gets a `format: 'reels'` copy (`deriveRecipe` with the new field).
- `recipeKey` and `twinKey` include the format; the gallery facet filters by it.

## Tests
- **Unit:**
  - every template builds a 9:16 flyer with all text inside the Reels safe area and outside the UI zones;
  - no face covered, no overlapping blocks;
  - the key text (band name or logo, date, venue) sits inside the centre 3:4 crop.
- **e2e:**
  - Versions: the Reels box is off by default; ticking it doubles the count;
  - the Reels PNGs are 1080×1920;
  - the format filter works;
  - the BRAILLE e2e writes a Reels review set (`output/reels-<date>/`) for a contact sheet.
- **Visual check with you:** a few BRAILLE photos in each layout at 9:16, with the grid crop and UI zones drawn on top as an overlay (a review aid only, never exported).

## Open questions (defaults chosen)
- The safe-zone sizes above are typical values for the Reels UI. Instagram changes them from time to time, so they live in one place (the `reels` preset) and are easy to adjust.
- Reels for every layout, or posters only? Default: every layout (it's off by default anyway).
- Should the Reels version be a separate file in the export folder only, or also a separate card? Default: same card, with the 3:4 / 9:16 switch when "One card per flyer" is on, and separate cards otherwise.
