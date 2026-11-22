mod files;
mod fonts;
mod print;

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
            files::pick_export_dir,
            files::write_export,
            files::choose_project_path,
            files::list_project_assets,
            files::write_project_asset,
            files::write_project,
            files::open_project,
            files::read_project_asset,
            files::new_project,
            files::pick_relink_dir,
            files::read_relink_file,
            files::pick_source_folder,
            files::rescan_source_folder,
            files::read_folder_text,
            files::startup_project,
            print::print_profile_name,
            print::choose_print_profile,
            print::export_cmyk_pdf,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
