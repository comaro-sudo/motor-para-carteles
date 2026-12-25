# .flyer File Format

A project is saved as JSON in a `.flyer` file. Current version: **schema 4**. Types: `src/model/types.ts` (`ProjectFile`); code: `src/model/doc.ts` (`parseProject`, `serializeProject`).

## On disk (desktop)

```
Night Static.flyer          ← JSON (show, asset metadata, variants)
Night Static.assets/        ← one file per image: <assetId>.jpg | .png | .svg | .webp | .gif
    k3j9x0aa.jpg
    p02mzz1q.png
```

- Saving writes only the image files the folder doesn't have yet, then the JSON, then **deletes files in the folder that are no longer used**.
- "Save As" to a new place writes every image again.
- Opening reads the JSON, then each image file through the `read_project_asset` command (file name only, validated in Rust).

## In the browser (`npm run dev`)

There's no folder. Images are **embedded** as data URLs in each asset's `src`, and the project downloads as one self-contained file. `parseProject` accepts both forms.

## Schema 4

```jsonc
{
  "schemaVersion": 4,
  "presetId": "ig-3x4",                     // format used for new variants
  "show": {                                  // ShowInfo: the event, entered once
    "eventName": "", "presenter": "", "date": "2026-11-27", "doorsTime": "20:00", "showTime": "",
    "ageLimit": "", "venue": "Paper Tiger", "address": "", "city": "San Antonio", "state": "TX",
    "headliner": "Night Static", "headlinerOrigin": "", "bandLogoId": "q8w0ee1x", "supportLabel": "",
    "support": [{ "name": "Glass Teeth", "origin": "" }],
    "tickets": "", "pricePresale": "$15", "priceDoor": "$20",
    "photoIds": ["k3j9x0aa", "…"],           // the photo pool
    "logoIds": []
  },
  "assets": {
    "k3j9x0aa": {
      "id": "k3j9x0aa", "name": "band1", "mime": "image/jpeg",
      "width": 1920, "height": 2560, "aspect": 1.333,
      "analysis": { "avg": "#5a3b40", "palette": ["#cc3344"], "lumaTop": 0.42, "lumaMid": 0.3, "lumaBottom": 0.12,
                    "background": "dark", "content": { "x": 0, "y": 0.4, "w": 1, "h": 0.2 },
                    "grid": [/* 12×16 brightness, row-major */],
                    "quality": { "sharpness": 0.019, "blown": 0.01, "crushed": 0.22, "mean": 0.17, "levels"?: [0.01, 0.62] } },   // levels: 2nd/98th percentile brightness (2026-11-21)
      "file": "k3j9x0aa.jpg"                 // desktop; or "src": "data:image/jpeg;base64,…" (browser/legacy)
    }
  },
  "variants": [
    {
      "id": "sa99qoe1",
      "recipe": { "templateId": "house", "photoId": "k3j9x0aa", "seed": 123, "style": { /* Style */ } },
      "starred": true, "rejected": false, "edited": false,
      "artboard": { "presetId": "ig-3x4", "width": 1080, "height": 1440, "bleed": 0, "safe": {…}, "background": "#c0553a" },
      "elements": [ /* FlyerElement[] */ ]
    }
  ]
}
```

