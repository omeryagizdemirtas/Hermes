//! LiveDocs: a corpus of aligned reference documents.
//!
//! Lives in its own SQLite file (`hermes_livedocs.db`), so reference material never
//! mixes with confirmed translations in the TM. Same WAL pool, Turkish-aware
//! normalization, FTS5 trigram index and fuzzy scoring as the TM. Pairs keep their
//! position in the document, so every match can show its neighbours.

use crate::db::DbPool;
use crate::text_norm::{contains_turkish_specific_chars, normalize_for_search};
use crate::tm::{
    PreparedFuzzyQuery, TmDiffPart, build_fuzzy_fts5_query, canonical_lang, compute_word_diff,
    escape_fts5_phrase, escape_like_pattern, memory_scope, now_millis, resolve_effective_langs,
    table_has_column,
};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use tauri::State;

const FUZZY_CANDIDATE_LIMIT: i64 = 100;

/// Tauri manages one value per type: this keeps the corpus apart from the TM pool.
pub struct LiveDocsPool(pub DbPool);

#[derive(Debug, Clone, Serialize)]
pub struct LiveDoc {
    pub id: i64,
    pub name: String,
    pub source_lang: String,
    pub target_lang: String,
    pub pair_count: i64,
    pub created_at: i64,
    /// Only projects linked to this TM memory see the document; `None` = every project.
    pub memory_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LiveDocPair {
    pub source_text: String,
    pub target_text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LiveDocMatch {
    pub id: i64,
    pub document_id: i64,
    pub document_name: String,
    /// Zero-based position inside the document.
    pub position: i64,
    pub source_text: String,
    pub target_text: String,
    pub previous: Option<LiveDocPair>,
    pub next: Option<LiveDocPair>,
    /// 100 = same sentence; 0 for concordance hits, which are not scored.
    pub score: u8,
    pub diff: Vec<TmDiffPart>,
}

pub fn init_livedocs_schema(conn: &mut Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS livedocs_documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            source_lang TEXT NOT NULL,
            target_lang TEXT NOT NULL,
            pair_count INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            memory_id INTEGER
        );

        CREATE TABLE IF NOT EXISTS livedocs_pairs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            document_id INTEGER NOT NULL REFERENCES livedocs_documents(id) ON DELETE CASCADE,
            position INTEGER NOT NULL,
            source_text TEXT NOT NULL,
            target_text TEXT NOT NULL,
            source_normalized TEXT NOT NULL,
            target_normalized TEXT NOT NULL,
            UNIQUE (document_id, position)
        );
        CREATE INDEX IF NOT EXISTS idx_livedocs_source ON livedocs_pairs(source_normalized);

        CREATE VIRTUAL TABLE IF NOT EXISTS livedocs_fts USING fts5(
            source_normalized,
            target_normalized,
            content='livedocs_pairs',
            content_rowid='id',
            tokenize='trigram'
        );

        CREATE TRIGGER IF NOT EXISTS livedocs_pairs_ai AFTER INSERT ON livedocs_pairs BEGIN
            INSERT INTO livedocs_fts(rowid, source_normalized, target_normalized)
            VALUES (new.id, new.source_normalized, new.target_normalized);
        END;

        CREATE TRIGGER IF NOT EXISTS livedocs_pairs_ad AFTER DELETE ON livedocs_pairs BEGIN
            INSERT INTO livedocs_fts(livedocs_fts, rowid, source_normalized, target_normalized)
            VALUES ('delete', old.id, old.source_normalized, old.target_normalized);
        END;
        ",
    )
    .map_err(|e| format!("LiveDocs şeması oluşturulamadı: {e}"))?;
    // Documents from before 2.2 stay visible in every project
    if !table_has_column(conn, "livedocs_documents", "memory_id")? {
        conn.execute_batch("ALTER TABLE livedocs_documents ADD COLUMN memory_id INTEGER")
            .map_err(|e| format!("LiveDocs şeması güncellenemedi: {e}"))?;
    }
    Ok(())
}

