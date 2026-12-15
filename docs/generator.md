# The Flyer Generator

The main workflow: **event info + a pool of main-band photos → a batch of different flyers to choose from.** The code is in `src/model/generator.ts` and `src/model/templates/`, and it's driven by `src/lib/actions.ts`.

## Flow

1. **Show details dialog** (`ShowDialog.tsx`). The user enters the event and drops in any number of band photos (files or a whole folder). Required: ≥1 photo, date, venue, and main band *or* event name.
2. **`actions.applyShow(show, assets, 'create')`** builds the first batch as **every photo in every layout that fits the show** (`planRecipes({ mode: 'every' })`, user decision 2026-11-16). Each flyer also comes **without the band name** when the event name contains it, and every flyer gets a **twin in the other look** next to it: colour/duotone ones a B&W twin (user, 2026-11-17), B&W ones a colour twin (user, 2026-11-19). House and editorial colour flyers with a light background also get a **dark-palette twin** as an extra version (`alsoDarkTwin`, `darkTwin()`, `style.darkTwin`; user, 2026-11-21): background = the photo's main colour very dark, white text, the photo's most vivid colour as the accent (house uses it on the support acts and venue). BRAILLE: 24 photos × 5 layouts × 2 (band name or not) × 2 (twins) = 480 flyers, plus the dark twins, ordered photo by photo. Weak photos are *not* filtered here; they rank lower only in "Generate more" / "more like this" (`mode: 'sample'`). The steps:
   - `buildEnv()`: waits for the font scan, resolves font pairs against installed fonts, and loads those fonts.
   - `planRecipes({ mode: 'every', seed })` makes one recipe per photo × fitting template.
   - `buildFlyer(recipe, show, assets, env)` turns each recipe into a `FlyerDoc`.
   - Thumbnails render one by one (`renderThumbnail`).
3. **Gallery:**
   - star / reject
   - **⟳ More like this**: 4 with the same template + photo and a new style, plus 4 with the same template and any photo, inserted next to the source card
   - **Generate more**: 12 new, never repeating an existing recipe
   - click a card to edit it
4. **Starring** a flyer makes the engine add its variations by itself (other treatments + band-name options; `autoVariations`, toggle in the gallery bar).
5. **◐ Variations** on a card: the same layout, photo and seed with other choices: treatment (Colour / **Neon** / B&W / Duotone) and **Band name: Logo / Text / None** (`deriveRecipe`; None = `hideBandName`, only with an event name, which then carries the band). The new flyer is inserted next to the card.
5. **Export starred** renders each starred flyer at full size into one folder.

## Recipes

```ts
Recipe { templateId, photoId, seed, style: Style }
Style  { treatment: 'color'|'bw'|'duotone', placement: 'full'|'inset', bg, fg, accent,
         duotone: [dark, light], fontPairId, align: 'left'|'center', density: 'minimal'|'full' }
```