- `recipe: null` marks a hand-made flyer (from "Skip — blank canvas", or migrated from an old single-flyer file).
- Every variant stores its elements even if it could be rebuilt from the recipe. That keeps files faithful across app versions, even if a template changes.
- Unused assets (not in the photo pool, logos or any element) are dropped on save.
- 2026-11-22: `show.room?: string` (room/stage e.g. "Side Room", formatted alongside the venue name), `show.releaseNote?: string` (e.g. album release or special note), `show.extras?: string` (e.g. "+ VIP meet & greet", "costume contest"), `show.freeWithRsvp?: boolean` (formats price as "FREE W/ RSVP" or "ENTRADA LIBRE C/ RSVP", with optional door cover).
- 2026-11-22: `show.tourDates` (`[{ date, venue, city }]`), `show.brandKit` (`{ name, fontPairId, colors, templateId, onlyLayout?, footer? }`).
- 2026-11-22: `show.support[].logoId` (an act's logo). Optional, no migration.
- 2026-12-22: `analysis.heads` (`Crop[]`: head boxes of the people the pose model RTMO-s found, surest first; `[]` when it found nobody; also on `_mirrors` copies, moved like their faces). Heads with no face over them count as members whose face isn't visible (`model/heads.ts`). Optional, no migration; found when missing.
- 2026-12-23: `analysis.instruments` (`{ kind, box, score }[]`: guitars (bass too), mics, drums, cymbals, horns… found by D-FINE small Objects365, surest first; `[]` when none; on `_mirrors` copies too, moved like their faces) and `Head.hands` (`[x, y][]`, visible wrists as photo fractions). Together they say who plays; on crowd photos people much smaller than the players aren't members (`model/instruments.ts`). Optional, no migration: instruments are found when missing, only on photos with at least 6 people (others don't need them); heads saved before this have no `hands`, and a player is then the head just above the instrument.
- 2026-12-24: `show.comunicado?: string` (the band's statement as typed or read from `comunicado.md`); comunicado recipes have `templateId: "comunicado"`, `style.backdrop` (`plain` | `photo` | `split`) and `style.slide` (0-based carousel slide; missing = the first); binds `comTitle`, `comPara:N`, `comSign`, `comSlide`. Optional, no migration.
- 2026-12-19: image `softFill` (`true`: drawn blurred and darker, as a background), bind `photoSides` (that image on set-times images), recipe `style.photoSides` (`"blur"`; missing = plain sides). Optional, no migration.
- 2026-12-14: top-level `heldBack` (`{ recipe, photoId, reason }[]`: first-batch flyers held back for a face reason, waiting for the user to check that photo's faces; restored on open). Optional, no migration; left out when empty.
- 2026-12-14: `analysis.faceIds` (`{ box, id }[]`: a face fingerprint per face box, SFace on a YuNet-aligned crop, 128 numbers as int8 base64; used to recognise the same people across the show's photos). Optional, no migration; computed in the background when missing.
- 2026-12-14: `analysis.faceCandidates` (`{ box, score }[]`: every detection down to a score of 0.5; the faces are those at the detector threshold) and `faceLabels[].score`. Optional, no migration.
- 2026-12-14: `analysis.detectedFaces` (the detector's boxes, kept from the first time the user set the faces) and `analysis.faceLabels` (`{ box, label: member|other|notFace, source: detected|drawn, guess?, features }[]`, the user's latest choices as learning examples). Optional, no migration.
- 2026-12-14: `analysis.otherFaces` (faces the user marked as not band members in the Faces dialog; `facesManual` then means `faces` are exactly the members). Optional, no migration.
- 2026-12-14: `show.batch.skipLayouts` (template ids left out of this show's batches, e.g. `["editorial"]`). Optional, no migration.
- 2026-12-13: image elements may have `"mirrorPad": true` (virtual 3×3 mirror: `crop` may reach outside 0–1) and `"mirrorFaces": { "boxes": Crop[], "style": "vhs-light" | "vhs-medium" | "blur-soft", "seed": number }` (upside-down face copies in the mirrored floor, hidden with that style; boxes in photo coordinates). Recipes may have `style.mirrorFaces` (the ◐ choice; missing = `vhs-light`) and `style.zoomIn: true` (the "zoomed in" poster version). Optional, no migration; older files open unchanged.
- 2026-12-12: `show.headlinerStart` and `show.support[].start` (set start times, `"HH:MM"` 24 h, for the set-times image); recipes of set-times images have `templateId: "settimes"` and `style.backdrop` (`photo` | `plain` | `split`). Optional, no migration.
- 2026-12-12: `show.headlinerEnd`, `show.support[].end`, `show.runningOrder` (`{ name, start, end?, crew }[]`), `show.bandNotes` (optional production notes for bands), and `TextElement.label.fullWidth` for the bands' running-order image (`templateId: "runsheet"`). Optional, no migration.
- 2026-11-22: asset `cutoutId` / `cutoutOf` (cut-out mask, 320 × 320 grey PNG); image `cutout` (`{ maskId }`). Optional, no migration.
- 2026-11-22: image `tape` (`{ corners: ('tl'|'tr'|'bl'|'br')[], seed }`). Optional, no migration.
- 2026-11-22: `show.fansOf` (string, "for fans of" names); bind `fansOf`. Optional, no migration.
- 2026-11-22: text `label` (`{ shape: 'box'|'pill'|'starburst', fill, padding }`) and `arc` (−1…1).
- 2026-11-22: `analysis.facesManual` (face list corrected by hand in the editor).
- 2026-11-22: `show.dateStyle?: { preset: 'template'|'dots'|'plain'|'long'|'numeric', weekday?, year?, month?: 'short'|'long', separator?, ordinals?, case?: 'upper'|'title' }`. Missing preserves each template's existing style; explicit options are saved per project.
- 2026-11-22: `show.batch.portrait916` (missing/false = off) adds a 9:16 copy of every first-batch recipe. `recipe.format?: 'ig-3x4'|'portrait-9x16'` overrides the project preset. The 9:16 preset is 1080×1920, with text safe in x=54…950, y=240…1480; exports use `-9x16`.
- 2026-11-22: manual cleanup adds `edits.fills?: { box: Crop, method: 'patch'|'twin', twinId?: string }[]` or `edits.gradientKey`. Each applied preview is a new PNG asset whose `derivedFrom` links to its source; the full source chain stays saved for Revert. These additive fields require no schema bump.
- 2026-11-22: `show.language` is optional: `"es-MX"` or `"en-US"` forces printed copy and date order; missing follows the system language.
- 2026-11-21: `show.findSubject` (Show details option, off by default); `analysis.subject` (24 × 32 subject mask grid, 0–1, from u2netp).
- 2026-11-21: `style.finish` in recipes; image `finish: { kind, seed }` (seed from the photo id). Since 2026-11-22 only `clean` and `grain`; older `halftone`/`dither` values are drawn clean. `show.batch.grain` (grain versions of posters; missing = on).
- 2026-11-21: assets may have `derivedFrom` (the original of a cleaned copy; kept in the project for Revert) and `edits` (`{ crop?, undarken?, overlays?, key? }`); `analysis.hash` (dHash, 16 hex digits).
- 2026-11-21: `show.unusedPhotoIds` (photos kept in the pool but not used for new flyers).
- 2026-11-21: `show.batch` = `{ twins, dark, noBand }` (show dialog "Versions"; missing = all on).
- 2026-11-21 (optional fields, no migration): image `levels` (auto-levels for B&W/duotone; older files without it render as before), `quality.levels` in photo analysis (older assets fall back to the brightness grid), `style.darkTwin` in recipes (label of the dark-palette twin). On the desktop, `<name>.assets/.source-folder` remembers the folder the project was started from; only Rust reads and writes it (the path never reaches the webview).
- `_mirrors` companions (2026-11-19, optional fields, no migration): a photo may have `"mirrorId"`, the id of an asset named `<photo name>_mirrors` (3× as tall: the photo with flipped copies above and below) that has `"mirrorOf"` pointing back. It is not in `photoIds`. If its file is missing on open or relink, it is rebuilt from the original instead of being reported missing.

## Elements

```jsonc
// text
{ "id", "type": "text", "name", "role", "bind"?, "x", "y", "w", "rotation", "opacity", "visible", "locked",
  "text", "fontFamily", "fontWeight", "italic", "fontSize", "fill", "align", "lineHeight",
  "letterSpacing", "stroke", "strokeWidth", "stretch"?, "shadow"? }
// image
{ …common, "type": "image", "assetId", "aspect", "crop"?: { "x","y","w","h" },
  "grayscale"?, "contrast"?, "duotone"?: ["#dark", "#light"], "saturation"?, "luminance"?,
  "levels"?: { "black": 0.01, "white": 0.62, "gamma": 0.7 },   // B&W/duotone auto-levels (2026-11-21)
  "outline"?: { "color": "#000000", "width": 0.0017, "opacity": 0.4 },   // logo outline, width = fraction of the element width (2026-11-21)   // neon = saturation 1.1, luminance 0.08, contrast 22
  "tint"?: { "color": "#ffffff", "key": "alpha" | "light" | "dark" } }   // logo recolour
```

Units: `x`, `w` and `fontSize` are fractions of the artboard width; `y` is a fraction of its height. `letterSpacing` and `strokeWidth` are in em. `crop` is in fractions of the source image. `aspect` is the frame's height/width.

`bind` links a layer to a show field: `mainPhoto`, `presenter`, `eventName`, `ageLimit`, `headliner`, `headlinerOrigin`, `supportLabel`, `support` (joined) or `support:N` (one act) + `origin:N` (its city), `date`, `venue`, `address`, `tickets`, `logo:N`.

## Migrations (all in `parseProject`)

| From | Change |
|---|---|
| v1 | Image elements had an inline `src` → moved into `assets` |
| v2 | `show.support` was `string[]` → `{name, origin}[]` |
| v3 | A single flyer → a v4 project with **one edited variant**. `mainPhotoId` + `photoIds` (extras) → the photo pool `photoIds` |
| any | Assets missing `width`/`height`/`mime` get defaults (`mime` from the data URL) |

**Rule:** bump `SCHEMA_VERSION` only when old files need converting, add a migration step, and add a test in `__tests__/doc.test.ts`.
