use std::{env, path::PathBuf, process::exit};

const USAGE: &str = "flyer-tools [--root <project>] <command>
  build-wasm           compile crates/flyer-imaging and flyer-model into public/wasm
  release [x64|arm64]  build the Windows installers into release/ (both, or the ones named)
  clone-repos          restore the study repos in reference/repos
  make-shortcut        Flyer Engine.lnk in the project root, to the release exe";

fn main() {
    let mut args: Vec<String> = env::args().skip(1).collect();
    let root = match args.iter().position(|a| a == "--root") {
        Some(i) if i + 1 < args.len() => {
            args.remove(i);
            Some(PathBuf::from(args.remove(i)))
        }
        _ => env::current_dir().ok().and_then(|d| flyer_tools::project_root(&d)),
    };
    let Some(root) = root else {
        eprintln!("Run this inside the project, or pass --root.");
        exit(1);
    };
    let done = match args.first().map(String::as_str) {
        Some("build-wasm") => flyer_tools::build_wasm(&root),
        Some("release") => flyer_tools::release(&root, &args[1..]),
        Some("clone-repos") => flyer_tools::clone_repos(&root),
        Some("make-shortcut") => flyer_tools::make_shortcut(&root),
        _ => {
            eprintln!("{USAGE}");
            exit(2);
        }
    };
    match done {
        Ok(line) if line.is_empty() => {}
        Ok(line) => println!("{line}"),
        Err(e) => {
            eprintln!("{e}");
            exit(1);
        }
    }
}
