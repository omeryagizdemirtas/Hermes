mod db;
mod export;
mod llm;
mod projects;
mod secrets;
mod text_norm;
mod tm;

use db::DbPool;
use export::save_export_file;
use llm::{
    llm_list_local_models, llm_semantic_qa, llm_test_connection, llm_translate, LlmHttpClient,
};
use projects::{
    delete_project, init_project_tables, load_all_projects, load_project_blob, save_project,
    save_projects_order,
};
use secrets::{delete_api_key, get_api_key_status, has_api_key, save_api_key};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{Emitter, Manager, WebviewWindow, WindowEvent};
use tm::{
    init_tm_schema_and_migrate, tm_batch_best_scores, tm_bulk_upsert, tm_concordance_search,
    tm_count, tm_delete, tm_fuzzy_search, tm_list_all, tm_search_concordance, tm_search_fuzzy,
    tm_upsert,
};

struct CloseGuardState {
    allow_close: AtomicBool,
    closing_in_progress: AtomicBool,
}

#[tauri::command]
fn confirm_window_close(window: WebviewWindow) {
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
            let db_path = app_data_dir.join("lingoguard_tm.db");

            let pool = DbPool::open_with_init(&db_path, |conn| {
                init_tm_schema_and_migrate(conn)?;
                init_project_tables(conn)?;
                Ok(())
            })?;

            app.manage(pool);
            app.manage(LlmHttpClient::new()?);
            app.manage(CloseGuardState {
                allow_close: AtomicBool::new(false),
                closing_in_progress: AtomicBool::new(false),
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<CloseGuardState>();
                if state.allow_close.load(Ordering::SeqCst) {
                    return;
                }

                api.prevent_close();
                if state
                    .closing_in_progress
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_err()
                {
                    return;
                }

                let _ = window.emit("hermes://flush-before-close", ());

                // Safety timeout (~1.5s) guarantees the window can never hang or lock permanently
                let win_clone = window.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(1500)).await;
                    let guard = win_clone.state::<CloseGuardState>();
                    if !guard.allow_close.swap(true, Ordering::SeqCst) {
                        let _ = win_clone.close();
                    }
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            confirm_window_close,
            tm_upsert,
            tm_bulk_upsert,
            tm_fuzzy_search,
            tm_search_fuzzy,
            tm_batch_best_scores,
            tm_concordance_search,
            tm_search_concordance,
            tm_list_all,
            tm_count,
            tm_delete,
            save_export_file,
            load_all_projects,
            save_project,
            load_project_blob,
            delete_project,
            save_projects_order,
            save_api_key,
            delete_api_key,
            get_api_key_status,
            has_api_key,
            llm_translate,
            llm_semantic_qa,
            llm_list_local_models,
            llm_test_connection,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
