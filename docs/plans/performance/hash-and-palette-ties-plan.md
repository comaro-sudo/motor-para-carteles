# Plan: stable duplicate fingerprints, and both colours when a photo's top colours are tied

Status: **built 2026-12-12** (see "Built" at the end). Asked by the user about the two differences left after the browser's shrinking method was written in Rust (`analysis-parity-plan.md` → "The browser's method in Rust"):
1. "On a few photos the duplicate fingerprint is up to 11 of 64 bits off": plan how to improve it.
2. "On 2 photos the main colour swaps, because two colour groups are nearly tied…": **create two versions for these cases**.

Both come from the same thing: a difference of 1–3 brightness levels (JPEG decoding in the browser vs Rust, or the inexact `'high'` shrink) landing right on a threshold.

---

## Part 1: duplicate fingerprint (dHash)

### How it works today
`hashOf` (src/lib/assets.ts) shrinks the photo to 9 × 8 grey with the browser's `'high'` quality; `dHash` (model/imaging/clean.ts) sets bit k when `left > right + 3` (a dead zone of 3 levels, so flat areas don't flicker). `duplicates()` calls two photos the same picture when the hashes are ≤ 6 bits apart (`DUP_BITS`) **and** the aspect is within 10 % **and** the brightness grids correlate ≥ 0.93. So a wrong hash can only make it **miss** a duplicate (the grid check blocks false matches), and only near the 6-bit line.

### Why bits flip
A bit is fragile when its two neighbours differ by about the dead zone (`left − right` within a level or two of 3): ±1–3 levels of noise flips it. In big flat areas many pairs sit there, so one photo can lose 11 bits. The Rust `'high'` emulation is 1–3 levels off, and JPEG decoding adds ±1–2.

### The fix
1. **Measure first (½ h):** in the BRAILLE comparison (TS vs Rust), classify every differing bit by its margin `|left − right − 3|`. Expected: all of them within ±3. If not, the 9 × 8 shrink itself is wrong somewhere (then fix the emulation, step 4).
2. **Stable-bit hash (main fix, both sides):** next to the 64 bits, compute a **mask of reliable bits**: bit k is reliable when `|left − right − deadZone| > 3` (clearly 1 or clearly 0). Stored as `analysis.hashMask` (16 hex digits, optional, no migration). Comparing two photos counts differing bits **only where both are reliable**, scaled to 64 (`bits × 64 / reliable`). With fewer than 32 reliable bits in common (very flat pictures), the hash doesn't decide and the grid correlation alone does (it already guards these cases). Old hashes without a mask count all bits as reliable, as today.
   Same code in TS (`dHash`, `hamming` → `hashDistance`) and Rust (`crates/flyer-imaging`), with the parity rules used so far (same integer maths; `left`/`right` are bytes, so this part is exact).
