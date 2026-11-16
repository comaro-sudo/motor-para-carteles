mod files;
mod fonts;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(fonts::FontState::default())
        .manage(files::ProjectState::default())
        .invoke_handler(tauri::generate_handler![
            fonts::list_fonts,
            fonts::font_bytes,
            files::export_png,
            files::save_project,
            files::open_project,
            files::new_project,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
