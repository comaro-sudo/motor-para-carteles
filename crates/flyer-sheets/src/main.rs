mod pillow;
mod sheets;

use std::{env, path::Path, process::exit};

const USAGE: &str = "flyer-sheets <sheet>, from the project folder
  member-count <project.flyer>                         every photo with its faces, to confirm how many members it has
  edge-faces <out.png> [1,8,26] [tiles|mirrored|...]   what the edge face search found
  batch-compare <before dir> <after dir> <out prefix>  what changed between two BRAILLE batches";

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let a: Vec<&str> = args.iter().map(String::as_str).collect();
    let done = match a[..] {
        ["member-count", project] => sheets::member_count(Path::new(project)),
        ["edge-faces", out, ref rest @ ..] if rest.len() < 3 => {
            sheets::edge_faces(Path::new("."), out, rest.first().copied(), rest.get(1).copied().unwrap_or("tiles"))
        }
        ["batch-compare", before, after, prefix] => sheets::batch_compare(Path::new(before), Path::new(after), prefix),
        _ => {
            eprintln!("{USAGE}");
            exit(2);
        }
    };
    match done {
        Ok(text) => println!("{text}"),
        Err(e) => {
            eprintln!("{e}");
            exit(1);
        }
    }
}
