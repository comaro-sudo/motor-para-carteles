# Plan: running-order image for the bands ("Itinerario")

Status: **built and verified 2026-12-12; checked against this plan 2026-12-23 (two columns for long schedules built and on, see "Compared with the app")** (following "User answers" below). Asked by the user: "a single image, it doesn't need to be fancy, with the 'Cambio de escenario' and etc included … it's for the band members of the different bands." Companion to `set-times-plan.md` (the fans' version, built the same day).

## Compared with the app (2026-12-23)
Checked point by point (user: "do the running-order image for the bands"):
- **Built as planned:** the pasted running order is kept (`ShowInfo.runningOrder`, all 12 BRAILLE rows); without a paste, rows come from typed start/end times ("Set ends" in Show details) with "Cambio de escenario N" in the gaps; 3:4, always Spanish, header (ITINERARIO, event, date · first start – last end); gallery "Set times" menu → "Itinerario para las bandas", replaced when untouched; "Copy as text" for WhatsApp; PNG named `…-itinerario.png`; e2e `settimes` (12 rows, 5 stage changes + closing, 0 overlaps).
- **Changed on purpose** (user, 2026-12-12): styled like the fans' plain set-times cards (black or colour, centred, big condensed band names, smaller muted stage changes) instead of a white striped table; a footer with venue, address, doors and band notes ("Notas para bandas").
- **Missing until now: long schedules.** Rows only shrank: with 16 bands the times are 18 px tall, with 20 bands 14 px (about 5 px on a phone). Built 2026-12-23: **two columns** when they make the rows at least 15% bigger (each column a band first, split where the heights match). `setRunsheetColumns`: **on by default** since 2026-12-23 (user: "yes, switch on"). With real fonts: 12 bands stay one column (24 px), 16 bands 18 → 21 px, 20 bands 14 → 22 px; 6-band nights never change. Images: `reference/test-shows/braille/output/runsheet-long-2026-12-23/` (`compare-16.png`, `compare-20.png`), e2e `runsheet-long`.
- Fixed on the way: making the image in a project with no photos froze the gallery (React error 185: a selector returned a new `[]` each time, `Gallery.tsx` `FacetBar`). Older projects without `unusedPhotoIds` could hit it too.

## Goal
One plain, readable image of the **whole running order** for the musicians and crew of every band: every set with its start–end and length, **plus** the stage changes, the safety margin / closing, and anything else in the pasted schedule (soundcheck, doors, load-in). Sent to the bands (WhatsApp group, DM), read on a phone, maybe printed backstage. No design choices, no batch: one image per show.

## What it shows (BRAILLE example)
```
ITINERARIO · BRAILLE Y AMIGOS
SÁB 16 ENE 2027 · NODRIZA ESTUDIO · 8:00 PM – 1:00 AM

HORARIO               BANDA / BLOQUE              DURACIÓN
8:00 – 8:35 PM        DEPENDIENTES                35 min
8:35 – 8:50 PM        Cambio de escenario 1       15 min
8:50 – 9:25 PM        PUNKIS                      35 min
9:25 – 9:40 PM        Cambio de escenario 2       15 min
9:40 – 10:15 PM       FUNERAL HYMN                35 min
10:15 – 10:30 PM      Cambio de escenario 3       15 min
10:30 – 11:00 PM      BRAILLE                     30 min
11:00 – 11:15 PM      Cambio de escenario 4       15 min
11:15 – 11:50 PM      213 QUINTAS                 35 min
11:50 PM – 12:05 AM   Cambio de escenario 5       15 min
12:05 – 12:40 AM      IMPERIO                     35 min
12:40 – 1:00 AM       Margen de seguridad / cierre 20 min
```
- **Unlike the fans' image:** ranges and durations are shown, crew rows are kept, and date + venue are shown (bands need them; it isn't in a carousel after the flyer).
- **Act rows** in bold capitals; **crew rows** (stage changes, closing…) in regular weight and grey, so the sets stand out.
- Light zebra stripes so a row can be followed across on a phone.
- Plain: white background, black text, the app's default sans font. No photo, no logo, no colours from the flyers (it isn't for the public). The main band is not highlighted: every band is equal here.

