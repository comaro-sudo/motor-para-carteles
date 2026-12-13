mod ai;
mod files;
mod fonts;
mod imaging;
mod print;
mod thumbs;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ai::AiState::default())
        .manage(fonts::FontState::default())
        .manage(files::ProjectState::default())
        .manage(imaging::ImportCache::default())
        .manage(thumbs::ThumbState::default())
        .invoke_handler(tauri::generate_handler![
            ai::ai_subject_backend,
            ai::ai_subject_mask,
            ai::ai_ultraface,
            ai::ai_ppocr_det,
            ai::ai_migan_inpaint,
            thumbs::thumb_cache_asset,
            thumbs::thumb_clear_cache,
            thumbs::render_thumbs_batch,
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
            print::export_rgb_pdf,
            imaging::import_folder_photos,
            imaging::take_imported_bytes,
            imaging::make_mirror_native,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
