# Template Catalogue

The layouts the generator uses. Each one corresponds to an archetype in `flyer-research.md` §2. All templates support both info densities (minimal/full), the "event name as headline" fallback for themed nights, and the **band logo** in place of the typed name: poster ≤92% width / 26% height, house full safe width / 20% height, editorial ≤62% width / 13% height.

| id | Name | Archetype | Photo | Fonts | Treatments (weight) |
|---|---|---|---|---|---|
| `poster` | Photo poster | A | Full bleed | condensed, heavy | B&W 4 · colour 3 · duotone 3 |
| `house` | House template | H (Resound-style) | Inset, full safe width, between headline and info | condensed, heavy | colour 7 · B&W 2 · duotone 1 |
| `editorial` | Minimal editorial | F | Framed, centred, ~72% width, aspect 0.8–1.3 | serif, mono | colour 6 · B&W 4 |
| `lineup` | Typographic lineup | C | Strip across the top (27% of height) | condensed, heavy | colour 4 · B&W 3 · duotone 3 |
| `night` | Themed night | J | Framed, centred, tilted ±3° | condensed, heavy, serif | colour 4 · duotone 4 · B&W 2 |
| `admat` | Tour admat | I | Inset, full safe width, top | condensed, heavy | colour 4 · B&W 4 · duotone 2 |
| `grid` | Photo grid | D | 2×2 square cells (4 photos) | condensed, heavy | B&W 4 · colour 4 · duotone 2 |
| `collage` | Photo collage | E | 3–4 prints in two staggered columns, ±3° | heavy, serif, condensed | colour 5 · B&W 3 · duotone 2 |
| `promo` | Promo badge | G | Inset, full safe width + starburst badge | heavy, condensed | colour 6 · duotone 2 · B&W 2 |
| `centerpiece` | Logo centerpiece | B | Strip across the top (26%) | condensed, serif, heavy | duotone 4 · B&W 4 · colour 2 |
| `logowall` | Logo wall | J+ | Inset, top; act logos in a grid below | condensed, heavy | B&W 4 · colour 4 · duotone 2 |
| `cutout` | Cut-out | (text behind subject) | Background removed, band in front of the name | condensed, heavy | colour 4 · B&W 4 · duotone 3 |

**When a template is used** (`applies`): `lineup` needs a main band + at least one support act; `night` needs an event name; `admat` needs tour dates; `grid` 2+ photos, `collage` 3+; `promo` something to promote (free with RSVP, a price, an age limit or extras); `centerpiece` a band logo; `logowall` 2+ support acts with a logo. The others always apply.

**First batch** (`inFirstBatch`): poster, house, editorial, lineup, night, and the tour admat when the show has tour dates. Grid, collage, promo, centerpiece, cutout and logowall come only in sampled batches ("Generate more", "More like this", drag a photo onto a card): the first batch already shows every photo in every layout, and these would multiply it. Templates are filtered *before* seeds are drawn, so flyers of existing shows don't change.

**Faces**: none of these layouts puts text on a photo; the promo badge goes in the first photo corner (top right, top left, bottom right, bottom left) that covers no face, and is left out when all four would. The face property test (`faceLayout.test.ts`) checks every layout with random faces. Review samples: `node tests/e2e/run.mjs template-samples` → `reference/test-shows/braille/output/new-layouts-2026-11-22/`.

## poster — Photo poster
```
PRESENTER PRESENTA                           +18
SPACE WAVE TOUR 2026
NIGHT STATIC                    ← fit to 92% of safe width (max 24% of width)
ATLANTA, EU
                (photo, full bleed, behind everything)
INVITADOS ESPECIALES
Glass Teeth (LA)                ← stacked; ≤45% of headline size
Low Orbit
27 . NOV . 2026
PAPER TIGER / PUERTAS 8PM / SHOW 9PM
C. MARIANO MATAMOROS 534, MONTERREY, N.L.
BOLETOS EN PASSLINE · PREVENTA $150 / TAQUILLA $200
[logo] [logo] [logo]
```
Black/white text chosen per block from the photo brightness, soft shadow on white text. Alignment: centre (70%) or left (30%).

## house — House template
```
RESOUND PRESENTS                 (small, centred)
NIGHT STATIC                     ← stretched horizontally to fill 96% of the width;
                                   long names split over 2 balanced lines
FALL TOUR 2026
┌──────────── photo, inset ────────────┐
└──────────────────────────────────────┘
W/ GLASS TEETH, LOW ORBIT        (condensed; label = support label or W/ / CON)
NOV 27 2026 · SAN ANTONIO, TX    (heavy; plain date in the language's order)
PAPER TIGER                      (heavy)
DOORS 8PM · $15 ADV / $20 DOS · 21+   (small footer)
```
A solid background colour taken from the photo, with black or white text by contrast. Stretch is limited to 0.42–1.9.

