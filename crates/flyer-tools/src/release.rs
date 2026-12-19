//! `release.mjs`: the Windows installers (docs/plans/platform/installer-plan.md §9, §10).
//!   Flyer-Engine_<version>_x64-setup.exe    Intel/AMD 64-bit (also runs on ARM PCs under emulation)
//!   Flyer-Engine_<version>_arm64-setup.exe  Windows on ARM, native
//! Each downloads WebView2 while installing, only if Windows lacks it. After installing, the app works fully
//! offline. (No fully-offline installer: user decision 2026-11-17. No 32-bit: 2026-11-17.)

use crate::to_fixed_1;
use sha2::{Digest, Sha256};
use std::{fs, io, path::Path, process::Command};

const ALL: [(&str, &str); 2] = [("x64", "x86_64-pc-windows-msvc"), ("arm64", "aarch64-pc-windows-msvc")];

fn json_version(file: &Path) -> io::Result<String> {
    let v: serde_json::Value = serde_json::from_str(&fs::read_to_string(file)?)?;
    v["version"].as_str().map(str::to_owned).ok_or_else(|| io::Error::other(format!("no version in {}", file.display())))
}

fn sha256(file: &Path) -> io::Result<String> {
    Ok(Sha256::digest(fs::read(file)?).iter().map(|b| format!("{b:02x}")).collect())
}

/// Runs a command line through the system shell, as Node's `execSync` does (`npx` is a `.cmd`).
fn shell(line: &str, root: &Path) -> io::Result<()> {
    #[cfg(windows)]
    let mut c = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("cmd.exe");
        c.raw_arg(format!("/d /s /c \"{line}\""));
        c
    };
    #[cfg(not(windows))]
    let mut c = {
        let mut c = Command::new("/bin/sh");
        c.args(["-c", line]);
        c
    };
    if c.current_dir(root).status()?.success() { Ok(()) } else { Err(io::Error::other(format!("Command failed: {line}"))) }
}

/// This version's installers in a folder, in folder order.
fn installers(dir: &Path, version: &str) -> io::Result<Vec<String>> {
    let names = fs::read_dir(dir)?.map(|e| Ok(e?.file_name().to_string_lossy().into_owned())).collect::<io::Result<Vec<_>>>()?;
    Ok(names.into_iter().filter(|f| f.ends_with("-setup.exe") && f.contains(version)).collect())
}

/// Builds the wanted installers (`x64`, `arm64`; none named: both) into `release/`, with a README.
pub fn release(root: &Path, wanted: &[String]) -> io::Result<String> {
    let version = json_version(&root.join("src-tauri/tauri.conf.json"))?;
    let pkg = json_version(&root.join("package.json"))?;
    if pkg != version {
        return Err(io::Error::other(format!("Version mismatch: package.json {pkg} vs tauri.conf.json {version}. Keep them in sync.")));
    }
    let out = root.join("release");
    fs::create_dir_all(&out)?;
    let builds: Vec<_> = ALL.iter().filter(|(arch, _)| wanted.is_empty() || wanted.iter().any(|w| w == arch)).collect();
    if builds.is_empty() {
        return Err(io::Error::other(format!("Unknown target(s) {}; use x64 and/or arm64.", wanted.join(", "))));
    }

    for (arch, target) in &builds {
        println!("\n== {arch} ({target}, WebView2: embedBootstrapper)");
        // Native AI (src-tauri/src/ai.rs) runs u2netp on the GPU through DirectML. `ort` copies this target's
        // DirectML.dll next to the exe when it compiles; the installer must ship it beside flyer-engine.exe
        // (without it, ai.rs falls back to the CPU). Compile first so the DLL exists before bundling.
        shell(&format!("cargo build --release --target {target} --manifest-path src-tauri/Cargo.toml"), root)?;
        let dml = format!("target/{target}/release/DirectML.dll");
        if !root.join("src-tauri").join(&dml).exists() {
            return Err(io::Error::other(format!("{dml} missing after cargo build (ort's DirectML download)")));
        }
        let config = out.join(format!(".tauri-{arch}.json"));
        fs::write(&config, format!(
            r#"{{"bundle":{{"windows":{{"webviewInstallMode":{{"type":"embedBootstrapper","silent":true}}}},"resources":{{"{dml}":"DirectML.dll"}}}}}}"#
        ))?;
        let bundled = shell(&format!("npx tauri build --target {target} --bundles nsis --config \"{}\"", config.display()), root);
        fs::remove_file(&config)?;
        bundled?;
        let nsis = root.join("src-tauri").join("target").join(target).join("release").join("bundle").join("nsis");
        let built = installers(&nsis, &version)?.into_iter().next()
            .ok_or_else(|| io::Error::other(format!("no installer for {version} in {}", nsis.display())))?;
        let name = format!("Flyer-Engine_{version}_{arch}-setup.exe");
        let dest = out.join(&name);
        fs::copy(nsis.join(built), &dest)?;
        let mb = to_fixed_1(fs::metadata(&dest)?.len() as f64 / 1e6);
        println!("→ {}  {mb} MB  sha256 {}", Path::new("release").join(&name).display(), sha256(&dest)?);
    }

    let sums = installers(&out, &version)?.iter()
        .map(|f| Ok(format!("  {}  {f}", sha256(&out.join(f))?)))
        .collect::<io::Result<Vec<_>>>()?
        .join("\n");
    // Which one to download (installer-plan.md §10 step 7).
    fs::write(out.join("README.txt"), format!(
        "Flyer Engine {version} for Windows 10/11 (64-bit)

Which installer?
- Windows on Intel or AMD (most PCs): Flyer-Engine_{version}_x64-setup.exe
- Windows on ARM (Snapdragon, e.g. Surface Pro X / Copilot+ PCs): Flyer-Engine_{version}_arm64-setup.exe
- Not sure: x64. It also runs on ARM PCs (more slowly).

Settings > System > About > \"System type\" says \"x64-based processor\" or \"ARM-based processor\".

The installer may download Microsoft Edge WebView2 if Windows doesn't have it (needs internet once).
After installing, Flyer Engine works fully offline.
Windows may warn \"unknown publisher\" (the app isn't code-signed yet): More info > Run anyway.

SHA-256:
{sums}
"))?;
    Ok(format!("\n{} installer(s) built; release/README.txt written.", builds.len()))
}
