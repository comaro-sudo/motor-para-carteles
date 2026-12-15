# BRAILLE Review Notes (2026-12-13)

Findings and design rules from reviewing `411`, `412`, `493`, `637`, and `661` in `reference/test-shows/braille/output/`.

---

## 1. `411` & `412` (`dependientes.jpg`, `lineup` strip) — "is it possible to have the 2 faces here?"
- **What happened:** UltraFace-320 only detected the drummer's face (`{ x: 0.774, y: 0.523, w: 0.077, h: 0.092 }`). It missed the guitarist's face (`x ≈ 0.34..0.46, y ≈ 0.24..0.38`) because his head is tilted downward and half-covered by hair. Because only one face was known, `lineup` cropped around `y = 0.523`, cutting off the guitarist's head.
- **Can both faces fit in `lineup`?**
  - `dependientes.jpg` is square (`716×716`). The guitarist's face sits at `y ≈ 0.24..0.38` (top of hair `0.19`) and the drummer's face sits at `y ≈ 0.47..0.60`.
  - The vertical span covering both faces (eyes/nose/mouth) is `~0.36` (`y = 0.22..0.58`), which is right at the limit of `lineup`'s wide photo strip (`aspect ≈ 0.36`).
  - **Solved automatically (2026-12-13, see `docs/plans/mirror/horizontal-mirror-plan.md`):**
    1. `wideCropCutsBand()` detects when a wide strip would chop off either detected faces OR the top of the `u2netp` subject mask (`subjectTop`), so even when UltraFace misses the guitarist's hair-covered head, the engine knows he is there.
    2. `lineup.ts` grows the photo strip up to `0.36` of safe height when 2+ faces OR `subjectTop` + a face span vertically (`> 0.30`).
    3. `mirrorCropH()` uses the 3×-wide `_mirrors_h` companion **zoomed in vertically** to just the band's vertical span and shifted horizontally away from edge faces (matching `I-liked-these-the-best/old but gold/02-poster-color-full-logo(1).png`), so **both** faces show big and clear with **zero** duplicated faces at the edges — no manual face marking required.

## 2. `493` (`213quintas` B&W poster) — "I think BRAILLE Y AMIGOS should be white here."
- **What happened:** Behind `BRAILLE Y AMIGOS`, the left half (`BRAILLE`) sits over dark brick (`luma ≈ 0.18`) while the right half (`AMIGOS`) sits over bright white graffiti wall (`luma ≈ 0.88`).
- `textPerBox()` in `src/model/templates/poster.ts` already flips mixed-background text to **white + shadow**, but its threshold was `spread > 0.30` across 4 coarse grid slices — on this brick+wall pattern the coarse average spread landed just below `0.30`, so it kept black `#111111` text (which disappears into the dark brick on the left).
- **Rule learned:** Lower the mixed-background threshold in `textPerBox()` (e.g. `spread > 0.22`, or any box with both a dark slice `< 0.35` and a bright slice `> 0.65`) → **white `#ffffff` with shadow + subtle black outline**, which stays readable across both dark bricks and white walls.

## 3. `637` (`punkis 4 (3)` poster) — "why is there not a color version of 637?"
- **Exact reason:** In `src/model/generator.ts`, `poster` picks a random non-B&W treatment with weights `{ bw: 4, color: 3, duotone: 3 }`. For `punkis 4 (3)` on `poster`, the seed picked **`duotone`** (`637` & `639`), and the twin rule (`non-B&W ↔ B&W`) paired it with **`bw`** (`638` & `640`) — so no natural **`color`** version was generated in the first batch.
- **Applied (2026-12-13):** First batches (`planRecipes` with `mode: 'every'`) now pass `duotone: false`, so every photo × layout always gets natural **`color` + `bw`**. `duotone` remains available in **Generate more**, **More like this**, and **◐ Variations → Look → Duotone**.

## 4. `661` (`punkis 4 (4)` color full logo) — "661 is great"
- **Gold-standard reference to preserve:**
  - `BRAILLE Y AMIGOS` + `BRAILLE` logo cleanly stacked top-left over the blue background, clearing the hat.
  - Big, bold stacked support acts (`Punkis` / `Dependientes` / `213 Quintas` / `Imperio (monclova)` / `Funeral Hymn (altamira)`) + full-sized date/venue/address/tickets in the bottom-left.
  - Natural colour + film grain + per-box contrast (`COVER $100 MXN` automatically black over the bright sunlit area while white text sits over the darker areas).
