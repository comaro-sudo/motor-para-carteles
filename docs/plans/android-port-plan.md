# Plan: Flyer Engine on Android

Status: **planned 2026-11-27, no code yet.** Asked by the user ("plan an android port, don't write code yet"). Open questions for the user are at the end; the plan assumes the recommended answers.

## Goal
The main workflow on an Android phone (and tablet): enter the show info, add photos of the band from the gallery, get a batch of flyers, star / tweak a few, and **share them straight to Instagram or WhatsApp**. Fully offline, like the desktop app. Same `.flyer` projects on both, so a show can move between PC and phone.

## Two ways to get there

| | A. Tauri v2 Android app (recommended) | B. Installable web app (PWA) |
|---|---|---|
| What it is | The same app, built for Android with Tauri's mobile target: an APK with Android's System WebView and the Rust core | The existing browser build (`npm run build`), served once, then installed from Chrome with "Add to home screen"; works offline through a service worker |
| Reuses | All TS/React/Konva code; Rust core (fonts, files, CMYK) with Android-specific parts | All TS/React/Konva code; **no Rust** (no CMYK PDF, no system font scan) |
| Files | Android's file pickers and share sheet through Tauri plugins (some Kotlin) | Browser file input and the Web Share API (shares images to Instagram/WhatsApp on Android Chrome) |
| Install | APK (sideload) or Play Store | A URL; needs hosting once (any static host) |
| Effort | ~3–5 weeks | ~1–2 weeks |
| Risk | Tauri mobile is younger than desktop; Android build toolchain on Windows | Browser limits (memory, background), no Play Store presence |

**Recommendation: A**, keeping the code shared so B stays possible almost for free (the web build already runs without Tauri). If the user mainly wants to *try* flyers on the phone soon, B first is a cheap stepping stone: most UI work (touch, small screens) is the same for both.

## What has to change

### 1. Rust core (`src-tauri/`)
| Today (Windows) | Android |
|---|---|
| `fonts.rs` scans `C:\Windows\Fonts` and the user's font folder (`WINDIR`, `LOCALAPPDATA`) | Scan `/system/fonts` (readable by apps: Roboto, Noto, a few others; many `.ttc`, which `extract_face` already handles). Far fewer families than Windows, so the **bundled fonts matter more**: add 6–10 more OFL display fonts (condensed, heavy, serif, mono) so every font pair resolves on a phone. |
| `print.rs` reads Windows' `RSWOP.icm` for CMYK | No system CMYK profile on Android. Either bundle a freely redistributable profile (needs a licence check) or require the user's shop profile (as on desktop with "Print profile…"). `lcms2` builds for Android with the NDK (C code via `cc`): verify. |
| `files.rs`: native dialogs return real paths; a project is `Show.flyer` + a `Show.assets/` folder beside it; "Start from a folder" reads a whole folder | Android hands out **content URIs**, not paths, and a picked file gives no access to its siblings. So: (a) projects saved as a **single file** with the photos inside (the embedded format already opens, `P1`); (b) photos come from the photo picker (multi-select), not a folder; (c) "Start from a folder" becomes a folder picker via Storage Access Framework (`ACTION_OPEN_DOCUMENT_TREE`), or is dropped on mobile; (d) Relink isn't needed with embedded photos. The rule "paths never cross IPC" stays: the webview gets names and bytes only. |
| `export_png` / `pick_export_dir` / `write_export` use save dialogs and folders | Save to **Pictures/Flyer Engine** via MediaStore (no permission needed on Android 10+), and a **Share** button (Android share sheet: Instagram, WhatsApp, Drive). PDF export saves to Downloads. |
| `startup_file` (double-click a `.flyer`) | An intent filter for `.flyer` files ("Open with Flyer Engine") and for shared images ("Share → Flyer Engine" adds photos to a new show). |
| Window close guard (`onCloseRequested`) | Android's back button and app pausing: save the open project automatically on pause instead of asking. |

Plugins: `tauri-plugin-dialog` (works on Android for file pick/save; **folder picking needs checking**), `tauri-plugin-fs` for content URIs, a small **custom Kotlin plugin** for MediaStore saving, the share sheet and the SAF folder tree if the stock plugins fall short.