pub(crate) fn add_document_inner(
    conn: &mut Connection,
    name: &str,
    source_lang: &str,
    target_lang: &str,
    memory_id: Option<i64>,
    pairs: &[LiveDocPair],
) -> Result<LiveDoc, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Referans belgeye bir ad verin.".to_string());
    }
    let src_lang = canonical_lang(Some(source_lang));
    let tgt_lang = canonical_lang(Some(target_lang));
    if src_lang.is_empty() || tgt_lang.is_empty() {
        return Err("Referans belgenin dil çifti eksik.".to_string());
    }

    let tx = conn
        .transaction()
        .map_err(|e| format!("LiveDocs kaydı başlatılamadı: {e}"))?;
    let created_at = now_millis();
    tx.execute(
        "INSERT INTO livedocs_documents (name, source_lang, target_lang, pair_count, created_at, memory_id)
         VALUES (?1, ?2, ?3, 0, ?4, ?5)",
        params![name, src_lang, tgt_lang, created_at, memory_id],
    )
    .map_err(|e| format!("Referans belge kaydedilemedi: {e}"))?;
    let id = tx.last_insert_rowid();

    let mut pair_count = 0i64;
    {
        let mut stmt = tx
            .prepare(
                "INSERT INTO livedocs_pairs
                    (document_id, position, source_text, target_text, source_normalized, target_normalized)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )
            .map_err(|e| format!("LiveDocs çift sorgusu hazırlanamadı: {e}"))?;
        for pair in pairs {
            let source = pair.source_text.trim();
            let target = pair.target_text.trim();
            if source.is_empty() || target.is_empty() {
                continue;
            }
            stmt.execute(params![
                id,
                pair_count,
                source,
                target,
                normalize_for_search(source, Some(&src_lang)),
                normalize_for_search(target, Some(&tgt_lang)),
            ])
            .map_err(|e| format!("LiveDocs çifti kaydedilemedi: {e}"))?;
            pair_count += 1;
        }
    }
    if pair_count == 0 {
        // Dropping the transaction rolls the document back
        return Err("Kaydedilecek dolu kaynak–hedef çifti yok.".to_string());
    }
    tx.execute(
        "UPDATE livedocs_documents SET pair_count = ?1 WHERE id = ?2",
        params![pair_count, id],
    )
    .map_err(|e| format!("Referans belge kaydedilemedi: {e}"))?;
    tx.commit()
        .map_err(|e| format!("LiveDocs kaydı onaylanamadı: {e}"))?;

    Ok(LiveDoc {
        id,
        name: name.to_string(),
        source_lang: src_lang,
        target_lang: tgt_lang,
        pair_count,
        created_at,
        memory_id,
    })
}

pub(crate) fn list_documents_inner(conn: &Connection) -> Result<Vec<LiveDoc>, String> {
    let read = || -> rusqlite::Result<Vec<LiveDoc>> {
        conn.prepare_cached(
            "SELECT id, name, source_lang, target_lang, pair_count, created_at, memory_id
             FROM livedocs_documents ORDER BY created_at DESC, id DESC",
        )?
        .query_map([], |row| {
            Ok(LiveDoc {
                id: row.get(0)?,
                name: row.get(1)?,
                source_lang: row.get(2)?,
                target_lang: row.get(3)?,
                pair_count: row.get(4)?,
                created_at: row.get(5)?,
                memory_id: row.get(6)?,
            })
        })?
        .collect()
    };
    read().map_err(|e| format!("Referans belgeler okunamadı: {e}"))
}

pub(crate) fn set_document_memory_inner(
    conn: &Connection,
    document_id: i64,
    memory_id: Option<i64>,
) -> Result<bool, String> {
    conn.execute(
        "UPDATE livedocs_documents SET memory_id = ?1 WHERE id = ?2",
        params![memory_id, document_id],
    )
    .map(|changed| changed > 0)
    .map_err(|e| format!("Referans belgenin belleği değiştirilemedi: {e}"))
}

pub(crate) fn document_pairs_inner(
    conn: &Connection,
    document_id: i64,
) -> Result<Vec<LiveDocPair>, String> {
    let read = || -> rusqlite::Result<Vec<LiveDocPair>> {
        conn.prepare_cached(
            "SELECT source_text, target_text FROM livedocs_pairs
             WHERE document_id = ?1 ORDER BY position",
        )?
        .query_map([document_id], |row| {
            Ok(LiveDocPair {
                source_text: row.get(0)?,
                target_text: row.get(1)?,
            })
        })?
        .collect()
    };
    read().map_err(|e| format!("Referans belge açılamadı: {e}"))
}

