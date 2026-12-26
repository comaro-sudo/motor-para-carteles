//! `flyer-tools skia`: builds Skia m159 from source the way Chromium builds it, for the native renderer
//! (docs/plans/platform/native-ui-plan.md, "Building Skia m159 like Chromium"). Each step is skipped when it is
//! already done, so the same command makes a fresh tree (about 1 GB and 1 h from cold) and an incremental rebuild.
//!   1. tools: LLVM (clang-cl), Ninja, Python, git
//!   2. source: rust-skia's Skia fork at tag m159.1 (the one skia-bindings 0.159 pins), and its third-party
//!      libraries (`tools/git-sync-deps`, without emsdk), each checked against the pinned commit
//!   3. patches: `crates/flyer-render/skia-patches/*.diff`, applied once (`--reset` puts the patched files
//!      back first, for a changed diff)
//!   4. libraries: when a build already exists, ninja rebuilds every Skia library in it, because cargo doesn't see
//!      changes inside the Skia tree; if anything was rebuilt, the binaries are relinked
//!   5. `cargo build --release` of each crate in `CRATES` against that tree, into one target folder (Skia is
//!      compiled once for all of them); `--test` then runs flyer-render's unit tests against the same build

use std::{
    env, fs, io,
    path::{Path, PathBuf},
    process::Command,
    time::SystemTime,
};

const SKIA_URL: &str = "https://github.com/rust-skia/skia.git";
const SKIA_TAG: &str = "m159.1";
const SKIA_COMMIT: &str = "be6e1e7c0e0aa59be3cc8fd280ea479ce2c3f000";
/// Each diff, the folder inside the Skia tree it applies to, and that folder's pinned commit.
const PATCHES: [(&str, &str, &str); 2] = [
    ("skia-m159.diff", "", SKIA_COMMIT),
    ("harfbuzz.diff", "third_party/externals/harfbuzz", "316e8022228475d7cf35c2b08f6acd5ebf93da57"),
];

/// The crates built against the Skia tree: the renderer (and its trace replayer) and the N1 probe.
const CRATES: [&str; 2] = ["flyer-render", "flyer-skia-probe"];

struct Options {
    skia: PathBuf,
    target: PathBuf,
    reset: bool,
    check_only: bool,
    test: bool,
}

fn options(root: &Path, args: &[String]) -> io::Result<Options> {
    let mut o = Options {
        // Outside the repo, next to it: C:\proyectos\skia-m159 for C:\proyectos\Motor-para-Carteles.
        skia: env::var_os("FLYER_SKIA_DIR").map(PathBuf::from).unwrap_or_else(|| root.parent().unwrap_or(root).join("skia-m159")),
        target: root.join("target").join("skia-src"),
        reset: false,
        check_only: false,
        test: false,
    };
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--skia-dir" => o.skia = PathBuf::from(it.next().ok_or_else(|| io::Error::other("--skia-dir needs a folder"))?),
            "--target-dir" => o.target = PathBuf::from(it.next().ok_or_else(|| io::Error::other("--target-dir needs a folder"))?),
            "--reset" => o.reset = true,
            "--check" => o.check_only = true,
            "--test" => o.test = true,
            _ => return Err(io::Error::other(format!("unknown option {a}\n{}", crate::SKIA_USAGE))),
        }
    }
    if o.target.is_relative() {
        o.target = root.join(&o.target);
    }
    // One separator throughout (a root found from the shell's `c:\...` or an option with `/`).
    o.skia = o.skia.components().collect();
    o.target = o.target.components().collect();
    Ok(o)
}

/// The first folder on PATH that holds `exe`.
fn on_path(exe: &str) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?).map(|d| d.join(exe)).find(|p| p.is_file())
}

struct Tools {
    llvm_bin: PathBuf,
    ninja: PathBuf,
    python: PathBuf,
}

fn find_tools() -> io::Result<Tools> {
    let llvm_bin = env::var_os("LLVM_BIN")
        .map(PathBuf::from)
        .or_else(|| Some(PathBuf::from(r"C:\Program Files\LLVM\bin")).filter(|d| d.join("clang-cl.exe").is_file()))
        .or_else(|| on_path("clang-cl.exe").and_then(|p| p.parent().map(Path::to_path_buf)))
        .filter(|d| d.join("clang-cl.exe").is_file())
        .ok_or_else(|| io::Error::other("LLVM not found (clang-cl.exe). Install it: winget install LLVM.LLVM (or set LLVM_BIN)"))?;
    let winget = env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join(r"Microsoft\WinGet\Packages"));
    let ninja = env::var_os("SKIA_NINJA_COMMAND")
        .map(PathBuf::from)
        .or_else(|| on_path("ninja.exe"))
        .or_else(|| {
            fs::read_dir(winget?).ok()?.flatten().filter(|e| e.file_name().to_string_lossy().starts_with("Ninja-build.Ninja_")).map(|e| e.path().join("ninja.exe")).find(|p| p.is_file())
        })
        .filter(|p| p.is_file())
        .ok_or_else(|| io::Error::other("Ninja not found. Install it: winget install Ninja-build.Ninja (or set SKIA_NINJA_COMMAND)"))?;
    let python = on_path("python.exe").or_else(|| on_path("python3.exe")).ok_or_else(|| io::Error::other("Python not found on PATH"))?;
    // The Microsoft Store stub on PATH only opens the Store.
    if !Command::new(&python).arg("--version").output().is_ok_and(|o| o.status.success()) {
        return Err(io::Error::other(format!("{} doesn't run; install Python 3", python.display())));
    }
    if on_path("git.exe").is_none() && on_path("git").is_none() {
        return Err(io::Error::other("git not found on PATH"));
    }
    Ok(Tools { llvm_bin, ninja, python })
}

