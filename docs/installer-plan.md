# Installer and offline plan

**Goal:** one installer per CPU type. The **installer** may use the internet. Once installed, Flyer Engine must **work completely offline** on a **brand-new install** of Windows 10 or Windows 11, on x86 (Intel/AMD) or ARM PCs. "Completely" means every feature, with nothing fetched at run time and nothing that depends on what the user happens to have installed (Office fonts, Visual C++ runtimes, a recent WebView2).

Status (2026-11-17): **milestone 1 (x64) built** with `npm run release`. Decisions:
- x64 only (no 32-bit);
- WebView2 downloaded by the installer when missing (**no** fully-offline installer);
- fonts approved (Bebas Neue, Archivo Black, Zilla Slab).

Still to do: clean-VM checks (§9 step 6), code signing, ARM64 (§10).

## 1. What the app needs at run time today

| Need | Where it comes from now | Fresh Windows? | Action |
|---|---|---|---|
| WebView2 runtime | Windows | W11: built in. W10: usually comes with Windows Update, but **not** on an old ISO installed offline, LTSC, or with updates blocked | Installer makes sure it is there (§3) |
| Visual C++ runtime (`vcruntime140.dll`) | Rust MSVC builds link it dynamically by default | **Not** on a clean install | Link the CRT statically (§4) |
| UI code, Konva, React | Bundled by Vite into the exe | ✓ | Nothing |
| Face detection (ONNX model + ORT WASM) | `public/models/`, `public/ort/`, bundled | ✓ | Check that ORT never tries a CDN (§5) |
| Fonts for the templates | **System fonts**, scanned by Rust | **No:** Bebas Neue, Anton, League Gothic, Oswald (installed by the user), Rockwell, Haettenschweiler, Franklin Gothic (come with **Office**, not Windows) | Bundle free fonts (§6) |
| File dialogs, save/open | Tauri dialog plugin (Windows' own) | ✓ | Nothing |
| Internet | Nothing at run time (no updater, no telemetry, no CDN). The e2e tests use unpkg, but only the tests | ✓ | Keep it that way; add a test (§8) |

So a fresh PC fails today in three ways: the exe may not start (VC++ runtime), the window may stay blank (no WebView2 on an old W10), and flyers would look different (fonts fall back to Arial/Impact).

## 2. Targets

| Build | Rust target | Windows | Notes |
|---|---|---|---|
| **x64** | `x86_64-pc-windows-msvc` | W10, W11 on Intel/AMD | The main build. Also runs on ARM PCs under emulation, but slower |
| **ARM64** | `aarch64-pc-windows-msvc` | W11 on ARM (Snapdragon X etc.), W10 on ARM | Native: faster, better battery. The target is already installed here |
| ~~x86 32-bit~~ | `i686-pc-windows-msvc` | W10 32-bit only (W11 has no 32-bit edition) | **Not built** (user, 2026-11-17) |

The Rust dependencies (`tauri`, `tauri-plugin-dialog`, `ttf-parser`, `memmap2`) have no native C libraries, so ARM64 should build from this x64 PC by cross-compiling (needs the "MSVC ARM64 build tools" component of Visual Studio Build Tools).

## 3. WebView2: make sure it is there

Tauri's NSIS installer has a `webviewInstallMode` setting. Options:

| Mode | Installer size | Needs internet while installing | Fits? |
|---|---|---|---|
| `downloadBootstrapper` (default) | +0 | Yes, downloads ~150 MB if WebView2 is missing | OK: the installer may use the internet |
| `embedBootstrapper` | +~2 MB | Yes, same download | Same, slightly more robust |
| `offlineInstaller` | +~130–180 MB **per CPU type** | No | Safest: installs even with no connection |
| `fixedRuntime` (app carries its own WebView2) | +~180 MB | No | Never auto-updates. Only if Evergreen is blocked by policy |

**Decided:** `embedBootstrapper` only (internet is allowed while installing). No `offlineInstaller` variant (user, 2026-11-17). After install, WebView2 Evergreen updates itself through Windows Update when online, and works fine offline.

## 4. No Visual C++ runtime needed

- Build with a statically linked C runtime: `src-tauri/.cargo/config.toml` → `[target.'cfg(all(windows, target_env = "msvc"))'] rustflags = ["-C", "target-feature=+crt-static"]`.
- Check: `dumpbin /dependents flyer-engine.exe` shows no `VCRUNTIME140.dll` / `MSVCP140.dll`, only system DLLs.
- (Alternative: the installer runs the VC++ redistributable. Bigger, needs admin, and not needed with a static CRT.)

## 5. Face detection offline

- `ort.env.wasm.wasmPaths = '/ort/'` already points to bundled files. Check `onnxruntime-web` never falls back to jsDelivr when a file is missing (it can for some builds). Bundle exactly the files it requests, and add a test that fails if any request leaves `tauri://`/`http://tauri.localhost`.
- The CSP (`connect-src 'self' ipc: …`) already blocks remote fetches, so a fallback would fail. That's safe, but faces would then silently stop working. The test catches it.
- ARM64 WebView2 runs the same WASM, with no native ONNX build needed.

## 6. Fonts: bundle them

The templates name fonts in `src/model/fontPairs.ts` and pick the first one found on the system. On a fresh PC only the Windows fonts exist (Arial, Arial Black, Impact, Bahnschrift, Segoe UI, Georgia, Trebuchet MS, Times New Roman, Calibri…), so most pairs collapse to the same look.

- **Bundle free (SIL OFL) fonts** in the app as resources: Bebas Neue, Anton, League Gothic, Oswald, plus replacements for the Office-only ones (e.g. Roboto Slab or Zilla Slab instead of Rockwell; Archivo Black / Archivo Narrow instead of Franklin Gothic). Keep the licence files next to them, and list them in an "About / licences" screen.
- Load them through the same `FontFace` path as system fonts. The Rust side lists bundled fonts first (from the resource dir), then system fonts. The webview still never sees paths.
- **Saved projects stay the same on every PC:** a `.flyer` names its font families. If a family isn't there, fall back to the bundled equivalent and say so ("Rockwell not installed, using Zilla Slab"). Later, optionally embed the used fonts in `.flyer` exports.
- **Mexican Spanish text:** check that every bundled font has á é í ó ú ñ ü ¡ ¿.
- **Size:** ~1–3 MB of fonts.

## 7. Installer format and install location

- **NSIS** (`bundle.targets: ["nsis"]`; MSI only if a company wants it). NSIS supports x64 and ARM64.
- **Per-user install** (`installMode: "currentUser"`): no admin rights, goes to `%LOCALAPPDATA%\Programs\Flyer Engine`, with a Start-menu shortcut and an optional desktop shortcut. This replaces today's `Flyer Engine.lnk`, which points into `src-tauri/target/release`.
- One installer per CPU type: `Flyer-Engine_0.1.0_x64-setup.exe` and `Flyer-Engine_0.1.0_arm64-setup.exe`. Optionally a small launcher page/readme that says which to pick. Windows on ARM can also run the x64 one.
- **File association** for `.flyer` (double-click opens the project), via Tauri's `fileAssociations`.
- **Uninstall** keeps the user's projects and exported PNGs. They live in the user's folders, not the install folder.
- **Code signing:** without it, SmartScreen warns "unknown publisher". Options:
  - an OV/EV certificate;
  - Azure Trusted Signing;
  - for personal use, accept the warning.
  This is a decision, not a blocker (§11).
- **Versioning:** keep `version` in `tauri.conf.json` and `package.json` in sync. Name the installers after the version.

## 8. Tests and checks

**Automated, on this PC:**
- [ ] `npm run build`, `cargo test`, `tauri build --target x86_64-pc-windows-msvc` and `--target aarch64-pc-windows-msvc`, both producing an NSIS installer.
- [ ] `dumpbin /dependents`: no VC++ runtime DLLs (§4).
- [ ] **No-network e2e:** start the installed exe with WebView2 remote debugging, then log every request through CDP (`Network.requestWillBeSent`). Run the main workflow:
  - new show from the fixture folder;
  - generate;
  - face detection;
  - star, variations;
  - export PNG;
  - save, reopen.

  Fail on any request that isn't app-local (`http://tauri.localhost`, `ipc:`, `data:`, `blob:`).
- [ ] Fonts e2e: the gallery uses the bundled families, with no font fallback warnings.

**Manual, on clean virtual machines** (installer run once online, then the network adapter disabled):
- [ ] Windows 10 22H2 x64, installed from the ISO with **no updates** (the WebView2-missing case).
- [ ] Windows 11 24H2 x64, fresh.
- [ ] Windows 11 ARM64 (an ARM laptop, or an ARM VM). Install the ARM64 build, and also try the x64 build under emulation.
- [ ] (Windows Sandbox is not a clean test: it shares the host's WebView2 and fonts.)

On each one: install → disable network → start → main workflow → export → reopen the `.flyer` → uninstall → reinstall offline-installer variant.

## 9. Milestone 1: the x64 installer (Windows 10/11, Intel/AMD, 64-bit)

User decision 2026-11-17: **x86 = 64-bit only.** No 32-bit build. ARM64 is milestone 2.

**Deliverable:** `release/Flyer-Engine_<version>_x64-setup.exe`. Run it on any 64-bit Windows 10 (1809 or later) or Windows 11 PC. It may use the internet while installing; afterwards Flyer Engine works with the network off.

**Steps, in order** (each ends with something you can check):
1. **Static C runtime** (§4). Check: `dumpbin /dependents` lists no `VCRUNTIME140.dll`, and the exe starts on a clean W10 VM before any installer exists (copy it over by hand).
2. **NSIS installer config** (§3, §7):
   - `bundle.targets: ["nsis"]`;
   - `installMode: "currentUser"` (no admin);
   - `webviewInstallMode: embedBootstrapper`;
   - Start-menu shortcut, optional desktop shortcut;
   - `.flyer` file association;
   - an app icon (the default Tauri icon is still in place; see todo Phase 1).

   Check: install, start from the Start menu, double-click a `.flyer`, uninstall, and the user's projects are still there.
3. **Bundled fonts** (§6): pick the free look-alikes, approve them on a contact sheet, bundle them as resources, list them first, add the fallback mapping and a licences screen. Check: on a clean VM, the BRAILLE batch uses the same families as on this PC.
4. **Offline guard** (§5, §8): the no-network e2e on the installed app. It fails on any request that isn't app-local. Check: the main workflow passes with the network adapter disabled.
5. **Release script:** `npm run release` builds the x64 installer into `release/`, named after the version in `tauri.conf.json`, and prints its SHA-256.
6. **Clean-VM run:**
   - **Windows 10 22H2 x64** from the ISO with no updates (WebView2 likely missing, so the installer must fetch it);
   - **Windows 11 24H2 x64**.

   On each: install while online → disable the network → new show from a folder → generate → star → edit → export PNG → save → reopen → uninstall. Write the results in `done.md` and the steps in `dev-guide.md`.
7. **Optional:** code signing. (No fully-offline installer variant: user decision 2026-11-17.)

**Effort, roughly:** steps 1–2 are small, step 3 is the biggest (choosing and approving fonts), and steps 4–6 are medium (mostly VM setup and test time).

## 10. Milestone 2: ARM64 (later)
- Install the VS "MSVC ARM64 build tools", build with `--target aarch64-pc-windows-msvc`, and produce `Flyer-Engine_<version>_arm64-setup.exe` from the same config.
- Until then, ARM PCs can run the x64 installer under Windows' x64 emulation (slower, but it works). Check this once on a W11 ARM machine or VM.

## 11. Decisions for the user

- ~~**32-bit x86 build**~~: decided 2026-11-17, **no**: x64 only (plus ARM64 later).
- **WebView2 mode:** small installer that downloads WebView2 when missing (suggested), and/or a large fully-offline installer too.
- **Code signing:** buy/rent a certificate, or accept the SmartScreen warning for now.
- **Font replacements** for Rockwell / Franklin Gothic / Haettenschweiler: approve the bundled look-alikes on a contact sheet before switching.