pub(crate) fn delete_document_inner(
    conn: &mut Connection,
    document_id: i64,
) -> Result<bool, String> {
    let mut remove = || -> rusqlite::Result<bool> {
        let tx = conn.transaction()?;
        // Pairs first: their delete trigger keeps the FTS index in step
        tx.execute(
            "DELETE FROM livedocs_pairs WHERE document_id = ?1",
            [document_id],
        )?;
        let removed = tx.execute(
            "DELETE FROM livedocs_documents WHERE id = ?1",
            [document_id],
        )?;
        tx.commit()?;
        Ok(removed > 0)
    };
    remove().map_err(|e| format!("Referans belge silinemedi: {e}"))
}

struct Candidate {
    id: i64,
    document_id: i64,
    document_name: String,
    position: i64,
    source_text: String,
    target_text: String,
    source_normalized: String,
}

const CANDIDATE_COLUMNS: &str =
    "p.id, p.document_id, d.name, p.position, p.source_text, p.target_text, p.source_normalized";

fn read_candidate(row: &Row<'_>) -> rusqlite::Result<Candidate> {
    Ok(Candidate {
        id: row.get(0)?,
        document_id: row.get(1)?,
        document_name: row.get(2)?,
        position: row.get(3)?,
        source_text: row.get(4)?,
        target_text: row.get(5)?,
        source_normalized: row.get(6)?,
    })
}

/// The pair right before / after a match.
fn neighbour(
    conn: &Connection,
    document_id: i64,
    position: i64,
) -> rusqlite::Result<Option<LiveDocPair>> {
    conn.prepare_cached(
        "SELECT source_text, target_text FROM livedocs_pairs
         WHERE document_id = ?1 AND position = ?2",
    )?
    .query_row(params![document_id, position], |row| {
        Ok(LiveDocPair {
            source_text: row.get(0)?,
            target_text: row.get(1)?,
        })
    })
    .optional()
}

fn into_match(
    conn: &Connection,
    c: Candidate,
    score: u8,
    diff: Vec<TmDiffPart>,
) -> rusqlite::Result<LiveDocMatch> {
    Ok(LiveDocMatch {
        previous: neighbour(conn, c.document_id, c.position - 1)?,
        next: neighbour(conn, c.document_id, c.position + 1)?,
        id: c.id,
        document_id: c.document_id,
        document_name: c.document_name,
        position: c.position,
        source_text: c.source_text,
        target_text: c.target_text,
        score,
        diff,
    })
}

pub(crate) fn search_inner(
    conn: &Connection,
    memories: &[i64],
    query: &str,
    min_score: u8,
    max_results: usize,
    source_lang: Option<&str>,
    target_lang: Option<&str>,
) -> Result<Vec<LiveDocMatch>, String> {
    let lang = source_lang
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| contains_turkish_specific_chars(query).then_some("tr"));
    let query_norm = normalize_for_search(query, lang);
    if query_norm.is_empty() || max_results == 0 {
        return Ok(Vec::new());
    }
    let src = canonical_lang(source_lang);
    let tgt = canonical_lang(target_lang);
    let scope = memory_scope(memories);

    let run = || -> rusqlite::Result<Vec<LiveDocMatch>> {
        // Same sentence first: BM25 ranks long sentences below short ones
        let mut candidates: Vec<Candidate> = conn
            .prepare_cached(&format!(
                "SELECT {CANDIDATE_COLUMNS}
                 FROM livedocs_pairs p JOIN livedocs_documents d ON d.id = p.document_id
                 WHERE p.source_normalized = ?1
                 AND (?2 = '' OR d.source_lang = ?2) AND (?3 = '' OR d.target_lang = ?3)
                 AND (d.memory_id IS NULL OR d.memory_id IN (SELECT value FROM json_each(?5)))
                 ORDER BY p.id DESC LIMIT ?4"
            ))?
            .query_map(
                params![query_norm, src, tgt, max_results as i64, scope],
                read_candidate,
            )?
            .collect::<rusqlite::Result<_>>()?;

        if let Some(expr) = build_fuzzy_fts5_query(&query_norm) {
            let similar: Vec<Candidate> = conn
                .prepare_cached(&format!(
                    "SELECT {CANDIDATE_COLUMNS}
                     FROM livedocs_fts f
                     JOIN livedocs_pairs p ON p.id = f.rowid
                     JOIN livedocs_documents d ON d.id = p.document_id
                     WHERE livedocs_fts MATCH ?1
                     AND (?2 = '' OR d.source_lang = ?2) AND (?3 = '' OR d.target_lang = ?3)
                     AND (d.memory_id IS NULL OR d.memory_id IN (SELECT value FROM json_each(?5)))
                     ORDER BY f.rank LIMIT ?4"
                ))?
                .query_map(
                    params![expr, src, tgt, FUZZY_CANDIDATE_LIMIT, scope],
                    read_candidate,
                )?
                .collect::<rusqlite::Result<_>>()?;
            for c in similar {
                if !candidates.iter().any(|known| known.id == c.id) {
                    candidates.push(c);
                }
            }
        }

        let mut matcher = PreparedFuzzyQuery::new(query_norm.clone());
        let mut scored: Vec<(u8, Candidate)> = candidates
            .into_iter()
            .map(|c| (matcher.score_against(&c.source_normalized, min_score), c))
            .filter(|(score, _)| *score >= min_score)
            .collect();
        // Newest document first among equal scores
        scored.sort_by_key(|(score, c)| std::cmp::Reverse((*score, c.id)));
        scored.truncate(max_results);
        scored
            .into_iter()
            .map(|(score, c)| {
                let diff = compute_word_diff(query, &c.source_text, lang);
                into_match(conn, c, score, diff)
            })
            .collect()
    };
    run().map_err(|e| format!("LiveDocs araması başarısız: {e}"))
}

