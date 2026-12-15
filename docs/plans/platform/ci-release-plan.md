# Plan: Cross-Platform CI, Release Workflows & macOS Prep

Status: **done (2026-12-13).** Completes Phase 4 (code prep) and Phase 5 of `desktop-ports-plan.md`.

## Goals
1. **macOS Phase 4 code prep** (so macOS builds work cleanly on the first CI run or Mac):
   - **Open-file event (`RunEvent::Opened`)** in `src-tauri/src/lib.rs` + `src-tauri/src/files.rs`: macOS delivers double-clicked `.flyer` files via `RunEvent::Opened` rather than `argv`. Record the opened `.flyer` path into `ProjectState` (for cold start via `startup_project`) and emit a `flyer://open-file` event (for already-running windows) — still keeping raw paths strictly inside Rust (the frontend calls `startup_project` or `open_startup_project` without ever receiving a path).
   - **Native macOS menu bar** (`#[cfg(target_os = "macos")]` in `src-tauri/src/lib.rs`): standard App + Edit menu (Undo/Redo/Cut/Copy/Paste/Select All) so `⌘C`/`⌘V`/`⌘A`/`⌘Q` work inside WKWebView text inputs.
   - **`⌘` shortcut labels** (`src/lib/platform.ts`): detect macOS in the UI so toolbar/menu tooltips display `⌘` instead of `Ctrl` on Mac while keeping `Ctrl` on Windows/Linux.
2. **GitHub Actions CI (`.github/workflows/ci.yml`):**
   - Runs on pushes to `main` and pull requests.
   - **Frontend job:** `npm ci`, `npx tsc --noEmit -p .`, `npx vitest run`, `npm run build`.
   - **Rust test matrix:** `cargo test --lib` on `windows-latest`, `ubuntu-24.04` (with WebKitGTK 4.1 deps), and `macos-latest`, plus `crates/flyer-imaging` `cargo test --release`.
3. **GitHub Actions Release (`.github/workflows/release.yml`):**
   - Triggered on version tags (`v*`) or manual `workflow_dispatch`.
   - Matrix builds:
     - **Windows `x64`** (`windows-latest`): NSIS installer via `scripts/build/release.mjs x64` (includes `DirectML.dll`).
     - **Windows `arm64`** (`windows-11-arm` or self-hosted / optional): NSIS installer via `scripts/build/release.mjs arm64`.
     - **Linux `x86_64`** (`ubuntu-24.04`): `npx tauri build --bundles appimage`.
     - **Linux `aarch64`** (`ubuntu-24.04-arm`): `npx tauri build --bundles appimage`.
     - **macOS `universal`** (`macos-latest`): `npx tauri build --target universal-apple-darwin --bundles dmg` (unsigned by default; automatically signs & notarizes if `APPLE_CERTIFICATE` / `APPLE_ID` secrets are configured).
   - Uploads all artifacts to the workflow run (and attaches to a draft GitHub Release on `v*` tags).

## Verification
- `cargo test --lib` passes on Windows (and Linux in WSL2).
- `npx tsc --noEmit -p .`, `npx vitest run`, `npm run build` pass.
- YAML syntax validated cleanly for both workflows.
