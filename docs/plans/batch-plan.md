# Plan: batch size control and faster batches

Status: **built 2026-11-21** (done.md): part A (switches) and part B steps 1–2 (measure; background thumbnail queue, per-card store subscription, mirrors only when usable). BRAILLE: first 24 cards in 2.5 s, whole batch 9.7 s (was 23.7 s). Not needed so far: cheaper thumbnails, faster face search, worker rendering. TODO "Next up" items 2 and 3.

## Why
The first batch is every photo × every layout × {band name, none} × {colour, B&W} plus the dark twins. For BRAILLE that is **588 flyers**, and building and rendering them takes **34 s** on the dev PC. Import is only 3.4 s (measured 2026-11-21, BRAILLE e2e log). Your rules say the twins are on by default (2026-11-17, 2026-11-19, 2026-11-21), so the default stays, and the user gets a switch plus a faster pipeline.

## Part A — Batch size control
**Show dialog, "Versions" row** (create and edit mode), checkboxes, all on by default:
- `Colour + B&W twins` → `alsoBlackAndWhite`
- `Dark versions (house/editorial)` → `alsoDarkTwin`
- `Without band name` (only shown when the event name contains the band) → `alsoWithoutBandName`

Next to them, a live count: "≈ 588 flyers (25 photos × 5 layouts × …)". It is computed with the same `planRecipes` call, without building.

- **Saved per project:** `show.batch?: { twins: boolean; dark: boolean; noBand: boolean }`. Optional, so there is no migration (older files = all on).
- **Turning a switch off later** (edit mode, then Generate) doesn't delete existing flyers. It only stops making new ones. Starred and edited flyers are never removed by this. Gallery filters already hide looks you don't want.
- **"Twins only for photos that suit both looks"** (from the TODO): skip, because the auto-levels now make B&W work for dark photos too. Revisit only if you ask.
- `actions.applyShow` reads the switches instead of the hard-coded `true`s. The how-message reflects them.
- Tests: unit (planRecipes counts with each switch); the from-folder e2e unticks twins and checks the count halves; the BRAILLE e2e keeps all on (588).

## Part B — Faster batches
**Step 1: measure the split.** Time `buildFlyer` (layout, including the poster's face search over 162 candidates) separately from `renderThumbnail` (Konva + filters + encode), per layout, in the BRAILLE e2e log. Expected: rendering dominates, but the poster face search could be big too.

**Step 2: the fixes, in order of expected gain.** Do each, measure, keep what helps.
1. **Render only what is on screen.** `refreshThumbs` renders all 588 thumbnails up front. Render lazily: an `IntersectionObserver` on cards requests a thumbnail when the card is near the viewport, through a queue that renders visible cards first. The batch "finishes" as soon as the layouts are built (seconds), and thumbnails stream in while scrolling. Export and "Best first" don't need thumbnails (ranking is computed from the docs).
2. **Cheaper thumbnails.** Render at the card size (about 300 px wide, `scale ≈ 0.28`) instead of a larger one. Reuse each photo's filtered (B&W/levels/duotone) bitmap across its variants through a cache keyed by asset + filter attributes, instead of re-filtering per flyer. The same photo is filtered dozens of times today.
3. **Faster poster face search.** Measure first; if it matters, stop early at the first clear candidate (already done) and memoise `photoBox` crops per photo + options.
4. **Worker rendering** (only if 1–3 are not enough): render thumbnails in a Web Worker with OffscreenCanvas. Konva supports it in principle, but fonts and images must be loaded in the worker, so this needs care.

**Goal:** BRAILLE first screen of cards in **< 3 s**, the whole batch built in **< 10 s**, thumbnails streaming.

**Tests:** the e2e logs build and render times. The generator e2e asserts all cards eventually get a thumbnail after scrolling. The BRAILLE e2e still renders all PNGs for review (export path, unchanged).

## Docs to update when built
`generator.md` (versions switches), `file-format.md` (`show.batch`), `architecture.md` (thumbnail queue), `todo.md` → `done.md`.
