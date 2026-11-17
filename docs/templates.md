# Template Catalogue

The layouts the generator uses. Each one corresponds to an archetype in `flyer-research.md` §2. All templates support both info densities (minimal/full), the "event name as headline" fallback for themed nights, and the **band logo** in place of the typed name: poster ≤92% width / 26% height, house full safe width / 20% height, editorial ≤62% width / 13% height.

| id | Name | Archetype | Photo | Fonts | Treatments (weight) |
|---|---|---|---|---|---|
| `poster` | Photo poster | A | Full bleed | condensed, heavy | B&W 4 · colour 3 · duotone 3 |
| `house` | House template | H (Resound-style) | Inset, full safe width, between headline and info | condensed, heavy | colour 7 · B&W 2 · duotone 1 |
| `editorial` | Minimal editorial | F | Framed, centred, ~72% width, aspect 0.8–1.3 | serif, mono | colour 6 · B&W 4 |
| `lineup` | Typographic lineup | C | Strip across the top (27% of height) | condensed, heavy | colour 4 · B&W 3 · duotone 3 |
| `night` | Themed night | J | Framed, centred, tilted ±3° | condensed, heavy, serif | colour 4 · duotone 4 · B&W 2 |

**When a template is used** (`applies`): `lineup` needs a main band + at least one support act; `night` needs an event name. The others always apply.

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

## Support acts with their city (all stacked lineups)
From the user's own edit (`flyer-research.md` §7b): each act is its **name** (template font, `support:N`) plus its **city** (`origin:N`), lowercase in parentheses, in the light **note** font at about half size, on the same baseline, the pair centred together. Helper: `actLines()` in `templates/common.ts`. More than 4 acts fall back to one joined line.

## Planned (from `flyer-research.md`)
- **J+** "for fans of" artist lists / logo walls on themed nights
- **I** tour admat (finished artwork + date/venue block)
- **B** illustration centrepiece
- **D** modular grid
- **E** portrait collage
- **G** promo badge (starbursts)