### 2. Engine and rendering (TypeScript, mostly unchanged)
- `src/model/` is pure and runs as is.
- **Konva** works with touch (tap, drag, pinch needs wiring for zoom).
- **ONNX models** (faces, subject masks, AI clean-up): WASM works in Android WebView; **WebGPU in Android WebView is not guaranteed** (check on target phones), so masks may run on the CPU: ~1–3 s per photo on a mid-range phone instead of 0.2 s. Mitigations: run them only for photos actually used, keep the worker pool small (1–2 workers), allow "subject detection off" by default on slow devices.
- **Memory:** phones kill apps that use too much. Today's first batch is ~900 flyers for 34 photos. On a phone: build flyers lazily (recipes are cheap; render thumbnails only for visible cards), cap photo resolution at import (already downscaled), and keep the full-size renders for export only.
- **Batch size:** default to a smaller first batch on phones (e.g. one flyer per photo per layout, twins/dark/grain off; the batch switches exist already), with "Generate more" for the rest.
- **App size:** models are 37 MB (u2netp 4.6, MI-GAN 28, text detector 4.7, faces 1.2). Ship faces + masks in the APK; the AI clean-up pack (33 MB) as an optional download or a Play "asset pack" (needs hosting), or keep it in and accept a ~60 MB APK.

### 3. Interface (the biggest part)
The UI assumes a mouse and a ≥1000 px window (`minWidth: 1000`). For phones:
- **Gallery** (the main screen): 2-column card grid; tap to open, long-press for the ◐/▣ menus (today on hover); star with a tap; **swipe** to reject.
- **Show details**: one long form → steps (Event, Lineup, Photos, Versions); photo picker button instead of drag-and-drop zones.
- **Editor** (finishing touches): full-screen canvas, pinch zoom and pan, tap to select, a bottom sheet instead of the Inspector side panel; double-tap text to edit (works today with a mouse); fewer controls than desktop (text, colours, crop/pan, badge, QR). Keyboard shortcuts stay for tablets with keyboards.
- **Drag a card onto another** (photo onto layout) → long-press a card, then "Use this photo in…".
- Responsive CSS: one layout for ≥1000 px (desktop, unchanged), one for phones (<600 px), tablets in between.

### 4. Build, sign, ship
- Toolchain on this Windows PC: Android Studio (SDK, NDK), JDK 17, Rust targets `aarch64-linux-android` (phones) + `x86_64-linux-android` (emulator); `npx tauri android init`, `npx tauri android dev` / `build`.
- **Signing is required on Android** (unlike the unsigned Windows installer): a release keystore, kept safe (losing it means users can't update). Sideloaded APK: the user allows "install unknown apps". Play Store: a developer account, an AAB build and a privacy listing ("no data collected, offline").
- Minimum Android 7 (API 24, Tauri's floor); target the current API level Play requires.
- Bundle ID: `com.flyerengine.android` or the same `com.flyerengine.desktop` (decide; separate is clearer).

### 5. Tests
- Unit tests: unchanged (pure model).
- E2E: Android WebView supports remote debugging (`chrome://inspect`, `adb forward`); puppeteer can connect like the desktop e2e (`attachDesktop`). Run the generator flow on an emulator (x86_64) and once per release on a real phone (ARM64).
- Device matrix: one low-end phone (3–4 GB RAM), one mid-range, one tablet. Measure: import time for 20 photos, first batch time, memory peak, export.

## Phases
1. **Spike (2–3 days):** `tauri android init`, build and run the current app on an emulator and a real phone as is. Record what breaks: fonts, file dialogs, WebGPU, memory with BRAILLE (34 photos). Decide A vs B with real numbers.
2. **Core (1 week):** Android font scan + more bundled fonts; single-file projects; photo picker; save to Pictures; share sheet; `.flyer` / shared-image intents; auto-save on pause; CMYK profile decision.
3. **Phone UI (1–2 weeks):** responsive gallery, stepped Show details, touch editor with bottom sheet, long-press menus.
4. **Performance (3–5 days):** lazy thumbnails, smaller default batch, model loading on demand, memory caps.
5. **Release (2–3 days):** signing, icons/splash, APK (and AAB if Play Store), e2e on emulator + phone, docs (`dev-guide.md`, `installer-plan.md` Android section).

## Risks
- **Memory on low-end phones** with big batches: the main risk; phase 4 exists for it.
- **No WebGPU** in the WebView on some phones: masks 5–10× slower; acceptable if they run only for used photos.
- **Storage Access Framework** quirks (content URIs, permissions that expire): the single-file project format avoids most of it.
- **Fewer fonts** on Android: flyers look plainer unless more fonts are bundled.
- **Tauri mobile maturity:** plugin gaps may need small Kotlin plugins.

## Questions for the user
1. **Who installs it?** Just you / a few people (sideloaded APK, no store) — recommended to start — or the Play Store?
2. **Phone, tablet or both?** Phones change the UI most.
3. **Full editor on the phone,** or gallery + light tweaks (text, colours, crop) with heavy editing on the PC?
4. **App size:** include the AI clean-up pack (~60 MB APK) or leave it out on Android (~25 MB)?
5. **CMYK PDF on the phone:** needed, or PNG + RGB PDF enough there?
6. **A or B:** go straight to the Android app, or try the installable web app first (faster, no Play Store, no CMYK)?