fn run(c: &mut Command, what: &str) -> io::Result<()> {
    if c.status()?.success() { Ok(()) } else { Err(io::Error::other(format!("{what} failed"))) }
}

fn git_ok(dir: &Path, args: &[&str]) -> bool {
    Command::new("git").arg("-C").arg(dir).args(args).output().is_ok_and(|o| o.status.success())
}

fn git_head(dir: &Path) -> io::Result<String> {
    let o = Command::new("git").arg("-C").arg(dir).args(["rev-parse", "HEAD"]).output()?;
    Ok(String::from_utf8_lossy(&o.stdout).trim().to_owned())
}

/// The files a git diff changes (its `diff --git a/X b/X` lines).
pub fn diff_files(diff: &str) -> Vec<String> {
    diff.lines().filter_map(|l| l.strip_prefix("diff --git a/")).filter_map(|l| l.split(" b/").next()).map(str::to_owned).collect()
}

/// The ninja targets for a skia-bindings build folder: every library in it except the bindings' own, which the
/// build script compiles itself.
pub fn lib_targets(names: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut t: Vec<String> = names.into_iter().filter_map(|n| n.strip_suffix(".lib").map(str::to_owned)).filter(|n| n != "skia-bindings").collect();
    t.sort();
    t
}

/// The skia-bindings Skia build folders under a cargo target folder.
fn build_dirs(target: &Path) -> Vec<PathBuf> {
    let Ok(rd) = fs::read_dir(target.join("release").join("build")) else { return Vec::new() };
    let mut dirs: Vec<PathBuf> = rd
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("skia-bindings-"))
        .map(|e| e.path().join("out").join("skia"))
        .filter(|d| d.join("build.ninja").is_file())
        .collect();
    dirs.sort();
    dirs
}

/// Sets every `.rs` file under `dir` to `now`.
fn touch_sources(dir: &Path, now: SystemTime) -> io::Result<()> {
    for e in fs::read_dir(dir)?.flatten() {
        let p = e.path();
        if p.is_dir() {
            touch_sources(&p, now)?;
        } else if p.extension().is_some_and(|x| x == "rs") {
            fs::File::options().write(true).open(&p)?.set_modified(now)?;
        }
    }
    Ok(())
}

