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

## Planned: installer that works offline (plan only, see `installer-plan.md`)
- [ ] Static C runtime (no VC++ redistributable needed)
- [ ] NSIS per-user installer; WebView2 via embedded bootstrapper (+ optional fully-offline variant); `.flyer` file association
- [ ] Bundle free fonts (OFL) + fallback mapping + licences screen, so flyers look the same on a fresh PC
- [ ] ONNX Runtime never reaches a CDN; no-network e2e (fail on any non-local request)
- [ ] x64 + ARM64 builds (`npm run release`); 32-bit only if needed
- [ ] Clean-VM checks: W10 22H2 x64 without updates, W11 x64, W11 ARM64, all with the network off after installing

## Follow-ups from P1–P4 (done 2026-11-16, see done.md)
- [ ] P1: on desktop open of an embedded (web-saved) `.flyer`, offer to convert it to the `<name>.assets/` layout on next save
- [ ] P3: remember the source folder in the project, so **Relink…** and **Add new photos from the folder** can re-scan it later
- [ ] P3: logo fallback heuristic (flat background + small content box) when no file is named `logo.*`; ask before using it
- [ ] P4: BRAILLE still has 5 of 190 posters with a small (1–3%) overlap between the bottom block and a face; try alignment left ⇄ right and a tighter lineup block
- [ ] P4: in sampled batches, pick another layout/crop for a photo when the poster can't clear its faces
- [ ] P4: random-face property test across all templates and crops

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