- A recipe fully describes a variant. `buildFlyer` is **pure and deterministic**: the same recipe, show and fonts always give the same flyer. Unit tests check this.
- When the show info changes:
  - **untouched variants** are rebuilt from their recipe
  - **edited variants** keep their layout and styling; only the text of their bound layers is replaced (`applyShowToDoc`, using the recipe's fresh output as the source of text)

## Style axes

| Axis | Values | How it's chosen (`pickStyle`) |
|---|---|---|
| Template (sampled batches) | weighted by `template.preference` (learned from the user's favourites: poster 3, house 1.6, lineup 1.2, night 0.6, editorial 0.3), fair-shared |
| Template (first batch) | poster, house, editorial, lineup, night (+ admat with tour dates; grid, collage, promo, centerpiece in sampled batches only, `inFirstBatch: false`) | Round-robin across the templates that **apply** to the show (`template.applies`: lineup needs support acts, night needs an event name), random start |
| Photo crop | — | `coverCrop` aims for the **detected faces** (`analysis.faces`, found at import by a local ONNX face detector); without faces: upper-middle / centre. **The normal crop would cut a member off**: the frame borrows a mirrored edge of the same photo (virtual 3×3 mirror, `mirrorPad`; see below) |
| Photo | any pool photo | **Weighted fair share** per template: `photoWeight` (blur penalty, blown-highlight penalty, fit to `template.photoAspect`) ÷ (times used + 1). In pools of 6+, photos below 45% of the template's best are skipped |
| Treatment | colour / B&W / duotone (+ **neon** via Variations only, so existing seeds keep their results) | Weighted per template (`template.treatments`); **very dark photos (mean brightness < 0.2) always keep their colours** (B&W and duotone turn them near-black) |
| Duotone inks | from the photo's dominant colour, or a classic pair | 50/50; classic pairs: red, green, blue, yellow, purple, newsprint |
| Background | — | Poster: black behind the photo. House: a shade of a photo colour. Editorial: paper white/cream or a very light photo tint |
| Text colour | black or white | House/editorial: best contrast against the background (`textOn`). Poster: from the photo's brightness, top and bottom block separately |
| Font pair | from `fontPairs.ts` | Random among pairs whose kind the template wants; the first installed family in each pair's candidate list is used |
| Alignment | left / centre | Poster: 30% left |
| **Band logo vs typed name** | logo / name | When the show has a band logo, **every** flyer that shows the band name uses it (`style.useLogo`; user, 2026-11-17). The typed name is a variation (◐ menu, or starring). It's trimmed to `analysis.content` and recoloured with `tint` to the template's text colour |
| **Info density** | minimal / full | 50/50. Minimal = band, date, venue, city, support only (`showForDensity`). **Not tied to language/region:** any venue can get a minimal flyer. |

Duplicates are avoided with a key of template + photo + treatment + font pair + background + duotone + density + logo.

## Legibility rules (current)

- On import, each photo gets a 12×16 brightness grid (`analysis.grid`).
- **White text always gets a very thin black outline** (~2.5% of the letter size, min ~1.2 px; `withSubtleOutline`) for contrast over photos (user request 2026-11-16). **Every other text gets an even thinner white outline** (~0.3%, min ~0.3 px).
- **Faces are never covered** (plan P4, `model/faceLayout.ts`): the poster tries layouts in order of least change (zoom/move the crop, move the whole top block above the lineup, shrink the headline/logo) and keeps the first one where no text or logo box touches a face. Last resort before shrinking: the top and/or bottom block in a 56%-wide side column (left-aligned on the left, centred on the right). If none is clean, the least-covering one is kept and the gallery marks it "⚠ covers a face".
- **Black and white is the whole flyer** (`monoStyle`): white or black background, black/white text, grey accent.
- **No overlapping blocks:** heights use Konva-style word wrapping (`model/wrap.ts`); `blockOverlaps` (faceLayout) is checked by the BRAILLE e2e.
- Poster: `regionLuma(analysis, crop, region)` measures the **visible, cropped** area behind the top block (3–32% of the height) and the bottom block (60–97%). `treatedLuma` applies the treatment (duotone inks), and `textColorForLuma` picks black or white. White text gets a soft drop shadow. The same colour tints the band logo.
- House/editorial: text sits on a solid colour, and `textOn()` picks black or white by WCAG contrast.
- **Planned** (`todo.md` 2b): scrims/gradients behind text, real contrast checks per text box, subject detection.

## Templates

See `templates.md` for the catalogue. A template is:

```ts
interface Template {
  id: string; name: string; description: string;
  fontKinds: FontKind[];                 // which font pairs suit it
  placements: Placement[];               // 'full' | 'inset'
  treatments: Partial<Record<Treatment, number>>;  // weights
  build(ctx: BuildCtx): { background: string; elements: FlyerElement[] };
}
BuildCtx { artboard, show, assets, photo, style, fonts, measure, locale, rng }
```

### Adding a template

1. Create `src/model/templates/<name>.ts` exporting a `Template`. Use the helpers in `templates/common.ts`:
   - `writer(ctx)` → `fit()` (font size to fill a width), `lines()` (wrapped line count), `widest()`, `text()` (makes a bound text element in the safe area)
   - `photoBox(ctx, box)` → photo element cropped to cover a box, with the style's treatment
   - `logoStrip(ctx, bottomPx)` → logo row + where to continue stacking above it
   - `frameOf(artboard)` → safe area in px
   - `headlineOf(show)` (in `showLayout.ts`) → main band, or event name for themed nights
   - `bandLogo(ctx)` + `logoHeadline(ctx, logo, y, maxW, maxH, color, align)` → the band logo as the headline (trimmed, tinted, bind `headliner`)
2. Give every generated element a **`bind`** (`'headliner'`, `'date'`, …) so show edits can refresh it.
3. Register it in `templates/index.ts`.
4. The test suite in `__tests__/generator.test.ts` automatically runs every template through:
   - core lines present
   - text inside the artboard
   - crop inside the source
   - event-name headline fallback
   - minimal density

   Add template-specific tests if it has special logic.
5. Add it to `templates.md`, and have the style picker handle its colours (`pickStyle` branches on `template.id` for background/foreground).

## Performance

- 24 flyers + thumbnails take about 2 s in headless Edge with 6 photos.
- Thumbnails render sequentially at 320 px wide (JPEG data URLs, runtime only).
- Imported photos are capped at 2560 px, so decoding many photos stays cheap.

## Mirrored edges: virtual 3×3 mirror (2026-12-13, current)
Replaced the pre-made `_mirrors` / `_mirrors_h` companions for new batches (`mirror-3x3-plan.md`). No extra image is made. The crop may reach outside the photo (`crop` beyond `[0, 1]`, flag `mirrorPad` on the image element), and the renderers (Konva/Canvas2D and Rust `thumbs.rs`) draw that part from flipped copies of the original, fading darker away from the joins.
- `photoBox` (`templates/common.ts`) first makes the normal `coverCrop`. When that crop would cut a member off (`cropCutsBand`), it applies the **mirror guards** (2026-12-13; the rules are in `design-rules.md` §4, details in `plans/mirror/mirror-guards-plan.md`):
  1. **Guarded mirror (`safeMirrorCrop3x3`).**
     - **Tall frame:** full width; above the photo only into the space over the heads, the rest below as a floor reflection.
     - **Wide frame:** zoomed vertically to the band, widened only into face-free sides.
     - It never shows a face copy above or at the sides.
     - Upside-down faces in the floor reflection are hidden (`ImageElement.mirrorFaces`): light VHS by default, VHS+ or soft blur via ◐.
  2. **No safe mirror, zoomed poster try:** zoom in only as far as every member fits (`fittingZoom`).
  3. **Otherwise:** the cut crop stays and the batch skips it (`cutsFaces`).
- Preview the guards on an older project: `scripts/preview/mirror-preview.py`, see the plan §7.
- **Zoomed-in posters** (2026-12-13): posters of a photo flatter than the frame with 2+ members get an extra version, `style.zoomIn` (`zoomedInCrop` in `mirror.ts`; planned in `planRecipes`, "every" mode, with its colour/B&W twin). The crop is tight around the members, with a mirror only above the heads' empty space and below. The gallery labels it "· zoomed in".
- **Which faces are members, and when strips are skipped:** see `design-rules.md` §4.6–14:
  - faces down to 15% count;
  - a mask that missed the band doesn't overrule the faces;
  - no narrow strip for no-face photos with a wide outline, or when most of the band has no face;
  - close-ups need room for the mouth.
- Which faces count as band members: `memberFaces` today guesses from the subject mask. The planned Faces dialog lets the user choose (`plans/faces/band-faces-plan.md`).
- Old `.flyer` files that hold `_mirrors` / `_mirrors_h` assets still open and render as before (next section).

## `_mirrors` photos (user, 2026-11-19; older projects only)
A photo flatter than the 3:4 poster frame (height/width < 1.3: square or landscape) gets a companion asset `<name>_mirrors` before flyers are built (`ensureMirrors` in `lib/actions.ts`, pixels drawn in `lib/assets.ts`). It is three times as tall: the original in the middle, flipped copies above and below. Rules (`model/mirror.ts`):
- The companion is only made when it can be used (`mirrorUseful`): the photo has faces, and they don't fit a normal crop for the tallest frame (the artboard's shape). Frames less tall crop less, so they fit too. This saves encoding big images (BRAILLE: 5 companions instead of ~20).
- `photoBox` first crops the original as usual. Only if that crop can't show every main face (`facesFit`) does it switch to the companion, at **full width**, so every member fits.
- The whole original stays in view. Above it, the window only reaches as far as the empty space over the heads; the rest of the extra height goes **below**, where the mirror reads as a floor reflection (more above would show the members upside down).
- If the window fits inside the original after all (wide strips), the original is used with that crop.
- Folder imports skip files already named `*_mirrors.*` (`isMirrorFileName`).
- The mirrored copies fade darker away from the original (up to 50% black at the far edge, seamless at the joins), so a big reflection reads as a reflection (2026-11-21, BRAILLE 383).


## Big batches: gallery, ranking, sampled batches (2026-11-21)
- **Drag and lock** (2026-11-22): dragging a card onto another makes the target's layout + style with the dragged photo (`photoOnLayout`); lock chips keep a look, font pair or colours for the next sampled batch (`applyLocks`, `StyleLocks`). Sampled batches also pick Neon about 1 in 10 (`NEON_WEIGHT`).
- **Low-res warning** (`photoResolution` in `photoMetrics.ts`): photo pixels shown across the frame ÷ the frame's width on the flyer; below 0.75 the card says "⚠ low-res" (tooltip with both widths), and PNG export notes it. Show details marks photos with a short side under 900 px as "small". Note: photos are stored at ≤ 2560 px, so very large print presets can flag photos that were bigger originally.
- **Photo pool controls** (card menu ▣): "Don't use this photo" (`show.unusedPhotoIds`: `planRecipes` and `avoidCoveredFaces` skip it, its flyers are dimmed and rank × 0.5) and "Remove photo and its flyers" (out of `photoIds`, untouched flyers rejected, starred/edited kept, confirmed first). Show details has a used / not used toggle per photo.
- **Layouts in batches** (show dialog, 2026-12-14): one checkbox per layout. Unticked layouts go into `show.batch.skipLayouts`, and `planRecipes` leaves them out of the first batch, "Generate more" and "More like this". A locked layout (drag a card, "More like this" on that layout) is still made. BRAILLE leaves out editorial ("too indie for a punk/metal show").
- **Versions switches** (show dialog, saved as `show.batch`, all on by default): colour/B&W twin, dark version (house/editorial), also without the band name (only when the event name contains it). `firstBatch()` in `generator.ts` plans the batch for both the app and the dialog's live "≈ N flyers" count (≈ because the number of dark versions depends on the seed).
- **Gallery** (`model/gallery.ts`, pure): filters by photo, layout, look (colour, B&W, duotone, neon, dark) and band name; "One card per flyer" collapses a flyer with its twins (same layout, photo, seed and band name) into one card with Colour / B&W / Dark buttons; group by photo or layout.
- **Best first**: `scoreVariant` = photo weight for its frame × faces clear (covered faces cost a lot) × members in view (main faces visible vs in the photo) × legibility (contrast of every text over the photo against the brightness behind its box, after treatment and levels; shadow/outline help) × look (B&W/duotone of a very dark photo a little lower). `diverseOrder` picks the best next card with a small penalty per card already shown of the same photo (0.92ⁿ) and layout (0.97ⁿ), so the top isn't one photo many times.
- **Sampled batches** ("Generate more", "More like this"): `avoidCoveredFaces` swaps a flyer that still covers a face for another layout of the same photo (or, in the template-locked half of "More like this", the same layout with another photo). Unit-tested with random faces across every layout.

## Faces corrected by hand (2026-11-22)
- Editor → Inspector → **Mark faces…**: drag a box over a face the detector missed; ✕ on a face box removes a wrong one. `actions.setFaces` replaces the photo's `analysis.faces` (marked `facesManual`), updates the `_mirrors` companion's faces, and lays out every untouched flyer again. Coordinates: `boxToFace` / `faceBoxes` in `faceLayout.ts` (through the crop and the mirror layout).
- Limits:
  - it only sees the part of the photo inside the open flyer's crop, so a member who is already cut off can't be marked;
  - a face is either kept or deleted, with no "crowd / poster" option;
  - `memberFaces` still filters hand-marked faces with the subject mask.
- **Planned fix:** a Faces dialog on the whole photo (Photos panel and editor) with members vs other faces, plus a "check faces" tag on photos where the guess is unsure (`plans/faces/band-faces-plan.md`, all questions answered 2026-12-13).

## Treatments and text colour
- **Subject mask** (on by default since 2026-11-22; `show.findSubject: false` turns it off; subject-detection-plan.md): with a mask, the poster compares its first 6 face-safe layouts and takes the one whose text and logo cover clearly less of the band (bodies, instruments). Masks run in Web Workers (WebGPU, else CPU), starting as photos are added; Generate waits for the last ones.
- **Grit finish** (`style.finish`, grit-effects-plan.md): **grain** only (film noise, zero-mean, 1.4 artboard px cells), applied to the photo by the `Grit` filter after colour/levels and before duotone; seeded by the photo id, so it never changes the layout. Halftone and dither were removed (user, 2026-11-22). The first batch makes a grain version of every poster in each look (`batch.grain`, on by default); other flyers get grain through ◐ Variations.
- **B&W / duotone auto-levels** (`autoLevels` in `photoMetrics.ts`): the photo's 2nd/98th percentile brightness (measured at import) is stretched to black/white (never more than a quarter clipped at either end), then a gamma lifts the average towards mid-grey (0.42). The image element gets `levels` (Konva `Levels` filter, before contrast/duotone) and a lower contrast boost (8 for B&W, 6 for duotone instead of 18/12). Dark stage photos no longer turn near-black.
- **White logo over a light photo** (user, 2026-11-21): `logoOutlineFor` gives the logo a very subtle black outline (0.5% of its height, 1–3 px, 40%) when it is white and any of 4 slices of the photo behind it is brighter than 0.6. The `Outline` filter grows the logo's alpha and draws it under the logo; the node is cached with padding so it isn't cut off. Plain-background layouts never get one. Rare by design: a light area usually turns the logo black (BRAILLE: 8 of 184 white logos).
- **Poster text colour per text box** (`textPerBox` in `poster.ts`): after layout, the photo behind each text box (an act and its origin together) is measured in 4 slices: a mixed background (spread > 0.3) gets white text with the soft shadow; a box clearly too bright (> 0.7) or too dark (< 0.4) for its block's colour flips. The outline is recomputed for the new colour.

## Skipped flyers: a photo that can't show every member (2026-11-24)
Batches (first batch, Generate more, More like this) drop a flyer when its main photo crop cuts off a main band face (`cutsFaces` → `cropCutsFaces` in `mirror.ts`: member faces, each at least a quarter the size of the biggest, must sit inside the crop; mirrored companions are mapped). Usually a tall photo with people at different heights in the house band or the lineup strip. Variations of a flyer, auto-variations of a starred flyer and a photo dragged onto a card are kept (the user chose them). Member faces: inside the subject mask, or lined up with one that is (½–2× the area, centres within 1.5 face heights), so a mask that misses most of a band on a busy wall doesn't turn members into "posters".