pub fn build(root: &Path, args: &[String]) -> io::Result<String> {
    let o = options(root, args)?;
    let crates: Vec<PathBuf> = CRATES.iter().map(|c| root.join("crates").join(c)).collect();
    let tools = find_tools()?;
    println!("tools    LLVM {}, Ninja {}, Python {}", tools.llvm_bin.display(), tools.ninja.display(), tools.python.display());
    let path_env = env::join_paths(
        [tools.llvm_bin.clone(), tools.python.parent().unwrap_or(Path::new(".")).to_path_buf()].into_iter().chain(env::split_paths(&env::var_os("PATH").unwrap_or_default())),
    )
    .map_err(io::Error::other)?;

    // 2. Source.
    if !o.skia.join(".git").exists() {
        if o.check_only {
            return Err(io::Error::other(format!("no Skia tree at {}", o.skia.display())));
        }
        println!("source   cloning {SKIA_URL} {SKIA_TAG} into {}", o.skia.display());
        run(Command::new("git").args(["clone", "--depth", "1", "--branch", SKIA_TAG, SKIA_URL]).arg(&o.skia), "git clone")?;
    }
    let head = git_head(&o.skia)?;
    if head != SKIA_COMMIT {
        return Err(io::Error::other(format!("{} is at {head}, not {SKIA_TAG} ({SKIA_COMMIT})", o.skia.display())));
    }
    let gn = o.skia.join("bin").join("gn.exe");
    if !gn.is_file() || !o.skia.join(r"third_party\externals\harfbuzz\.git").exists() {
        if o.check_only {
            return Err(io::Error::other("the third-party libraries aren't synced (tools/git-sync-deps)"));
        }
        println!("source   syncing the third-party libraries (tools/git-sync-deps)");
        run(Command::new(&tools.python).arg("tools/git-sync-deps").current_dir(&o.skia).env("GIT_SYNC_DEPS_SKIP_EMSDK", "1").env("PATH", &path_env), "git-sync-deps")?;
    }
    println!("source   {} at {SKIA_TAG}", o.skia.display());

    // 3. Patches.
    for (diff, sub, commit) in PATCHES {
        let dir = if sub.is_empty() { o.skia.clone() } else { sub.split('/').fold(o.skia.clone(), |d, part| d.join(part)) };
        let head = git_head(&dir)?;
        if head != commit {
            return Err(io::Error::other(format!("{} is at {head}, not the pinned {commit}", dir.display())));
        }
        let file = crates[0].join("skia-patches").join(diff);
        let f = file.to_string_lossy().into_owned();
        let applied = git_ok(&dir, &["apply", "--check", "-R", &f]);
        if applied && !o.reset {
            println!("patch    {diff}: applied");
            continue;
        }
        if o.check_only {
            return Err(io::Error::other(format!("{diff} is not applied")));
        }
        if o.reset || !git_ok(&dir, &["apply", "--check", &f]) {
            let files = diff_files(&fs::read_to_string(&file)?);
            if !o.reset {
                return Err(io::Error::other(format!(
                    "{diff} doesn't apply to {}: its files have other changes ({}). Run with --reset to put them back to the pinned commit and patch again.",
                    dir.display(),
                    files.join(", ")
                )));
            }
            run(Command::new("git").arg("-C").arg(&dir).args(["checkout", "--"]).args(&files), "git checkout")?;
        }
        run(Command::new("git").arg("-C").arg(&dir).args(["apply", "--whitespace=nowarn", &f]), &format!("git apply {diff}"))?;
        println!("patch    {diff}: applied now");
    }
    if o.check_only {
        let dirs = build_dirs(&o.target);
        return Ok(format!("Skia tree ready; {} existing build folder(s) in {}", dirs.len(), o.target.display()));
    }

    // 4. Libraries of an existing build: ninja only redoes what changed.
    let mut rebuilt = false;
    for dir in build_dirs(&o.target) {
        let names = fs::read_dir(&dir)?.flatten().map(|e| e.file_name().to_string_lossy().into_owned());
        let targets = lib_targets(names);
        let out = Command::new(&tools.ninja).arg("-C").arg(&dir).args(&targets).env("PATH", &path_env).output()?;
        let text = String::from_utf8_lossy(&out.stdout);
        if !out.status.success() {
            return Err(io::Error::other(format!("ninja failed in {}:\n{text}", dir.display())));
        }
        let work = !text.contains("no work to do");
        rebuilt |= work;
        println!("libs     {}: {}", dir.display(), if work { "rebuilt" } else { "up to date" });
    }
    if rebuilt {
        // cargo doesn't track the libraries it links from the Skia build: a newer source file makes it relink.
        let now = SystemTime::now();
        for c in &crates {
            touch_sources(&c.join("src"), now)?;
        }
    }

    // 5. The crates.
    for c in &crates {
        println!("cargo    building {} into {}", c.display(), o.target.display());
        run(
            Command::new("cargo")
                .args(["build", "--release", "--target-dir"])
                .arg(&o.target)
                .current_dir(c)
                .env("PATH", &path_env)
                .env("SKIA_SOURCE_DIR", &o.skia)
                .env("SKIA_NINJA_COMMAND", &tools.ninja)
                .env("SKIA_GN_COMMAND", &gn),
            "cargo build",
        )?;
    }
    if o.test {
        // The same environment as the build, so cargo reuses the Skia libraries instead of fetching prebuilt ones.
        println!("cargo    testing {}", crates[0].display());
        run(
            Command::new("cargo")
                .args(["test", "--release", "--lib", "--target-dir"])
                .arg(&o.target)
                .current_dir(&crates[0])
                .env("PATH", &path_env)
                .env("SKIA_SOURCE_DIR", &o.skia)
                .env("SKIA_NINJA_COMMAND", &tools.ninja)
                .env("SKIA_GN_COMMAND", &gn),
            "cargo test",
        )?;
    }
    Ok(format!("Built {}", o.target.join("release").display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_of_a_diff() {
        let d = "diff --git a/gn/skia/BUILD.gn b/gn/skia/BUILD.gn\nindex 1..2\n--- a/gn/skia/BUILD.gn\n+++ b/gn/skia/BUILD.gn\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/include/config/SkUserConfig.h b/include/config/SkUserConfig.h\n";
        assert_eq!(diff_files(d), ["gn/skia/BUILD.gn", "include/config/SkUserConfig.h"]);
    }

    #[test]
    fn the_saved_diffs_name_their_files() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../flyer-render/skia-patches");
        assert_eq!(diff_files(&fs::read_to_string(dir.join("skia-m159.diff")).unwrap()), ["gn/skia/BUILD.gn", "include/config/SkUserConfig.h", "modules/skshaper/src/SkShaper_harfbuzz.cpp", "third_party/libjpeg-turbo/BUILD.gn"]);
        assert_eq!(diff_files(&fs::read_to_string(dir.join("harfbuzz.diff")).unwrap()), ["src/hb-ot-layout-common.hh"]);
    }

    #[test]
    fn ninja_targets_skip_the_bindings() {
        let names = ["skia.lib", "skshaper.lib", "skia-bindings.lib", "build.ninja", "harfbuzz.lib", "args.gn"].map(String::from);
        assert_eq!(lib_targets(names), ["harfbuzz", "skia", "skshaper"]);
    }
}
