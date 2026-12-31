use base64::Engine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

use crate::db::DbPool;
use crate::images::delete_images_of_project;
use crate::tm::{copy_aside_once, sqlite_object_exists};

/// The first file of a project. Its original stays in `project_blobs`, where a
/// single-file project keeps it too, so adding a second file moves nothing.
const MAIN_FILE_ID: &str = "main";

#[derive(Debug, Clone, Serialize)]
pub struct LoadedProjectsPayload {
    pub projects_json: Vec<String>,
    pub files: Vec<LoadedProjectFile>,
    pub active_project_id: Option<String>,
}

/// One file of a multi-file project: its segments and what its export needs.
#[derive(Debug, Clone, Serialize)]
pub struct LoadedProjectFile {
    pub project_id: String,
    pub file_id: String,
    pub info_json: String,
    pub segments_json: String,
}

/// What changed in one file since the last save; a missing part stays as stored.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileWrite {
    pub file_id: String,
    pub info_json: Option<String>,
    pub segments_json: Option<String>,
    pub blob_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectBlobPayload {
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn init_project_tables(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            data_json TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_projects_sort
            ON projects(sort_order ASC, updated_at ASC);

        CREATE TABLE IF NOT EXISTS project_blobs (
            project_id TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
            data BLOB NOT NULL,
            updated_at INTEGER NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS project_files (
            project_id TEXT NOT NULL,
            file_id TEXT NOT NULL,
            info_json TEXT NOT NULL,
            segments_json TEXT NOT NULL,
            data BLOB,
            PRIMARY KEY (project_id, file_id),
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        ",
    )
    .map_err(|e| format!("Proje tabloları oluşturulamadı: {e}"))?;

    Ok(())
}

/// Copies the database aside once, before it can first hold multi-file projects,
/// which older versions cannot show.
pub fn backup_before_files(db_path: &Path) -> Result<Option<PathBuf>, String> {
    if !db_path.exists() {
        return Ok(None);
    }
    let conn = Connection::open(db_path).map_err(|e| format!("Veritabanı açılamadı: {e}"))?;
    if !sqlite_object_exists(&conn, "table", "projects")?
        || sqlite_object_exists(&conn, "table", "project_files")?
    {
        return Ok(None);
    }
    copy_aside_once(&conn, db_path, "before-2.2").map(Some)
}

fn load_project_files(conn: &Connection) -> Result<Vec<LoadedProjectFile>, String> {
    let err = |e: rusqlite::Error| format!("Proje dosyaları okunamadı: {e}");
    let mut stmt = conn
        .prepare("SELECT project_id, file_id, info_json, segments_json FROM project_files")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(LoadedProjectFile {
                project_id: r.get(0)?,
                file_id: r.get(1)?,
                info_json: r.get(2)?,
                segments_json: r.get(3)?,
            })
        })
        .map_err(err)?;
    rows.collect::<Result<_, _>>().map_err(err)
}

/// Writes the changed files and drops those the project no longer has.
fn write_project_files(
    conn: &Connection,
    project_id: &str,
    file_ids: &[String],
    writes: &[ProjectFileWrite],
) -> Result<(), String> {
    let err = |e: rusqlite::Error| format!("Proje dosyaları kaydedilemedi: {e}");
    let mut stmt = conn
        .prepare_cached("SELECT file_id FROM project_files WHERE project_id = ?1")
        .map_err(err)?;
    let stored: Vec<String> = stmt
        .query_map(params![project_id], |r| r.get(0))
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    for gone in stored.iter().filter(|id| !file_ids.contains(id)) {
        conn.execute(
            "DELETE FROM project_files WHERE project_id = ?1 AND file_id = ?2",
            params![project_id, gone],
        )
        .map_err(err)?;
    }

    for file in writes {
        let data = decode_blob(file.blob_base64.as_deref())?;
        if stored.contains(&file.file_id) {
            conn.execute(
                "UPDATE project_files SET
                     info_json = COALESCE(?3, info_json),
                     segments_json = COALESCE(?4, segments_json),
                     data = COALESCE(?5, data)
                 WHERE project_id = ?1 AND file_id = ?2",
                params![project_id, file.file_id, file.info_json, file.segments_json, data],
            )
            .map_err(err)?;
        } else {
            // NOT NULL refuses a new file that comes without its content
            conn.execute(
                "INSERT INTO project_files (project_id, file_id, info_json, segments_json, data)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![project_id, file.file_id, file.info_json, file.segments_json, data],
            )
            .map_err(err)?;
        }
    }

    // A file nobody stored would vanish at the next start: fail the save instead
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM project_files WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if count != file_ids.len() as i64 {
        return Err("Proje dosyaları kaydedilemedi: eksik dosya var.".to_string());
    }
    Ok(())
}

