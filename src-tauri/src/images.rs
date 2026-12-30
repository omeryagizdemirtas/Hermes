//! Bytes of the screenshots attached to segments. The project JSON only names them.
use base64::Engine;
use rusqlite::{Connection, OptionalExtension, params, params_from_iter};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
use tauri::ipc::Response;

use crate::db::DbPool;

const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;

pub fn init_image_tables(conn: &Connection) -> Result<(), String> {
    // No foreign key: an image may be stored a moment before its new project is.
    // `delete_project` removes images itself, and this sweep takes what a crash left.
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS project_images (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            data BLOB NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_project_images_project
            ON project_images(project_id);
        DELETE FROM project_images
            WHERE project_id NOT IN (SELECT id FROM projects);
        ",
    )
    .map_err(|e| format!("Görsel tablosu oluşturulamadı: {e}"))
}

/// PNG, JPEG or WebP, judged by content.
fn is_supported_image(data: &[u8]) -> bool {
    data.starts_with(b"\x89PNG\r\n\x1a\n")
        || data.starts_with(b"\xff\xd8\xff")
        || (data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP"))
}

fn save_image_inner(
    conn: &Connection,
    project_id: &str,
    image_id: &str,
    data: &[u8],
) -> Result<(), String> {
    if project_id.trim().is_empty() || image_id.trim().is_empty() {
        return Err("Görselin proje veya görsel kimliği eksik.".to_string());
    }
    if data.len() > MAX_IMAGE_BYTES {
        return Err("Görsel 10 MB sınırını aşıyor.".to_string());
    }
    if !is_supported_image(data) {
        return Err("Yalnızca PNG, JPG ve WebP görselleri eklenebilir.".to_string());
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    conn.execute(
        "INSERT INTO project_images (id, project_id, data, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![image_id, project_id, data, now],
    )
    .map_err(|e| format!("Görsel kaydedilemedi: {e}"))?;
    Ok(())
}

fn load_image_inner(conn: &Connection, image_id: &str) -> Result<Option<Vec<u8>>, String> {
    conn.query_row(
        "SELECT data FROM project_images WHERE id = ?1",
        params![image_id],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("Görsel okunamadı: {e}"))
}

pub(crate) fn delete_images_of_project(conn: &Connection, project_id: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM project_images WHERE project_id = ?1",
        params![project_id],
    )
    .map_err(|e| format!("Proje görselleri silinemedi: {e}"))?;
    Ok(())
}

fn prune_images_inner(
    conn: &Connection,
    project_id: &str,
    keep_ids: &[String],
) -> Result<usize, String> {
    let mut stmt = conn
        .prepare("SELECT id FROM project_images WHERE project_id = ?1")
        .map_err(|e| format!("Görseller listelenemedi: {e}"))?;
    let unused: Vec<String> = stmt
        .query_map(params![project_id], |row| row.get::<_, String>(0))
        .and_then(Iterator::collect::<Result<Vec<_>, _>>)
        .map_err(|e| format!("Görseller listelenemedi: {e}"))?
        .into_iter()
        .filter(|id| !keep_ids.contains(id))
        .collect();
    for chunk in unused.chunks(500) {
        let marks = vec!["?"; chunk.len()].join(",");
        conn.execute(
            &format!("DELETE FROM project_images WHERE id IN ({marks})"),
            params_from_iter(chunk),
        )
        .map_err(|e| format!("Kullanılmayan görseller silinemedi: {e}"))?;
    }
    Ok(unused.len())
}

#[tauri::command]
pub async fn save_project_image(
    state: State<'_, DbPool>,
    project_id: String,
    image_id: String,
    data_base64: String,
) -> Result<(), String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let data = base64::engine::general_purpose::STANDARD
            .decode(data_base64)
            .map_err(|e| format!("Görsel verisi çözümlenemedi: {e}"))?;
        pool.with_writer(|conn| save_image_inner(conn, &project_id, &image_id, &data))
    })
    .await
    .map_err(|e| format!("Görsel kayıt görevi başarısız oldu: {e}"))?
}

/// Raw bytes; empty when the image does not exist.
#[tauri::command]
pub async fn load_project_image(
    state: State<'_, DbPool>,
    image_id: String,
) -> Result<Response, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || pool.with_reader(|conn| load_image_inner(conn, &image_id)))
        .await
        .map_err(|e| format!("Görsel okuma görevi başarısız oldu: {e}"))?
        .map(|data| Response::new(data.unwrap_or_default()))
}

#[tauri::command]
pub async fn prune_project_images(
    state: State<'_, DbPool>,
    project_id: String,
    keep_ids: Vec<String>,
) -> Result<usize, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_writer(|conn| prune_images_inner(conn, &project_id, &keep_ids))
    })
    .await
    .map_err(|e| format!("Görsel temizleme görevi başarısız oldu: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::init_project_tables;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    fn setup() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        init_project_tables(&conn).expect("project tables");
        init_image_tables(&conn).expect("image tables");
        conn
    }

    fn ids(conn: &Connection) -> Vec<String> {
        conn.prepare("SELECT id FROM project_images ORDER BY id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn stores_loads_and_prunes_only_unused_images_of_one_project() {
        let conn = setup();
        for (project, image) in [("p1", "a"), ("p1", "b"), ("p2", "c")] {
            save_image_inner(&conn, project, image, PNG).expect("save");
        }
        assert_eq!(load_image_inner(&conn, "a").unwrap().as_deref(), Some(PNG));
        assert!(load_image_inner(&conn, "missing").unwrap().is_none());

        assert_eq!(
            prune_images_inner(&conn, "p1", &["b".to_string()]).unwrap(),
            1
        );
        assert_eq!(ids(&conn), ["b", "c"]);

        delete_images_of_project(&conn, "p1").unwrap();
        assert_eq!(ids(&conn), ["c"]);
    }

    #[test]
    fn rejects_other_files_and_oversized_images() {
        let conn = setup();
        assert!(save_image_inner(&conn, "p", "svg", b"<svg onload=alert(1)>").is_err());
        assert!(save_image_inner(&conn, "p", "exe", b"MZ\x90\x00").is_err());
        assert!(save_image_inner(&conn, "p", "riff", b"RIFF1234WAVE").is_err());
        assert!(save_image_inner(&conn, "p", "webp", b"RIFF1234WEBPVP8 ").is_ok());
        let mut big = PNG.to_vec();
        big.resize(MAX_IMAGE_BYTES + 1, 0);
        assert!(save_image_inner(&conn, "p", "big", &big).is_err());
        assert_eq!(ids(&conn), ["webp"]);
    }

    #[test]
    fn startup_removes_images_whose_project_was_never_saved() {
        let conn = setup();
        conn.execute(
            "INSERT INTO projects (id, name, data_json, updated_at) VALUES ('p1', 'P', '{}', 1)",
            [],
        )
        .unwrap();
        save_image_inner(&conn, "p1", "kept", PNG).unwrap();
        save_image_inner(&conn, "lost", "orphan", PNG).unwrap();
        init_image_tables(&conn).unwrap();
        assert_eq!(ids(&conn), ["kept"]);
    }
}
