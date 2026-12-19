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
| Face recognition models (2026-12-14) | `public/models/face_recognition_sface_2021dec_int8.onnx` (9.9 MB, Apache-2.0) + `face_detection_yunet_2023mar.onnx` (0.23 MB, MIT) | ✓ (in `dist/`) | **About +10 MB per installer.** Licences in `public/models/` and About |
| Native AI on desktop (2026-12-13: `ai.rs`, `ort`) | ONNX Runtime linked into the exe; **`DirectML.dll`** (~17.6 MB) beside the exe for the GPU | ✓ once packaged | `npm run release` adds `DirectML.dll` to each installer (bundle resource → `$INSTDIR\DirectML.dll`). Without it: CPU fallback. **To check:** DirectML's redistribution licence text, to add to `public/licenses/` and About |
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

The Rust dependencies (`tauri`, `tauri-plugin-dialog`, `ttf-parser`, `memmap2`) have no native C libraries. **Correction (2026-11-21):** the dev PC is **ARM64**. Its default build (`src-tauri/target/release/flyer-engine.exe`) is already a native ARM64 exe, and it is what the desktop e2e tests. The x64 installer is the cross-compiled one (`--target x86_64-pc-windows-msvc`). Both Rust targets are installed.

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

- (2026-11-22: the ONNX Runtime files are now bundled by Vite next to the code that loads them; no `/ort/` folder.) Earlier: `ort.env.wasm.wasmPaths = '/ort/'` pointed to bundled files. Check `onnxruntime-web` never falls back to jsDelivr when a file is missing (it can for some builds). Bundle exactly the files it requests, and add a test that fails if any request leaves `tauri://`/`http://tauri.localhost`.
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
   - ~~an app icon~~ done 2026-11-21: `assets-src/app-icon.png` (drawn by a script, original) → `npx tauri icon assets-src/app-icon.png` (Android/iOS outputs deleted).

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

## 10. Milestone 2: ARM64 installer (planned and **built 2026-11-21**)
Most of the work is done already: the native ARM64 exe builds on this PC and passes the desktop e2e (fonts, faces, offline guard, file association). What's missing is the installer and its checks.

**Steps:**
1. **Release script:** `npm run release` (`crates/flyer-tools/src/release.rs`) builds a list of targets, `x64` (`x86_64-pc-windows-msvc`) and `arm64` (`aarch64-pc-windows-msvc`), each with `--target … --bundles nsis`. Output: `release/Flyer-Engine_<version>_x64-setup.exe` and `…_arm64-setup.exe`, each with its SHA-256. `npm run release` builds both; `npm run release -- x64` builds one.
2. **Static C runtime:** `.cargo/config.toml` already applies `+crt-static` to every MSVC target. Check with `dumpbin /dependents` on the ARM64 exe: no `VCRUNTIME140.dll`.
3. **WebView2:** the embedded Evergreen bootstrapper is the same small file for all CPU types and installs the matching runtime. Check on an ARM machine without WebView2 if one is available (W11 ARM always ships it, so the realistic case is "already there").
4. **NSIS on ARM64:** Tauri's NSIS bundler supports ARM64. Check: the installer runs natively (Task Manager shows the app as ARM64, not "x64 (emulated)"), installs per-user, Start-menu shortcut, `.flyer` association.
5. **Same identity for both:** the same product name, identifier and install folder, so installing the other CPU type later **replaces** the first (one entry in Apps). Check: install x64 on the ARM PC, then ARM64 over it, and see one app and one `.flyer` association.
6. **Desktop e2e on the installed copy:** `DESKTOP_EXE="%LOCALAPPDATA%\Programs\Flyer Engine\flyer-engine.exe" npm run test:e2e:desktop`, for the ARM64 install on this PC.
7. **Which to download:** a short `release/README.txt` (generated by the script): "Windows on Intel/AMD → x64; Windows on ARM (Snapdragon) → arm64; not sure → x64 (it also runs on ARM, more slowly)".

**Result (2026-11-21):** `release/Flyer-Engine_0.1.0_arm64-setup.exe` (7.5 MB) and the x64 one (7.7 MB), plus `README.txt`. Installed silently over the old x64 copy on this ARM64 PC: one Apps entry (keyed by the product name), `.flyer` association kept, installed exe is native ARM64 with no VC++ runtime imports. Desktop e2e on the installed copy: all pass (150 requests, all local). Finding: the NSIS uninstall entry and install folder follow the **product name**, not the identifier, so changing the identifier upgraded in place; only the WebView2 data folder moved (`%LOCALAPPDATA%\com.flyerengine.desktop`; the old `com.flyerengine.app` cache is left until the user says to delete it).

**Effort:** small. The script change is about 20 lines, plus one build and one install/e2e cycle on this PC. Windows 10 on ARM is rare and end-of-life; it gets no separate test, only "should work".

## 12. Bundle identifier: change it before the first public release (**done 2026-11-21**: `com.flyerengine.desktop`)
**Today:** `"identifier": "com.flyerengine.app"`. Tauri warns because identifiers ending in `.app` clash with macOS bundle naming. That is harmless on Windows, but it is the app's permanent identity.

**What the identifier controls on Windows:**
- The app data folder: `%LOCALAPPDATA%\com.flyerengine.app\`. Today it holds **only the WebView2 cache** (`EBWebView`). The app keeps no settings, history or projects there. Projects live wherever the user saves them.
- WebView2 storage (localStorage/IndexedDB): **not used** by the app today.
- Installer identity (NSIS) and the `.flyer` file association use the product name and the identifier. Changing the identifier makes a **different app** to Windows: a new install sits beside the old one instead of upgrading it.

**So the cost of changing it is lowest now** (no public users, nothing stored). After a public release it would need a migration.

**Plan:**
1. **Identifier: `com.flyerengine.desktop`** (user decision 2026-11-21). Was: suggested `com.flyerengine.desktop` (no `.app`, reverse-domain style). If you own a domain, use it (for example `mx.<yourdomain>.flyerengine`). It never changes again after the first public release.
2. Change `tauri.conf.json` → `identifier`. Nothing else in the code uses it (checked 2026-11-21: no `app_data_dir`, no localStorage).
3. **This dev PC:** uninstall the old build (Apps → Flyer Engine), install the new one, and check one entry in Apps, the Start-menu shortcut and the `.flyer` association. Optionally delete the stale `%LOCALAPPDATA%\com.flyerengine.app\` cache folder (only a WebView2 cache, safe to delete; ask before deleting).
4. **No migration code:** there is nothing to migrate. Note in `dev-guide.md`: "the identifier is frozen from v1.0.0; never change it again".
5. Rebuild both installers; run the desktop e2e on the installed copies.

**When:** together with milestone 2 (one rebuild/reinstall cycle covers both), and before the clean-VM tests, so the VMs test the final identity.

## 11. Decisions for the user

- ~~**32-bit x86 build**~~: decided 2026-11-17, **no**: x64 only (plus ARM64 later).
- **WebView2 mode:** small installer that downloads WebView2 when missing (suggested), and/or a large fully-offline installer too.
- **Code signing:** decided 2026-11-21: **accept the SmartScreen warning for now**; revisit before a public release.
- **Clean-VM tests:** decided 2026-11-21: **skipped for now** (this PC is ARM64 and can't run x64 VMs); rely on the tests on this PC.
- **Font replacements** for Rockwell / Franklin Gothic / Haettenschweiler: approve the bundled look-alikes on a contact sheet before switching.
- **Bundle identifier** (§12): decided 2026-11-21: `com.flyerengine.desktop`. Frozen after the first public release.
