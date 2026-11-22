# Plan: subtle black outline on white logos over light photos

Status: **built 2026-11-21** (see done.md). Planned the same day. User decision 2026-11-21: **subtler**: trigger 0.6, black at **40%**, white logos only (no mirror case).

## The request
"When a white logo is over light images, make a very subtle black outline for the logo." (user, 2026-11-21)

Today, white **text** always gets a very thin black outline (`withSubtleOutline`: 2.5% of the letter size, at least 1.2 px). The **band logo** gets nothing. It is an image element recoloured by the `Tint` filter (`tint: { color, key }`). Over a bright sky or a white wall, a white logo loses its edges. The fine spikes of the BRAILLE logo disappear first.

## Rule (becomes an engine default)
A logo gets the outline when **all** of these hold:
1. It is recoloured white or near-white: `luminance(tint.color) >= 0.75`, the same test as for text.
2. It sits over a photo, not a plain background. Today that is only the poster (`placeHead` → `logoHeadline`); later, any full-bleed layout.
3. The photo behind it is light somewhere. Measure the logo's box in 4 slices, as `textPerBox` does: brightness after the treatment and the levels. Trigger if **any** slice is above **0.6**. A logo that is half over sky and half over a dark building still needs its sky half outlined, and the outline is invisible over the dark half anyway.

White logos over dark photos stay as they are, and so do logos on plain backgrounds (house, editorial, night). The outline is decided per flyer at build time, so every variant (B&W, duotone, dark twin) checks its own photo.

Not included unless you ask: the mirror case (a black logo over a dark photo getting a white outline), and sponsor logos in the logo strip.

## How it looks ("very subtle")
- **Thickness:** 0.5% of the logo's height on the flyer, at least 1 px and at most 3 px. On the 1080×1440 poster a 300 px-tall logo gets about 1.5 px. That is thinner, relative to size, than the text outline: logos have finer details (spikes, serifs) and a 2.5% outline would fill them in.
- **Colour and strength:** black at **40%** opacity (user: "subtler"), with a 1 px soft edge. It should read as a separation, not a visible border.
- **Shape:** a true outline that follows the logo's shape (alpha dilation), not a drop shadow, so it matches the text outline. The outline is the shape grown outward. The white logo stays the same size, drawn on top.

## Data model (`src/model/types.ts`)
`ImageElement` gets an optional field:
```ts
/** Thin outline around a tinted logo's shape (user 2026-11-21: white logo over light photos). */
outline?: { color: string; width: number; opacity: number }; // width: fraction of the element's width
```
Optional, so there is no migration. Older files render as before. Add it to `docs/file-format.md`.

## Where the decision is made (`src/model/`)
- New pure helper in `templates/common.ts`:
  `logoOutlineFor(ctx, logoEl, photoEl): ImageElement['outline'] | undefined`.
  It reuses the slice measurement of `textPerBox`; move that measuring into a shared `behindBox(ctx, photoEl, rect)` that both use.
- `poster.ts`: after `textPerBox`, run the same pass over logo elements (`bind === 'headliner'` with a `tint`): set `outline` when the rule holds. The logo can't be moved there, so this happens after layout and doesn't change any layout choice.
- Constants next to the text ones: `LOGO_OUTLINE_EM = 0.005`, `LOGO_OUTLINE_MIN_PX = 1`, `LOGO_OUTLINE_MAX_PX = 3`, `LOGO_OUTLINE_OPACITY = 0.4`, `LIGHT_BEHIND = 0.6`.

## Rendering (`src/canvas/attrs.ts`, `render.ts`, `ElementNode.tsx`)
- Konva filters only see the cached canvas, which is exactly the logo's box. The logo's crop is tight (`analysis.content`), so an outline growing outward would be cut off at the edges. Fix: cache with padding, `node.cache({ offset: outlinePx + 2, pixelRatio })`, in both the offscreen renderer and the editor.
- New filter `Outline`, run after `Tint`:
  1. take the alpha of the tinted logo;
  2. dilate it by the outline radius (a separable max filter, or a distance threshold for 1–3 px);
  3. soften by 1 px;
  4. composite: outline colour × dilated alpha × opacity **under** the logo (`out = logo over outline`).
  Attributes: `outlineColor`, `outlineWidth` (px), `outlineOpacity`.
- `isFiltered` includes `outline`. The editor's re-cache dependency list adds the three values.
- Performance: one extra pass over the logo pixels per render, which is negligible next to the photo filters.

## Gallery and editor
- Ranking (`scoreVariant`): no change, since only text legibility is scored. Optionally later, treat a white logo over a light background with no outline as lower legibility.
- Inspector: for a tinted image, an "Outline" checkbox with the same default, so the user can turn it off or on by hand. This is the only UI.
- A flyer edited by the user keeps its outline setting on "Re-do layout" only if the user changed it (same rule as other edited properties).

## Tests
- **Unit** (`__tests__/`):
  - a poster with a white logo over a photo whose grid is bright behind the logo gets `outline`;
  - the same over a dark grid does not;
  - a black logo (light photo → black tint) does not;
  - a half-bright, half-dark background does;
  - house/editorial/night logos never do;
  - the thickness is clamped to 1–3 px.
- **Render** (e2e, generator): render a document with a white tinted logo over a white rectangle. Assert that the pixels just outside the logo's edge are darker than the background and that the logo's own pixels stay white, and that nothing is clipped at the box edge (padding works).
- **BRAILLE e2e:** count posters with an outlined logo and print it in the log. Visual check on the sky photos: BRAILLE 2026-11-21 new photos, posters 25–28 and 73–76, white logo over the buildings and sky.
- Before finishing: `npm run build`, `npm test`, `npm run test:e2e`, `npm run test:e2e:braille` (look at the output), `cargo test --lib`.

## Docs to update when built
`generator.md` ("Treatments and text colour" section), `file-format.md`, `todo.md` → `done.md`.

## Open questions (sensible defaults chosen; say if you want otherwise)
- Trigger brightness 0.6 for "light images". It could be lower (0.5) to outline more often.
- Opacity 60%. "Very subtle" might mean 40%.
- Also do the mirror case (black logo over dark photos → subtle white outline)? Not planned.
