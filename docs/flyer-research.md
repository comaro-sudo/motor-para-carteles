# Flyer Research

What **140 real gig flyers** taught us about how local show flyers are made, and what the engine should do because of it.

**Source:** Instagram screenshots in `reference/flyers/` (git-ignored, third-party artwork). The folder has 146 files: 6 are blank white captures (~2.4 KB) and were ignored. A few are reposts or variants of the same show (Archer Oh, Dick Shoulders, The Chats, Asky So Black, Holding Absence, Bella Rose); they are counted once for frequencies.

The 140 flyers come from two scenes:

| Set | Count | Where | Language | Main venue |
|---|---|---|---|---|
| **MX** | 46 | Monterrey, N.L. (a few in Guadalajara and Saltillo) | Spanish | **Nodriza Estudio / Foro Nodriza**, ~38 of 46 |
| **US** | 94 | San Antonio, TX (one each in Austin and Denton) | English | **Paper Tiger** (2410 N St Mary's St, San Antonio, TX 78212), ~90 of 94 |

Genres: hardcore, metal, punk, emo, indie, post-rock, shoegaze, hip hop, electronic, rock en español, cumbia, plus **themed nights** (emo night, tribute/"vs" nights, cover bands, raves, Halloween, anime openings, a flea market).

## Key takeaways

1. **Every flyer is 3:4** (1080×1440). ✅ Default preset.
2. **Promoters reuse a house template.** About 25 of the US flyers come from one promoter (Resound Presents), all built from the same layout: same fonts and footer, a new background colour each time. Saved **house templates / brand kits** may matter more than auto-layout for regular promoters.
3. **There isn't one hierarchy.** There are headliner-led bills, equal-billing lineups, and themed nights where the **event name is the headline** and there may be no "main band".
4. **Language conventions differ by scene; info density does not have to.** Dates are D/M in Spanish and M/D in English, and the printed words differ (`PRESENTA` / `PRESENTS`, `PREVENTA` / `ADV`). In the sample, MX flyers *happened* to carry more info (address, time, prices, logos) and US flyers less. **That is a design choice, not a regional rule:** a Nodriza flyer can be as minimal as a Paper Tiger one (user decision, 2026-11-15). So:
   - the **language/region** setting only controls the date order, ordinals and printed words
   - **info density** (minimal: band, date, venue, city; or full: + time, address, prices, tickets, logos) is a separate per-flyer choice. The generator varies it across variants, and every template supports both.
5. **The main image isn't always a photo.** About half the US flyers use an **illustration or finished tour artwork**. The current default of turning the main photo black and white must become a choice.
6. **Placing the photo:** full bleed and **inset in a frame with margins** are both very common. Inset is the most common in the US set.
7. **One or two venues dominate each scene.** **Venue presets** would save the most typing (Nodriza Estudio, Paper Tiger, plus rooms such as "Side Room").

## 1. Format
All 140 are 3:4 portrait (screenshots are 472×628/630 px). Instagram's profile grid is 3:4, so **1080×1440 is the default preset**.

## 2. Layout archetypes

| # | Archetype | Examples | Structure |
|---|---|---|---|
| **A** | **Photo poster** | Insite, Quinto Atlas, DENY, San Venus, Coquí, Duunes, Identity Crisis, Blessing Offor, Ninth Key | Full-bleed photo. Band name (or the **city**) huge at the top. A compact date/venue block at the bottom. |
| **B** | **Illustration centerpiece** | Harvest, Fightback, Dios Plan, Aurum, Dick Shoulders, Kofein Kats, Casualties, Inoha, Wax & Dahopa, Soft Kill, Paper Tiger Pulga | Title at the top, a central drawing/engraving, the lineup + info below on a flat colour. **The most common type in the US set**, typical of punk, metal and indie. |
| **C** | **Typographic lineup** (equal billing) | Cometa a la Deriva, Pájaros Vampiro, Niños del Cerro, Re-Vuelo, Ghouls N' Fools, Burn Down tour, Bitter End, MF DOOM tribute | One line per band, each fitted to the full width, often in alternating colours. Images play a supporting role. |
| **D** | **Modular grid / boxes** | Otaku Nights, OKILLS 15, Sweeping Promises, Infame | Ruled boxes for title, date, venue and images; flat fills. |
| **E** | **Portrait grid / collage** | Speed, Dossey, Digital Haircut tour, Your Arms Are My Cocoon, Sunami/Speed, Freak Show | Several cut-out members or photocopy fragments, zine-style. |
| **F** | **Minimal editorial** | Lospetitfellas, No Hay Niños en el Parque, OJOSPIELCANELA, We Are Scientists, Ceremony, Pertinence, Paul Schalda | Lots of space, a small photo or line art, small centered serif/sans text. |
| **G** | **Promo badge** | Duokie `2x1`, Swallow The Sun `¡FALTAN 12 DÍAS!`, Freak Show `FREE WITH RSVP` starburst, `18+` starburst | Any archetype plus a starburst/sticker for an offer, age limit or countdown. |
| **H** | **House template** | Resound Presents ×~25 (Matt Maeso, Brainstory, Dinosaur Jr., Yellow House, Gus Dapperton, Amigo The Devil, Cardinal Bloom, The Gringos, Weatherday, Rico Nasty, Dent May, IVRI, Show Me The Body, Bunii, Nik Parr, Ella Boh…) | Fixed structure: `RESOUND PRESENTS` → **band name in an ultra-condensed black face, stretched to fill the full width** (long names deliberately run off the edges) → optional tour name → photo inset with side margins → `W/ SUPPORT` → `OCT 16 2026` / `PAPER TIGER` in heavy bold → footer `ENJOY MUSIC TOGETHER ----> RESOUNDPRESENTS.COM`. A **single solid background colour chosen to match the photo**. |
| **I** | **Tour admat** | Andrew Garden (4 Texas dates), Cash Only Tony's (2 dates), Holding Absence/arm's length, Archer Oh, Comeback Kid, Xibalba "Witchy Tour" | The band's **existing tour artwork**, with the local info added (`11/19 SAN ANTONIO, TX PAPER TIGER`) or a **list of dates and cities**. The engine's job is only to place the date/venue block onto supplied artwork. |
| **J** | **Themed night / party** | Emo Nite, Warped Tour Nite, SOAD vs Slipknot, Boy Harsher vs Crystal Castles, Y'all Out Boy, Electric Feels, GTA Rave, Blade Rave, Homoween, Otaku Nights, Fiesta Beatle | The **event name is the headline**. Below it: performers or DJs, or a "for fans of" list / logo wall of the artists being played. Often `FREE W/ RSVP`, `21+`, a costume contest or giveaways. |

**Implemented:** A is the current auto-layout (`src/model/showLayout.ts`).

## 3. Information on the flyers

Approximate share of flyers showing each field, per set:

| Field | MX | US | Examples / notes |
|---|---|---|---|
| Date | ~100% | ~100% | See §4 |
| Venue | ~100% | ~100% | Sometimes with a **room**: `PAPER TIGER (SIDE ROOM)`, `(SMALL ROOM)`, `MAIN STAGE` |
| City | ~60% | ~80% | US: **always `City, ST`** (`SAN ANTONIO, TX`, `SATX`). MX: `MONTERREY`, `Monterrey, N.L.` |
| Bands / performers | ~95% | ~95% | Missing on markets and some themed nights |
| Support acts | ~45% | ~75% | US: `W/`, `with special guests`, `with support from`, `direct support from`, `supporting`, `plus`, `co-headline`, `support TBA`. MX: `Invitados especiales`, `Bandas invitadas`, `Junto a`, `Amenizado por` (DJ) |
| Tour / event / series name | ~45% | ~50% | `Fall Tour 2026`, `USA West 2026`, `The Airwaves World Tour`, `Re-Vuelo 003`, `Vol. 3`, `Emo Nite` |
| Presenter | ~30% | ~40% | `RESOUND PRESENTS`, `Belalcazar presents`, `Gate Six presents`, `Paper Tiger presents`, `Negative Days presenta` |
| Ticket platform / URL | ~70% | ~30% | `Boletos en passline`, `Boletia`; `tickets at resoundpresents.com`, `jadymusic.net`, band sites |
| Time | ~70% | ~15% | MX: `8PM`, `20:00 HRS`, `PUERTAS 8PM`. US: `doors 6pm`, `Doors @ 7 / Music @ 8`, `7pm`, `7pm–12am` |
| Price | ~40% | ~12% | MX: `Preventa $150 / Taquilla $200`, `Cover $100`. US: `$20 adv / $25 dos`, `$12 pre-sale / $15 day of`, `$20/$25`, **`FREE W/ RSVP`** |
| Street address | ~50% | ~15% | Full address is common in MX and rarer in the US (`2410 N St Mary's St, San Antonio, TX 78212`) |
| Logo strip | ~65% | ~10% | Mostly an MX habit. US flyers show 1–3 small marks at most (`Live Nation`, label logos) |
| Age limit | ~5% | ~10% | `ALL AGES`, `18+`, `21+` |
| Band origin | ~20% | ~5% | `Clique (LA)`, `(PERÚ)`; US: `Ivy League (TX)`, `glitter grunge from Austin, TX` |
| Release note | ~15% | ~10% | `presentando su nuevo álbum`; `new album 'Half Cut' out 5 March`, `playing "With Love & Squalor" in full` |
| Extras | ~10% | ~10% | `+ VIP meet & greet`, `matinee`, `costume contest`, `giveaways`, `trae tu cosplay`, merch/vinyl market |
| Multiple dates (tour list) | ~2% | ~5% | `11/12 San Antonio · 11/13 Austin · 11/14 Dallas · 11/15 Houston` |

**Engine status:** every field in this table up to "Release note" is in the Show details dialog except **room**, **release note**, **extras** and **multiple dates**.

## 4. Dates

| Set | Styles seen |
|---|---|
| MX (D/M) | `VIERNES 20 DE NOVIEMBRE`, `SAB 7 NOV`, `27 . NOV . 2026`, `06.MARZO.26`, `27MZO`, `OCT 17`, `04 Marzo 2026`, `15 SEPTIEMBRE`, `05-DICIEMBRE` |
| US (M/D) | `NOV 13 2026`, `OCT 16 2026` (Resound), `11/19`, `11.11`, `10.29.26`, `11/9/26`, `12/6`, `SAT 9/19`, `Friday, Nov 20th 2026`, `SEPTEMBER 20TH`, `Oct 20th`, `DECEMBER 18` |

- **The order follows the language:** D/M in Spanish, M/D in English. The current `27 . NOV . 2026` style reads fine in both, but numeric styles must follow the locale.
- **English uses ordinals** (`20TH`, `31ST`); Spanish does not.
- The weekday appears on ~half the MX flyers and ~a third of the US ones. The year appears on ~60% of US flyers (Resound always) and less often on MX ones.

## 5. Typography

| Look | Where | Examples |
|---|---|---|
| Ultra-condensed black, **stretched to full width** | US house templates | All Resound flyers, Comeback Kid, Bella Rose, Duunes |
| Blackletter / gothic | metal, hardcore, emo, hip hop | Harvest, Agonista, Speed, Negative Force, Freak Show, Soft Vein, Archer Oh |
| Distressed / grunge / brush / death-metal logos | hardcore, punk, metal | Fightback, Unoauno, Casualties, Soft Kill, Ultra Sunn, Gate Six bills |
| Retro 70s groovy / bubble / cartoon | indie, psych, punk, parties | Niños del Cerro, Synesthesia, Wax & Dahopa, Kofein Kats, Buddha, Born Without Bones |
| Classic serif / editorial | indie, post-rock, tours | Versuno, Swallow The Sun, Aurum, Stereoscope, We Are Scientists, Pertinence |
| Handwritten / crayon / marker | DIY indie, emo | Kurt Travis, Radiator Hospital, Asky So Black, Cash Only Tony's, Worthless Highs |
| Monospace / typewriter / pixel | minimal, electronic | Lospetitfellas, Burn Down, Digital Haircut, Surely Tempo |

Patterns:
- **Fit-to-width, edge to edge.** Band names often fill the width exactly, and Resound lets long names run off the canvas. This calls for horizontal stretch (`scaleX`) as well as size.
- **Text on a curve/arc** (Born Without Bones around a globe, Cash Only Tony's along a road). Konva `TextPath` can do this.
- **Mixed fonts in one lineup**, with band logos replacing typed names (very common in metal/hardcore).
- **Text on labels or paper scraps:** coloured boxes, torn paper, receipts, stamps (Re-Vuelo, Radiator Hospital, Buddha, Homoween, Speed).
- **Mirrored / rotated / stacked** experimental type (Ninth Key, Sweeping Promises spaced out across the width).

## 6. Colour and image treatment
- **A single flat background colour picked from the photo** (Resound: blue, mustard, terracotta, lime, lilac, violet). Worth automating: suggest background colours from the main photo's palette.
- **Duotone / one-ink photocopy:** pink (Modele), red (Xibalba), green (San Venus, Sonido 13), blue (Holding Absence, No Somos Marineros), yellow (Negative Force, Soft Kill), purple (Boy Harsher).
- **B&W photo + one accent colour** (DENY, Speed, Matt Maeso, Ceremony).
- **Illustrations** carry about half the US flyers, often screen-print style with 2–3 inks.
- **Cutouts and collage:** members cut out over patterns or torn paper (Gufi, Dossey, Digital Haircut, Sunami/Speed).
- **Textures:** paper, photocopy, halftone, grain, plastic wrap, tape, barcodes.
- **Decorations:** stars, starbursts, hearts, barbed wire, checkerboards, flowers, skulls.

## 7. Hierarchy rules
1. The largest element is the **headliner**, the **event name** (themed nights), or the **city** (touring acts: `SAN ANTONIO`, `MONTERREY`).
2. Date + venue form one tight block, usually at the bottom. In the Resound template they are the second-largest text.
3. Support acts are 30–60% of the headliner size, or equal size in typographic lineups.
4. The fine print (address, tickets, URL, logos) sits in the bottom ~10%.
5. Presenter credits are small and sit at the very top.

## 7b. Learned from the user's own edits

The user edits generated flyers in the app, and those edits are the most direct design feedback. They're kept in `reference/test-shows/<band>/` (e.g. `braille/user-v3.png`).

| Edit (BRAILLE v3, 2026-11-16) | Rule now in the engine |
|---|---|
| **The support act's city** is set apart from the name: a **lighter, regular-weight sans** next to the heavy condensed name, at **about half the size**, **lowercase in parentheses**, **on the same baseline**, and the name + city pair **centred together**: `Imperio (monclova)`. A band without a city is just its name. | `actLines()` in `templates/common.ts`: one layer per name (`support:N`) and one per city (`origin:N`) in the pair's `note` font (Segoe UI → Calibri → Arial) at 0.48× (never below 2.1% of the width), baseline-aligned, centred as a unit. Used by poster and editorial (stacked lineups). |
| Logo removed, only the event name kept on top | Not a rule (one example). Variants already include typed-name and event-name-only headlines; watch for more edits like this. |
| B&W photo | Already a treatment. |
| Lineup reordered (213 Quintas first) and data corrected ("Imperio", Funeral Hymn from **Altamira**) | Data, not design: the BRAILLE test show uses the corrected lineup. |

### Favourites (BRAILLE, 2026-11-16)
The user picked 25 of 95 flyers (`reference/test-shows/braille/output/I-liked-these-the-best/`):

| Layout | Picked / made |
|---|---|
| Photo poster | 14 / 19 |
| House template | 6 / 19 |
| Typographic lineup | 4 / 19 |
| Themed night | 1 / 19 |
| Minimal editorial | 0 / 19 |

Also: 18/25 in colour, 18/25 with the band logo. → `template.preference` weights sampled batches accordingly.

## 8. What this means for the engine

> **Main workflow (decided 2026-11-15):** the user enters the event info once and drops in many photos of the main band, and the engine generates **a batch of different flyers** to choose from. The archetypes in §2 are the generator's **templates**. The treatments in §6 and the type looks in §5 are its **style axes**. See `plan.md` → "Main workflow".

### Done
- 3:4 default preset, layout A (photo poster), B&W + contrast option on images, stacked support acts, Spanish dates in the system locale, letter-spaced fine print.
- Show details fields: tour/event name, presenter, doors + show time, age limit, venue + address + city + state, headliner + origins, support label, tickets, presale/door price, logo strip.

### Gaps in the current engine
- **Main band is required.** Themed nights (J) and markets have none. Require *main band **or** event name*.
- **The main photo is always turned B&W.** That's wrong for illustrations and tour artwork (B, I). Add a choice: keep colour / B&W / duotone.
- **Numeric dates and copy words assume Spanish conventions.** English needs M/D order, ordinals and US wording (`W/`, `ADV/DOS`, `FREE W/ RSVP`).
- **No room/stage field** (Side Room, Small Room, Main Stage).
- **No "free with RSVP"** price option.

### Next (proposed, by impact; mirrored in `todo.md`)
1. **House templates / brand kits.** Save a layout + fonts + colours + footer text, and reuse it for every show (archetype H). The highest-value feature for regular promoters.
2. **Venue presets** (name, room, address, city, state), starting with Nodriza Estudio and Paper Tiger.
3. **Regional profile** (MX / US). Sets the date order and style, the printed words (`W/`, `ADV/DOS`, `PRESENTA`, `PREVENTA/TAQUILLA`) and which optional fields the dialog shows first.
4. **Image role at creation:** photo or illustration/artwork; placement full bleed or inset frame; colour, B&W or duotone.
5. **Lineup modes:** headliner + support (current), equal billing (fit-to-width lines), themed night (event name headline + performers / "for fans of" list).
6. **Fit-to-width text** with horizontal stretch, and an option to let it run off the edge.
7. **Background colour suggestions** from the main photo's palette.
8. **Tour admat mode:** drop in finished artwork, add a date/venue block, optionally a list of tour dates.
9. **Date style presets** (§4), including ordinals.
10. **Text background labels** (fill + padding) and **text on a path**.
11. **Badges** (starburst: FREE W/ RSVP, 18+, 2x1, countdown).
12. **Effects (Phase 3):** duotone, one-ink photocopy, halftone, grain/paper textures. **Cutouts (Phase 4):** text behind the subject, members over a collage.
