# TODO

## ★ Phase 2 — Flyer Generator (the main workflow)
Give the engine the event info once plus **many photos of the main band**; it produces **a batch of different flyers** to pick from. Design: `plan.md` → "Main workflow". Research basis: `flyer-research.md` (140 flyers).

**2a. Generator core** ✅ done (see done.md). Follow-ups:
- [ ] Gallery grouping/filter for big batches (95+ flyers): by photo, by layout, by treatment
- [ ] Consider Neon in random batches (changes existing seeds' results; announce first)
- [ ] Gallery: format picker (generate for Story / Square / Print as well as 3:4), select several cards for export
- [ ] Gallery: drag a card's photo onto another template; "lock" a style axis
- [ ] Inspector controls for the new properties: duotone colours, crop/pan inside the frame, text stretch, shadow

**Image clean-up** (plan: `image-cleanup-plan.md`, not built yet)
- [ ] M1: screenshot UI detection (Instagram layouts) + crop fix; flat-background logo → transparent PNG (edge decontamination, trim); duplicate grouping; photo quality score → generator ranking; badges + before/after + revert
- [ ] M2: interior tags/stickers; repair from a duplicate twin; patch inpainting; brush; gradient logo backgrounds
- [ ] M3: optional AI pack (ONNX inpainting, text detector, segmentation), shared with Phase 4 cutouts

**2b. Smarter choices**
- [ ] Clutter / "is the band the subject" detection: heuristics can't tell (the BRAILLE drummer photo is sharp but full of posters). Needs subject/face detection (Phase 4 ONNX). Meanwhile, reject in the gallery or remove from the pool.
- [ ] "Remove photo from pool" action on gallery cards (today only via Show details)
- [ ] Photo analysis: orientation, brightness/contrast, where the empty space is → choose the text position and colour (legibility check of text against the area behind it)
- [x] ~~Background colour from the photo palette~~ (house + editorial use it). Next: let the user pick from the palette.
- [ ] Rank variants (legibility, photo fit, diversity) so the best show first

**2c. More templates** (from `flyer-research.md` §2): ✅ lineup (C) and night (J) done
- [ ] Lineup strip still often picks the one wide photo (BRAILLE: the cluttered drummer shot). Needs subject detection, or a per-photo "don't use" toggle
- [ ] J+ — "for fans of" artist lists / logo walls on themed nights
- [ ] I — tour admat (finished artwork + date/venue block, tour date list)
- [ ] B, D, E, G — illustration centerpiece, modular grid, portrait collage, promo badge

**2d. Show info fixes found in the 140-flyer research**
- [ ] Language override (today it follows the system language): date order, ordinals, printed words. **Not** tied to info density; density is already a separate generator axis (minimal/full).
- [ ] Room/stage field (Side Room, Small Room, Main Stage)
- [ ] "Free with RSVP" price option; release note; extras (VIP, matinee, costume contest)
- [ ] Venue presets (name, room, address, city, state): Nodriza Estudio, Paper Tiger
- [ ] Date style presets (weekday/year on-off, separator, long/short month, ordinals, case)

## Planned (user asked: plan only, no code yet)

### P1. Opening a .flyer shows layouts but no photos
**Diagnosis (confirmed 2026-11-16 in the desktop exe):** files saved by the web build / the test scripts (e.g. `reference/test-shows/braille/output/braille.flyer`) embed photos as `data:` URLs. On open, `actions.open()` turns each one into a Blob with `fetch(dataUrl)`, but the desktop app's Content Security Policy (`connect-src 'self' ipc: http://ipc.localhost`) blocks `fetch` of `data:` URLs → every embedded photo is reported missing → layouts without photos. (Projects saved *by the desktop app* use the `<name>.assets/` folder and a different code path.)
- [ ] Decode embedded images without `fetch` (base64 → bytes → Blob in `lib/assets.ts`), so no CSP change is needed
- [ ] When photos are missing, say so clearly ("19 photos missing") and offer **Relink…**: pick a folder, match files by name/size, re-attach
- [ ] On desktop open of an embedded (web-saved) file, offer to convert it to the normal `<name>.assets/` layout on next save
- [ ] Test: desktop e2e opens an embedded `.flyer` and a folder-based `.flyer` and checks every image has pixels (needs a test-only open-by-path command in debug builds, since native dialogs can't be automated)

### P2. Dark text gets a very subtle white perimeter
Mirror of the white-text rule (done): **any text that isn't white** (black, accent colours) gets a very thin **white** outline for separation from busy photos.
- [ ] In `withSubtleOutline` (`templates/common.ts`): luminance ≥ 0.75 → black outline (today); otherwise → white outline. Same width rule (~2.5% of the letter size, min ~1.2 px); maybe a slightly lower opacity for coloured text so it doesn't look like a sticker
- [ ] Check it on light solid backgrounds (house/editorial/lineup on paper): a white outline on white paper is invisible, so it is harmless there
- [ ] Unit test (every non-white text has a white outline) + visual check on BRAILLE posters with black logo/text over bright walls

### P3. New project from the .exe: event info + a folder of pictures
When a new project starts in the desktop app (startup or **New**), the engine asks for the event information and **one folder** that holds everything, then generates.
- [ ] **Folder picker** (native, Rust): imports every image in the folder (jpg/png/webp; optionally subfolders). No file-by-file uploads.
- [ ] **Recognise the band logo** in the folder: a file named `logo.*` (also `*logo*`, e.g. `braille-logo.png`) becomes the **Band logo**, not a photo. Fallback heuristic: mostly flat background + a small content box (`analysis.background` / `content`); ask before using it.
- [ ] **Read the event info** from a text file in the folder if there is one (e.g. `event info.txt`: date, venue, event name, "Nos acompañan:" list with `(city)`, price). Pre-fill the dialog and let the user confirm or fix it. Otherwise the dialog is filled by hand as today.
- [ ] Skip files that are clearly not photos (screenshots with app UI → flag them; see `image-cleanup-plan.md`).
- [ ] **If the main band's name is in the event name** (e.g. "BRAILLE y amigos" contains "BRAILLE"; case- and accent-insensitive), the first batch **also** makes every flyer **without the band name**: no logo and no typed name (`style.hideBandName`), since the event name already shows it. So BRAILLE: 19 photos × 5 layouts × {with band name, without} = 190 flyers. Otherwise only the normal set.
- [ ] Remember the folder in the project, so **Relink…** (P1) and **Add new photos from the folder** can re-scan it later.
- [ ] Tests: unit for the event-info parser, the logo-file rule and the name-in-event rule; desktop e2e with a test-only open-folder-by-path hook (native dialogs can't be automated).

### P4. Face-aware text blocks: never cover a face with text or the logo
Faces are already detected at import (`analysis.faces`) and crops aim for them. Next: **no text block and no band-logo image may sit on a face.** Seen on BRAILLE: the logo or the event name over the band members' heads on full-bleed posters.

**Where it matters:** layouts where text sits **on** the photo: the photo poster (full bleed) today, and any future full-bleed layout. House, editorial, lineup and night put text outside the photo frame. The night layout's tilted frame only needs a check that nothing is drawn over it.

**1. Know where the faces are on the flyer** (pure, `model/`)
- [ ] `facesOnFlyer(photoElement, analysis.faces)`: map each face from photo fractions → crop → frame → artboard px (respecting crop, rotation, the "ignore tiny faces" rule). Add a small safety margin (e.g. +15% around each face, more above for hair).
- [ ] Every template already knows each block's box (x, y, width, height = font size × lines × line height; logo = its trimmed frame). Collect them as `TextBox[]`.

**2. Resolve overlaps, cheapest first** (keeps the design; first strategy that leaves zero overlap wins)
- [ ] **a. Move the photo, not the text:** slide the crop window within what the photo allows so faces land in the free band between the top block and the bottom block (poster: ~32–60% of the height). Search crop offsets, minimise overlap area. Often enough on its own.
- [ ] **b. Move the block:** headline/logo top ⇄ bottom, alignment left ⇄ right (faces on the right → text left), lineup block above or below the faces.
- [ ] **c. Shrink the block:** smaller logo (lower max height), headline on two lines, tighter support block, until it ends above or below the faces.
- [ ] **d. Choose differently:** if nothing fits, the generator picks another layout/crop for that photo in sampled batches. In the "every photo × every layout" batch it keeps the flyer but marks the card **"covers a face"**, so the user can reject it.
- [ ] Faces that may be covered: none by default. Optionally allow overlap with tiny/background faces (< ~1% of the flyer area, e.g. a crowd or a poster on a wall).

**3. Same rule for the band logo .png**
- [ ] The logo is a block like any other: use its trimmed box (`analysis.content`), not the full square file.

**4. Editor**
- [ ] Optional **face guides**: faint outlines on the faces of the selected photo.
- [ ] A warning badge on any layer the user moves onto a face (not blocking: their choice).

**5. Tests**
- [ ] Unit: faces placed under the default headline/logo/bottom block → after layout, no `TextBox` intersects any face box; random-face property test across all templates and crops; tiny-face exception.
- [ ] Visual: BRAILLE group photos (faces high in the frame) on posters with logo, with typed name, and with no band name; contact sheet before/after.

## Phase 2+ — Editor features the templates need
- [ ] House templates / brand kits: save a layout + fonts + colours + footer and reuse it per show
- [ ] Fit-to-width text with horizontal stretch (`scaleX`), optionally running off the edge
- [ ] Text background labels (fill + padding behind text) for sticker/box styles
- [ ] Text on a path (Konva `TextPath`)
- [ ] Starburst badges (FREE W/ RSVP, 18+, 2x1, countdown)
- [ ] Re-fit the headliner font size when the name changes (today it keeps the user's size unless "Re-do layout" is checked)
- [ ] Band logos in place of typed names (Vault)
- [ ] Multiple dates/venues on one flyer (tour list)
- [ ] Linked variant artboards (master → Story / Square / Print)

## Phase 1 — Follow-ups
- [ ] Warn about unsaved changes when the window is closed (Tauri `onCloseRequested`)
- [ ] Manual zoom/pan (Ctrl+wheel, space-drag). The view is fit-to-window only for now.
- [ ] Edit text directly on the canvas (double-click → textarea overlay)
- [ ] Snapping + alignment guides (center, safe-area edges, other elements)
- [ ] Multi-select (shift-click, marquee)
- [ ] `.ttc` collections: only face 0 is usable (FontFace API limitation). Consider extracting faces in Rust.
- [ ] App icon (replace the default Tauri icons)
- [ ] Unit tests for the store (undo merge, reorder)

## Phase 3 — Shader and grit pipeline
- [ ] WebGL2 effect pipeline
- [ ] Duotone / one-ink photocopy (the most common treatment in both sets), halftone, xerox, grain, RGB split
- [ ] Riso two-ink look with misregistration (as in De La Montaña)
- [ ] Dithering algorithms (Floyd-Steinberg, Atkinson, Bayer)
- [ ] Texture overlays + blend modes (paper, tape, plastic wrap)

## Phase 4 — Print and AI
- [ ] Evaluate background removal: ONNX in-process vs rembg sidecar. Feeds the generator: cutout templates and "text behind the subject".
- [ ] Subject/face detection for photo analysis (better text placement than brightness heuristics)
- [ ] CMYK export + ICC + bleed/crop marks + PDF/X validation
- [ ] QR code element