3. **Use the same 9 × 8 input on both sides:** with the browser emulation (`draw_image_high`) now, and with the defined area-average shrink once `analysis-parity-plan.md` step 1 is done (an area average over big blocks smooths decoder noise away, so almost no bit is near the line).
4. **Only if step 1 shows non-marginal differences:** fit the `'high'` emulation further (more probe cases at real photo sizes; Skia's odd-size mip filter and level coordinates).

### Tests
- Unit (TS and Rust, same cases): the existing duplicate tests still pass (re-saves, B&W edits, small crops are found; different flat pictures aren't merged); a new case adds ±2 levels of noise to every pixel of a picture and requires distance 0 over reliable bits; the mask is identical in TS and Rust for the same 9 × 8 input.
- Real photos: on the 38 BRAILLE images, TS vs Rust distance over reliable bits = 0 for every photo, and `duplicates()` gives the same groups on both sides.

Effort: ~½ day.

---

## Part 2: two versions when a photo's top colours are tied

### How the palette is used today
`analyze` sorts the 30° hue buckets by pixel count (48 × 48 sample) and keeps the top 5 as `palette`. The generator:
- `pickStyle`: `base = pickOne(rng, colors)`: the seed picks a palette **position**, so if two colours swap places the same seed picks the other colour; house and night backgrounds, lineup accents and half of the duotones come from it;
- dark twins: `colors[0]` (the main colour) for the background;
- the Inspector's swatches list the palette.

On the 2 BRAILLE photos (WhatsApp 11.55.19 (1): green vs mustard; punkis 4 (2): orange vs tan) the top two buckets have almost the same count, so a level or two of decoding noise decides the order, and with it the colours of their flyers.

### What the user gets
For a photo whose top two colours are **tied**, the engine makes **both versions**: every colour flyer of that photo comes once with each of the two colours as its main colour. Both versions are on the gallery card (with "One card per flyer", a small **Colour 1 / Colour 2** switch next to the Colour / B&W / Dark one), in the first batch and in "Generate more" / "More like this". B&W flyers don't get a second version (their colour doesn't depend on the palette). On BRAILLE this adds roughly one extra flyer per colour flyer of those 2 photos.

### How
1. **Tie in the analysis:** `analyze` also records the top bucket counts (`analysis.paletteCounts`, optional). A tie is `count₂ ≥ count₁ × (1 − TIE)`, with `TIE` measured on BRAILLE so decoding noise is covered with room to spare (first guess 8 %; step 0 prints both counts of the 2 swapped photos and of the 36 others). Same in TS and Rust.
2. **Canonical order for tied colours:** when the top two are tied, they're ordered by hue bucket index (not by count). Then TS and Rust agree on the order even when the counts flip, so the "first" version is the same everywhere. Lower places (3–5) get the same rule among themselves when tied, since `pickOne` can pick them too.
3. **The second version:** `Style` gets `mainColor?: 1 | 2` (missing = 1). For a tied photo, `planRecipes` (every mode) adds, next to each colour recipe, a copy whose style is picked with the two tied colours swapped (`pickStyle(…, { swapTop: true })`, same seed, so only the colour changes). `recipeKey` and the gallery's twin grouping include `mainColor`. Dark twins of version 2 use colour 2. Brand kits and colour locks override colours anyway: with a kit or a colour lock, no second version.
4. **Saved projects:** flyers store their colours in the recipe, so nothing already made changes. Photos imported before this have no `paletteCounts` and get no second version (or after "re-analyse photo", if wanted later).
5. **Batch size:** shown in Show details → Versions like the other versions (a line "+N flyers in a second colour for M photos with two equally strong colours"). On by default, as the user asked; a checkbox can turn it off if batches get too big.

### Tests
- Unit: tie detection (a synthetic photo with two equal colour areas is tied; 60/40 isn't); canonical order is the same when the counts are swapped by a few pixels; a tied photo's first batch has each colour recipe twice (`mainColor` 1 and 2) with the two main colours exchanged; B&W twins aren't doubled; brand kit / colour lock → no second version; `recipeKey` keeps both.
- Parity: TS and Rust give the same `palette` order and the same tie flag for all 38 BRAILLE photos.
- e2e (BRAILLE): flyers of WhatsApp 11.55.19 (1) and punkis 4 (2) come in both colours; review set `output/two-colours-<date>/` (contact sheet) before reporting.

Effort: ~1 day.

---

## Order
Part 1 step 1 and Part 2 step 0 (measure: ~1 h together), then Part 1 (½ day), then Part 2 (1 day). Before finishing: `npm run build`, `npm test`, `npm run test:e2e`, `npm run test:e2e:braille` (+ look at the output), `cd crates/flyer-imaging; cargo test`, `cd src-tauri; cargo test --lib`.

## User answers (2026-12-12)
1. **Yes:** the second colour version is on by default, with a checkbox in Show details → Versions to turn it off, and it also applies to "Generate more" and "More like this".
2. **Yes:** with "One card per flyer", the two colours share one card with a **Colour 1 / Colour 2** switch, like the B&W twins.
3. **Only the top two colours** get a second version. (Ties further down the list don't make extra flyers; step 2's hue-order rule for tied places 3–5 stays, only so TS and Rust pick the same colour for the same seed.)

Ready to build when the user says so.

## Questions for the user (original)
1. **Second colour version:** on by default for tied photos (as asked), with a checkbox in Versions to turn it off? And also in "Generate more" / "More like this", or only in the first batch?
2. **Gallery:** show the two colours as one card with a Colour 1 / Colour 2 switch (when "One card per flyer" is on), like the B&W twins?
3. **Only the top two colours,** or also when colours 2 and 3 are tied (more versions, more flyers)?

## Built (2026-12-12)
- **Part 1:** `dHashMask` / `hashDistance` / `HASH_MARGIN` / `MIN_RELIABLE_BITS` / `DUP_GRID_ALONE` in `model/imaging/clean.ts`; `hashOf` returns `{ hash, hashMask }`; `duplicates` compares only reliable bits (undecided → grids alone at ≥ 0.98). Rust: `dhash_from_9x8` returns the mask too (`src-tauri/src/imaging.rs`).
- **Part 2:** `model/palette.ts` (`rankBuckets`, `topColoursTied`, `paletteFor`, `PALETTE_TIE` 8 %); `analysis.paletteCounts`; Rust `rank_buckets` with the same rule. Generator: `Style.mainColor: 2`, `secondColourOf()` in every mode (first batch, Generate more, More like this), dark twins of the second version, `recipeKey` includes it; brand kit / colour lock → none. Show details → Versions: "Both main colours (photos with two equal colours)", on by default. Gallery: label "· colour 2"; with "One card per flyer" it shares the card (same seed).
- **Tests:** `src/model/__tests__/ties.test.ts` (8); Rust `tied_palette_buckets_in_hue_order`, `hash_mask_marks_bits_near_the_dead_zone` (same numbers as TS).
- **Real photos (38 BRAILLE, browser import vs Rust import):** reliable-bit fingerprint distance 0 on 33 photos, 4–7 on 4 (punkis 1–3, 213 Quintas), undecided on the flat logo; tie flags agree on 36 of 38. Palette **counts** still differ by up to ~25 % on some photos: not decoding, but Edge drawing straight from the JPEG bitmap (see `analysis-parity-plan.md` → "Found 2026-12-12 (later)"). Until the import analyses decoded pixels, the second-colour versions on a photo can differ between a folder import on desktop and a dropped photo.

