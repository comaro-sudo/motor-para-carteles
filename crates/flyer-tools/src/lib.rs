//! The project's helper scripts, ported one at a time from Node, PowerShell and Python. Each command gives the same
//! output as its original (`tests/same_output.rs`; timings in docs/ab-results.md).

mod release;
mod setup;
mod skia;
pub use release::release;
pub use skia::{build as skia, diff_files, lib_targets};
pub use setup::{clone_repos, make_shortcut};

use std::{fs, io, path::{Path, PathBuf}, process::Command};

/// `flyer-tools skia` options.
pub const SKIA_USAGE: &str = "flyer-tools skia [--skia-dir <dir>] [--target-dir <dir>] [--reset] [--check] [--test]";

/// The project folder: the nearest parent of `start` that holds `src-tauri/tauri.conf.json`.
pub fn project_root(start: &Path) -> Option<PathBuf> {
    start.ancestors().find(|p| p.join("src-tauri/tauri.conf.json").is_file()).map(Path::to_path_buf)
}

/// The crates compiled for the web view, each to `public/wasm/<name>.wasm`.
pub const WASM_CRATES: [(&str, &str); 2] = [("flyer-imaging", "flyer_imaging"), ("flyer-model", "flyer_model")];

/// `build-wasm.mjs`, the part after the compile: puts a compiled module in `public/wasm` and returns the line to print.
pub fn place_wasm(root: &Path, krate: &str, name: &str) -> io::Result<String> {
    let out = root.join("public").join("wasm");
    fs::create_dir_all(&out)?;
    let dest = out.join(format!("{name}.wasm"));
    fs::copy(root.join(format!("crates/{krate}/target/wasm32-unknown-unknown/release/{name}.wasm")), &dest)?;
    Ok(format!("Built {} ({} KB)", dest.display(), to_fixed_1(fs::metadata(&dest)?.len() as f64 / 1024.0)))
}

/// `build-wasm.mjs`: compiles each of `WASM_CRATES` for the web view, then `place_wasm`.
pub fn build_wasm(root: &Path) -> io::Result<String> {
    let mut lines = Vec::new();
    for (krate, name) in WASM_CRATES {
        let ok = Command::new("cargo")
            .args(["build", "--release", "--target", "wasm32-unknown-unknown"])
            .current_dir(root.join("crates").join(krate))
            .status()?
            .success();
        if !ok {
            return Err(io::Error::other(format!("cargo build failed for {krate}")));
        }
        lines.push(place_wasm(root, krate, name)?);
    }
    Ok(lines.join("\n"))
}

/// JavaScript's `toFixed(1)`: an exact half rounds up, where Rust's formatting rounds it to even.
pub fn to_fixed_1(v: f64) -> String {
    // A binary number is exactly halfway between two one-decimal numbers only at .25 and .75.
    let f = v.fract();
    if f == 0.25 || f == 0.75 { format!("{:.1}", v + 0.05) } else { format!("{v:.1}") }
}
