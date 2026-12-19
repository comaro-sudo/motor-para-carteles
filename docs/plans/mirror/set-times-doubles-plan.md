# No doubled people in set-times images

Status: **built, 2026-12-19.** User: "I like A better, but lets have B as an option".

## Problem
In a set-times image with the photo on top, the strip is wide (40% of the height). A tall photo whose members sit at different heights got mirrored sides to keep everyone in. The copies' faces were hidden, but their bodies still read as extra people.

BRAILLE: 3 of 37 photos (`braille-band-wall-sunset`, `punkis-collage-on-steps`, `punkis-night-pole`). The other 34 strips show no member's copy at the sides and stay as they were.

## What it does now
When the strip would show a member's copy at the left or right, the photo is shown once, unmirrored: its full width, only as tall as the band needs (62–73% of the strip in these three). The list doesn't move.

| | At the sides | |
|---|---|---|
| **A** | The image's background colour | Default |
| **B** | The same photo, heavily blurred and darker | ◐ Variations → "Photo sides" → Blurred (shown only when the photo is narrower than its strip) |

## Code
- `src/model/wholeBandStrip.ts`: `showsSideDoubles`, `wholeBandStrip`. Used by `withoutDoubles` in `templates/settimes.ts`.
- B is a second image under the main photo (bind `photoSides`, `softFill: true`), so it can be moved or deleted in the editor. Its faces don't count as faces.
- The blur: `src/model/effects/softFill.ts`, worked out on a 160 px wide picture. The Rust copy (`soft_fill` in `crates/flyer-imaging`) gives the same pixels (same checksum in both tests). The page uses the TypeScript one, as with `mirrorFaces`; the Rust one is for the native renderer, which is off.
- Edited images: editing the show keeps the photo's crop when the new one is for another frame shape (`applyShowToDoc`), so an older wide photo isn't stretched. Images saved before this keep their mirrored sides until they are made again.

## Checks
- `src/model/__tests__/wholeBandStrip.test.ts`, `setTimes.test.ts` ("set-times photo without doubled people").
- `node tests/e2e/run.mjs settimes-doubles`: every BRAILLE photo, both versions, pictures in `output/set-times-doubles-built/`. `settimes` clicks the ◐ option.

## Not covered
Copies of members whose face isn't detected, and the same doubles in flyer layouts (house, lineup), which keep the rules in `design-rules.md` §4.