pub(crate) fn concordance_inner(
    conn: &Connection,
    memories: &[i64],
    query: &str,
    max_results: usize,
    source_lang: Option<&str>,
    target_lang: Option<&str>,
) -> Result<Vec<LiveDocMatch>, String> {
    let (eff_src, eff_tgt) = resolve_effective_langs(query, query, source_lang, target_lang);
    // The text may be in either language, and `I` folds differently in Turkish
    let as_source = normalize_for_search(query, Some(eff_src));
    let as_target = normalize_for_search(query, Some(eff_tgt));
    if as_source.is_empty() || as_target.is_empty() || max_results == 0 {
        return Ok(Vec::new());
    }
    let src = canonical_lang(source_lang);
    let tgt = canonical_lang(target_lang);
    let scope = memory_scope(memories);
    let visible = "(?3 = '' OR d.source_lang = ?3) AND (?4 = '' OR d.target_lang = ?4)
                     AND (d.memory_id IS NULL OR d.memory_id IN (SELECT value FROM json_each(?6)))";

    let run = || -> rusqlite::Result<Vec<LiveDocMatch>> {
        let long_enough = as_source.chars().count().min(as_target.chars().count()) >= 3;
        let (sql, a, b) = if long_enough {
            (
                format!(
                    "SELECT {CANDIDATE_COLUMNS}
                     FROM livedocs_fts f
                     JOIN livedocs_pairs p ON p.id = f.rowid
                     JOIN livedocs_documents d ON d.id = p.document_id
                     WHERE livedocs_fts MATCH
                        '{{source_normalized}} : ' || ?1 || ' OR {{target_normalized}} : ' || ?2
                     AND {visible}
                     ORDER BY d.id DESC, p.position LIMIT ?5"
                ),
                escape_fts5_phrase(&as_source),
                escape_fts5_phrase(&as_target),
            )
        } else {
            // Shorter than a trigram
            (
                format!(
                    "SELECT {CANDIDATE_COLUMNS}
                     FROM livedocs_pairs p JOIN livedocs_documents d ON d.id = p.document_id
                     WHERE (p.source_normalized LIKE ?1 ESCAPE '\\'
                         OR p.target_normalized LIKE ?2 ESCAPE '\\')
                     AND {visible}
                     ORDER BY d.id DESC, p.position LIMIT ?5"
                ),
                format!("%{}%", escape_like_pattern(&as_source)),
                format!("%{}%", escape_like_pattern(&as_target)),
            )
        };
        let hits: Vec<Candidate> = conn
            .prepare_cached(&sql)?
            .query_map(
                params![a, b, src, tgt, max_results as i64, scope],
                read_candidate,
            )?
            .collect::<rusqlite::Result<_>>()?;
        hits.into_iter()
            .map(|c| into_match(conn, c, 0, Vec::new()))
            .collect()
    };
    run().map_err(|e| format!("LiveDocs bağlam araması başarısız: {e}"))
}