fn decode_blob(base64: Option<&str>) -> Result<Option<Vec<u8>>, String> {
    match base64.map(str::trim) {
        Some(b64) if !b64.is_empty() => base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map(Some)
            .map_err(|e| format!("Proje dosya verisi (base64) çözümlenemedi: {e}")),
        _ => Ok(None),
    }
}

fn load_all_projects_inner(conn: &Connection) -> Result<LoadedProjectsPayload, String> {
    let mut stmt = conn
        .prepare("SELECT data_json FROM projects ORDER BY sort_order ASC, updated_at ASC")
        .map_err(|e| format!("Projeler okunamadı: {e}"))?;

    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| format!("Proje satırları okunamadı: {e}"))?;

    let mut projects_json = Vec::new();
    for row in rows {
        projects_json.push(row.map_err(|e| format!("Proje verisi çözümlenemedi: {e}"))?);
    }

    let active_project_id: Option<String> = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'active_project_id'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("Aktif proje bilgisi okunamadı: {e}"))?;

    Ok(LoadedProjectsPayload {
        projects_json,
        files: load_project_files(conn)?,
        active_project_id,
    })
}

#[allow(clippy::too_many_arguments)]
fn save_project_inner(
    conn: &mut Connection,
    id: &str,
    name: &str,
    data_json: &str,
    updated_at: i64,
    sort_order: Option<i64>,
    blob_base64: Option<&str>,
    blob_file_name: Option<&str>,
    blob_mime_type: Option<&str>,
    clear_blob: bool,
    file_ids: &[String],
    file_writes: &[ProjectFileWrite],
) -> Result<(), String> {
    let trimmed_id = id.trim();
    if trimmed_id.is_empty() {
        return Err("Proje kimliği (id) boş olamaz.".to_string());
    }

    let decoded_blob = decode_blob(blob_base64)?;

    let tx = conn
        .transaction()
        .map_err(|e| format!("Proje kayıt işlemi (transaction) başlatılamadı: {e}"))?;

    let effective_sort: i64 = match sort_order {
        Some(order) => order,
        None => {
            let existing: Option<i64> = tx
                .query_row(
                    "SELECT sort_order FROM projects WHERE id = ?1",
                    params![trimmed_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("Proje sırası sorgulanamadı: {e}"))?;
            match existing {
                Some(order) => order,
                None => tx
                    .query_row(
                        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM projects",
                        [],
                        |row| row.get(0),
                    )
                    .unwrap_or(0),
            }
        }
    };

    let ts = if updated_at > 0 {
        updated_at
    } else {
        now_millis()
    };

    tx.execute(
        "
        INSERT INTO projects (id, name, data_json, sort_order, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            data_json = excluded.data_json,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at
        ",
        params![trimmed_id, name, data_json, effective_sort, ts],
    )
    .map_err(|e| format!("Proje kaydedilemedi: {e}"))?;

    if let Some(bytes) = decoded_blob {
        let file_name = blob_file_name.unwrap_or("document.bin");
        let mime_type = blob_mime_type.unwrap_or("application/octet-stream");
        tx.execute(
            "
            INSERT INTO project_blobs (project_id, file_name, mime_type, data, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(project_id) DO UPDATE SET
                file_name = excluded.file_name,
                mime_type = excluded.mime_type,
                data = excluded.data,
                updated_at = excluded.updated_at
            ",
            params![trimmed_id, file_name, mime_type, bytes, ts],
        )
        .map_err(|e| format!("Proje orijinal dosyası kaydedilemedi: {e}"))?;
    } else if clear_blob {
        tx.execute(
            "DELETE FROM project_blobs WHERE project_id = ?1",
            params![trimmed_id],
        )
        .map_err(|e| format!("Eski proje dosyası temizlenemedi: {e}"))?;
    }

    write_project_files(&tx, trimmed_id, file_ids, file_writes)?;

    tx.commit()
        .map_err(|e| format!("Proje kaydı tamamlanamadı: {e}"))?;

    Ok(())
}

fn load_project_blob_inner(
    conn: &Connection,
    project_id: &str,
    file_id: Option<&str>,
) -> Result<Option<ProjectBlobPayload>, String> {
    let file_id = file_id.unwrap_or(MAIN_FILE_ID);
    if file_id != MAIN_FILE_ID {
        let data: Option<Vec<u8>> = conn
            .query_row(
                "SELECT data FROM project_files WHERE project_id = ?1 AND file_id = ?2",
                params![project_id, file_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("Proje orijinal dosyası okunamadı: {e}"))?
            .flatten();
        return Ok(data.map(|data| ProjectBlobPayload {
            file_name: file_id.to_string(),
            mime_type: "application/octet-stream".to_string(),
            data_base64: base64::engine::general_purpose::STANDARD.encode(data),
        }));
    }
    let row = conn
        .query_row(
            "SELECT file_name, mime_type, data FROM project_blobs WHERE project_id = ?1",
            params![project_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Vec<u8>>(2)?,
                ))
            },
        )
        .optional()
        .map_err(|e| format!("Proje orijinal dosyası okunamadı: {e}"))?;

    Ok(row.map(|(file_name, mime_type, data)| ProjectBlobPayload {
        file_name,
        mime_type,
        data_base64: base64::engine::general_purpose::STANDARD.encode(data),
    }))
}

fn delete_project_inner(conn: &mut Connection, project_id: &str) -> Result<bool, String> {
    let tx = conn
        .transaction()
        .map_err(|e| format!("Proje silme işlemi başlatılamadı: {e}"))?;

    tx.execute(
        "DELETE FROM project_blobs WHERE project_id = ?1",
        params![project_id],
    )
    .map_err(|e| format!("Proje dosyası silinemedi: {e}"))?;
    tx.execute(
        "DELETE FROM project_files WHERE project_id = ?1",
        params![project_id],
    )
    .map_err(|e| format!("Proje dosyaları silinemedi: {e}"))?;
    delete_images_of_project(&tx, project_id)?;

    let affected = tx
        .execute("DELETE FROM projects WHERE id = ?1", params![project_id])
        .map_err(|e| format!("Proje silinemedi: {e}"))?;

    tx.commit()
        .map_err(|e| format!("Proje silme işlemi tamamlanamadı: {e}"))?;

    Ok(affected > 0)
}

fn save_projects_order_inner(
    conn: &mut Connection,
    project_ids: &[String],
    active_project_id: Option<&str>,
) -> Result<(), String> {
    let tx = conn
        .transaction()
        .map_err(|e| format!("Proje sıralama işlemi başlatılamadı: {e}"))?;

    {
        let mut stmt = tx
            .prepare("UPDATE projects SET sort_order = ?1 WHERE id = ?2")
            .map_err(|e| format!("Proje sıralama sorgusu hazırlanamadı: {e}"))?;

        for (idx, id) in project_ids.iter().enumerate() {
            stmt.execute(params![idx as i64, id])
                .map_err(|e| format!("Proje sırası güncellenemedi: {e}"))?;
        }
    }

    if let Some(active_id) = active_project_id {
        tx.execute(
            "
            INSERT INTO app_meta (key, value)
            VALUES ('active_project_id', ?1)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            ",
            params![active_id],
        )
        .map_err(|e| format!("Aktif proje kaydedilemedi: {e}"))?;
    }

    tx.commit()
        .map_err(|e| format!("Proje sırası kaydedilemedi: {e}"))?;

    Ok(())
}

#[tauri::command]
pub async fn load_all_projects(state: State<'_, DbPool>) -> Result<LoadedProjectsPayload, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || pool.with_reader(load_all_projects_inner))
        .await
        .map_err(|e| format!("Proje yükleme görevi başarısız oldu: {e}"))?
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn save_project(
    state: State<'_, DbPool>,
    id: String,
    name: String,
    data_json: String,
    updated_at: i64,
    sort_order: Option<i64>,
    blob_base64: Option<String>,
    blob_file_name: Option<String>,
    blob_mime_type: Option<String>,
    clear_blob: Option<bool>,
    file_ids: Option<Vec<String>>,
    file_writes: Option<Vec<ProjectFileWrite>>,
) -> Result<(), String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_writer(|conn| {
            save_project_inner(
                conn,
                &id,
                &name,
                &data_json,
                updated_at,
                sort_order,
                blob_base64.as_deref(),
                blob_file_name.as_deref(),
                blob_mime_type.as_deref(),
                clear_blob.unwrap_or(false),
                &file_ids.unwrap_or_default(),
                &file_writes.unwrap_or_default(),
            )
        })
    })
    .await
    .map_err(|e| format!("Proje kayıt görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn load_project_blob(
    state: State<'_, DbPool>,
    project_id: String,
    file_id: Option<String>,
) -> Result<Option<ProjectBlobPayload>, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_reader(|conn| load_project_blob_inner(conn, &project_id, file_id.as_deref()))
    })
    .await
    .map_err(|e| format!("Proje dosya okuma görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn delete_project(
    state: State<'_, DbPool>,
    project_id: String,
) -> Result<bool, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_writer(|conn| delete_project_inner(conn, &project_id))
    })
    .await
    .map_err(|e| format!("Proje silme görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn save_projects_order(
    state: State<'_, DbPool>,
    project_ids: Vec<String>,
    active_project_id: Option<String>,
) -> Result<(), String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_writer(|conn| {
            save_projects_order_inner(conn, &project_ids, active_project_id.as_deref())
        })
    })
    .await
    .map_err(|e| format!("Proje sıralama görevi başarısız oldu: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_mem_db() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        init_project_tables(&conn).expect("init_project_tables");
        crate::images::init_image_tables(&conn).expect("init_image_tables");
        conn
    }

    #[test]
    fn save_load_order_blob_and_delete_roundtrip() {
        let mut conn = setup_mem_db();
        let raw_bytes = vec![0x50, 0x4B, 0x03, 0x04, 0x14, 0x00];
        let b64 = base64::engine::general_purpose::STANDARD.encode(&raw_bytes);

        save_project_inner(
            &mut conn,
            "proj-1",
            "Word Projesi",
            r#"{"id":"proj-1","name":"Word Projesi"}"#,
            1000,
            Some(0),
            Some(&b64),
            Some("test.docx"),
            Some("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            false,
            &[],
            &[],
        )
        .unwrap();

        save_project_inner(
            &mut conn,
            "proj-2",
            "Metin Projesi",
            r#"{"id":"proj-2","name":"Metin Projesi"}"#,
            2000,
            Some(1),
            None,
            None,
            None,
            false,
            &[],
            &[],
        )
        .unwrap();

        // Reorder and set active project
        save_projects_order_inner(
            &mut conn,
            &["proj-2".to_string(), "proj-1".to_string()],
            Some("proj-1"),
        )
        .unwrap();

        let loaded = load_all_projects_inner(&conn).unwrap();
        assert_eq!(loaded.projects_json.len(), 2);
        assert!(loaded.projects_json[0].contains("proj-2"));
        assert!(loaded.projects_json[1].contains("proj-1"));
        assert_eq!(loaded.active_project_id.as_deref(), Some("proj-1"));

        // Updating project metadata without blob should preserve existing blob
        save_project_inner(
            &mut conn,
            "proj-1",
            "Word Projesi (Güncel)",
            r#"{"id":"proj-1","name":"Word Projesi (Güncel)"}"#,
            3000,
            None,
            None,
            None,
            None,
            false,
            &[],
            &[],
        )
        .unwrap();

        let blob = load_project_blob_inner(&conn, "proj-1", None)
            .unwrap()
            .expect("blob should still exist");
        assert_eq!(blob.file_name, "test.docx");
        assert_eq!(blob.data_base64, b64);

        // Deleting project also removes its blob
        assert!(delete_project_inner(&mut conn, "proj-1").unwrap());
        assert!(load_project_blob_inner(&conn, "proj-1", None).unwrap().is_none());
    }

    fn save_files(
        conn: &mut Connection,
        ids: &[&str],
        writes: &[ProjectFileWrite],
    ) -> Result<(), String> {
        let ids: Vec<String> = ids.iter().map(|s| s.to_string()).collect();
        save_project_inner(
            conn, "p", "P", "{}", 1, None, None, None, None, false, &ids, writes,
        )
    }

    fn write(id: &str, info: Option<&str>, segments: Option<&str>, data: Option<&[u8]>) -> ProjectFileWrite {
        ProjectFileWrite {
            file_id: id.into(),
            info_json: info.map(Into::into),
            segments_json: segments.map(Into::into),
            blob_base64: data.map(|d| base64::engine::general_purpose::STANDARD.encode(d)),
        }
    }

    #[test]
    fn saves_only_the_changed_file_and_drops_removed_ones() {
        let mut conn = setup_mem_db();
        save_files(
            &mut conn,
            &["main", "a", "b"],
            &[
                write("main", Some("i0"), Some("s0"), None),
                write("a", Some("i1"), Some("s1"), Some(b"PK1")),
                write("b", Some("i2"), Some("s2"), None),
            ],
        )
        .unwrap();
        save_files(&mut conn, &["main", "a", "b"], &[write("a", None, Some("s1x"), None)]).unwrap();

        let find = |conn: &Connection, id: &str| {
            load_all_projects_inner(conn)
                .unwrap()
                .files
                .into_iter()
                .find(|f| f.file_id == id)
        };
        let a = find(&conn, "a").unwrap();
        assert_eq!((a.info_json.as_str(), a.segments_json.as_str()), ("i1", "s1x"));
        assert_eq!(find(&conn, "b").unwrap().segments_json, "s2");
        let blob = load_project_blob_inner(&conn, "p", Some("a")).unwrap().unwrap();
        assert_eq!(blob.data_base64, "UEsx");
        assert!(load_project_blob_inner(&conn, "p", Some("b")).unwrap().is_none());

        save_files(&mut conn, &["main", "b"], &[]).unwrap();
        assert!(find(&conn, "a").is_none());
        assert!(delete_project_inner(&mut conn, "p").unwrap());
        assert!(load_all_projects_inner(&conn).unwrap().files.is_empty());
    }

    #[test]
    fn a_save_that_misses_a_file_changes_nothing() {
        let mut conn = setup_mem_db();
        save_files(&mut conn, &["main"], &[write("main", Some("i"), Some("s"), None)]).unwrap();
        let missing = save_files(
            &mut conn,
            &["main", "a"],
            &[write("main", None, Some("new"), None)],
        );
        assert!(missing.is_err());
        // A new file without its details is refused as well
        assert!(save_files(&mut conn, &["main", "a"], &[write("a", None, Some("s"), None)]).is_err());
        let files = load_all_projects_inner(&conn).unwrap().files;
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].segments_json, "s");
    }

    #[test]
    fn copies_a_2_1_database_aside_once() {
        let dir = std::env::temp_dir().join(format!("hermes_before_files_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("hermes_tm.db");
        assert_eq!(backup_before_files(&path).unwrap(), None);
        {
            let conn = Connection::open(&path).unwrap();
            init_project_tables(&conn).unwrap();
            conn.execute_batch(
                "DROP TABLE project_files;
                 INSERT INTO projects VALUES ('old', 'Eski', '{}', 0, 1);",
            )
            .unwrap();
        }
        let copy = backup_before_files(&path).unwrap().expect("a copy");
        assert!(copy.ends_with("hermes_tm.before-2.2.db"));
        let name: String = Connection::open(&copy)
            .unwrap()
            .query_row("SELECT name FROM projects", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "Eski");
        init_project_tables(&Connection::open(&path).unwrap()).unwrap();
        assert_eq!(backup_before_files(&path).unwrap(), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
