//! Every command against what its original script did on the same fake projects. The originals are deleted
//! (docs/ab-results.md); `tests/golden/` holds their recorded results: exit code, printed text, every file left behind.
use sha2::{Digest, Sha256};
use std::{env, fmt::Write, fs, path::{Path, PathBuf}, process::{Command, Output}};

fn tool(args: &[&str]) -> Command {
    let mut c = Command::new(env!("CARGO_BIN_EXE_flyer-tools"));
    c.args(args);
    c
}

/// A fresh, empty fake project.
fn project(name: &str) -> PathBuf {
    let p = env::temp_dir().join(format!("flyer-tools-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&p);
    fs::create_dir_all(p.join("src-tauri")).unwrap();
    fs::write(p.join("src-tauri/tauri.conf.json"), r#"{"version":"1.2.3"}"#).unwrap();
    p
}

fn text(b: &[u8]) -> String {
    String::from_utf8_lossy(b).replace("\r\n", "\n")
}

/// Every file and folder under `dir` (git's own data aside): its size and hash, and its words if it is short.
fn list(p: &Path, dir: &Path, out: &mut String) {
    let mut all: Vec<_> = fs::read_dir(dir).unwrap().flatten().map(|e| e.path()).collect();
    all.sort();
    for f in all.iter().filter(|f| !f.ends_with(".git")) {
        let name = f.strip_prefix(p).unwrap().to_string_lossy().replace('\\', "/");
        if f.is_dir() {
            writeln!(out, "[{name}/]").unwrap();
            list(p, f, out);
            continue;
        }
        let b = fs::read(f).unwrap();
        let hash: String = Sha256::digest(&b).iter().take(8).map(|x| format!("{x:02x}")).collect();
        // calls.log holds the project's path, which changes from run to run.
        if name == "calls.log" { writeln!(out, "[{name}]").unwrap() } else { writeln!(out, "[{name}] {} bytes {hash}", b.len()).unwrap() }
        if b.len() < 4000 {
            writeln!(out, "{}", text(&b).trim_end()).unwrap();
        }
    }
}

/// Runs the command in the project and compares everything it did with the original's record. Returns the output.
fn same(golden: &str, p: &Path, mut c: Command) -> Output {
    // The project's own stand-ins for cargo and npx, if any, win over the real ones.
    let path = env::join_paths([p.to_path_buf()].into_iter().chain(env::split_paths(&env::var_os("PATH").unwrap()))).unwrap();
    let o = c.current_dir(p).env("PATH", path).output().unwrap();
    let mut got = format!("exit {}\n{}\n", o.status.code().unwrap(), text(&o.stdout));
    list(p, p, &mut got);
    let here = p.display().to_string();
    let got = got.replace(&here.replace('\\', "\\\\"), "<project>").replace(&here, "<project>");
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden").join(format!("{golden}.txt"));
    let want = text(&fs::read(&file).unwrap_or_default());
    assert!(got == want, "{golden} differs from the original:\n{got}");
    let _ = fs::remove_dir_all(p);
    o
}

/// Stands in for `cargo` and `npx`: writes down how it was called and leaves the files the real one would.
const STUB: &str = r#"
import fs from 'node:fs';
const [tool, ...args] = process.argv.slice(2);
const mode = fs.readFileSync('mode.txt', 'utf8');
const cfg = args[args.indexOf('--config') + 1];
fs.appendFileSync('calls.log', JSON.stringify([tool, args, tool === 'npx' && fs.readFileSync(cfg, 'utf8')]) + '\n');
console.log('stub', tool);
if (mode === tool + '-fails') process.exit(3);
const dir = `src-tauri/target/${args[args.indexOf('--target') + 1]}/release`;
fs.mkdirSync(dir + '/bundle/nsis', { recursive: true });
if (tool === 'cargo' && mode !== 'no-dll') fs.writeFileSync(dir + '/DirectML.dll', 'dll');
if (tool === 'npx') {
  fs.writeFileSync(dir + '/bundle/nsis/Flyer Engine_0.0.9_x-setup.exe', 'old');
  if (mode !== 'no-installer') fs.writeFileSync(dir + '/bundle/nsis/Flyer Engine_1.2.3_x-setup.exe', Buffer.alloc(150000, dir));
}
"#;

#[test]
fn release() {
    // name, arguments, the stub's mode, package.json's version, words the error must have
    let cases: [(&str, &[&str], &str, &str, &str); 10] = [
        ("both", &[], "", "1.2.3", ""),
        ("x64", &["x64"], "", "1.2.3", ""),
        ("arm64", &["arm64"], "", "1.2.3", ""),
        ("one-unknown", &["x86", "x64"], "", "1.2.3", ""),
        ("unknown", &["x86", "mac"], "", "1.2.3", "Unknown target(s) x86, mac; use x64 and/or arm64."),
        ("versions", &[], "", "1.2.4", "Version mismatch: package.json 1.2.4 vs tauri.conf.json 1.2.3. Keep them in sync."),
        ("no-dll", &[], "no-dll", "1.2.3", "DirectML.dll missing after cargo build"),
        ("no-installer", &[], "no-installer", "1.2.3", "no installer for 1.2.3 in "),
        ("cargo-fails", &[], "cargo-fails", "1.2.3", "Command failed: cargo build --release"),
        ("npx-fails", &[], "npx-fails", "1.2.3", "Command failed: npx tauri build"),
    ];
    for (name, args, mode, pkg, error) in cases {
        let p = project(&format!("release-{name}"));
        fs::write(p.join("package.json"), format!(r#"{{"type":"module","version":"{pkg}"}}"#)).unwrap();
        fs::write(p.join("mode.txt"), mode).unwrap();
        fs::write(p.join("stub.mjs"), STUB).unwrap();
        for t in ["cargo", "npx"] {
            fs::write(p.join(format!("{t}.cmd")), format!("@node stub.mjs {t} %*\r\n")).unwrap();
        }
        fs::create_dir_all(p.join("release")).unwrap();
        fs::write(p.join("release/Flyer-Engine_1.2.3_arm64-setup.exe"), "from before").unwrap();
        fs::write(p.join("release/Flyer-Engine_1.0.0_x64-setup.exe"), "older version").unwrap();
        let o = same(&format!("release-{name}"), &p, tool(&[&["release"], args].concat()));
        assert!(text(&o.stderr).contains(error), "{name}: {}", text(&o.stderr));
    }
}

#[test]
fn clone_repos() {
    // Real git, but github.com points at a folder here: two repos exist, one is cloned already, the rest fail.
    let hub = env::temp_dir().join(format!("flyer-tools-hub-{}", std::process::id()));
    let _ = fs::remove_dir_all(&hub);
    let git = |dir: &Path, args: &[&str]| assert!(Command::new("git").args(args).current_dir(dir).output().unwrap().status.success());
    for r in ["konvajs/konva.git", "evanw/glfx.js.git"] {
        let d = hub.join(r);
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("README.md"), r).unwrap();
        git(&d, &["init", "-q"]);
        git(&d, &["add", "."]);
        git(&d, &["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "x"]);
    }
    let p = project("repos");
    fs::create_dir_all(p.join("reference/repos/suika")).unwrap();
    fs::write(p.join("reference/repos/suika/mine.txt"), "untouched").unwrap();
    let url = format!("url.file:///{}/.insteadOf", hub.display().to_string().replace('\\', "/"));
    let mut c = tool(&["clone-repos"]);
    c.envs([("GIT_CONFIG_COUNT", "1"), ("GIT_CONFIG_KEY_0", &url), ("GIT_CONFIG_VALUE_0", "https://github.com/")]);
    same("clone-repos", &p, c);
    let _ = fs::remove_dir_all(&hub);
}

/// A shortcut holds dates and leftover memory, so there is no record to compare bytes with (the original's
/// own runs differ; compared 2026-12-19). This checks what it says.
#[test]
#[cfg(windows)]
fn make_shortcut() {
    let p = project("shortcut");
    let run = || tool(&["make-shortcut"]).current_dir(&p).output().unwrap();
    let o = run();
    assert_eq!(o.status.code(), Some(1));
    assert!(text(&o.stderr).contains("Release exe not found"));
    let exe = p.join("src-tauri\\target\\release\\flyer-engine.exe");
    fs::create_dir_all(exe.parent().unwrap()).unwrap();
    fs::write(&exe, "exe").unwrap();
    let o = run();
    let lnk = p.join("Flyer Engine.lnk");
    assert_eq!(text(&o.stdout), format!("Shortcut created: {} -> {}\n", lnk.display(), exe.display()));
    let bytes = fs::read(&lnk).unwrap();
    let has = |s: &str| {
        let w: Vec<u8> = s.encode_utf16().flat_map(u16::to_le_bytes).collect();
        bytes.windows(w.len()).any(|x| x == w)
    };
    assert!(has("Flyer Engine: generate gig flyers") && has(&exe.display().to_string()) && has(&exe.parent().unwrap().display().to_string()));
    let _ = fs::remove_dir_all(&p);
}

#[test]
fn sizes_print_like_javascript() {
    // KB: every size up to 200 KB, the exact halves included. MB: steps of 12.5 KB, where most halves are not exact.
    let js = Command::new("node")
        .args(["-e", "let s='';for(let i=0;i<204800;i++)s+=(i/1024).toFixed(1)+' '+(i*12500/1e6).toFixed(1)+'\\n';process.stdout.write(s)"])
        .output()
        .unwrap();
    let f = flyer_tools::to_fixed_1;
    let rust: String = (0..204_800).map(|i| format!("{} {}\n", f(i as f64 / 1024.0), f(i as f64 * 12500.0 / 1e6))).collect();
    assert!(String::from_utf8(js.stdout).unwrap() == rust);
}
