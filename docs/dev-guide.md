# Developer Guide

Everything needed to build, run, test and ship the app on Windows 11.

## Toolchain (verified 2026-11-15)
- Node 26, npm 11
- Rust/Cargo 1.98 (MSVC target), WebView2 (preinstalled on Windows 11)
- Python 3.12 + Pillow, only for generating test images
- Microsoft Edge, used for headless end-to-end tests

## Everyday commands

| What | Command |
|---|---|
| Install dependencies | `npm install` |
| Desktop app, hot reload | `npm run tauri dev` |
| Browser only (no system fonts; save/export become downloads) | `npm run dev` → http://localhost:1420 |
| Unit tests (model) | `npm test` (Vitest, `src/**/*.test.ts`) |
| Type-check + web build | `npm run build` |
| Rust tests | `cd src-tauri; cargo test --lib` (app: fonts, files, print, imaging, native AI) and `cd crates/flyer-imaging; cargo test --release` (shared pixel code, its pixels checked against TS and Edge) |
| Helper tool tests | `cd crates/flyer-tools; cargo test --release` (the Rust tool behind `build:wasm`, `release`, `shortcut`, `clone-repos` and `skia`) |
| Rebuild the WASM modules | `npm run build:wasm` → `public/wasm/flyer_imaging.wasm` and `flyer_model.wasm` (needs the `wasm32-unknown-unknown` Rust target; after changing `crates/flyer-imaging` or `crates/flyer-model`). Model tests: `cd crates/flyer-model; cargo test --release`, identity vs TypeScript: `src/lib/modelWasm.test.ts` |
| Pixel-code timings | `BENCH=1 npx vitest run src/model/__tests__/imaging.perf.test.ts` (PowerShell: `$env:BENCH=1; …`); skipped in `npm test` |
| Picture sheets | `npm run sheet -- member-count <project.flyer>` (photos with their faces), `-- edge-faces <out.png>`, `-- batch-compare <before dir> <after dir> <out prefix>`. Tests: `cd crates/flyer-sheets; cargo test --release` |
| Rust vs TS A/B in the real app | `node scripts/bench/bench-rust-ab.mjs` (needs the release exe; switches in `src/lib/rustAb.ts`, `window.__flyer.ab`) |
| Set-times e2e | `npm run test:e2e:settimes` (BRAILLE, writes `output/set-times-*`) |
| Comunicado e2e | `npm run test:e2e:comunicado` (fixture photos: Show details box, 📣 and ◐, carousels after a text edit); BRAILLE samples `node tests/e2e/run.mjs comunicado-samples` |
| Long running orders e2e | `npm run test:e2e:runsheet-long` (12/16/20 bands, one vs two columns; writes `reference/test-shows/braille/output/runsheet-long-<date>/`) |
| Release exe (no installer) | `npx tauri build --no-bundle` → `src-tauri\target\release\flyer-engine.exe` |
| **Windows installers** | `npm run release` → `release\Flyer-Engine_<version>_x64-setup.exe` and `…_arm64-setup.exe` + `release\README.txt` (which one to download, SHA-256). `npm run release -- x64` (or `arm64`) builds one. Keep `version` in `package.json` and `tauri.conf.json` the same. Silent install for tests: `<setup>.exe /S`. Test the installed copy: `DESKTOP_EXE="%LOCALAPPDATA%\Flyer Enginelyer-engine.exe" npm run test:e2e:desktop`. The bundle identifier `com.flyerengine.desktop` is frozen from the first public release: never change it again. See `installer-plan.md` |
| Native renderer check (`flyer-render-plan.md` R1) | `target\skia-src\release\flyer-render.exe --check public/fonts bench/tmp/n1/replay-1080 bench/tmp/n1/replay-cover-1080 bench/tmp/n1/replay-cover-print`: per recorded flyer, whether its saved inputs are complete, the first canvas call where the renderer differs from the browser's trace, the first `putImageData` whose pixels differ (`firstPutDifference`), and the unported part it stopped at (one JSON line each, then a summary). `--check --quick` skips the inputs replay (15 s instead of 18 min). The core set (R2 photo-only flyers, batch flyers with plain photos, labels, text on an arc, soft fill, folds): `SET=core WIDTH=1080 node scripts/bench/n1-replay.mjs` → `bench/tmp/n1/replay-core-1080`. One flyer: `flyer-render.exe <flyer-XX.doc.json> public/fonts <out.rgba> --against <flyer-XX.json>` |
| Native renderer speed (`flyer-render-plan.md` R5) | WebView2: `TIME=1 RUNS=7 WIDTH=1080 node scripts/bench/n1-replay.mjs` (per flyer, decode + draw; app closed first). Rust: `flyer-render.exe --time 7 public/fonts [--width 320] bench/tmp/n1/replay-1080` (one flyer at a time) or `--batch 8 3 public/fonts …` (the whole folder on 8 threads, wall-clock); both take `--encode jpeg|png` and `--out <dir>`. The app's batch: `BATCH=1 WIDTH=320 node scripts/bench/n1-replay.mjs` (thumbnails through the render workers); its encoded bytes: `ENCODED=1` (→ `<dir>/encoded/`). `FLYER_RENDER_PROFILE=1` prints the time per canvas call and every call over 4 ms |
| Restore reference repos | `npm run clone-repos` |
| Build Skia like Chromium (native UI renderer, N1) | `npm run skia` (`-- --check` only checks; `-- --reset` after a patch changes; `-- --test` then runs `crates/flyer-render`'s unit tests on the same build). Needs LLVM, Ninja, Python and git; the tree goes next to the project (`..\skia-m159`, about 1 GB, 1 h from cold). Details: `crates/flyer-render/skia-patches/README.md` |

**Installer notes** (`installer-plan.md`):
- NSIS, per-user (no admin), Start-menu shortcut, `.flyer` file association: double-clicking a project opens it (`startup_project` in `files.rs`).
- WebView2: `embedBootstrapper`, i.e. downloaded while installing only if Windows lacks it. No fully-offline installer (user decision).
- The C runtime is linked into the exe (`src-tauri/.cargo/config.toml`, `+crt-static`): no Visual C++ redistributable needed. Check with `dumpbin /dependents`.
- Fonts shipped with the app: `public/fonts/` + `fonts.json` (OFL: Bebas Neue, Archivo Black, Zilla Slab). They win over installed fonts of the same name. Licences in **About**.
- This dev PC is **ARM64**: the x64 installer is cross-compiled (`--target x86_64-pc-windows-msvc`) and runs here under x64 emulation.
- Offline check: `npm run test:e2e:desktop` fails on any request that leaves the app. `DESKTOP_EXE=<path>` runs it against an installed copy.
- Native AI (`src-tauri/src/ai.rs`, `ort` crate): the first `cargo build` downloads ONNX Runtime and `DirectML.dll` into `%LOCALAPPDATA%\ort.pyke.io` (internet needed once, at build time only) and copies `DirectML.dll` next to the exe. `npm run release` ships it in the installer (beside `flyer-engine.exe`); without it the app falls back to the CPU.

**Shortcut:** `Flyer Engine.lnk` in the project root points to the release exe. It's created by `npm run shortcut` and git-ignored. Run it again if the exe moves. Rebuild the release exe (`npx tauri build --no-bundle`) after code changes, or the shortcut keeps launching the old build.

## Testing

`npm run test:e2e:features` exercises date-style settings, optional 9:16 generation/export/filtering, canvas text editing, zoom/pan, group selection/nudging and cleanup preview/apply with Revert.
`node tests/e2e/run.mjs template-samples` renders the sampled-batch layouts (grid, collage, promo, admat, centerpiece) on BRAILLE into `reference/test-shows/braille/output/new-layouts-2026-11-22/` for review (needs `output/braille.flyer`).

Editor controls: Ctrl+wheel zooms around the pointer; space-drag or middle-button drag pans; Fit resets the view. Shift-click selects multiple layers, and dragging from empty space makes a marquee. Multiple layers move, resize, rotate, nudge or delete together; grouped geometry commits as one undo step. Double-click text to edit; Ctrl+Enter or blur commits, Escape cancels. Alt bypasses snapping while dragging a single layer.

**Unit tests** cover the pure model:
- `showLayout.test.ts`: dates, prices, merging
- `generator.test.ts`: planning, determinism, density, every template's geometry
- `doc.test.ts`: migrations, serialization, colour

Shared fixtures are in `__tests__/helpers.ts`, with a fake `measure` (0.55 em per character).

**End-to-end tests** live in `tests/e2e/` (puppeteer-core driving the installed Edge):

| Command | What |
|---|---|
| `npm run test:e2e` | Main workflow on the web build with the fixtures in `tests/e2e/fixtures/`: dialog, 24 flyers, band logo, star/reject, more like this, edit round trip, show edit, export (PNG, print PDF), QR, save, reopen |
| `npm run test:e2e:braille` | The real BRAILLE show from `reference/test-shows/braille/` (skipped if absent). Spanish (`--lang=es-MX`). Writes every flyer to `…/output/` for visual review. **Colour only and no editorial layout for now** (user, 2026-12-14); `$env:BW=1` adds the B&W twins back, `$env:EDITORIAL=1` the editorial layout |
| `npm run test:e2e:braille-open` | Opens `output/braille.flyer` and opens card 8 in the editor (the "edit it myself" path) |
| `npm run test:e2e:desktop` | The release exe with real system fonts (build it first) |

- `run.mjs` builds the app, starts `vite preview` on :4173, runs the test and kills the server tree.
- The app exposes `window.__flyer = { useProject, useDoc, actions, renderPng }` (`src/main.tsx`) so tests can read state and render PNGs.
- Downloads are intercepted (`URL.createObjectURL`, `HTMLAnchorElement.prototype.click`).
- Use **real mouse clicks** (`page.click`), not DOM `.click()`. That's how the overlapping-cards layout bug was caught.
- **Test shows are reproducible:** the BRAILLE test pins `window.__flyerSeed`, so `output/NN-*.png` always match card NN of `output/braille.flyer`. It only replaces its own files in `output/`. The user's exports saved there are safe.
- **Adding a test show:** put files in `reference/test-shows/<band>/source/`, copy `braille.e2e.mjs`, and add an npm script.

**Testing the real desktop exe:**
```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
Start-Process src-tauri\target\debug\flyer-engine.exe
# then puppeteer.connect({ browserURL: 'http://127.0.0.1:9222' })
```
Native dialogs (save/open/export) block automation; the folder pickers are the exception: the desktop e2e sets `FLYER_E2E_PICK_DIR` in the app's environment and they use that folder instead of a dialog; `FLYER_E2E_SAVE_DIR` does the same for the CMYK PDF save. Test the Rust side with `cargo test` (`files.rs` has tests for name validation, the assets folder and pruning) and check dialogs by hand.

## Troubleshooting

- **`vitest` hangs:** it was scanning `reference/repos/` (thousands of third-party tests). `vite.config.ts` limits it to `src/**/*.test.ts`. Keep it that way.
- **"Permission denied" moving folders under `reference/`:** VS Code's git extension or the TypeScript server keeps handles on the nested repos. Close them, or re-clone (the repos are shallow and small).
- **Port 4173/1420 busy:** a leftover `vite preview` is running. Find it with `Get-CimInstance Win32_Process -Filter "Name='node.exe'"` and stop that PID.
- **Fonts look wrong in `npm run dev`:** expected. The browser fallback only knows 8 web-safe families. Use `npm run tauri dev` to get real system fonts.
- **A `.ttc` font shows only one style:** the FontFace API can't select faces inside a collection; only face 0 is used (`todo.md`).
- **Cards overlapping in the gallery:** the thumbnail button must keep `flex: none`, and the grid needs `grid-auto-rows: max-content` (`App.css`).

## Conventions
- Docs live in `docs/`, in English. Finished tasks move from `todo.md` to `done.md` with the date.
- Before calling a phase done: `npm run build`, `npm test` and `cargo test --lib` all pass, plus an end-to-end run.
- Commit only when asked. Commit messages end with the co-author line.
- Never import from `reference/`.

**Benchmarks need the charger.** On battery with energy saver the processor runs at about 40 % and everything takes 3–4× longer (2026-12-18). Sanity check: `bench-session.mjs` exports 24 flyers in about 1.7 s.

**After touching assets, opening or saving projects:** also run `npm run test:e2e:relink` and `npm run test:e2e:features`. They are not part of `test:e2e`, and relink had been failing unnoticed (2026-12-18).
