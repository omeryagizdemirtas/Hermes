mod backup;
mod db;
mod deepl;
mod export;
mod images;
mod livedocs;
mod llm;
mod preview;
mod projects;
mod sdltm;
mod secrets;
mod termbases;
mod text_norm;
mod tm;
mod weblookup;

use backup::{
    BackupState, apply_pending_restore, backup_choose_folder, backup_if_due, backup_now,
    backup_overview, backup_pick, backup_restore, backup_restore_finished,
    backup_restore_outcome, backup_set_enabled,
};
use db::DbPool;
use export::{ExportFolder, choose_export_folder, save_export_file, save_to_export_folder};
use images::{init_image_tables, load_project_image, prune_project_images, save_project_image};
use deepl::{deepl_translate, deepl_usage};
use livedocs::{
    LiveDocsPool, init_livedocs_schema, livedocs_add_document, livedocs_concordance,
    livedocs_delete_document, livedocs_document_pairs, livedocs_list_documents, livedocs_search,
    livedocs_set_document_memory,
};
use llm::{
    llm_list_local_models, llm_semantic_qa, llm_test_connection, llm_translate, LlmHttpClient,
};
use preview::{MAIN_WINDOW, close_preview_window, on_window_destroyed, open_preview_window};
use projects::{
    backup_before_files, delete_project, init_project_tables, load_all_projects, load_project_blob, save_project,
    save_projects_order,
};
use sdltm::tm_import_sdltm;
use secrets::{delete_api_key, get_api_key_status, has_api_key, save_api_key};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use termbases::{delete_termbase, init_termbase_tables, list_termbases, save_termbase};
use tauri::{Emitter, Manager, WebviewWindow, WindowEvent};
use weblookup::open_web_lookup;
use tm::{
    init_tm_schema_and_migrate, tm_batch_best_scores, tm_bulk_upsert, tm_concordance_search,
    backup_before_memories, tm_create_memory, tm_delete, tm_delete_memory, tm_fuzzy_search,
    tm_list_all, tm_list_memories, tm_move_entries, tm_rename_memory, tm_search_concordance,
    tm_search_fuzzy, tm_subsegment_search, tm_upsert,
};

/// How long the page may take to answer a close request before it counts as frozen.
const CLOSE_ACK_TIMEOUT: Duration = Duration::from_secs(10);

/// Closing waits for the page to save. Only a page that never answers is closed by force;
/// once it has answered, it alone decides when to close (`confirm_window_close`).
#[derive(Default)]
struct CloseGuardState {
    allow_close: AtomicBool,
    requested: AtomicU64,
    acknowledged: AtomicU64,
}

impl CloseGuardState {
    fn begin_request(&self) -> u64 {
        self.requested.fetch_add(1, Ordering::SeqCst) + 1
    }

    fn acknowledge(&self) {
        self.acknowledged
            .store(self.requested.load(Ordering::SeqCst), Ordering::SeqCst);
    }

    fn is_unanswered(&self, request: u64) -> bool {
        self.acknowledged.load(Ordering::SeqCst) < request
    }
}

#[tauri::command]
fn ack_window_close(window: WebviewWindow) {
    if window.label() == MAIN_WINDOW {
        window.state::<CloseGuardState>().acknowledge();
    }
}

