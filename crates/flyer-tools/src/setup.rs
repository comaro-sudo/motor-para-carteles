//! One-time setup of a working copy: the third-party study repos and the shortcut to the release exe.

use std::{fs, io, path::Path, process::Command};

/// Read-only study material: the app never imports from them. Licences and use: docs/spec-review.md §4.
const REPOS: [&str; 12] = [
    "konvajs/konva",
    "konvajs/react-konva",
    "fabricjs/fabric.js",
    "F-star/suika",
    "danielepiccone/ditherjs", // CC-BY-SA-4.0: reference only, do not copy code
    "DitheringIdiot/dither-me-this",
    "evanw/glfx.js",
    "paperjs/paper.js",
    "danielgatis/rembg",
    "python-pillow/Pillow",
    "tauri-apps/tauri",
    "opentypejs/opentype.js",
];

/// `clone-reference-repos.ps1`: clones what is missing into `reference/repos` (git-ignored). A failed one doesn't stop the rest.
pub fn clone_repos(root: &Path) -> io::Result<String> {
    let dest = root.join("reference").join("repos");
    fs::create_dir_all(&dest)?;
    for r in REPOS {
        let target = dest.join(r.split('/').next_back().unwrap());
        if target.exists() {
            println!("skip  {r} (exists)");
            continue;
        }
        let ok = Command::new("git")
            .args(["clone", "--quiet", "--depth", "1", &format!("https://github.com/{r}.git")])
            .arg(&target)
            .status()?
            .success();
        println!("{}{r}", if ok { "ok    " } else { "WARNING: failed " });
    }
    Ok(String::new())
}

/// `make-shortcut.ps1`: `Flyer Engine.lnk` in the project root, pointing at the release exe.
#[cfg(windows)]
pub fn make_shortcut(root: &Path) -> io::Result<String> {
    use windows::{
        core::{Interface, HSTRING},
        Win32::{
            System::Com::{CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
            UI::Shell::{IShellLinkW, ShellLink},
        },
    };
    let release = root.join("src-tauri").join("target").join("release");
    let exe = release.join("flyer-engine.exe");
    if !exe.exists() {
        return Err(io::Error::other(format!("Release exe not found: {}. Run 'npx tauri build --no-bundle' first.", exe.display())));
    }
    let lnk = root.join("Flyer Engine.lnk");
    let target = HSTRING::from(exe.as_path());
    // SAFETY: plain COM calls on one thread; every string outlives its call.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let s: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        s.SetPath(&target)?;
        s.SetWorkingDirectory(&HSTRING::from(release.as_path()))?;
        s.SetIconLocation(&target, 0)?;
        s.SetDescription(&HSTRING::from("Flyer Engine: generate gig flyers"))?;
        s.cast::<IPersistFile>()?.Save(&HSTRING::from(lnk.as_path()), true)?;
    }
    Ok(format!("Shortcut created: {} -> {}", lnk.display(), exe.display()))
}

#[cfg(not(windows))]
pub fn make_shortcut(_: &Path) -> io::Result<String> {
    Err(io::Error::other("Windows only"))
}
