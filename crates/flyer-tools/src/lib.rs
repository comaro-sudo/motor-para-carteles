//! The project's helper scripts, ported one at a time from Node, PowerShell and Python. Each command gives the same
//! output as its original (`tests/same_output.rs`; timings in docs/ab-results.md).

mod release;
mod setup;
pub use release::release;
pub use setup::{clone_repos, make_shortcut};

use std::{fs, io, path::{Path, PathBuf}, process::Command};

/// The project folder: the nearest parent of `start` that holds `src-tauri/tauri.conf.json`.
pub fn project_root(start: &Path) -> Option<PathBuf> {
    start.ancestors().find(|p| p.join("src-tauri/tauri.conf.json").is_file()).map(Path::to_path_buf)
}

/// `build-wasm.mjs`, the part after the compile: puts the compiled module in `public/wasm` and returns the line to print.
pub fn place_wasm(root: &Path) -> io::Result<String> {
    let out = root.join("public").join("wasm");
    fs::create_dir_all(&out)?;
    let dest = out.join("flyer_imaging.wasm");
    fs::copy(root.join("crates/flyer-imaging/target/wasm32-unknown-unknown/release/flyer_imaging.wasm"), &dest)?;
    Ok(format!("Built {} ({} KB)", dest.display(), to_fixed_1(fs::metadata(&dest)?.len() as f64 / 1024.0)))
}

/// `build-wasm.mjs`: compiles `crates/flyer-imaging` for the web view, then `place_wasm`.
pub fn build_wasm(root: &Path) -> io::Result<String> {
    let ok = Command::new("cargo")
        .args(["build", "--release", "--target", "wasm32-unknown-unknown"])
        .current_dir(root.join("crates/flyer-imaging"))
        .status()?
        .success();
    if !ok {
        return Err(io::Error::other("cargo build failed"));
    }
    place_wasm(root)
}

/// JavaScript's `toFixed(1)`: an exact half rounds up, where Rust's formatting rounds it to even.
pub fn to_fixed_1(v: f64) -> String {
    // A binary number is exactly halfway between two one-decimal numbers only at .25 and .75.
    let f = v.fract();
    if f == 0.25 || f == 0.75 { format!("{:.1}", v + 0.05) } else { format!("{v:.1}") }
}