## Format
- **9:16 (1080×1920), recommended**: fills a phone screen in WhatsApp, and 12 rows fit at a comfortable size (~40 px rows). Longer schedules shrink the rows down to a readable minimum, then go to two columns.
- Alternative: 3:4 (1080×1440), or a printable A4/Letter PDF for the backstage wall (the PDF export exists already).

## Where the data comes from
Today the paste in Show details → Lineup keeps only the acts' start times; the crew rows are read and dropped. For this image:
- **Keep the parsed running order** in the project: `ShowInfo.runningOrder?: { name, start, end?, crew }[]` (all rows, in order; saved in the `.flyer` file, optional field, no migration). It's written by "Read times" and is the source for this image.
- **Without a pasted running order** (times typed by hand): rows are built from the acts' start times; each set ends at the next one's start, and the gaps become "Cambio de escenario" rows only when an act has an end time. Hand-typed end times need an optional `end` on acts: small addition, only if the user wants to type them by hand (question 4).
- Act names in the image use the lineup's spelling (the same matching as the fans' version), so "BRAILLE" and "Funeral Hymn" stay as in the lineup.
- Editing the show (a time changes) rebuilds the image like any untouched flyer.

## How the user gets it
- Gallery: **"🕗 Set times" becomes a small menu**: "For fans (Instagram)" (today's batch) and **"Running order for the bands"** (one image, added at the front of the gallery, or replaced if it's already there and untouched).
- It's a normal card: open it in the editor to fix a word, export PNG (file name `…-itinerario.png` / `…-running-order.png`) or PDF.
- Optional, cheap and handy for WhatsApp: **"Copy as text"** on that card: the same table as plain text (one row per line) for pasting into the bands' group chat.

## How it's built
- `model/setTimes.ts`: `runningOrderRows(show)` (stored rows, or rows derived from the lineup), names matched to the lineup, durations computed (`end − start`, through midnight).
- New special template `runsheet` (like `settimes`: never in flyer batches): title, date · venue · first start – last end, header row, one row per entry; fixed fonts and colours, deterministic, binds `runTitle`, `runInfo`, `runTime:N`, `runAct:N`, `runLen:N` so show edits refresh it. Words per language: ITINERARIO / RUNNING ORDER, HORARIO / TIME, BANDA / BLOQUE / ACT, DURACIÓN / LENGTH.
- Effort: about **1 day** (the parser already exists): model + tests ½ day, template + menu + copy-as-text ½ day, e2e (paste BRAILLE's order, check 12 rows incl. the 5 stage changes and the closing, write `output/running-order-<date>.png`).

## User answers (2026-12-12)
1. **3:4 (1080×1440)**, after asking how WhatsApp previews it (see below): it shows almost whole in the chat bubble, and 12 rows still read fine once tapped. (Replaces the 9:16 recommendation in "Format".)
2. **With header**: ITINERARIO · event name, then date · venue · first start – last end, above the table.
3. **Copy as text: yes** (for the bands' WhatsApp group).
4. **"50/50"**: sometimes pasted, sometimes typed. So Show details → Lineup also gets an optional **"Set ends"** time per act (next to "Set starts"); gaps between one set's end and the next set's start become "Cambio de escenario N" rows automatically. A pasted running order still wins when there is one (it keeps its own labels and rows like "Margen de seguridad / cierre").
5. **Always Spanish** (ITINERARIO, HORARIO, BANDA / BLOQUE, DURACIÓN), whatever the show's language.

WhatsApp preview (researched 2026-12-12): WhatsApp's official docs don't say how a tall photo is cropped in the chat bubble before it's tapped. Older apps showed a small square crop; newer ones show bigger previews. A 9:16 image may be cropped top and bottom in the bubble; 3:4 is cropped less or not at all. Tapping always shows the whole image.

## Questions for the user (original)
1. **Format:** 9:16 for phones (recommended), 3:4, or also a printable page for the backstage wall?
2. **Header:** title + date + venue + "8:00 PM – 1:00 AM" (recommended), or only the table?
3. **"Copy as text"** for pasting into the bands' WhatsApp group too, or the image is enough?
4. **Typed by hand:** is pasting the running order the only way you'll enter it (recommended), or do you also want end times per act in Show details so the image works without pasting?
5. **Language:** the show's language (Spanish for BRAILLE), or always Spanish?
