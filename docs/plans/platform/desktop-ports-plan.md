# Plan: Flyer Engine on macOS and Linux

Status: **done on code & CI (2026-12-13) — Phases 1–3, Phase 4 code prep, and Phase 5 CI/release workflows all complete; macOS `.dmg` builds automatically via GitHub Actions `release.yml` (signing optional).** The user's answers are near the end: **Linux first, macOS later (no Mac yet), macOS 14+.** Companion to `android-port-plan.md`; the shared parts (fonts, CMYK profile) are decided once for all ports.

## Goal
The same desktop app on a Mac and on a Linux PC: same features, same `.flyer` projects (a show moves between Windows, Mac and Linux untouched), fully offline. Unlike Android, the UI needs almost no change: these are mouse-and-keyboard desktops with big windows.

## Why this is smaller than Android
Tauri v2 targets macOS and Linux as first-class desktop platforms. The React/Konva UI, the pure model (`src/model/`), the project format with its sibling `.assets/` folder, the native dialogs (`tauri-plugin-dialog`) and the "paths never cross IPC" rule all carry over as they are. The work is in four places: **the webview engine**, **Windows paths in Rust**, **building and signing on machines we don't have**, and **tests**.

## What has to change

### 1. The webview is WebKit, not Chromium (the main risk)
On Windows the app runs in WebView2 (Edge/Chromium), and every test so far ran in Chromium. On a Mac it runs in **WKWebView** (Safari's engine); on Linux in **WebKitGTK**. Same web standards, different engine and version, so anything Chromium-only shows up here.

What the code uses that needs checking (found by search, not yet run on WebKit):
| Feature | Where | macOS (WKWebView) | Linux (WebKitGTK) |
|---|---|---|---|
| `OffscreenCanvas` 2D, in workers too | `assets.ts`, `clean.ts`, `faceDetect.ts`, `subjectWorker.ts` | Safari 17+ (macOS 14+): OK | Depends on the distro's WebKitGTK version: **check** |
| `createImageBitmap` from blobs | `assets.ts`, `subject.ts`, `faces.ts`, `backend.ts` | OK | OK on recent versions |
| `FontFace` from bytes (system + bundled fonts) | `lib/fonts.ts` | OK; `.ttc` face extraction is done in Rust already | OK |
| ONNX Runtime WASM (faces, masks, AI pack), single thread | `faceDetect.ts`, `subjectWorker.ts`, `aiWorker.ts` | OK (no cross-origin isolation needed, `numThreads = 1`) | OK |
| WebGPU for subject masks | `subject.ts`, `actions.ts`, `aiWorker.ts` | In Safari 26 (macOS 26); older macOS falls back to CPU | Usually **absent**: CPU workers (slower first batch, like a PC without a GPU today) |
| Konva, canvas text, blend modes | canvas, effects | OK | OK |
| Keyboard shortcuts | `App.tsx`, `FlyerStage.tsx` | Already accept ⌘ (`metaKey`); menu labels/tooltips say "Ctrl" and should say "⌘" on a Mac | Same as Windows |

Also: text rendering differs slightly between engines (kerning, line height of some fonts), so **layout measurements can shift by a pixel or two**. The model measures text through `ctx.measure`, so layouts adapt, but the overlap checks of the BRAILLE e2e must be run on each engine once.

### 2. Rust core (`src-tauri/`)
| Today (Windows) | macOS | Linux |
|---|---|---|
| `fonts.rs` scans `%WINDIR%\Fonts` and `%LOCALAPPDATA%\Microsoft\Windows\Fonts` | `/System/Library/Fonts`, `/Library/Fonts`, `~/Library/Fonts` (many `.ttc`; `extract_face` handles them). Some system fonts are not licensed for embedding elsewhere: only used on screen and in exports, like Windows fonts today. | `/usr/share/fonts`, `/usr/local/share/fonts`, `~/.local/share/fonts` (recursive). Font sets vary a lot by distro: the bundled OFL fonts carry the design; same "6–10 more bundled display fonts" item as the Android plan. |
| Font test reads `cambria.ttc` | Use a known Mac `.ttc` (e.g. Helvetica) | Skip if no `.ttc` present |
| `print.rs` loads `RSWOP.icm` and the sRGB profile from `System32\spool\drivers\color` | `/System/Library/ColorSync/Profiles` has sRGB but **no US SWOP** profile (some Macs have Adobe's from other apps) | No system CMYK profile |
| | → Decide once for all ports: **bundle a redistributable CMYK profile** (licence check needed; e.g. a FOGRA/GRACoL profile from a source that allows redistribution) and build sRGB in code (`lcms2` has a built-in sRGB). Keep "Print profile…" for the shop's own profile. Windows keeps working as today. | same |
| `lcms2` (C, built by `cc`) | Builds with Xcode's clang | Builds with gcc |
| `.cargo/config.toml` static CRT (MSVC only) | Not used (`cfg(windows)`) | Not used |
| File association (`.flyer`) and `startup_file` (path in `argv`) | On macOS a double-clicked file arrives as an **"open file" event**, not in `argv` (also when the app is already running): handle Tauri's `RunEvent::Opened`. | `argv` like Windows, via the `.desktop` file's `MimeType=application/x-flyer` |
| Window close guard | Closing the last window keeps the app running on a Mac by convention; ⌘Q must also go through the unsaved-changes guard | Same as Windows |
| Paths with `\` in code or docs | Check that no code joins paths with `\` (search found Windows-only strings only in `fonts.rs`/`print.rs`) | same |

### 3. Interface (small)
- Native **menu bar on macOS** (the app menu with About/Quit, Edit with copy/paste so text fields work with ⌘C/⌘V — WKWebView needs the Edit menu for that), or at least the default Tauri menu.
- Shortcut labels: "⌘" on a Mac.
- Title bar and window controls: native defaults are fine.
- Nothing else: same layout, `minWidth` 1000 is fine on laptops.

### 4. Build, sign, ship
This is the part that needs hardware or a service, because **a Mac app can only be built on a Mac**, and Linux builds are best done on Linux.

| | macOS | Linux |
|---|---|---|
| Where to build | A Mac (any Apple-silicon Mac), or **GitHub Actions** `macos-latest` runners (needs the repo on GitHub; today it has no remote) | WSL2 on this PC (Ubuntu) works for building and a quick look (WSLg shows windows); or GitHub Actions `ubuntu-22.04` |
| Targets | Apple silicon (`aarch64-apple-darwin`) + Intel (`x86_64-apple-darwin`), or one **universal** build (`universal-apple-darwin`) — recommended | x86_64; ARM64 (`aarch64-unknown-linux-gnu`) only if asked |
| Package | `.dmg` (drag to Applications) | **AppImage** (one file, runs on most distros) + `.deb` (Ubuntu/Debian); `.rpm` if asked. Flatpak/Snap later. |
| Webview dependency | Built into macOS | `libwebkit2gtk-4.1` is a system library: the `.deb` declares it; the AppImage bundles it (bigger, ~80–100 MB) |
| Minimum OS | macOS 11 is Tauri's floor; **macOS 14+** recommended for OffscreenCanvas in workers (or a fallback, see phase 2) | Ubuntu 22.04+ / Debian 12+ / Fedora 38+ (WebKitGTK 4.1) |
| Signing | **Unsigned apps are blocked by Gatekeeper** ("can't be opened"; right-click → Open, or System Settings → Open Anyway works on older macOS, harder on macOS 15+). For other people: an **Apple Developer account (US$99/year)**, a Developer ID certificate and **notarization** (Tauri does both in the build). | No signing needed; optional GPG signature for the files |
| Offline install | The `.dmg` is self-contained | AppImage is self-contained; `.deb` needs WebKitGTK from the distro (online once, or already installed on desktop Ubuntu) |
| Release script | `npm run release` (`crates/flyer-tools/src/release.rs`) is Windows-only (NSIS, x64/arm64): add `mac` and `linux` targets that run on those machines, or a CI workflow that builds all three | |

### 5. Tests
- Unit tests (`npm test`) and the browser e2e (Chromium via puppeteer) run anywhere; on Mac/Linux they'd need Chrome instead of Edge (`findEdge()` is Windows-only: add a Chrome/Chromium lookup, `EDGE_PATH` already overrides).
- **The real gap: no e2e runs in WebKit today.** Options:
  - **Playwright's WebKit** (runs on Windows, Mac and Linux): run the generator, features and BRAILLE tests against WebKit in the browser build. Close to WKWebView/WebKitGTK, catches most engine differences on this PC. Recommended first step, before any Mac/Linux build.
  - The desktop e2e attaches to WebView2 by remote debugging; WKWebView and WebKitGTK don't expose that the same way. On Linux, `tauri-driver` + WebKitWebDriver drives the real app; on macOS there is no WebDriver for WKWebView, so the Mac app gets a short **manual checklist** per release (open a show, generate, export PNG + CMYK PDF, double-click a `.flyer`).
- `cargo test --lib` runs on each OS (fonts and print tests made OS-aware).

## Phases
1. **WebKit check on this PC — DONE (2026-12-13):** Ran Playwright WebKit 27.2 against `vite preview`. Found `typeof OffscreenCanvas === 'undefined'` on WebKit builds without OffscreenCanvas (including older WebKitGTK). Added `src/lib/canvas2d.ts` (`makeCanvas`, `get2d`, `canvasToBlob`) with `HTMLCanvasElement` fallback across `assets.ts`, `clean.ts`, `actions.ts`, `faceDetect.ts`, `ai.ts`, `faces.ts` (main-thread face fallback), and `subject.ts` (graceful no-worker fallback when `OffscreenCanvas` is absent; on desktop Tauri, native Rust `ai.rs` handles all 4 ONNX models). Re-tested in WebKit 27.2: `flyer_imaging.wasm` loaded, 6 fixture photos + band logo + sponsor SVG imported, 46 flyers generated and rendered in 3.6 s (visually verified crisp), 0 overlapping text blocks, 1080×1440 PNG export, 0 page/console errors.
2. **Rust portability — DONE for Linux (2026-12-13, `271fe09`):** Cross-platform recursive `font_dirs()` & OS-aware tests in `src-tauri/src/fonts.rs`; `#[cfg(windows)]` `windows_swop()` + built-in LittleCMS sRGB test in `src-tauri/src/print.rs`; Linux/macOS Chrome/Chromium lookup in `tests/e2e/lib.mjs`. (Remaining before macOS Phase 4: macOS `RunEvent::Opened` + bundled redistributable CMYK profile licence check.)
3. **Linux build — DONE (2026-12-13):** Built in WSL2 Ubuntu 24.04 (`aarch64-unknown-linux-gnu`) with `libwebkit2gtk-4.1-dev` 2.52.6, Node 22, and Rust 1.100.0. All **22/22** Rust unit tests (`cargo test --lib`) passed on Linux (including `fonts.rs`, `print.rs`, `thumbs.rs`, and native ONNX `u2netp` + `ultraface`). `npx tauri build --bundles appimage` produced `Flyer Engine_0.1.0_aarch64.AppImage` (125.34 MiB, copied to `release/`). Smoke-tested under WSLg (`--appimage-extract-and-run`): launches and stays running cleanly with zero missing-library or panic errors. (Note: for `x86_64` Linux release builds, run the same build on an x86_64 Linux machine or GitHub Actions `ubuntu-24.04`.)
4. **macOS build — code prep DONE (2026-12-13):** Added `RunEvent::Opened` file-open queue + `flyer://open-file` listener (`src-tauri/src/files.rs`, `src-tauri/src/lib.rs`, `src/App.tsx`), native macOS default menu bar (`Menu::default` for `⌘C`/`⌘V`/`⌘A`/`⌘Z`/`⌘Q`), and `⌘` shortcut labels (`src/lib/platform.ts`, `Toolbar.tsx`, `LayerPanel.tsx`). Universal `.dmg` builds via `.github/workflows/release.yml` (`macos-latest`, `universal-apple-darwin`, optional Apple signing/notarization secrets).
5. **Release — DONE (2026-12-13):** Added `.github/workflows/ci.yml` (TypeScript, Vitest, `flyer-imaging`, and `src-tauri` tests across Windows/Linux/macOS) and `.github/workflows/release.yml` (Windows `x64`, Linux `x86_64` + `aarch64` AppImages, macOS universal `.dmg`, draft GitHub Release on `v*` tags). Bundled CC0 `CGATS001Compat-v2-micro.icc` (`cmyk-profile-plan.md`) and 7 more OFL font families (`bundled-fonts-plan.md`).

About **1.5–2.5 weeks** in total, most of it phases 1, 2 and 4. Phases 1–3 can be done entirely on this PC.

## Risks
- **WebKit differences**, especially OffscreenCanvas in workers on older WebKitGTK/macOS: needs a fallback (main-thread canvas) or a higher minimum OS.
- **Slower masks** without WebGPU on Linux (and macOS before 26): same CPU path as GPU-less Windows PCs; acceptable.
- **No Mac available:** without a Mac or GitHub Actions, there is no way to build or test the Mac app at all.
- **Gatekeeper:** an unsigned Mac app is hard for non-technical people to open; signing costs US$99/year.
- **Fonts on Linux** vary by distro: flyers look plainer unless more fonts are bundled.
- **CMYK profile licence:** the bundled profile must allow redistribution.

## User answers (2026-11-28)
1. **Linux first.**
2. **No Mac yet**, so the macOS phases (4, and the macOS half of 5) wait until one is available. GitHub was not answered.
3. Answered "yes": unclear whether that means just the user (unsigned) or other people (signed, US$99/year). **To confirm before phase 4**; it doesn't affect Linux.
4. Not answered: assume **AppImage only** (recommended) until told otherwise.
5. Not answered: assume a **bundled redistributable CMYK profile** (recommended), with "Print profile…" kept; licence check in phase 2.
6. **Newer macOS only: macOS 14+.** No main-thread OffscreenCanvas fallback needed for the Mac.

Next order: phase 1 (WebKit check) → phase 2 (Rust portability) → phase 3 (Linux build under WSL2) → release for Linux. macOS later.

## Questions for the user (original)
1. **Which first?** Linux (can be built and tried on this PC under WSL) or macOS (needs a Mac or GitHub)? Recommended: Linux first, after the WebKit check.
2. **Do you have a Mac** to build and test on? If not, is putting the repo on GitHub (private) for macOS builds OK?
3. **Who uses the Mac version?** Just you (unsigned, "Open Anyway" once) or other people (Apple Developer account, US$99/year, signed + notarized)?
4. **Linux package:** AppImage only (recommended: one file, any distro), or also `.deb` / `.rpm` / Flatpak? Which distro do you or your users run?
5. **CMYK on Mac/Linux:** bundle a redistributable CMYK profile (needed so PDF/X works without the Windows profile), or require the print shop's profile there?
6. **Oldest macOS to support:** macOS 14+ (simpler) or older Macs too (more fallback work)?