## editorial — Minimal editorial
```
            NEGATIVE DAYS PRESENTS
                Night Static              (serif, ≤12% of width)
               Fall Tour 2026
        with Glass Teeth · Low Orbit
          ┌──── framed photo ────┐
          └──────────────────────┘
   SATURDAY, NOVEMBER 27 · DOORS 8PM      (accent colour)
        PAPER TIGER · SAN ANTONIO, TX
        2410 N ST MARY'S ST, …
        $15 ADV / $20 DOS · 21+
```
Light background (paper white, cream, or a very light tint of the photo colour), dark text, wide letter-spacing on the fine print.

## lineup — Typographic lineup
```
NEGATIVE DAYS PRESENTA
┌──────────── photo strip ────────────┐
BRAILLE            ← every act on its own line, stretched edge to edge (fitStretch);
IMPERIOS             headliner line 1.5× taller (or the band logo); colours alternate fg / accent
FUNERAL HYMN
213 QUINTAS
16 ENE 2027 · 8PM  (heavy, stretched)
NODRIZA ESTUDIO · MONTERREY, N.L.   (heavy, stretched, accent)
tickets · address · logos
```
Dark stage or light paper background; the accent is a vivid photo colour checked for contrast ≥ 3.5 (`readableAccent`). Support binds are `support:0`, `support:1`, … (one layer per act).

## night — Themed night
```
RESOUND PRESENTS                (accent)
BRAILLE                         ← event name, stretched, balanced over 2 lines if long (accent)
Y AMIGOS
      ┌── photo, tilted ±3° ──┐
BRAILLE                         ← main band (or logo) below
con IMPERIOS · FUNERAL HYMN · 213 QUINTAS
SÁBADO 16 DE ENERO · 8PM        (accent)
NODRIZA ESTUDIO · MONTERREY, N.L.
tickets · age · logos
```
Deep background from the photo colour, white text, bright accent. Without an event name it falls back to the band (or logo) as the headline.

## admat — Tour admat
```
┌──────── photo ────────┐
BRAILLE                          ← logo or name
con PUNKIS · 213 QUINTAS
12 DIC · CDMX · FORO INDIE ROCKS  ← every stop (show date + tourDates), date order, bind `tour`
13 DIC · GUADALAJARA · BAR AMÉRICAS
16 ENE · MONTERREY · NODRIZA ESTUDIO
tickets · age · logos
```
Without tour dates (only reachable by hand) it shows the usual date / venue block.

## grid — Photo grid
2×2 square cells: the flyer's photo (`mainPhoto`) and three other photos of the pool (`photo:1…3`, picked by the seed, never "don't use" photos; a small pool repeats the main photo zoomed). Headline, then support / fans of / date / venue / tickets below.

## collage — Photo collage
Headline on top; 3–4 photos as prints in two staggered columns, each tilted ±3° and taped on two corners (never over a face), never overlapping; details below (date in the accent).

## promo — Promo badge
Big photo, headline and details below, and a **starburst badge** (`label: starburst`, bind `extras`) with, in order of preference: FREE W/ RSVP, the door price, the presale price, the age limit, the extras line. Minimal density drops the prices, so its minimal version has no badge.

## centerpiece — Logo centerpiece
The band logo as the artwork: as large as the middle allows, tinted with the accent; a photo strip on top; details below.

## cutout — Cut-out (background removed)
```
BRAILLE          ← name (or logo) huge at the top, drawn FIRST
 ⌒ ⌒ ⌒           ← heads of the cut-out band in front of the lower part of the letters
┌ band, no background ┐
details below
```
The photo's mask (`asset.cutoutId`) becomes its alpha. Tries photo tops from 0.45 to 1.05 × the name's height, and faces at 0.4 or 0.55 of the frame, until the band hides at most a third of the name *and* the cut is clean (`cleanCutout`: no grid cell along the crop's top edge above 0.55, at least half the band cells confident, and every main face has a body under it via `bodiesUnderFaces` so dropped dark shirts don't leave floating arms/heads). No clean cut → the plain photo below the name. Text under the photo doesn't count as covering its faces (stacking order).

## For fans of
`show.fansOf` (Show details → Event → "For fans of"; commas between names) prints as **FOR FANS OF A · B · C** / **PARA FANS DE …** (bind `fansOf`, accent colour) in `night`, `grid`, `collage`, `promo` and `centerpiece`. Minimal density drops it.

