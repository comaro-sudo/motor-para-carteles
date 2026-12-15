# Plan: set-times image ("Horarios") for Instagram

Status: **built 2026-12-12** (see `done.md`, `templates.md` → settimes). The bands' version with stage changes: `band-schedule-plan.md`. Asked by the user: "I need an instagram aspect ratio friendly image with the schedules. Don't include 'Cambio de escenario' or 'cierre', I want an image for the audience and fans." Open questions at the end; the plan assumes the recommended answers.

## Goal
From the show's running order, make a **set-times image for fans**: who plays when, in show order, matching the look of the show's flyers, sized for Instagram. Crew-only rows (stage changes, safety margin / closing, durations) never appear.

Today the engine has no set times: the show has one doors time and one show time (`doorsTime`, `showTime`), and the lineup is in billing order, not playing order.

## The BRAILLE example (what the fans' image shows)
From the user's itinerary (8:00 PM – 1:00 AM), with stage changes and "Margen de seguridad / cierre" removed:

| Time | Act |
|---|---|
| 8:00 PM | Dependientes |
| 8:50 PM | Punkis |
| 9:40 PM | Funeral Hymn (Altamira) |
| 10:30 PM | **BRAILLE** |
| 11:15 PM | 213 Quintas |
| 12:05 AM | Imperio (Monclova) |

Notes:
- **Playing order ≠ billing order.** BRAILLE (the main band) plays 4th, not last, so the image follows the clock, and the main band is highlighted by size or colour rather than position.
- **Past midnight:** 12:05 AM is still the same night. The order is by minutes since the first set, so 12:05 AM sorts after 11:15 PM, and the date shown is the show date.
- **Start times only** for fans (recommended): the gaps make end times noise. End times ("8:00 – 8:35") stay an option.
- **No durations.**

