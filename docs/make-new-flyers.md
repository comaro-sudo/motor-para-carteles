# Make new flyers (PowerShell)

All commands run in PowerShell from the project folder. The first time only: `npm install`.

```powershell
cd C:\proyectos\Motor-para-Carteles
```

## A new batch of BRAILLE flyers (different every time)

**For now these runs make colour flyers only, with no B&W twins** (user, 2026-12-14: quicker). To get the B&W twins too, set `$env:BW = 1` before the command (then `Remove-Item Env:BW`).

**And without the editorial layout** (user, 2026-12-14: "too indie, this is a punk and metal show"). `$env:EDITORIAL = 1` brings it back.

```powershell
$env:FLYER_SEED = Get-Random -Minimum 1 -Maximum 2000000000
"Seed: $env:FLYER_SEED"
npm run test:e2e:braille
Remove-Item Env:FLYER_SEED
```

- **Output:** `reference\test-shows\braille\output\batch-<seed>\` holds every flyer as `NNN-<layout>-<look>.png`, plus `braille.flyer` to open and edit in the app.
- **Time:** about 2–4 minutes. The `PASS` / `FAIL` lines are the engine's own checks. "flyers that still cover a face 0" is the one that matters most.
- **Same flyers again:** rerun with the same seed number.
- **Skipped flyers:** a photo that can't show every band member in a layout's photo area is left out of that layout, so batches have somewhat fewer flyers than photos × layouts.
- **Inputs:** `reference\test-shows\braille\source\`:
  - every `.jpg` / `.png` photo is used, except screenshots and `_mirrors` files;
  - the file with **"logo"** in its name is the band logo.
- **Show details:** the date, venue, price and lineup the test fills in are written in `tests\e2e\braille.e2e.mjs`, in the `fillShow(...)` call. Update that when `event info.txt` changes.

## Only some photos

```powershell
$env:FLYER_PHOTOS = "WhatsApp"      # photos whose file name contains this text
npm run test:e2e:braille
Remove-Item Env:FLYER_PHOTOS
```

Output: `reference\test-shows\braille\output\photos-WhatsApp\`.

## The newer layouts (grid, collage, promo badge, tour admat, logo centerpiece, cut-out, logo wall)

The first batch uses only poster, house, editorial, lineup and night (plus the tour admat when the show has tour dates). These others come from "Generate more" in the app; this renders four photos in each:

```powershell
node tests/e2e/run.mjs template-samples
```

Output: `reference\test-shows\braille\output\new-layouts-2026-11-22\`. It needs `output\braille.flyer` from a normal run first:

```powershell
npm run test:e2e:braille            # no FLYER_SEED: rewrites the main set in output\
```

## In the app instead

```powershell
npm run tauri dev                                   # development build
.\src-tauri\target\release\flyer-engine.exe         # after: npx tauri build --no-bundle
```

In the app: **New** → **Start from a folder…** → pick the show folder → check Show details → **Generate**. Then use **Generate more** / **More like this** for more variety, ☆ to star, and **Export starred**.

## If it fails

- **"Failed to launch the browser process":** usually Microsoft Edge has an update waiting. The tests handle this on their own since 2026-11-24. If it still fails, close Edge completely (so the update finishes), or point the tests at a specific Edge:
  `$env:EDGE_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\<version>\msedge.exe"`
- **`ERR_CONNECTION_REFUSED` in "no page errors":** a known flake of the local preview server. Run it again.
