//! Term lists shared by several projects. Like a project, each is one JSON document.
use rusqlite::{Connection, params};
use tauri::State;

use crate::db::DbPool;

pub fn init_termbase_tables(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS termbases (
            id TEXT PRIMARY KEY,
            data_json TEXT NOT NULL
        );",
    )
    .map_err(|e| format!("Terimce tablosu oluşturulamadı: {e}"))
}

fn list_inner(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare_cached("SELECT data_json FROM termbases ORDER BY rowid")
        .map_err(|e| format!("Terimceler okunamadı: {e}"))?;
    let rows = stmt
        .query_map([], |r| r.get(0))
        .map_err(|e| format!("Terimceler okunamadı: {e}"))?;
    rows.collect::<Result<_, _>>()
        .map_err(|e| format!("Terimceler okunamadı: {e}"))
}

fn save_inner(conn: &Connection, id: &str, data_json: &str) -> Result<(), String> {
    let data: serde_json::Value =
        serde_json::from_str(data_json).map_err(|e| format!("Terimce verisi geçersiz: {e}"))?;
    if id.is_empty() || data["id"] != id || !data["terms"].is_array() {
        return Err("Terimce verisi geçersiz.".to_string());
    }
    conn.execute(
        "INSERT INTO termbases (id, data_json) VALUES (?1, ?2)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json",
        params![id, data_json],
    )
    .map(|_| ())
    .map_err(|e| format!("Terimce kaydedilemedi: {e}"))
}

fn delete_inner(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM termbases WHERE id = ?1", params![id])
        .map(|_| ())
        .map_err(|e| format!("Terimce silinemedi: {e}"))
}

#[tauri::command]
pub async fn list_termbases(state: State<'_, DbPool>) -> Result<Vec<String>, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || pool.with_reader(list_inner))
        .await
        .map_err(|e| format!("Terimce görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn save_termbase(
    state: State<'_, DbPool>,
    id: String,
    data_json: String,
) -> Result<(), String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || pool.with_writer(|conn| save_inner(conn, &id, &data_json)))
        .await
        .map_err(|e| format!("Terimce görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn delete_termbase(state: State<'_, DbPool>, id: String) -> Result<(), String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || pool.with_writer(|conn| delete_inner(conn, &id)))
        .await
        .map_err(|e| format!("Terimce görevi başarısız oldu: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_in_place_keeps_the_order_and_rejects_broken_data() {
        let conn = Connection::open_in_memory().unwrap();
        init_termbase_tables(&conn).unwrap();
        init_termbase_tables(&conn).expect("runs at every start");
        save_inner(&conn, "a", r#"{"id":"a","terms":[]}"#).unwrap();
        save_inner(&conn, "b", r#"{"id":"b","terms":[]}"#).unwrap();
        let edited = r#"{"id":"a","terms":[{"source":"İhale"}]}"#;
        save_inner(&conn, "a", edited).unwrap();
        for bad in ["{", r#"{"id":"b","terms":[]}"#, r#"{"id":"a"}"#] {
            assert!(save_inner(&conn, "a", bad).is_err(), "{bad}");
        }
        assert_eq!(list_inner(&conn).unwrap(), [edited, r#"{"id":"b","terms":[]}"#]);
        delete_inner(&conn, "a").unwrap();
        assert_eq!(list_inner(&conn).unwrap().len(), 1);
    }
}