## What the user does
1. **Show details → Lineup:** each act gets a **start time** (optional) next to its name and city. Or **paste the itinerary** as it is (a table copied from a doc or chat, like the one above) into a "Paste running order" box: the engine reads times and names, **drops crew rows** and fills the start times. The user checks the result before closing.
2. A new **"Set times" button** (gallery toolbar, and on a starred flyer's ◐ menu: "Set times in this look"). It makes a small batch of set-times images: a few layouts × the show's photos/logo × looks, in the same 3:4 format as the flyers (plus 9:16 when the show's 9:16 switch is on).
3. Star, tweak in the editor (texts are normal text layers), export PNG. File names end in `-horarios` (Spanish) / `-set-times` (English).

## Which rows are dropped (crew rows)
A row is dropped when it isn't an act of the lineup **and** matches crew words, Spanish or English: *cambio de escenario, cambio, changeover, set change, line check, soundcheck, prueba de sonido, margen, cierre, close, closing, break, intermedio, curfew, load in/out, puertas* (doors are shown separately, see below). Rows that match an act's name are always kept, even if the act has a crew-like word in its name. Durations ("35 min") and the header row ("Horario / Banda / Bloque / Duración") are ignored. The pasted text can come glued together (as in the user's message, with no line breaks between cells): the parser splits on time ranges (`8:00 – 8:35 PM`, `11:50 PM – 12:05 AM`) and on "NN min".

## Layouts (3, matching the flyer families)
All keep text inside the format's safe area, with no text over faces (same checks as flyers).
1. **Photo + list:** the band photo fills the frame, darkened at the bottom (as the poster template); title "HORARIOS", date · venue, then the list. Main band in the accent colour and larger.
2. **Logo on top:** logo (or band name) at the top, list centred below on a flat or paper background (as the centerpiece / editorial looks). Works without a photo.
3. **Split:** photo on the top half, list on the bottom half on a solid colour (as the house template).

The list itself: one row per act, time on the left (tabular figures, right-aligned so the colons line up), name on the right, city small in parentheses in the note font (same rule as lineups: `actLines`-style pieces). Six acts fit on one column on 3:4; more than ~9 acts drop to a smaller size or two columns. Optional extras, off by default: doors time ("PUERTAS 7:30 PM"), tickets/price line, venue address.

Printed words come from the show's language/region (same rule as the flyers): "HORARIOS" / "SET TIMES", "PUERTAS" / "DOORS"; the time format follows the region (MX: "8:00 PM"; a 24-hour region: "20:00").

## Format
- **3:4 (1080×1440)**, the engine's Instagram default and the grid's shape, so it sits next to the flyers on the profile.
- **9:16 (1080×1920)** when the 9:16 switch is on: set times are often posted as a story on the day; it uses the existing 9:16 safe area.
- 4:5 (1080×1350) is available as a preset already if the user wants it instead.

## How it's built (code plan)
- **Model (pure, `src/model/`, unit-tested):**
  - `Act` gets an optional `start` ("20:00", stored 24 h).
  - `setTimes.ts`: `parseRunningOrder(text, acts)` → `{ act, start, end? }[]` + dropped rows (for the preview); crew-word list per language; midnight-aware sort; `formatTime(t, region)`.
- **Template:** a new template id `settimes` with the 3 layouts, deterministic (`ctx.rng` only), binds `setTime:N`, `setAct:N`, `setOrigin:N`, `setTitle`, so editing a time in Show details refreshes the images. Not in the first flyer batch (`inFirstBatch: false`); made by the "Set times" button.
- **Generator:** `setTimesBatch(show, from?)`: from scratch (layouts × up to 4 photos × 2 looks ≈ 12–24 images) or from a starred flyer (its photo, fonts, colours, finish; the 3 layouts).
- **UI:** start-time fields + "Paste running order" in Show details → Lineup with a preview that lists what was kept and what was dropped; the "Set times" button; a gallery facet "Set times".
- **File format:** `start` on acts is a new optional field: older files open unchanged; no migration needed (`file-format.md` note).
- **Effort:** about 3–4 days (model + parser 1, template 1–1.5, UI 1, tests 0.5).

## Tests
- Unit: the user's itinerary text (glued, as pasted) gives exactly the 6 acts at the right times, stage changes and "cierre" dropped; midnight sort; an act named with a crew word is kept; MX/12 h and 24 h formatting; every layout × 3:4 and 9:16: text in the safe area, no overlaps, no text on faces, main band highlighted.
- e2e (BRAILLE): paste the running order, make set times, export; review set in `output/set-times-<date>/` for a contact sheet.

## User answers (2026-12-12)
1. **Start times only** ("8:00 PM Dependientes").
2. **3:4 by default, 9:16 as an option.** Carousel note: Instagram shows every slide of a carousel at the first slide's shape, so the set-times image must use **the same format as the flyer it follows** (3:4 flyer → 3:4 set times). The 9:16 version is for stories.
3. **Main band bigger, as its actual logo**: BRAILLE's row shows the logo image (tinted to the list colour when it's a one-colour logo) next to its time, larger than the other rows. Falls back to the name in bigger type when the show has no logo.
4. **Cities yes**, small next to the names.
5. **No date, venue or doors**: the image goes in a carousel post after the flyer, which already carries them. The image is just the title ("HORARIOS") and the list. Not even as options.
6. **All three backgrounds in the batch for now** ("so I can decide later"): band photo darkened behind the list (matching the starred flyer), plain colour/paper from the flyer's colours, and photo on the top half with the list below. Revisit once the user picks a favourite (it may become the only default, see `requests-become-engine-defaults`).

**All questions answered; the plan is ready to build when the user says so.** The image: "HORARIOS" title, six rows by time, start times only, cities small, BRAILLE's row as its logo and larger, no date/venue/doors; 3:4 (same as the flyer, for the carousel), 9:16 optional.

## Questions for the user (original)
1. **Start times only** ("8:00 PM Dependientes", recommended), or ranges ("8:00 – 8:35 PM")?
2. **Format:** 3:4 like the flyers (recommended), 4:5, or also a 9:16 story version?
3. **Highlight BRAILLE** (bigger / accent colour) even though it plays 4th, or all acts the same size?
4. **Cities** (Altamira, Monclova) small next to the names like on the flyers, or names only?
5. **Extras:** show doors time, date and venue on the image? (Recommended: date · venue yes, doors only if filled in.)
6. **Look:** band photo behind the list, logo + plain background, or both as options in the batch?
