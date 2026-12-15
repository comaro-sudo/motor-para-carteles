# Plan: Bundled Redistributable CMYK ICC Profile

Status: **done (2026-12-13).** Required by `desktop-ports-plan.md` (Linux, macOS) and `android-port-plan.md` so CMYK PDF/X-1a export works out of the box without Windows' `RSWOP.icm`.

## Problem
`src-tauri/src/print.rs` previously fell back to `%WINDIR%\System32\spool\drivers\color\RSWOP.icm`, which exists only on Windows. On Linux and macOS, users without a custom print-shop `.icc` file could not export CMYK PDF/X-1a.

## Decision
Bundle **`CGATS001Compat-v2-micro.icc`** from [`saucecontrol/Compact-ICC-Profiles`](https://github.com/saucecontrol/Compact-ICC-Profiles):
- **Standard:** CGATS TR 001 / US Web Coated (SWOP) compatible CMYK output profile.
- **Format:** ICC v2 (required by PDF/X-1a:2003; ICC v4 is not valid in PDF/X-1a).
- **Licence:** Creative Commons **CC0 1.0 Universal (Public Domain)** — freely redistributable with no restrictions.
- **Size:** ~8.4 KB (embedded directly in the Rust binary via `include_bytes!`, plus licence text in `public/licenses/compact-icc-LICENSE.txt` and `AboutDialog.tsx`).

## Profile Resolution Order
1. **User-chosen custom profile** (`Print profile…`, saved under `app_config_dir()/print-profile.icc`) — always wins so print-shop profiles work unchanged.
2. **Windows system SWOP** (`%WINDIR%\System32\spool\drivers\color\RSWOP.icm`, `#[cfg(windows)]`) — keeps Windows output identical to previous builds.
3. **Bundled `CGATS001Compat-v2-micro.icc`** — works on every OS (Linux, macOS, Windows without `RSWOP.icm`, Android) with zero network or system-file dependencies.

## Verification
- `cargo test --lib` in `src-tauri`: `print::tests::converts_through_the_profile`, `print::tests::bundled_profile_is_valid_cmyk`, and `print::tests::pdf_x1a_structure` pass on Windows and Linux.
- `AboutDialog.tsx` lists the profile with its CC0 licence link.