async fn blocking<T, F>(state: State<'_, LiveDocsPool>, task: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(DbPool) -> Result<T, String> + Send + 'static,
{
    let pool = state.0.clone();
    tokio::task::spawn_blocking(move || task(pool))
        .await
        .map_err(|e| format!("LiveDocs görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn livedocs_add_document(
    state: State<'_, LiveDocsPool>,
    name: String,
    source_lang: String,
    target_lang: String,
    memory_id: Option<i64>,
    pairs: Vec<LiveDocPair>,
) -> Result<LiveDoc, String> {
    blocking(state, move |pool| {
        pool.with_writer(|conn| {
            add_document_inner(conn, &name, &source_lang, &target_lang, memory_id, &pairs)
        })
    })
    .await
}

#[tauri::command]
pub async fn livedocs_list_documents(
    state: State<'_, LiveDocsPool>,
) -> Result<Vec<LiveDoc>, String> {
    blocking(state, |pool| pool.with_reader(list_documents_inner)).await
}

#[tauri::command]
pub async fn livedocs_set_document_memory(
    state: State<'_, LiveDocsPool>,
    document_id: i64,
    memory_id: Option<i64>,
) -> Result<bool, String> {
    blocking(state, move |pool| {
        pool.with_writer(|conn| set_document_memory_inner(conn, document_id, memory_id))
    })
    .await
}

#[tauri::command]
pub async fn livedocs_document_pairs(
    state: State<'_, LiveDocsPool>,
    document_id: i64,
) -> Result<Vec<LiveDocPair>, String> {
    blocking(state, move |pool| {
        pool.with_reader(|conn| document_pairs_inner(conn, document_id))
    })
    .await
}

#[tauri::command]
pub async fn livedocs_delete_document(
    state: State<'_, LiveDocsPool>,
    document_id: i64,
) -> Result<bool, String> {
    blocking(state, move |pool| {
        pool.with_writer(|conn| delete_document_inner(conn, document_id))
    })
    .await
}

#[tauri::command]
pub async fn livedocs_search(
    state: State<'_, LiveDocsPool>,
    memory_ids: Vec<i64>,
    query: String,
    min_score: u8,
    limit: usize,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<LiveDocMatch>, String> {
    blocking(state, move |pool| {
        pool.with_reader(|conn| {
            search_inner(
                conn,
                &memory_ids,
                &query,
                min_score,
                limit,
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
}

#[tauri::command]
pub async fn livedocs_concordance(
    state: State<'_, LiveDocsPool>,
    memory_ids: Vec<i64>,
    query: String,
    limit: usize,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<LiveDocMatch>, String> {
    blocking(state, move |pool| {
        pool.with_reader(|conn| {
            concordance_inner(
                conn,
                &memory_ids,
                &query,
                limit,
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn corpus() -> Connection {
        let mut conn = Connection::open_in_memory().expect("open");
        init_livedocs_schema(&mut conn).expect("schema");
        init_livedocs_schema(&mut conn).expect("idempotent schema");
        conn
    }

    fn pairs(list: &[(&str, &str)]) -> Vec<LiveDocPair> {
        list.iter()
            .map(|(s, t)| LiveDocPair {
                source_text: s.to_string(),
                target_text: t.to_string(),
            })
            .collect()
    }

    fn sources(matches: &[LiveDocMatch]) -> Vec<&str> {
        matches.iter().map(|m| m.source_text.as_str()).collect()
    }

    fn contract(conn: &mut Connection) -> LiveDoc {
        add_document_inner(
            conn,
            " Sözleşme.docx ",
            "en-US",
            "tr-TR",
            None,
            &pairs(&[
                ("The agreement starts today.", "Sözleşme bugün başlar."),
                ("Deliveries go to Istanbul.", "Teslimatlar İSTANBUL'a yapılır."),
                ("Not translated", "  "),
                ("The ISPARTA branch is closed.", "ISPARTA şubesi kapalıdır."),
                ("Fees are paid monthly.", "Ücretler aylık ödenir."),
            ]),
        )
        .expect("add")
    }

    #[test]
    fn stores_only_complete_pairs_and_lists_the_document() {
        let mut conn = corpus();
        let doc = contract(&mut conn);
        assert_eq!((doc.name.as_str(), doc.pair_count), ("Sözleşme.docx", 4));
        assert_eq!((doc.source_lang.as_str(), doc.target_lang.as_str()), ("EN", "TR"));

        let listed = list_documents_inner(&conn).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].pair_count, 4);
        let stored = document_pairs_inner(&conn, doc.id).unwrap();
        assert_eq!(stored.len(), 4);
        assert_eq!(stored[2].target_text, "ISPARTA şubesi kapalıdır.");
    }

    #[test]
    fn an_empty_document_leaves_nothing_behind() {
        let mut conn = corpus();
        assert!(add_document_inner(&mut conn, "Boş", "EN", "TR", None, &pairs(&[("a", "")])).is_err());
        assert!(add_document_inner(&mut conn, " ", "EN", "TR", None, &pairs(&[("a", "b")])).is_err());
        assert!(list_documents_inner(&conn).unwrap().is_empty());
    }

    #[test]
    fn fuzzy_search_returns_score_document_and_neighbours() {
        let mut conn = corpus();
        contract(&mut conn);
        let hits = search_inner(
            &conn,
            &[1],
            "Deliveries go to Ankara.",
            50,
            5,
            Some("EN"),
            Some("TR"),
        )
        .unwrap();
        assert_eq!(sources(&hits), ["Deliveries go to Istanbul."]);
        let hit = &hits[0];
        assert!(hit.score >= 50 && hit.score < 100);
        assert_eq!(hit.document_name, "Sözleşme.docx");
        assert_eq!(hit.position, 1);
        assert_eq!(
            hit.previous.as_ref().unwrap().source_text,
            "The agreement starts today."
        );
        assert_eq!(
            hit.next.as_ref().unwrap().target_text,
            "ISPARTA şubesi kapalıdır."
        );
        assert!(!hit.diff.is_empty());

        let first = search_inner(&conn, &[1], "the AGREEMENT starts today.", 50, 5, Some("EN"), None);
        let first = first.unwrap();
        assert_eq!(first[0].score, 100);
        assert!(first[0].previous.is_none());
    }

    #[test]
    fn concordance_folds_turkish_i_correctly() {
        let mut conn = corpus();
        contract(&mut conn);
        let find = |q: &str| {
            let hits = concordance_inner(&conn, &[1], q, 10, Some("EN"), Some("TR")).unwrap();
            hits.into_iter().map(|m| m.target_text).collect::<Vec<_>>()
        };
        // İ -> i and I -> ı in the Turkish text
        assert_eq!(find("istanbul'a"), ["Teslimatlar İSTANBUL'a yapılır."]);
        assert_eq!(find("İSTANBUL'A"), ["Teslimatlar İSTANBUL'a yapılır."]);
        assert_eq!(find("ısparta"), ["ISPARTA şubesi kapalıdır."]);
        assert_eq!(find("ISPARTA ŞUBESİ"), ["ISPARTA şubesi kapalıdır."]);
        assert!(find("isparta şubesi").is_empty());
        // Both sides, short text, and characters with a meaning in FTS5 / LIKE
        assert_eq!(find("monthly"), ["Ücretler aylık ödenir."]);
        assert_eq!(find("Üc"), ["Ücretler aylık ödenir."]);
        assert!(find("\"OR *").is_empty());
        assert!(find("%").is_empty());
    }

    #[test]
    fn turkish_source_documents_match_regardless_of_case() {
        let mut conn = corpus();
        add_document_inner(
            &mut conn,
            "Rapor",
            "TR",
            "EN",
            None,
            &pairs(&[("ISPARTA İLİ IŞIK RAPORU", "Isparta light report")]),
        )
        .unwrap();
        let hits =
            search_inner(&conn, &[1], "Isparta ili ışık raporu", 50, 5, Some("TR"), Some("EN")).unwrap();
        assert_eq!(hits[0].score, 100);
    }

    #[test]
    fn other_language_pairs_are_not_offered() {
        let mut conn = corpus();
        contract(&mut conn);
        let q = "Fees are paid monthly.";
        assert!(search_inner(&conn, &[1], q, 50, 5, Some("EN"), Some("DE")).unwrap().is_empty());
        assert!(concordance_inner(&conn, &[1], q, 5, Some("DE"), Some("TR")).unwrap().is_empty());
    }

    #[test]
    fn a_bound_document_is_seen_only_through_its_memory() {
        let mut conn = corpus();
        let shared = contract(&mut conn);
        let text = pairs(&[("Fees are paid monthly.", "Aidat her ay ödenir.")]);
        let acme = add_document_inner(&mut conn, "Acme", "EN", "TR", Some(2), &text).unwrap();
        assert_eq!((shared.memory_id, acme.memory_id), (None, Some(2)));

        let q = "Fees are paid monthly.";
        let seen = |conn: &Connection, memories: &[i64]| {
            let ids = |hits: Vec<LiveDocMatch>| {
                let mut ids: Vec<i64> = hits.iter().map(|m| m.document_id).collect();
                ids.sort();
                ids
            };
            let similar = ids(search_inner(conn, memories, q, 50, 9, None, None).unwrap());
            let found = |t: &str| {
                ids(concordance_inner(conn, memories, t, 9, Some("EN"), Some("TR")).unwrap())
            };
            assert_eq!(similar, found("monthly"));
            // Shorter than a trigram takes another query
            assert_eq!(similar, found("Fe"));
            similar
        };
        assert_eq!(seen(&conn, &[1]), [shared.id]);
        assert_eq!(seen(&conn, &[]), [shared.id]);
        assert_eq!(seen(&conn, &[3, 2]), [shared.id, acme.id]);

        assert!(set_document_memory_inner(&conn, shared.id, Some(1)).unwrap());
        assert!(set_document_memory_inner(&conn, acme.id, None).unwrap());
        assert!(!set_document_memory_inner(&conn, 99, None).unwrap());
        assert_eq!(seen(&conn, &[2]), [acme.id]);
        assert_eq!(seen(&conn, &[1, 2]), [shared.id, acme.id]);
    }

    #[test]
    fn documents_from_before_2_2_stay_visible_everywhere() {
        let mut conn = corpus();
        contract(&mut conn);
        conn.execute_batch("ALTER TABLE livedocs_documents DROP COLUMN memory_id").unwrap();
        init_livedocs_schema(&mut conn).expect("upgrade");
        assert_eq!(list_documents_inner(&conn).unwrap()[0].memory_id, None);
        let hits = search_inner(&conn, &[7], "Fees are paid monthly.", 90, 3, None, None).unwrap();
        assert_eq!(hits.len(), 1);
    }

    #[test]
    fn deleting_a_document_clears_its_pairs_and_index() {
        let mut conn = corpus();
        let doc = contract(&mut conn);
        let other = add_document_inner(
            &mut conn,
            "Diğer",
            "EN",
            "TR",
            None,
            &pairs(&[("Fees are paid yearly.", "Ücretler yıllık ödenir.")]),
        )
        .unwrap();
        assert!(delete_document_inner(&mut conn, doc.id).unwrap());
        assert!(!delete_document_inner(&mut conn, doc.id).unwrap());

        let hits = concordance_inner(&conn, &[1], "Fees", 10, Some("EN"), Some("TR")).unwrap();
        assert_eq!(sources(&hits), ["Fees are paid yearly."]);
        assert_eq!(hits[0].document_id, other.id);
        conn.execute(
            "INSERT INTO livedocs_fts(livedocs_fts) VALUES('integrity-check')",
            [],
        )
        .expect("index in step with the pairs");
    }

    #[test]
    fn the_corpus_never_touches_the_translation_memory() {
        let dir = std::env::temp_dir().join(format!("hermes_livedocs_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let tm = DbPool::open_with_init(
            &dir.join("hermes_tm.db"),
            crate::tm::init_tm_schema_and_migrate,
        )
        .unwrap();
        let corpus =
            DbPool::open_with_init(&dir.join("hermes_livedocs.db"), init_livedocs_schema).unwrap();
        corpus.with_writer(|conn| Ok(contract(conn))).unwrap();

        let tm_rows: i64 = tm
            .with_reader(|conn| {
                conn.query_row("SELECT COUNT(*) FROM tm_entries", [], |r| r.get(0))
                    .map_err(|e| e.to_string())
            })
            .unwrap();
        assert_eq!(tm_rows, 0);
        let found = corpus
            .with_reader(|conn| search_inner(conn, &[1], "Fees are paid monthly.", 90, 3, None, None))
            .unwrap();
        assert_eq!(found.len(), 1);
        drop((tm, corpus));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