#[tauri::command]
fn confirm_window_close(window: WebviewWindow) {
    // Another window must not lift the guard that protects unsaved work
    if window.label() != MAIN_WINDOW {
        return;
    }
    let state = window.state::<CloseGuardState>();
    state.allow_close.store(true, Ordering::SeqCst);
    let _ = window.close();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("app_data_dir çözümlenemedi: {e}"))?;
            let db_path = app_data_dir.join("hermes_tm.db");

            let restore_error = match apply_pending_restore(&app_data_dir, Duration::from_secs(10)) {
                Ok(()) => None,
                Err((message, false)) => Some(message),
                Err((message, true)) => {
                    // Opening the databases now would start an empty workspace
                    let text = format!(
                        "Yedek geri yüklenirken bir sorun oluştu. Verileriniz şu klasörde duruyor:\n{}\n\nDiğer Hermes pencerelerini kapatıp yeniden açın.\n\n{message}",
                        app_data_dir.display()
                    );
                    rfd::MessageDialog::new()
                        .set_level(rfd::MessageLevel::Error)
                        .set_title("Hermes açılamadı")
                        .set_description(text)
                        .show();
                    return Err(message.into());
                }
            };
            let documents = app.path().document_dir().unwrap_or_else(|_| app_data_dir.clone());
            app.manage(BackupState::new(app_data_dir.clone(), documents, restore_error));

            // The changes only add to the database, so a failed copy does not block the start.
            // One copy is enough when both are due.
            let copied = backup_before_memories(&db_path).and_then(|copy| match copy {
                Some(_) => Ok(copy),
                None => backup_before_files(&db_path),
            });
            if let Err(e) = copied {
                log::warn!("{e}");
            }

            let pool = DbPool::open_with_init(&db_path, |conn| {
                init_tm_schema_and_migrate(conn)?;
                init_project_tables(conn)?;
                init_image_tables(conn)?;
                init_termbase_tables(conn)?;
                Ok(())
            })?;

            let livedocs = DbPool::open_with_init(
                &app_data_dir.join("hermes_livedocs.db"),
                init_livedocs_schema,
            )?;

            app.manage(pool);
            app.manage(LiveDocsPool(livedocs));
            app.manage(LlmHttpClient::new()?);
            app.manage(CloseGuardState::default());
            app.manage(ExportFolder::default());

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                on_window_destroyed(window.app_handle(), window.label());
                return;
            }
            // Only the editor has work to save; the preview closes at once
            if window.label() != MAIN_WINDOW {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<CloseGuardState>();
                if state.allow_close.load(Ordering::SeqCst) {
                    return;
                }

                api.prevent_close();
                let request = state.begin_request();
                let _ = window.emit("hermes://flush-before-close", ());

                let win_clone = window.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(CLOSE_ACK_TIMEOUT).await;
                    let guard = win_clone.state::<CloseGuardState>();
                    if guard.is_unanswered(request)
                        && !guard.allow_close.swap(true, Ordering::SeqCst)
                    {
                        let _ = win_clone.close();
                    }
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            ack_window_close,
            confirm_window_close,
            tm_upsert,
            tm_bulk_upsert,
            tm_import_sdltm,
            tm_fuzzy_search,
            tm_search_fuzzy,
            tm_batch_best_scores,
            tm_concordance_search,
            tm_search_concordance,
            tm_subsegment_search,
            tm_list_all,
            backup_overview,
            backup_set_enabled,
            backup_choose_folder,
            backup_now,
            backup_if_due,
            backup_pick,
            backup_restore,
            backup_restore_outcome,
            backup_restore_finished,
            list_termbases,
            save_termbase,
            delete_termbase,
            tm_list_memories,
            tm_create_memory,
            tm_rename_memory,
            tm_delete_memory,
            tm_move_entries,
            tm_delete,
            livedocs_add_document,
            livedocs_list_documents,
            livedocs_set_document_memory,
            livedocs_document_pairs,
            livedocs_delete_document,
            livedocs_search,
            livedocs_concordance,
            save_export_file,
            choose_export_folder,
            save_to_export_folder,
            load_all_projects,
            save_project,
            load_project_blob,
            delete_project,
            save_projects_order,
            save_project_image,
            load_project_image,
            prune_project_images,
            save_api_key,
            delete_api_key,
            get_api_key_status,
            has_api_key,
            deepl_translate,
            deepl_usage,
            llm_translate,
            llm_semantic_qa,
            llm_list_local_models,
            llm_test_connection,
            open_web_lookup,
            open_preview_window,
            close_preview_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use super::CloseGuardState;

    #[test]
    fn only_an_unanswered_close_request_is_forced() {
        let guard = CloseGuardState::default();
        let first = guard.begin_request();
        assert!(guard.is_unanswered(first));
        guard.acknowledge();
        assert!(!guard.is_unanswered(first));

        // Page froze after the first answer: a new click on X must still work
        let second = guard.begin_request();
        assert!(guard.is_unanswered(second));
    }
}
