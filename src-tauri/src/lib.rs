mod ai;
mod files;
mod fonts;
mod imaging;
mod print;
mod thumbs;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ai::AiState::default())
        .manage(fonts::FontState::default())
        .manage(files::ProjectState::default())
        .manage(imaging::ImportCache::default())
        .manage(thumbs::ThumbState::default())
        .invoke_handler(tauri::generate_handler![
            ai::ai_subject_backend,
            ai::ai_subject_mask,
            ai::ai_release_subject,
            ai::ai_ultraface,
            ai::ai_ppocr_det,
            ai::ai_migan_inpaint,
            ai::ai_yunet,
            ai::ai_sface,
            ai::ai_rtmo,
            ai::ai_release_pose,
            ai::ai_dfine,
            thumbs::thumb_cache_asset,
            thumbs::thumb_clear_cache,
            thumbs::render_thumbs_batch,
            thumbs::export_cache_asset,
            thumbs::export_clear_cache,
            thumbs::export_batch_pngs,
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
        ]);

    #[cfg(target_os = "macos")]
    {
        builder = builder.menu(|handle| tauri::menu::Menu::default(handle));
    }

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = _event {
            use tauri::{Emitter, Manager};
            let state = _app_handle.state::<files::ProjectState>();
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    if state.queue_open(path) {
                        let _ = _app_handle.emit("flyer://open-file", ());
                        break;
                    }
                }
            }
        }
    });
}
