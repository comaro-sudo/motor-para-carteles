# TODO

## ★ Phase 2 — Flyer Generator (the main workflow)
Give the engine the event info once plus **many photos of the main band**; it produces **a batch of different flyers** to pick from. Design: `plan.md` → "Main workflow". Research basis: `flyer-research.md` (140 flyers).

**2a. Generator core**
- [ ] Photo pool in the Show details dialog: many main-band photos (drag a whole folder), replacing "main photo + additional photos"
- [ ] Template interface: `(show, photo, style, fonts, measure) → elements`. Port today's layout as template **A — photo poster**.
- [ ] Style axes: image treatment (colour / B&W / duotone), photo placement (full bleed / inset frame), palette (from the photo), font pairing, text alignment/position
- [ ] Variant generator: template × photo × style, deterministic seed per variant, de-duplicated; first batch of 24
- [ ] Project model: one show + photo pool + a list of variants (each variant = a FlyerDoc + its recipe); schema v4
- [ ] Gallery view: thumbnail grid, star/reject, "more like this" (same template or photo, new style), "generate more", open a variant in the editor
- [ ] Batch export: selected variants (or all starred) to PNG in one folder

**2b. Smarter choices**
- [ ] Photo analysis: orientation, brightness/contrast, where the empty space is → choose the text position and colour (legibility check of text against the area behind it)
- [ ] Background colour suggestions from the photo palette (Resound-style solid backgrounds)
- [ ] Rank variants (legibility, photo fit, diversity) so the best show first

**2c. More templates** (from `flyer-research.md` §2)
- [ ] H — house template (big stretched name / inset photo / support / date+venue / footer)
- [ ] F — minimal editorial
- [ ] C — typographic lineup (equal billing)
- [ ] J — themed night (event name as the headline, "for fans of" list)
- [ ] I — tour admat (finished artwork + date/venue block, tour date list)
- [ ] B, D, E, G — illustration centerpiece, modular grid, portrait collage, promo badge

**2d. Show info fixes found in the 140-flyer research**
- [ ] Require *main band **or** event name* (themed nights have no headliner)
- [ ] Regional profile MX / US: date order (D/M vs M/D), ordinals, printed words (`W/`, `ADV/DOS`, `FREE W/ RSVP` vs `PRESENTA`, `PREVENTA/TAQUILLA`), which optional fields show first
- [ ] Room/stage field (Side Room, Small Room, Main Stage)
- [ ] "Free with RSVP" price option; release note; extras (VIP, matinee, costume contest)
- [ ] Venue presets (name, room, address, city, state): Nodriza Estudio, Paper Tiger
- [ ] Date style presets (weekday/year on-off, separator, long/short month, ordinals, case)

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
- [ ] Store images as files next to the project instead of data URLs. **Needed for the generator:** a photo pool of 30+ images as data URLs makes `.flyer` files huge.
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
