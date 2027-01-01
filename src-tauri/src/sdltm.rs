//! Reads Trados translation memories (`.sdltm`), which are SQLite files with one XML
//! document per segment.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use quick_xml::Reader;
use quick_xml::escape::resolve_predefined_entity;
use quick_xml::events::Event;
use rusqlite::{Connection, OpenFlags, params};
use tauri::State;
use tauri::ipc::{InvokeBody, Request};

use crate::db::DbPool;
use crate::tm::{TmUpsertInput, bulk_upsert_inner, canonical_lang};

/// Entries written at a time, so that other work is not kept waiting for a large memory.
const CHUNK: usize = 2_000;
static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// SQLite needs a file; this one is removed again whatever happens.
struct TempFile(PathBuf);

impl TempFile {
    fn create(data: &[u8]) -> Result<Self, String> {
        let file = Self(std::env::temp_dir().join(format!(
            "hermes-{}-{}.sdltm",
            std::process::id(),
            TEMP_SEQ.fetch_add(1, Ordering::Relaxed)
        )));
        std::fs::write(&file.0, data).map_err(|e| format!("Bellek okunamadı: {e}"))?;
        Ok(file)
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn read_err(e: rusqlite::Error) -> String {
    format!("Trados belleği okunamadı: {e}")
}

/// The text of a `<Segment>`. Formatting is left out, as in an imported TMX: the tag
/// numbers of a memory say nothing about the tags of the file being translated.
fn segment_text(xml: &str) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    let mut path: Vec<String> = Vec::new();
    let mut out = String::new();
    let mut tag_type = String::new();
    let mut tag_text = String::new();
    // A line break or the like stood between two words
    let mut gap = false;

    loop {
        let piece = match reader.read_event().ok()? {
            Event::Start(e) => {
                let name = e.local_name().as_ref().to_string();
                if name == "Tag" {
                    tag_type.clear();
                    tag_text.clear();
                }
                path.push(name);
                continue;
            }
            Event::End(_) => {
                if path.pop()? == "Tag" {
                    if !tag_text.is_empty() {
                        out.push_str(&tag_text);
                    } else if tag_type == "Standalone" {
                        gap = true;
                    }
                }
                continue;
            }
            Event::Text(t) => t.xml10_content().into_owned(),
            Event::CData(t) => t.xml10_content().into_owned(),
            Event::GeneralRef(r) => match r.resolve_char_ref().ok()? {
                Some(c) => c.to_string(),
                None => resolve_predefined_entity(&r.xml10_content())?.to_string(),
            },
            Event::Eof => break,
            _ => continue,
        };
        let parent = path.len().checked_sub(2).map(|i| path[i].as_str());
        match (parent, path.last().map(String::as_str)) {
            (Some("Text"), Some("Value")) => {
                if std::mem::take(&mut gap)
                    && out.ends_with(char::is_alphanumeric)
                    && piece.starts_with(char::is_alphanumeric)
                {
                    out.push(' ');
                }
                out.push_str(&piece);
            }
            (Some("Tag"), Some("Type")) => tag_type.push_str(&piece),
            (Some("Tag"), Some("TextEquivalent")) => tag_text.push_str(&piece),
            _ => {}
        }
    }
    path.is_empty().then(|| out.trim().to_string())
}

/// The sentences of the memories in the file that are in the given languages, the
/// oldest first: where a sentence occurs twice, the newest translation is to stay.
fn read_sdltm(
    path: &Path,
    source_lang: &str,
    target_lang: &str,
) -> Result<Vec<TmUpsertInput>, String> {
    // `immutable`: a memory copied while Trados had it open may ask for a log file
    let mut uri = url::Url::from_file_path(path).map_err(|_| "Geçersiz dosya yolu.".to_string())?;
    uri.set_query(Some("immutable=1"));
    let conn = Connection::open_with_flags(
        uri.as_str(),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI,
    )
    .map_err(read_err)?;
    conn.pragma_update(None, "trusted_schema", false)
        .map_err(read_err)?;

    let mut memories = conn
        .prepare("SELECT id, name, source_language, target_language FROM translation_memories")
        .map_err(read_err)?;
    let memories = memories
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .and_then(Iterator::collect::<Result<Vec<_>, _>>)
        .map_err(read_err)?;

    let mut entries = Vec::new();
    for (id, name, source, target) in memories {
        if canonical_lang(Some(&source)) != canonical_lang(Some(source_lang))
            || canonical_lang(Some(&target)) != canonical_lang(Some(target_lang))
        {
            continue;
        }
        let mut stmt = conn
            .prepare(
                "SELECT source_segment, target_segment FROM translation_units
                 WHERE translation_memory_id = ?1
                   AND source_segment IS NOT NULL AND target_segment IS NOT NULL
                 ORDER BY change_date, id",
            )
            .map_err(read_err)?;
        let mut rows = stmt.query(params![id]).map_err(read_err)?;
        while let Some(row) = rows.next().map_err(read_err)? {
            let source_xml: String = row.get(0).map_err(read_err)?;
            let target_xml: String = row.get(1).map_err(read_err)?;
            let (Some(source_text), Some(target_text)) =
                (segment_text(&source_xml), segment_text(&target_xml))
            else {
                continue;
            };
            if source_text.is_empty() || target_text.is_empty() {
                continue;
            }
            entries.push(TmUpsertInput {
                source_text,
                target_text,
                project_name: name.clone(),
                source_lang: Some(source_lang.to_string()),
                target_lang: Some(target_lang.to_string()),
            });
        }
    }
    Ok(entries)
}

/// Adds the sentences of an `.sdltm`, given as the raw body, to a memory. Answers how
/// many there were in these languages.
#[tauri::command]
pub async fn tm_import_sdltm(
    state: State<'_, DbPool>,
    request: Request<'_>,
) -> Result<usize, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Bellek dosyası alınamadı.".to_string());
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
            .ok_or_else(|| format!("Eksik bilgi: {name}"))
    };
    let memory_id: i64 = header("memory-id")?
        .parse()
        .map_err(|_| "Geçersiz bellek.".to_string())?;
    let (source_lang, target_lang) = (header("source-lang")?, header("target-lang")?);
    let data = data.clone();
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let file = TempFile::create(&data)?;
        drop(data);
        let entries = read_sdltm(&file.0, &source_lang, &target_lang)?;
        for chunk in entries.chunks(CHUNK) {
            pool.with_writer(|conn| bulk_upsert_inner(conn, memory_id, chunk, None, None))?;
        }
        Ok(entries.len())
    })
    .await
    .map_err(|e| format!("Bellek okuma görevi başarısız oldu: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(elements: &str) -> String {
        format!(
            r#"<Segment xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Elements>{elements}</Elements><CultureName>en-US</CultureName></Segment>"#
        )
    }
    fn text(t: &str) -> String {
        format!("<Text><Value>{t}</Value></Text>")
    }
    fn tag(kind: &str, more: &str) -> String {
        format!("<Tag><Type>{kind}</Type><Anchor>1</Anchor><TagID>1</TagID>{more}</Tag>")
    }

    #[test]
    fn reads_the_text_of_a_segment() {
        let bold = [
            text("The new "),
            tag("Start", ""),
            text("programme"),
            tag("End", ""),
            text(" &amp; its &lt;goals&gt; &#8211; ş"),
        ];
        assert_eq!(
            segment_text(&segment(&bold.concat())).unwrap(),
            "The new programme & its <goals> – ş"
        );
        let breaks = [
            text("One"),
            tag("Standalone", ""),
            text("two"),
            tag("Standalone", ""),
            text(", "),
            tag("TextPlaceholder", "<TextEquivalent>Hermes 2</TextEquivalent>"),
            text("."),
        ];
        assert_eq!(
            segment_text(&segment(&breaks.concat())).unwrap(),
            "One two, Hermes 2."
        );
        assert_eq!(segment_text(&segment(&tag("Standalone", ""))).unwrap(), "");
        assert!(segment_text("<Segment><Elements>").is_none());
    }

    fn sample(rows: &[(&str, &str, &str)]) -> TempFile {
        let file = TempFile::create(b"").unwrap();
        let conn = Connection::open(&file.0).unwrap();
        conn.execute_batch(
            "CREATE TABLE translation_memories (id INTEGER PRIMARY KEY, name TEXT,
                source_language TEXT, target_language TEXT);
             CREATE TABLE translation_units (id INTEGER PRIMARY KEY, translation_memory_id INT,
                source_segment TEXT, target_segment TEXT, change_date DATETIME);
             INSERT INTO translation_memories VALUES (1, 'Müşteri', 'en-US', 'de-DE');",
        )
        .unwrap();
        for (source, target, date) in rows {
            conn.execute(
                "INSERT INTO translation_units (translation_memory_id, source_segment,
                    target_segment, change_date) VALUES (1, ?1, ?2, ?3)",
                params![segment(&text(source)), segment(&text(target)), date],
            )
            .unwrap();
        }
        file
    }

    #[test]
    fn lists_the_newest_translation_last_and_only_the_wanted_languages() {
        let file = sample(&[
            ("Open", "Neu", "2024-05-01 10:00:00"),
            ("Open", "Alt", "2019-01-01 10:00:00"),
            ("Empty", "", "2020-01-01 10:00:00"),
        ]);
        let entries = read_sdltm(&file.0, "EN", "DE").unwrap();
        let targets: Vec<_> = entries.iter().map(|e| e.target_text.as_str()).collect();
        assert_eq!(targets, ["Alt", "Neu"]);
        assert_eq!(entries[0].project_name, "Müşteri");
        assert!(read_sdltm(&file.0, "EN", "TR").unwrap().is_empty());
        assert!(read_sdltm(&file.0, "DE", "EN").unwrap().is_empty());
    }

    #[test]
    fn refuses_other_files_and_cleans_up() {
        let file = TempFile::create(b"not a database, just some text").unwrap();
        let path = file.0.clone();
        assert!(read_sdltm(&path, "EN", "DE").is_err());
        drop(file);
        assert!(!path.exists());
    }
}
