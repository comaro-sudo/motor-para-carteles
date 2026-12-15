# Plan: bring back the 2-line joined lineup on photo posters

Status: **built (2026-12-14).** The user changed Q2 to **(a) big size** ("sorry, big size"), so the prototype as it was is the final version. Nothing is left to build.
- Tests: `faceLayout.test.ts` "big column or 2 joined lines". With a row of members where the column would sit, the lineup comes out joined (≤ 2 lines, faces clear); with faces high up, it stays a 5-line column.
- BRAILLE (colour only): 463 flyers, 1 poster still covering a face.
- **Watch:** batch build time. It was 1.5 s for 819 flyers before; now 3.6 s for 463 on a busy machine (import also took twice as long as usual). Re-time on a quiet machine. If it's real, only try `flow` options after the first face-clear standard layout.

The §0 notes below are kept for the record; the "small fine print" step is no longer wanted.

## 0. User decisions (2026-12-14)
- **Rule:** "choose either big column or 2 lines, use the one that doesn't hide a member's face". The big column is the default; the joined lines are used when the column would cover a member's face, or clearly more of the band. This is the prototype's rule.
- **Q1 → (a):** only when it helps. No extra version, no "band fills the photo" trigger.
- **Q2 → (b):** **small fine print** for the joined lines, like `old but gold` 001 / 409 / 519–522, not the prototype's big width-filling lines.
- **Q3 → not sure:** leave house / night / editorial / extra **unchanged** (they already use 2 joined lines) until the user asks.
- **Q4 → keep** the prototype.
- **Review of the prototype:**
  - 483–488 (213 Quintas): "joined lines work better than big columns";
  - 511, 512, 708, 709: "work both ways".

  So the trigger is right. Only the size changes.

### Remaining work (needs the go-ahead)
1. **Small joined lines.** In `poster.ts`, when `o.flow` is set, set the support lines at the fine-print size (about `0.032–0.038 × fullSw`, the size of the city/venue meta lines) instead of fitting the width.
   - Up to 2 lines, "•" between acts, cities in the lighter `note` font.
   - Bold display font as in 409 / 519–522.
   - Centred or left as the block is.
2. **Check:** the smaller block also frees more of the photo, so the 6 → 2 "covers a face" count should hold or improve. Re-time the batch build, which was 1.5 s → 6.6 s in the prototype run.
3. **Tests:**
   - the column covers a face → joined lines;
   - an empty wall beside the band → column;
   - the joined lines are smaller than the column's act size;
   - 6+ acts still flow.
4. **BRAILLE run plus sheets:**
   - the same 16 posters before/after (483–488, 511/512, 708/709 …);
   - one sheet beside `old but gold` 409 / 519 / 522 for the size.
5. **Docs:** replace the "being revised" note in `design-rules.md` §2 with the final rule.

The user asked: "what happened to some of these text layouts? now it's only a big column of bands. I think this worked better for some photos" (`I-liked-these-the-best/old but gold`), then "create a plan to reimplement the 2 lines of bands".

## 1. What happened
- **Before 2026-12-13:** the poster stacked the support acts one per line only up to `STACK_MAX` acts. BRAILLE has 5 acts, which is more than that, so its posters used the **joined line**: "Punkis • Dependientes • 213 Quintas • Imperio (Monclova) • Funeral Hymn (Altamira)" on 1 line, in small type.
- **Commit `caade13` (2026-12-13)**, learned from `I-liked-these-the-best` 01/16/51: "stack up to 5 acts big and bold; 6+ flows on 2 lines". Since BRAILLE has 5 acts, **every** poster got the big column.
- **"Old but gold"** shows both styles working, depending on the photo:
  - big column where there's empty wall or dark space next to the band (01, 03, 06, 1(1), 2(1), 16-a/b, 221-duotone, 4(1));
  - joined line where the band fills the photo (001, 007, 221-bw, 327, 409, 519, 521, 522, 661).

## 2. Approach: let the photo decide
Make the lineup style one of the poster's layout options (`PosterOptions.flow`), not a fixed rule:
- The **big column stays the default** (penalty 0).
- The **joined lines** (`actsFlow`, up to 2 lines, "•" between acts, cities smaller) cost a small penalty of 0.3. They're tried before side columns (0.45 / 0.7) and before shrinking the headline.
- So the poster switches to joined lines when:
  - the big column would **cover a face**; or
  - among the first 6 face-safe layouts, the joined lines cover **clearly less of the band** (subject mask under 70%). That's the existing rule for picking among layouts.
- 6+ acts still always flow on 2 lines, as today.

## 3. Prototype results (BRAILLE, 2026-12-14)
- Code: `src/model/templates/poster.ts` (the `flow` option, the penalty, the candidates, and `!o.flow` in the lineup block). About 15 lines.
- **16 of 168 posters** switch to joined lines: imperio (3), 213 Quintas (both copies), WhatsApp 11.55.19. The rest keep the big column.
- **Posters with text over a face: 6 → 2.**
- No member cut, no overlaps; unit tests (346), `test:e2e` and `test:e2e:braille` pass.
- Before/after sheets: `reference/test-shows/braille/output/review-2026-12-14-lineup-after/joined-1..4.png`. Small copies of every poster before the change are in `…/review-2026-12-14-lineup-before/`.
- **Difference from "old but gold":** the prototype's joined lines are **big** (fit to the width, so 2 lines). The old ones were **small fine print on 1 line** (001, 007, 327, 409, 519–522).
- Batch build time in that run went from 1.5 s to 6.6 s (thumbnails 15 → 34 s). The machine may have been busy, since the candidate list doubled but the search stops at the 6th clear layout. Re-time on a quiet machine. If it's real, only try `flow` variants after the first face-clear standard layout.

## 4. Questions for the user
1. **How often?**
   - (a) Only when it helps, as in the prototype (16 of 168 in BRAILLE).
   - (b) More often: whenever the band fills most of the photo (the subject covers more than ~55% of the lower half), even if the column clears the faces. This is closer to "old but gold".
   - (c) Both as separate versions (like the zoomed-in posters): every poster also gets a joined-lineup twin.
2. **Size of the joined lines:**
   - (a) big, as in the prototype, filling the width on 2 lines;
   - (b) small fine print, 1–2 lines, like 001/409/519–522;
   - (c) both, picked by how much of the photo the band fills.
3. **Other layouts** (house, night, editorial, extra) already use 2 joined lines (`maxLines: 2`). Leave them as they are?
4. **Keep the prototype** as the starting point, or revert it until the answers are in?

## 5. After the answers
1. Finish `poster.ts`; add the "band fills the photo" test if (b) is chosen; add the small-type size if 2(b)/(c) is chosen.
2. Unit tests:
   - a crowded photo (band filling the frame) → joined lines;
   - an empty wall beside the band → big column;
   - 6+ acts → always joined.
3. Run BRAILLE, then make before/after sheets against "old but gold" for the user.
4. Update `design-rules.md` §2: the support-acts rule now depends on the photo.
