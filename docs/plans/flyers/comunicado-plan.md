# Plan: comunicado images (band statements) for Instagram

Status: **built and wired in 2026-12-24** (user: "include a feature to render comunicados", then "wire comunicados into the app"). Steps 1–3 done: model `src/model/comunicado.ts`, template `src/model/templates/comunicado.ts`, `comunicadoRecipes` / `comunicadoSlideCount` / `resyncComunicadoSlides` in `generator.ts` (24 unit tests); in the app: Show details → Comunicado box with a preview line, `comunicado.md` / `statement.md` (`.txt` too) read by Start from a folder, gallery 📣 Comunicado, ◐ → Comunicado in this look, export names `-comunicado` / `-statement`, the gallery's layout filter (automatic, `ALL_TEMPLATES`). Tests: `npm run test:e2e:comunicado` (fixture photos; words kept, no overlap, no face covered, carousels complete after a text edit) and the BRAILLE samples `node tests/e2e/run.mjs comunicado-samples`. Step 4 done 2026-12-25: comunicados are in the N1 coverage set (10 flyers, identical on Skia, in the golden hashes).

Found while making the samples (2026-12-24): the logo heads only the plain letter (with a photo the band is already there, and the text needs the room); over the photo the text starts at 40% of the height at the earliest, so the band always shows, and a photo whose faces sit low (BRAILLE's singer) gets no photo version, because it would need more slides than the letter; the split photo is 30% of the height and the text is centred below it. On 9:16 the empty band at the bottom is Instagram's reply-bar zone (outside the safe area). The user agreed to the recommended answers (Decisions, at the end). Layout work follows the preview-before-wiring rule: model, template, tests and sample sheets first, wired into the app only after the user's OK.

## Goal
A **comunicado** is a band's written statement, posted as an image next to the flyers: a cancellation, a date change, "our only show this year", a new member, a thank-you. From the statement text, the engine makes a small batch of comunicado images **in the look of the show's flyers** (fonts, colours, logo, photo, finish), sized for Instagram, with the text set so it reads on a phone.

## The BRAILLE example
`reference/test-shows/braille/comunicado.md` (git-ignored): a title, a greeting, three short paragraphs and a sign-off, about 90 words:

> **Comunicado**
> Hola, público de BRAILLE:
> Queremos dar a conocer que la fecha del 16 de enero (en Monterrey) será nuestro único show del año. No volveremos a tener presentaciones en vivo en lo que resta del 2027 (en ninguna ciudad).
> Queremos enfocar nuestro tiempo en futuros lanzamientos de estudio y también procurar nuestra salud mental.
> Dicho esto, nos alegrará muchísimo que nos acompañen en la que será nuestra última fecha por un buen tiempo.
> Nos vemos en el show. — BRAILLE

What the image shows: the title, the greeting, the paragraphs with space between them, the sign-off at the bottom right, the band logo (or name). The text is the band's, word for word: the engine never rewrites, shortens or translates it.

## What the user does
1. **Show details → Comunicado:** paste or type the text. Plain text or the Markdown the band sends: `# Title` (or a first short line) is the title, blank lines separate paragraphs, a last line starting with `—` or `-` is the sign-off. **Start from a folder** also reads `comunicado.md` / `comunicado.txt` from the folder.
2. A **"Comunicado" button** in the gallery toolbar (and "Comunicado in this look" on a starred flyer's ◐ menu, like set times). It makes a small batch: the layouts below × the show's photos/logo × looks.
3. Star, tweak in the editor (every block is a normal text layer), export PNG. File names end in `-comunicado` (Spanish) / `-statement` (English).

## Layouts (3, like the set-times backdrops)
All keep text inside the format's safe area; faces are never covered.
1. **Letter:** plain colour or paper background, logo (or band name) at the top, title, body left-aligned, sign-off right-aligned. Works without a photo; the default.
2. **Photo behind:** the band photo darkened (as the set-times photo backdrop), text in white over it, faces kept above the text block.
3. **Split:** photo on the top part, text below on a solid colour.

Text setting:
- **Body:** the show's note font (readable, not the display font), left-aligned, ragged right, line height ~1.35, one blank half-line between paragraphs.
- **Title:** the display font, as on the flyers. When the text has no title, the region's word: "COMUNICADO" / "STATEMENT".
- **Size:** the largest body size that fits the box, never below a minimum that reads on a phone (about 2.8% of the width, ~30 px at 1080). The fit uses the same measurer and wrapping as the flyers (`measure.ts`, `wrap.ts`), so the native renderer draws it with the same lines.
- **Too long for one image:** split at paragraph ends into 2–3 slides of an Instagram carousel, numbered small ("1/2"), each with the same look; the logo and title only on the first, the sign-off only on the last.

## Format
- **3:4 (1080×1440)**, the engine's Instagram format, so it sits on the grid with the flyers.
- **9:16 (1080×1920)** when the show's 9:16 switch is on (statements are often reposted as stories).

## How it's built (code plan)
- **Model (pure, `src/model/`, unit-tested):**
  - `ShowInfo.comunicado?: string`, the raw text. New optional field: older files open unchanged (`file-format.md` note, no migration).
  - `comunicado.ts`: `parseComunicado(text)` → `{ title?, paragraphs[], signOff? }` (Markdown headings, emphasis markers dropped, `—` sign-off, blank-line paragraphs, glued text from chats); `fitComunicado(parts, box, measure)` → body size and the slide split.
- **Template:** a new template id `comunicado` with the 3 layouts, deterministic (`ctx.rng` only), every layer bound (`comTitle`, `comPara:N`, `comSign`, `comSlide`), so editing the text in Show details refreshes the images. Not in the first batch (`inFirstBatch: false`).
- **Generator:** `comunicadoBatch(show, from?)`: from scratch (3 layouts × up to 3 photos × 2 looks) or from a starred flyer (its photo, fonts, colours, finish; the 3 layouts).
- **UI:** the Comunicado box in Show details, with a preview of how the text was read (title, paragraphs, sign-off); the button; a gallery facet "Comunicado".
- **Native renderer:** comunicados are text, photo and logo layers, the same kinds the flyers use, so `crates/flyer-render` draws them with no extra code. They join the N1 coverage set (`n1-replay.mjs` `SET=cover`) so the call-for-call and golden-hash checks cover them (`flyer-render-plan.md` §3).
- **Effort:** about 3 days (model + parser + fit 1, template 1, UI 0.5, tests and sheets 0.5).

## Steps
1. Model: `parseComunicado`, `fitComunicado`, unit tests (the BRAILLE text, a one-line statement, a long one that needs 2 slides, a text with no title, glued chat text).
2. Template + sample sheets of the BRAILLE comunicado in the 3 layouts and both formats → **user review** (preview before wiring).
3. ✅ Wire in: Show details box, folder file, button, gallery facet, e2e test (2026-12-24).
4. ✅ Add to the N1 coverage set; record and check (2026-12-25: flyers 92–101 of the coverage set, 102/102 identical after a replayer shadow fix, S10 166 hashes).

## Decisions (user, 2026-12-24: "yes to all four")
1. **Long text:** shrink to the minimum size, then split into 2–3 carousel slides.
2. **Backdrops:** all three (letter, photo behind, split).
3. **Date/venue on the image:** none; the text says what matters.
4. **Where it comes from:** the Show details box, plus `comunicado.md` / `comunicado.txt` in a "Start from a folder" folder.

## Found while wiring (2026-12-24)
- A text edit that changes the slide count left old carousels incomplete ("1/3" alone) or with clamped repeats of the last slide. Show details edits now complete untouched sets and drop untouched, unstarred slides past the new count (`resyncComunicadoSlides`, called from `rebuildAll`). Edited or starred slides are kept.
- A set whose photo version would not be made today (more slides than plain) is still completed: the user already had it.
- Start from a folder: the comunicado file is kept out of the event-info pick, so a folder with only `comunicado.md` and no event `.txt` doesn't read the statement as event info.
