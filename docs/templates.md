# Template Catalogue

The layouts the generator uses. Each one corresponds to an archetype in `flyer-research.md` §2. All templates support both info densities (minimal/full), the "event name as headline" fallback for themed nights, and the **band logo** in place of the typed name: poster ≤92% width / 26% height, house full safe width / 20% height, editorial ≤62% width / 13% height.

| id | Name | Archetype | Photo | Fonts | Treatments (weight) |
|---|---|---|---|---|---|
| `poster` | Photo poster | A | Full bleed | condensed, heavy | B&W 4 · colour 3 · duotone 3 |
| `house` | House template | H (Resound-style) | Inset, full safe width, between headline and info | condensed, heavy | colour 7 · B&W 2 · duotone 1 |
| `editorial` | Minimal editorial | F | Framed, centred, ~72% width, aspect 0.8–1.3 | serif, mono | colour 6 · B&W 4 |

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

## Planned (from `flyer-research.md`)
- **C** typographic lineup (equal billing, fit-to-width lines)
- **J** themed night ("for fans of" lists)
- **I** tour admat (finished artwork + date/venue block)
- **B** illustration centrepiece
- **D** modular grid
- **E** portrait collage
- **G** promo badge (starbursts)