## Support acts with their city (every lineup)
From the user's own edit (`flyer-research.md` §7b): each act is its **name** (template font, `support:N`) plus its **city** (`origin:N`), lowercase in parentheses, in the light **note** font at about half size (`ORIGIN_SCALE`), on the same baseline.
- **Stacked** (one act per line, up to 4 acts): `actLines()` in `templates/common.ts`.
- **Joined on a flowing line** (5+ acts on the poster; always in house, night, editorial's short lineup, and the details block of the newer layouts): `actsFlow()`. Since 2026-11-27 (user: cities were as big as the names on joined lines). Each name is its own text with the layout's separator in front (" • " poster, ", " house, " · " night/editorial/others; none at the start of a line), its city follows small, and lines break only between acts. Optional inline label first ("NOS ACOMPAÑAN", bind `supportLabel`). Size: the largest that keeps the lineup on `maxLines` lines (1 everywhere, as before), clamped to the layout's min–max; below the minimum it wraps.
- There is no single `support` text any more in these layouts; show edits refresh the pieces by their binds.

## logowall — Logo wall
Photo on top, main band (logo or name), the support label ("CON", "W/" or the show's own), then a grid of the support acts: 2 columns for 2 or 4 acts, else 3, the last row centred. Each cell holds the act's logo (Show details → "+ Logo"; tinted, bind `support:N`) or, without one, its name in the display font. Date, venue and tickets below; no separate support line.

## settimes — Set times for fans (2026-12-12)
Not a flyer: made only by the gallery's **🕗 Set times** button (and ◐ → "Set times in this look"), never in flyer batches (`SPECIAL_TEMPLATES` in `templates/index.ts`; `getTemplate` and the gallery's layout filter use `ALL_TEMPLATES`). Needs start times on at least two acts (Show details → Lineup, typed or pasted as a running order: `model/setTimes.ts`).
- Content (user, 2026-12-12): title (HORARIOS / SET TIMES), one row per act in playing order (through midnight), **start times only** ("8:00 PM"), right-aligned; names in the display font, cities small in the note font; the **main band as its logo, bigger** (bigger name without a logo). **No date, venue or doors**: it goes in a carousel after the flyer.
- `style.backdrop`: `plain` (a colour; title and times a deeper/lighter shade of it) and `split` (photo on the top 40 %, list below) in default batches (`photo` darkened full-bleed still supported for saved files).
- `setTimesRecipes()` (generator): from scratch, the 3 best photos × 2 backdrops (`plain`, `split`; + 9:16 copies when the show's 9:16 switch is on); from a flyer, its photo, fonts, colours, treatment and format × 2 backdrops. Binds: `setTitle`, `setTime:N`, `setAct:N`, `setOrigin:N`. Card `▣` menu lets you swap to any other photo from the pool in 1 click.
- Export names end in `-horarios` (Spanish) / `-set-times`.

## runsheet — Running order for the bands ("ITINERARIO", 2026-12-12)
Not a flyer (`SPECIAL_TEMPLATES`): made via Gallery **🕗 Set times ▾ → Itinerario para las bandas** (`actions.makeRunsheet()`, creates both `02`-style `Black` and `08`-style `Colour` cards; replaces untouched earlier ones).
- Always **3:4 (1080×1440)** and always **Spanish**, styled like the fans' plain set-times cards (no corporate table chrome or zebra bars): centered `ITINERARIO` + event subtitle + date/span, centered 2-column list (right-aligned time ranges + left-aligned condensed band names with small duration; crew rows smaller and muted), and a centered footer with venue, address, doors time (`PUERTAS …`), and optional `show.bandNotes` (load-in / backline / soundcheck).
- Uses `ShowInfo.runningOrder` when pasted, or derives rows from hand-typed start/end times (`headlinerEnd`, `Act.end`) with gaps automatically becoming `Cambio de escenario N`.
- Card bar includes **Copy as text** (`📋`) for WhatsApp (includes venue, address, doors, all rows, and band notes); export names end in `-itinerario`.

## comunicado — Band statement (2026-12-24)
Not a flyer (`SPECIAL_TEMPLATES`): made by the gallery's **📣 Comunicado** button (`actions.makeComunicado()`) and ◐ → "Comunicado in this look" (that flyer's photo, fonts, colours, format, next to it). Needs text in Show details → Comunicado (or `comunicado.md` / `statement.md`, `.txt` too, in a Start-from-a-folder folder). Plan: `plans/flyers/comunicado-plan.md`.
- Text: `model/comunicado.ts` reads it (`# Title` or a short first line, blank-line paragraphs, `— NAME` sign-off) and never rewords it; `fitComunicado` picks the largest body size (2.8–5% of the width) and splits into 2–3 carousel slides only when the minimum doesn't fit one.
- Backdrops: `plain` (the show's colour, the logo on top), `photo` (darkened photo, text at 40% of the height or below the faces, whichever is lower; left out when it would need more slides than plain), `split` (photo 30% on top). No date or venue.
- One recipe per slide (`style.slide`); the slide number `k/n` shows on carousels. A Show details edit completes or trims untouched carousels (`resyncComunicadoSlides`).
- Export names end in `-comunicado` (Spanish) / `-statement`. No "More like this".
