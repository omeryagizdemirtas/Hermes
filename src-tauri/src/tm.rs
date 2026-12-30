use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

use crate::db::DbPool;
use crate::text_norm::{contains_turkish_specific_chars, normalize_for_search};

const TM_FTS5_SCHEMA_VERSION: &str = "1";
const FUZZY_CANDIDATE_LIMIT: i64 = 100;
const BATCH_FTS_CANDIDATE_LIMIT: i64 = 60;
const SMALL_TM_FULLSCAN_THRESHOLD: i64 = 250;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TmEntry {
    pub id: i64,
    pub source_text: String,
    pub target_text: String,
    pub project_name: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub source_lang: String,
    pub target_lang: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TmDiffOp {
    Equal,
    Insert,
    Delete,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TmDiffPart {
    pub op: TmDiffOp,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TmMatch {
    pub id: i64,
    pub source_text: String,
    pub target_text: String,
    pub project_name: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub source_lang: String,
    pub target_lang: String,
    pub score: u8,
    pub diff: Vec<TmDiffPart>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TmUpsertInput {
    pub source_text: String,
    pub target_text: String,
    pub project_name: String,
    #[serde(default)]
    pub source_lang: Option<String>,
    #[serde(default)]
    pub target_lang: Option<String>,
}

struct CandidateRow {
    id: i64,
    source_text: String,
    source_normalized: String,
    target_text: String,
    project_name: String,
    created_at: i64,
    updated_at: i64,
    source_lang: String,
    target_lang: String,
}

/// Separates the normalized source from the language pair inside `source_norm`.
const TM_KEY_SEPARATOR: char = '\u{1f}';

/// Canonical stored language: upper-case primary subtag ("en-US" -> "EN"), or "" when unknown.
pub(crate) fn canonical_lang(lang: Option<&str>) -> String {
    lang.unwrap_or("")
        .trim()
        .split(['-', '_'])
        .next()
        .unwrap_or("")
        .to_ascii_uppercase()
}

/// Value of the UNIQUE `source_norm` column. The language pair is part of the key so
/// the same sentence can be stored once per pair instead of overwriting another
/// language's translation. Rows with unknown languages keep the bare source.
fn tm_unique_key(source_normalized: &str, source_lang: &str, target_lang: &str) -> String {
    if source_lang.is_empty() && target_lang.is_empty() {
        source_normalized.to_string()
    } else {
        format!("{source_normalized}{TM_KEY_SEPARATOR}{source_lang}>{target_lang}")
    }
}

/// Rewrites rows saved before the language pair became part of the unique key.
/// Condition-based (not version-based), so rows written by an older app version
/// that later shared this database are picked up as well.
fn migrate_language_aware_keys(conn: &mut Connection) -> Result<(), String> {
    let err = |e: rusqlite::Error| format!("TM dil anahtarı göçü başarısız: {e}");
    let tx = conn.transaction().map_err(err)?;

    let rows: Vec<(i64, String, String, String, i64)> = {
        let mut stmt = tx
            .prepare(
                "SELECT id, source_normalized, source_lang, target_lang, updated_at
                 FROM tm_entries
                 WHERE (source_lang != '' OR target_lang != '')
                   AND instr(source_norm, char(31)) = 0",
            )
            .map_err(err)?;
        let mapped = stmt
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            })
            .map_err(err)?;
        mapped.collect::<Result<_, _>>().map_err(err)?
    };
    if rows.is_empty() {
        return Ok(());
    }

    {
        let mut find = tx
            .prepare("SELECT id, updated_at FROM tm_entries WHERE source_norm = ?1 AND id != ?2")
            .map_err(err)?;
        let mut delete = tx
            .prepare("DELETE FROM tm_entries WHERE id = ?1")
            .map_err(err)?;
        let mut update = tx
            .prepare(
                "UPDATE tm_entries SET source_norm = ?1, source_lang = ?2, target_lang = ?3
                 WHERE id = ?4",
            )
            .map_err(err)?;

        for (id, source_normalized, src_lang, tgt_lang, updated_at) in rows {
            let src_lang = canonical_lang(Some(&src_lang));
            let tgt_lang = canonical_lang(Some(&tgt_lang));
            let key = tm_unique_key(&source_normalized, &src_lang, &tgt_lang);
            let clash: Option<(i64, i64)> = find
                .query_row(params![&key, id], |row| Ok((row.get(0)?, row.get(1)?)))
                .optional()
                .map_err(err)?;
            if let Some((other_id, other_updated_at)) = clash {
                // Same sentence and pair twice: keep the most recent translation
                if other_updated_at >= updated_at {
                    delete.execute(params![id]).map_err(err)?;
                    continue;
                }
                delete.execute(params![other_id]).map_err(err)?;
            }
            update
                .execute(params![key, src_lang, tgt_lang, id])
                .map_err(err)?;
        }
    }

    tx.commit().map_err(err)
}

pub(crate) fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub(crate) fn resolve_effective_langs<'a>(
    source_text: &str,
    target_text: &str,
    source_lang: Option<&'a str>,
    target_lang: Option<&'a str>,
) -> (&'a str, &'a str) {
    let src_has_tr = contains_turkish_specific_chars(source_text);
    let tgt_has_tr = contains_turkish_specific_chars(target_text);

    let eff_src = match source_lang.map(str::trim).filter(|s| !s.is_empty()) {
        Some(l) => l,
        None if src_has_tr => "tr",
        None => "en",
    };

    let eff_tgt = match target_lang.map(str::trim).filter(|s| !s.is_empty()) {
        Some(l) => l,
        None if tgt_has_tr => "tr",
        None if src_has_tr => "en",
        None => "tr",
    };

    (eff_src, eff_tgt)
}

fn table_has_column(conn: &Connection, table: &str, column: &str) -> Result<bool, String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| format!("{table} sütun bilgisi okunamadı: {e}"))?;
    let names = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| format!("{table} sütunları sorgulanamadı: {e}"))?;

    for name in names {
        if name
            .map_err(|e| format!("Sütun adı okunamadı: {e}"))?
            .eq_ignore_ascii_case(column)
        {
            return Ok(true);
        }
    }
    Ok(false)
}

fn sqlite_object_exists(conn: &Connection, obj_type: &str, name: &str) -> Result<bool, String> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = ?1 AND name = ?2 LIMIT 1",
            params![obj_type, name],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("sqlite_master sorgusu başarısız: {e}"))?;
    Ok(exists.is_some())
}

/// Initializes `tm_entries`, runs backwards-compatible idempotent migrations to
/// add `source_normalized` / `target_normalized`, backfills legacy rows, builds
/// the FTS5 trigram index, and installs synchronization triggers.
pub fn init_tm_schema_and_migrate(conn: &mut Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tm_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_text TEXT NOT NULL,
            source_norm TEXT NOT NULL UNIQUE,
            target_text TEXT NOT NULL,
            project_name TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            source_normalized TEXT NOT NULL DEFAULT '',
            target_normalized TEXT NOT NULL DEFAULT '',
            source_lang TEXT NOT NULL DEFAULT '',
            target_lang TEXT NOT NULL DEFAULT ''
        );

        CREATE INDEX IF NOT EXISTS idx_tm_source_norm ON tm_entries(source_norm);
        CREATE INDEX IF NOT EXISTS idx_tm_source_text ON tm_entries(source_text);
        CREATE INDEX IF NOT EXISTS idx_tm_updated_at ON tm_entries(updated_at DESC);
        ",
    )
    .map_err(|e| format!("tm_entries temel şeması oluşturulamadı: {e}"))?;

    let mut schema_changed = false;

    for (col_name, ddl) in [
        (
            "source_normalized",
            "ALTER TABLE tm_entries ADD COLUMN source_normalized TEXT NOT NULL DEFAULT ''",
        ),
        (
            "target_normalized",
            "ALTER TABLE tm_entries ADD COLUMN target_normalized TEXT NOT NULL DEFAULT ''",
        ),
        (
            "source_lang",
            "ALTER TABLE tm_entries ADD COLUMN source_lang TEXT NOT NULL DEFAULT ''",
        ),
        (
            "target_lang",
            "ALTER TABLE tm_entries ADD COLUMN target_lang TEXT NOT NULL DEFAULT ''",
        ),
    ] {
        if !table_has_column(conn, "tm_entries", col_name)? {
            conn.execute(ddl, [])
                .map_err(|e| format!("tm_entries göçü ({col_name}) başarısız: {e}"))?;
            schema_changed = true;
        }
    }

    conn.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_tm_source_normalized ON tm_entries(source_normalized);
        CREATE INDEX IF NOT EXISTS idx_tm_target_normalized ON tm_entries(target_normalized);
        ",
    )
    .map_err(|e| format!("tm_entries normalize indeksleri oluşturulamadı: {e}"))?;

    let fts_exists = sqlite_object_exists(conn, "table", "tm_entries_fts")?;
    let stored_version: Option<String> = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'tm_fts5_schema_version'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("FTS5 şema sürümü okunamadı: {e}"))?;

    let needs_fts_rebuild =
        schema_changed || !fts_exists || stored_version.as_deref() != Some(TM_FTS5_SCHEMA_VERSION);

    let needs_backfill_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM tm_entries WHERE source_normalized = '' OR target_normalized = ''",
            [],
            |row| row.get(0),
        )
        .map_err(|e| format!("Backfill sayımı yapılamadı: {e}"))?;

    if needs_backfill_count > 0 || needs_fts_rebuild {
        // Drop triggers before bulk backfill + rebuild so external-content FTS5
        // never receives stale 'delete' directives for rows not yet indexed.
        conn.execute_batch(
            "
            DROP TRIGGER IF EXISTS tm_entries_ai;
            DROP TRIGGER IF EXISTS tm_entries_ad;
            DROP TRIGGER IF EXISTS tm_entries_au;
            ",
        )
        .map_err(|e| format!("Eski FTS5 tetikleyicileri temizlenemedi: {e}"))?;

        if needs_backfill_count > 0 {
            let tx = conn
                .transaction()
                .map_err(|e| format!("TM backfill işlemi başlatılamadı: {e}"))?;

            let rows_to_fill: Vec<(i64, String, String, String, String)> = {
                let mut stmt = tx
                    .prepare(
                        "SELECT id, source_text, target_text, source_lang, target_lang
                         FROM tm_entries
                         WHERE source_normalized = '' OR target_normalized = ''",
                    )
                    .map_err(|e| format!("Backfill sorgusu hazırlanamadı: {e}"))?;

                let mapped = stmt
                    .query_map([], |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                            row.get::<_, String>(3)?,
                            row.get::<_, String>(4)?,
                        ))
                    })
                    .map_err(|e| format!("Backfill satırları okunamadı: {e}"))?;

                let mut collected = Vec::new();
                for item in mapped {
                    collected.push(item.map_err(|e| format!("Backfill satır hatası: {e}"))?);
                }
                collected
            };

            {
                let mut update_stmt = tx
                    .prepare(
                        "UPDATE tm_entries
                         SET source_normalized = ?1, target_normalized = ?2
                         WHERE id = ?3",
                    )
                    .map_err(|e| format!("Backfill güncelleme sorgusu hazırlanamadı: {e}"))?;

                for (id, src, tgt, src_lang, tgt_lang) in rows_to_fill {
                    let (eff_src, eff_tgt) = resolve_effective_langs(
                        &src,
                        &tgt,
                        (!src_lang.is_empty()).then_some(src_lang.as_str()),
                        (!tgt_lang.is_empty()).then_some(tgt_lang.as_str()),
                    );
                    let src_norm = normalize_for_search(&src, Some(eff_src));
                    let tgt_norm = normalize_for_search(&tgt, Some(eff_tgt));
                    update_stmt
                        .execute(params![src_norm, tgt_norm, id])
                        .map_err(|e| format!("Backfill satırı güncellenemedi: {e}"))?;
                }
            }

            tx.commit()
                .map_err(|e| format!("TM backfill işlemi onaylanamadı: {e}"))?;
        }

        conn.execute_batch(
            "
            CREATE VIRTUAL TABLE IF NOT EXISTS tm_entries_fts USING fts5(
                source_normalized,
                target_normalized,
                content='tm_entries',
                content_rowid='id',
                tokenize='trigram'
            );

            INSERT INTO tm_entries_fts(tm_entries_fts) VALUES('rebuild');
            ",
        )
        .map_err(|e| format!("FTS5 trigram tablosu veya indeksi oluşturulamadı: {e}"))?;

        conn.execute(
            "
            INSERT INTO app_meta (key, value)
            VALUES ('tm_fts5_schema_version', ?1)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            ",
            params![TM_FTS5_SCHEMA_VERSION],
        )
        .map_err(|e| format!("FTS5 şema sürümü kaydedilemedi: {e}"))?;
    }

    // Ensure sync triggers are always present
    conn.execute_batch(
        "
        CREATE TRIGGER IF NOT EXISTS tm_entries_ai AFTER INSERT ON tm_entries BEGIN
            INSERT INTO tm_entries_fts(rowid, source_normalized, target_normalized)
            VALUES (new.id, new.source_normalized, new.target_normalized);
        END;

        CREATE TRIGGER IF NOT EXISTS tm_entries_ad AFTER DELETE ON tm_entries BEGIN
            INSERT INTO tm_entries_fts(tm_entries_fts, rowid, source_normalized, target_normalized)
            VALUES ('delete', old.id, old.source_normalized, old.target_normalized);
        END;

        CREATE TRIGGER IF NOT EXISTS tm_entries_au AFTER UPDATE ON tm_entries BEGIN
            INSERT INTO tm_entries_fts(tm_entries_fts, rowid, source_normalized, target_normalized)
            VALUES ('delete', old.id, old.source_normalized, old.target_normalized);
            INSERT INTO tm_entries_fts(rowid, source_normalized, target_normalized)
            VALUES (new.id, new.source_normalized, new.target_normalized);
        END;
        ",
    )
    .map_err(|e| format!("FTS5 senkronizasyon tetikleyicileri oluşturulamadı: {e}"))?;

    migrate_language_aware_keys(conn)
}

/// Escapes a phrase for safe inclusion inside an FTS5 double-quoted literal.
pub(crate) fn escape_fts5_phrase(input: &str) -> String {
    let cleaned = input.replace('\0', "").replace('"', "\"\"");
    format!("\"{cleaned}\"")
}

/// Escapes `%`, `_`, and `\` for SQLite `LIKE ... ESCAPE '\'`.
pub(crate) fn escape_like_pattern(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 4);
    for ch in input.chars() {
        match ch {
            '\\' | '%' | '_' => {
                out.push('\\');
                out.push(ch);
            }
            other => out.push(other),
        }
    }
    out
}

/// Builds a high-recall, low-latency FTS5 trigram OR expression for Stage 1
/// fuzzy candidate retrieval on `source_normalized`.
/// Returns `None` for queries shorter than 3 characters (handled via `LIKE` fallback).
pub(crate) fn build_fuzzy_fts5_query(query_norm: &str) -> Option<String> {
    let total_chars = query_norm.chars().count();
    if total_chars < 3 {
        return None;
    }

    let mut seen: HashSet<String> = HashSet::new();
    let mut word_tokens: Vec<String> = Vec::new();

    for tok in query_norm
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| s.chars().count() >= 3)
    {
        if seen.insert(tok.to_string()) {
            word_tokens.push(tok.to_string());
        }
    }

    // Prioritize longer, more informative words over 3-char stopwords
    word_tokens.sort_by_key(|t| std::cmp::Reverse(t.chars().count()));
    word_tokens.truncate(12);

    let mut terms: Vec<String> = Vec::new();
    let mut term_set: HashSet<String> = HashSet::new();

    let mut push_term = |raw: &str| {
        if raw.chars().count() >= 3 && term_set.insert(raw.to_string()) {
            terms.push(format!("source_normalized : {}", escape_fts5_phrase(raw)));
        }
    };

    if word_tokens.is_empty() {
        // Short multi-word strings like "a b c" or symbol strings >= 3 chars
        push_term(query_norm);
    } else {
        let add_sub_trigrams = word_tokens.len() <= 2;
        for tok in &word_tokens {
            push_term(tok);
            // For 1–2 word queries, add start/mid/end 3-char chunks so single-word
            // typos (e.g. "kulanıcı" vs "kullanıcı") still recall via FTS5 trigram.
            if add_sub_trigrams {
                let chars: Vec<char> = tok.chars().collect();
                if chars.len() >= 5 {
                    let start: String = chars[..3].iter().collect();
                    let mid_idx = (chars.len() - 3) / 2;
                    let mid: String = chars[mid_idx..mid_idx + 3].iter().collect();
                    let end: String = chars[chars.len() - 3..].iter().collect();
                    push_term(&start);
                    push_term(&mid);
                    push_term(&end);
                }
            }
        }
    }

    if terms.is_empty() {
        return None;
    }
    terms.truncate(16);
    Some(terms.join(" OR "))
}

/// Computes a word-level LCS diff between the current query and a matched TM
/// source segment, comparing words with language-aware normalization so Turkish
/// `İ/i/I/ı` case differences do not appear as spurious edits.
pub fn compute_word_diff(
    current_source: &str,
    tm_source: &str,
    lang: Option<&str>,
) -> Vec<TmDiffPart> {
    let a: Vec<&str> = current_source.split_whitespace().collect();
    let b: Vec<&str> = tm_source.split_whitespace().collect();
    let m = a.len();
    let n = b.len();

    if m == 0 && n == 0 {
        return Vec::new();
    }

    // Guard against quadratic memory blow-up on gigantic paragraphs
    if m.saturating_mul(n) > 40_000 {
        let mut fallback = Vec::with_capacity(n);
        for tok in b {
            fallback.push(TmDiffPart {
                op: TmDiffOp::Equal,
                text: tok.to_string(),
            });
        }
        return fallback;
    }

    let a_norm: Vec<String> = a.iter().map(|t| normalize_for_search(t, lang)).collect();
    let b_norm: Vec<String> = b.iter().map(|t| normalize_for_search(t, lang)).collect();

    let width = n + 1;
    let mut dp = vec![0usize; (m + 1) * width];

    for i in (0..m).rev() {
        for j in (0..n).rev() {
            dp[i * width + j] = if a_norm[i] == b_norm[j] {
                1 + dp[(i + 1) * width + (j + 1)]
            } else {
                dp[(i + 1) * width + j].max(dp[i * width + (j + 1)])
            };
        }
    }

    let mut parts: Vec<TmDiffPart> = Vec::with_capacity(m.max(n));
    let mut i = 0;
    let mut j = 0;

    while i < m && j < n {
        if a_norm[i] == b_norm[j] {
            parts.push(TmDiffPart {
                op: TmDiffOp::Equal,
                text: b[j].to_string(),
            });
            i += 1;
            j += 1;
        } else if dp[(i + 1) * width + j] >= dp[i * width + (j + 1)] {
            parts.push(TmDiffPart {
                op: TmDiffOp::Delete,
                text: a[i].to_string(),
            });
            i += 1;
        } else {
            parts.push(TmDiffPart {
                op: TmDiffOp::Insert,
                text: b[j].to_string(),
            });
            j += 1;
        }
    }

    while i < m {
        parts.push(TmDiffPart {
            op: TmDiffOp::Delete,
            text: a[i].to_string(),
        });
        i += 1;
    }
    while j < n {
        parts.push(TmDiffPart {
            op: TmDiffOp::Insert,
            text: b[j].to_string(),
        });
        j += 1;
    }

    parts
}

/// Bounded Levenshtein distance reusing caller-provided row buffers.
/// Returns `None` early if every cell in any DP row exceeds `max_dist`.
fn levenshtein_bounded(
    a: &[char],
    b: &[char],
    max_dist: usize,
    prev: &mut Vec<usize>,
    curr: &mut Vec<usize>,
) -> Option<usize> {
    let m = a.len();
    let n = b.len();
    if m.abs_diff(n) > max_dist {
        return None;
    }
    if m == 0 {
        return (n <= max_dist).then_some(n);
    }
    if n == 0 {
        return (m <= max_dist).then_some(m);
    }

    prev.clear();
    prev.extend(0..=n);
    curr.resize(n + 1, 0);

    for (i, &ca) in a.iter().enumerate() {
        curr[0] = i + 1;
        let mut row_min = curr[0];
        for (j, &cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            let deletion = prev[j + 1] + 1;
            let insertion = curr[j] + 1;
            let substitution = prev[j] + cost;
            let val = deletion.min(insertion).min(substitution);
            curr[j + 1] = val;
            if val < row_min {
                row_min = val;
            }
        }
        if row_min > max_dist {
            return None;
        }
        std::mem::swap(prev, curr);
    }

    let dist = prev[n];
    (dist <= max_dist).then_some(dist)
}

/// Pre-computed query context for zero-allocation-per-row Stage 2 fuzzy scoring.
pub(crate) struct PreparedFuzzyQuery {
    query_norm: String,
    q_chars: Vec<char>,
    q_word_total: usize,
    q_word_counts: HashMap<String, usize>,
    used_word_counts: HashMap<String, usize>,
    c_chars_buf: Vec<char>,
    prev_buf: Vec<usize>,
    curr_buf: Vec<usize>,
}

impl PreparedFuzzyQuery {
    pub(crate) fn new(query_norm: String) -> Self {
        let q_chars: Vec<char> = query_norm.chars().collect();
        let mut q_word_counts: HashMap<String, usize> = HashMap::new();
        let mut q_word_total = 0usize;

        for token in query_norm
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
        {
            *q_word_counts.entry(token.to_string()).or_insert(0) += 1;
            q_word_total += 1;
        }

        Self {
            query_norm,
            q_chars,
            q_word_total,
            used_word_counts: HashMap::with_capacity(q_word_counts.len()),
            q_word_counts,
            c_chars_buf: Vec::with_capacity(128),
            prev_buf: Vec::with_capacity(128),
            curr_buf: Vec::with_capacity(128),
        }
    }

    fn word_dice_against(&mut self, candidate_norm: &str) -> f64 {
        let mut c_word_total = 0usize;
        let mut intersection = 0usize;
        self.used_word_counts.clear();

        for token in candidate_norm
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
        {
            c_word_total += 1;
            if let Some(&avail) = self.q_word_counts.get(token) {
                let used = self
                    .used_word_counts
                    .get(token)
                    .copied()
                    .unwrap_or(0);
                if used < avail {
                    if let Some(slot) = self.used_word_counts.get_mut(token) {
                        *slot += 1;
                    } else {
                        self.used_word_counts.insert(token.to_string(), 1);
                    }
                    intersection += 1;
                }
            }
        }

        if self.q_word_total == 0 && c_word_total == 0 {
            return 1.0;
        }
        if self.q_word_total == 0 || c_word_total == 0 {
            return 0.0;
        }

        (2.0 * intersection as f64) / ((self.q_word_total + c_word_total) as f64)
    }

    pub(crate) fn score_against(&mut self, candidate_norm: &str, threshold: u8) -> u8 {
        if self.query_norm.is_empty() || candidate_norm.is_empty() {
            return 0;
        }
        if self.query_norm == candidate_norm {
            return 100;
        }

        let q_len = self.q_chars.len();
        let c_len = candidate_norm.chars().count();
        let max_len = q_len.max(c_len);
        let min_len = q_len.min(c_len);

        if max_len == 0 {
            return 0;
        }

        let len_ratio = min_len as f64 / max_len as f64;
        if len_ratio < 0.35 {
            return 0;
        }

        let min_required_blended = (threshold as f64 - 0.5).max(0.0);

        // Quick length upper-bound check before tokenizing
        if (0.65 * len_ratio + 0.35) * 100.0 < min_required_blended {
            return 0;
        }

        // Fast O(words) Sorensen-Dice first to tighten Levenshtein bound
        let dice_sim = self.word_dice_against(candidate_norm);
        if (0.65 * len_ratio + 0.35 * dice_sim) * 100.0 < min_required_blended {
            return 0;
        }

        let min_char_sim =
            (((min_required_blended / 100.0) - 0.35 * dice_sim) / 0.65).max(0.0);
        if min_char_sim > 1.0 {
            return 0;
        }
        let max_dist = ((1.0 - min_char_sim) * (max_len as f64) + 1e-9).floor() as usize;

        self.c_chars_buf.clear();
        self.c_chars_buf.extend(candidate_norm.chars());

        let Some(dist) = levenshtein_bounded(
            &self.q_chars,
            &self.c_chars_buf,
            max_dist,
            &mut self.prev_buf,
            &mut self.curr_buf,
        ) else {
            return 0;
        };

        let char_sim = 1.0 - (dist as f64 / max_len as f64);
        let blended = (0.65 * char_sim + 0.35 * dice_sim) * 100.0;
        blended.round().clamp(0.0, 99.0) as u8
    }
}

pub(crate) fn upsert_entry_inner(
    conn: &Connection,
    source_text: &str,
    target_text: &str,
    project_name: &str,
    source_lang: Option<&str>,
    target_lang: Option<&str>,
) -> Result<TmEntry, String> {
    let src_trimmed = source_text.trim();
    let tgt_trimmed = target_text.trim();
    if src_trimmed.is_empty() || tgt_trimmed.is_empty() {
        return Err("Kaynak ve hedef metin boş olamaz.".to_string());
    }

    let (eff_src, eff_tgt) =
        resolve_effective_langs(src_trimmed, tgt_trimmed, source_lang, target_lang);
    let source_normalized = normalize_for_search(src_trimmed, Some(eff_src));
    let target_normalized = normalize_for_search(tgt_trimmed, Some(eff_tgt));
    if source_normalized.is_empty() {
        return Err("Kaynak metin geçerli karakter içermiyor.".to_string());
    }

    let stored_src_lang = canonical_lang(source_lang);
    let stored_tgt_lang = canonical_lang(target_lang);
    let unique_key = tm_unique_key(&source_normalized, &stored_src_lang, &stored_tgt_lang);
    let now = now_millis();

    conn.execute(
        "
        INSERT INTO tm_entries (
            source_text, source_norm, target_text, project_name, created_at, updated_at,
            source_normalized, target_normalized, source_lang, target_lang
        )
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(source_norm) DO UPDATE SET
            source_text = excluded.source_text,
            target_text = excluded.target_text,
            project_name = excluded.project_name,
            updated_at = excluded.updated_at,
            source_normalized = excluded.source_normalized,
            target_normalized = excluded.target_normalized
        ",
        params![
            src_trimmed,
            &unique_key,
            tgt_trimmed,
            project_name,
            now,
            now,
            &source_normalized,
            &target_normalized,
            stored_src_lang,
            stored_tgt_lang,
        ],
    )
    .map_err(|e| format!("TM kaydı yazılamadı: {e}"))?;

    conn.query_row(
        "SELECT id, source_text, target_text, project_name, created_at, updated_at, source_lang, target_lang
         FROM tm_entries WHERE source_norm = ?1",
        params![&unique_key],
        |row| {
            Ok(TmEntry {
                id: row.get(0)?,
                source_text: row.get(1)?,
                target_text: row.get(2)?,
                project_name: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                source_lang: row.get(6)?,
                target_lang: row.get(7)?,
            })
        },
    )
    .map_err(|e| format!("TM kaydı okunamadı: {e}"))
}

pub(crate) fn bulk_upsert_inner(
    conn: &mut Connection,
    entries: &[TmUpsertInput],
    default_source_lang: Option<&str>,
    default_target_lang: Option<&str>,
) -> Result<usize, String> {
    if entries.is_empty() {
        return Ok(0);
    }

    let tx = conn
        .transaction()
        .map_err(|e| format!("Veritabanı işlemi (transaction) başlatılamadı: {e}"))?;

    let now = now_millis();
    let mut count = 0usize;

    {
        let mut stmt = tx
            .prepare_cached(
                "
                INSERT INTO tm_entries (
                    source_text, source_norm, target_text, project_name, created_at, updated_at,
                    source_normalized, target_normalized, source_lang, target_lang
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                ON CONFLICT(source_norm) DO UPDATE SET
                    source_text = excluded.source_text,
                    target_text = excluded.target_text,
                    project_name = excluded.project_name,
                    updated_at = excluded.updated_at,
                    source_normalized = excluded.source_normalized,
                    target_normalized = excluded.target_normalized
                ",
            )
            .map_err(|e| format!("Toplu TM sorgusu hazırlanamadı: {e}"))?;

        for item in entries {
            let src = item.source_text.trim();
            let tgt = item.target_text.trim();
            if src.is_empty() || tgt.is_empty() {
                continue;
            }
            let item_src_lang = item.source_lang.as_deref().or(default_source_lang);
            let item_tgt_lang = item.target_lang.as_deref().or(default_target_lang);
            let (eff_src, eff_tgt) =
                resolve_effective_langs(src, tgt, item_src_lang, item_tgt_lang);
            let src_norm = normalize_for_search(src, Some(eff_src));
            let tgt_norm = normalize_for_search(tgt, Some(eff_tgt));
            if src_norm.is_empty() {
                continue;
            }

            let stored_src_lang = canonical_lang(item_src_lang);
            let stored_tgt_lang = canonical_lang(item_tgt_lang);
            let unique_key = tm_unique_key(&src_norm, &stored_src_lang, &stored_tgt_lang);

            stmt.execute(params![
                src,
                &unique_key,
                tgt,
                item.project_name,
                now,
                now,
                &src_norm,
                &tgt_norm,
                stored_src_lang,
                stored_tgt_lang,
            ])
            .map_err(|e| format!("Toplu TM kaydı hatası: {e}"))?;
            count += 1;
        }
    }

    tx.commit()
        .map_err(|e| format!("Toplu TM işlemi onaylanamadı: {e}"))?;

    Ok(count)
}

fn fetch_fuzzy_candidates(
    conn: &Connection,
    query_norm: &str,
    candidate_limit: i64,
    source_lang: &str,
    target_lang: &str,
) -> Result<Vec<CandidateRow>, String> {
    let mut candidates: Vec<CandidateRow> = Vec::new();
    let mut seen_ids: HashSet<i64> = HashSet::new();

    // Always include exact normalized hits via B-Tree index first (O(log N))
    {
        let mut exact_stmt = conn
            .prepare_cached(
                "SELECT id, source_text, source_normalized, target_text, project_name, created_at, updated_at, source_lang, target_lang
                 FROM tm_entries
                 WHERE source_normalized = ?1
                AND (?2 = '' OR source_lang IN ('', ?2))
                AND (?3 = '' OR target_lang IN ('', ?3))
                 ORDER BY updated_at DESC
                 LIMIT 5",
            )
            .map_err(|e| format!("TM tam eşleşme sorgusu hazırlanamadı: {e}"))?;

        let exact_rows = exact_stmt
            .query_map(params![query_norm, source_lang, target_lang], |row| {
                Ok(CandidateRow {
                    id: row.get(0)?,
                    source_text: row.get(1)?,
                    source_normalized: row.get(2)?,
                    target_text: row.get(3)?,
                    project_name: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                    source_lang: row.get(7)?,
                    target_lang: row.get(8)?,
                })
            })
            .map_err(|e| format!("TM tam eşleşme sorgusu başarısız: {e}"))?;

        for row in exact_rows {
            let cand = row.map_err(|e| format!("TM satır hatası: {e}"))?;
            if seen_ids.insert(cand.id) {
                candidates.push(cand);
            }
        }
    }

    if let Some(fts_expr) = build_fuzzy_fts5_query(query_norm) {
        // Stage 1A: Fast FTS5 trigram + BM25 candidate retrieval (top ~100 rowids)
        let mut stmt = conn
            .prepare_cached(
                "
                SELECT t.id, t.source_text, t.source_normalized, t.target_text, t.project_name, t.created_at, t.updated_at, t.source_lang, t.target_lang
                FROM tm_entries_fts f
                JOIN tm_entries t ON t.id = f.rowid
                WHERE tm_entries_fts MATCH ?1
                AND (?3 = '' OR t.source_lang IN ('', ?3))
                AND (?4 = '' OR t.target_lang IN ('', ?4))
                ORDER BY f.rank
                LIMIT ?2
                ",
            )
            .map_err(|e| format!("FTS5 aday sorgusu hazırlanamadı: {e}"))?;

        let rows = stmt
            .query_map(params![fts_expr, candidate_limit, source_lang, target_lang], |row| {
                Ok(CandidateRow {
                    id: row.get(0)?,
                    source_text: row.get(1)?,
                    source_normalized: row.get(2)?,
                    target_text: row.get(3)?,
                    project_name: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                    source_lang: row.get(7)?,
                    target_lang: row.get(8)?,
                })
            })
            .map_err(|e| format!("FTS5 aday sorgusu çalıştırılamadı: {e}"))?;

        for row in rows {
            let cand = row.map_err(|e| format!("FTS5 satır okuma hatası: {e}"))?;
            if seen_ids.insert(cand.id) {
                candidates.push(cand);
            }
        }
    } else {
        // Stage 1B: Short-query fallback (< 3 chars, below trigram length)
        let like_pat = format!("%{}%", escape_like_pattern(query_norm));
        let mut stmt = conn
            .prepare_cached(
                "
                SELECT id, source_text, source_normalized, target_text, project_name, created_at, updated_at, source_lang, target_lang
                FROM tm_entries
                WHERE (source_normalized LIKE ?1 ESCAPE '\\'
                   OR LENGTH(source_normalized) <= 4)
                AND (?3 = '' OR source_lang IN ('', ?3))
                AND (?4 = '' OR target_lang IN ('', ?4))
                ORDER BY updated_at DESC
                LIMIT ?2
                ",
            )
            .map_err(|e| format!("Kısa TM fallback sorgusu hazırlanamadı: {e}"))?;

        let rows = stmt
            .query_map(params![like_pat, candidate_limit, source_lang, target_lang], |row| {
                Ok(CandidateRow {
                    id: row.get(0)?,
                    source_text: row.get(1)?,
                    source_normalized: row.get(2)?,
                    target_text: row.get(3)?,
                    project_name: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                    source_lang: row.get(7)?,
                    target_lang: row.get(8)?,
                })
            })
            .map_err(|e| format!("Kısa TM fallback sorgusu başarısız: {e}"))?;

        for row in rows {
            let cand = row.map_err(|e| format!("Kısa TM satır hatası: {e}"))?;
            if seen_ids.insert(cand.id) {
                candidates.push(cand);
            }
        }
    }

    Ok(candidates)
}

pub(crate) fn fuzzy_search_inner(
    conn: &Connection,
    query: &str,
    min_score: u8,
    max_results: usize,
    source_lang: Option<&str>,
    target_lang: Option<&str>,
) -> Result<Vec<TmMatch>, String> {
    if max_results == 0 {
        return Ok(Vec::new());
    }

    let src_filter = canonical_lang(source_lang);
    let tgt_filter = canonical_lang(target_lang);

    let eff_lang = source_lang
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| contains_turkish_specific_chars(query).then_some("tr"));
    let query_norm = normalize_for_search(query, eff_lang);
    if query_norm.is_empty() {
        return Ok(Vec::new());
    }

    // Fast path when caller only asks for top-1 and an exact match exists
    if max_results == 1 {
        let exact = conn
            .query_row(
                "SELECT id, source_text, target_text, project_name, created_at, updated_at, source_lang, target_lang
                 FROM tm_entries
                 WHERE source_normalized = ?1
                AND (?2 = '' OR source_lang IN ('', ?2))
                AND (?3 = '' OR target_lang IN ('', ?3))
                 ORDER BY updated_at DESC
                 LIMIT 1",
                params![&query_norm, &src_filter, &tgt_filter],
                |row| {
                    let source_text: String = row.get(1)?;
                    Ok(TmMatch {
                        id: row.get(0)?,
                        diff: compute_word_diff(query, &source_text, eff_lang),
                        source_text,
                        target_text: row.get(2)?,
                        project_name: row.get(3)?,
                        created_at: row.get(4)?,
                        updated_at: row.get(5)?,
                        source_lang: row.get(6)?,
                        target_lang: row.get(7)?,
                        score: 100,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("TM tam eşleşme sorgusu başarısız: {e}"))?;

        if let Some(hit) = exact
            && hit.score >= min_score
        {
            return Ok(vec![hit]);
        }
    }

    // Stage 1: FTS5 trigram / short-LIKE candidate retrieval
    let candidates = fetch_fuzzy_candidates(
        conn,
        &query_norm,
        FUZZY_CANDIDATE_LIMIT,
        &src_filter,
        &tgt_filter,
    )?;
    if candidates.is_empty() {
        return Ok(Vec::new());
    }

    // Stage 2: Precise Rust scoring (bounded Levenshtein + Sorensen-Dice)
    let mut matcher = PreparedFuzzyQuery::new(query_norm);
    let mut scored: Vec<(u8, CandidateRow)> = Vec::new();

    for cand in candidates {
        let score = matcher.score_against(&cand.source_normalized, min_score);
        if score >= min_score {
            scored.push((score, cand));
        }
    }

    scored.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.updated_at.cmp(&a.1.updated_at))
    });
    scored.truncate(max_results);

    // Compute word-level diff ONLY for the winning top matches
    let matches = scored
        .into_iter()
        .map(|(score, cand)| {
            let diff = compute_word_diff(query, &cand.source_text, eff_lang);
            TmMatch {
                id: cand.id,
                source_text: cand.source_text,
                target_text: cand.target_text,
                project_name: cand.project_name,
                created_at: cand.created_at,
                updated_at: cand.updated_at,
                source_lang: cand.source_lang,
                target_lang: cand.target_lang,
                score,
                diff,
            }
        })
        .collect();

    Ok(matches)
}

/// Longest run of words both sides share, and how many distinct words they share.
fn shared_words(a: &[&str], b: &[&str]) -> (usize, usize) {
    let mut run = 0;
    let mut row = vec![0usize; b.len() + 1];
    for word in a {
        let mut next = vec![0usize; b.len() + 1];
        for (j, other) in b.iter().enumerate() {
            if word == other {
                next[j + 1] = row[j] + 1;
                run = run.max(next[j + 1]);
            }
        }
        row = next;
    }
    let known: HashSet<&str> = b.iter().copied().collect();
    let shared: HashSet<&str> = a.iter().copied().filter(|w| known.contains(w)).collect();
    (run, shared.len())
}

fn split_words(norm: &str) -> Vec<&str> {
    norm.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect()
}

/// TM entries that share a phrase with the source, however different the rest is.
pub(crate) fn subsegment_search_inner(
    conn: &Connection,
    source: &str,
    max_results: usize,
    source_lang: Option<&str>,
    target_lang: Option<&str>,
) -> Result<Vec<TmEntry>, String> {
    let eff_lang = source_lang
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| contains_turkish_specific_chars(source).then_some("tr"));
    let source_norm = normalize_for_search(source, eff_lang);
    let words = split_words(&source_norm);
    if words.is_empty() || max_results == 0 {
        return Ok(Vec::new());
    }

    let mut ranked: Vec<(usize, usize, CandidateRow)> = fetch_fuzzy_candidates(
        conn,
        &source_norm,
        FUZZY_CANDIDATE_LIMIT,
        &canonical_lang(source_lang),
        &canonical_lang(target_lang),
    )?
    .into_iter()
    .filter_map(|cand| {
        let (run, count) = shared_words(&words, &split_words(&cand.source_normalized));
        (run >= 2 || (words.len() == 1 && count == 1)).then_some((run, count, cand))
    })
    .collect();
    ranked.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.cmp(&a.1))
            .then_with(|| b.2.updated_at.cmp(&a.2.updated_at))
    });
    ranked.truncate(max_results);

    Ok(ranked
        .into_iter()
        .map(|(_, _, cand)| TmEntry {
            id: cand.id,
            source_text: cand.source_text,
            target_text: cand.target_text,
            project_name: cand.project_name,
            created_at: cand.created_at,
            updated_at: cand.updated_at,
            source_lang: cand.source_lang,
            target_lang: cand.target_lang,
        })
        .collect())
}

pub(crate) fn concordance_search_inner(
    conn: &Connection,
    query: &str,
    max_results: usize,
    source_lang: Option<&str>,
    target_lang: Option<&str>,
) -> Result<Vec<TmEntry>, String> {
    if max_results == 0 {
        return Ok(Vec::new());
    }

    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let eff_src = source_lang
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| contains_turkish_specific_chars(trimmed).then_some("tr"))
        .unwrap_or("en");
    let eff_tgt = target_lang
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("tr");

    let src_needle = normalize_for_search(trimmed, Some(eff_src));
    let tgt_needle = normalize_for_search(trimmed, Some(eff_tgt));

    if src_needle.is_empty() && tgt_needle.is_empty() {
        return Ok(Vec::new());
    }

    let min_needle_chars = src_needle
        .chars()
        .count()
        .min(tgt_needle.chars().count());

    let limit_i64 = max_results as i64;
    let src_filter = canonical_lang(source_lang);
    let tgt_filter = canonical_lang(target_lang);

    if min_needle_chars >= 3 {
        let fts_expr = if src_needle == tgt_needle {
            escape_fts5_phrase(&src_needle)
        } else {
            format!(
                "{} OR {}",
                escape_fts5_phrase(&src_needle),
                escape_fts5_phrase(&tgt_needle)
            )
        };

        let mut stmt = conn
            .prepare_cached(
                "
                SELECT t.id, t.source_text, t.target_text, t.project_name, t.created_at, t.updated_at, t.source_lang, t.target_lang
                FROM tm_entries_fts f
                JOIN tm_entries t ON t.id = f.rowid
                WHERE tm_entries_fts MATCH ?1
                AND (?3 = '' OR t.source_lang IN ('', ?3))
                AND (?4 = '' OR t.target_lang IN ('', ?4))
                ORDER BY t.updated_at DESC
                LIMIT ?2
                ",
            )
            .map_err(|e| format!("FTS5 Concordance sorgusu hazırlanamadı: {e}"))?;

        let rows = stmt
            .query_map(params![fts_expr, limit_i64, &src_filter, &tgt_filter], |row| {
                Ok(TmEntry {
                    id: row.get(0)?,
                    source_text: row.get(1)?,
                    target_text: row.get(2)?,
                    project_name: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    source_lang: row.get(6)?,
                    target_lang: row.get(7)?,
                })
            })
            .map_err(|e| format!("FTS5 Concordance verileri okunamadı: {e}"))?;

        let mut results = Vec::new();
        for r in rows {
            results.push(r.map_err(|e| format!("Concordance satır hatası: {e}"))?);
        }
        return Ok(results);
    }

    // 1–2 char fallback using escaped LIKE on normalized columns
    let src_like = format!("%{}%", escape_like_pattern(&src_needle));
    let tgt_like = format!("%{}%", escape_like_pattern(&tgt_needle));

    let mut stmt = conn
        .prepare_cached(
            "
            SELECT id, source_text, target_text, project_name, created_at, updated_at, source_lang, target_lang
            FROM tm_entries
            WHERE (source_normalized LIKE ?1 ESCAPE '\\'
               OR target_normalized LIKE ?2 ESCAPE '\\'
               OR source_normalized LIKE ?2 ESCAPE '\\'
               OR target_normalized LIKE ?1 ESCAPE '\\')
                AND (?4 = '' OR source_lang IN ('', ?4))
                AND (?5 = '' OR target_lang IN ('', ?5))
            ORDER BY updated_at DESC
            LIMIT ?3
            ",
        )
        .map_err(|e| format!("Kısa Concordance sorgusu hazırlanamadı: {e}"))?;

    let rows = stmt
        .query_map(params![src_like, tgt_like, limit_i64, &src_filter, &tgt_filter], |row| {
            Ok(TmEntry {
                id: row.get(0)?,
                source_text: row.get(1)?,
                target_text: row.get(2)?,
                project_name: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                source_lang: row.get(6)?,
                target_lang: row.get(7)?,
            })
        })
        .map_err(|e| format!("Kısa Concordance verileri okunamadı: {e}"))?;

    let mut results = Vec::new();
    for r in rows {
        results.push(r.map_err(|e| format!("Concordance satır hatası: {e}"))?);
    }
    Ok(results)
}

pub(crate) fn batch_best_scores_inner(
    conn: &Connection,
    queries: &[String],
    threshold: u8,
    source_lang: Option<&str>,
    target_lang: Option<&str>,
) -> Result<Vec<u8>, String> {
    if queries.is_empty() {
        return Ok(Vec::new());
    }

    let src_filter = canonical_lang(source_lang);
    let tgt_filter = canonical_lang(target_lang);

    let total_entries: i64 = conn
        .query_row("SELECT COUNT(*) FROM tm_entries", [], |row| row.get(0))
        .map_err(|e| format!("TM sayımı yapılamadı: {e}"))?;

    if total_entries == 0 {
        return Ok(vec![0; queries.len()]);
    }

    let mut memo: HashMap<String, u8> = HashMap::with_capacity(queries.len());
    let mut scores: Vec<u8> = Vec::with_capacity(queries.len());

    // For tiny TMs, scanning in-memory strings is sub-millisecond and exact.
    if total_entries <= SMALL_TM_FULLSCAN_THRESHOLD {
        let mut stmt = conn
            .prepare_cached(
                "SELECT source_normalized FROM tm_entries
                WHERE (?1 = '' OR source_lang IN ('', ?1))
                AND (?2 = '' OR target_lang IN ('', ?2))",
            )
            .map_err(|e| format!("TM toplu analiz sorgusu hazırlanamadı: {e}"))?;
        let rows = stmt
            .query_map(params![&src_filter, &tgt_filter], |row| {
                row.get::<_, String>(0)
            })
            .map_err(|e| format!("TM toplu analiz verileri okunamadı: {e}"))?;
        let mut norms = Vec::with_capacity(total_entries as usize);
        for r in rows {
            norms.push(r.map_err(|e| format!("TM satır hatası: {e}"))?);
        }
        let exact_set: HashSet<&str> = norms.iter().map(|s| s.as_str()).collect();

        for q in queries {
            let eff_lang = source_lang
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or_else(|| contains_turkish_specific_chars(q).then_some("tr"));
            let q_norm = normalize_for_search(q, eff_lang);
            if q_norm.is_empty() {
                scores.push(0);
                continue;
            }
            if let Some(&cached) = memo.get(&q_norm) {
                scores.push(cached);
                continue;
            }
            if exact_set.contains(q_norm.as_str()) {
                let s = if 100 >= threshold { 100 } else { 0 };
                memo.insert(q_norm, s);
                scores.push(s);
                continue;
            }
            let mut matcher = PreparedFuzzyQuery::new(q_norm.clone());
            let mut best = 0u8;
            for cand in &norms {
                let dynamic_min = threshold.max(best.saturating_add(1));
                let s = matcher.score_against(cand, dynamic_min);
                if s > best {
                    best = s;
                    if best >= 99 {
                        break;
                    }
                }
            }
            memo.insert(q_norm, best);
            scores.push(best);
        }

        return Ok(scores);
    }

    // For large TMs (>250 rows), use B-Tree exact check + FTS5 Stage 1 -> Stage 2
    for q in queries {
        let eff_lang = source_lang
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| contains_turkish_specific_chars(q).then_some("tr"));
        let q_norm = normalize_for_search(q, eff_lang);
        if q_norm.is_empty() {
            scores.push(0);
            continue;
        }
        if let Some(&cached) = memo.get(&q_norm) {
            scores.push(cached);
            continue;
        }

        let has_exact: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM tm_entries WHERE source_normalized = ?1
                AND (?2 = '' OR source_lang IN ('', ?2))
                AND (?3 = '' OR target_lang IN ('', ?3))
                LIMIT 1",
                params![&q_norm, &src_filter, &tgt_filter],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("TM tam eşleşme kontrolü başarısız: {e}"))?;

        if has_exact.is_some() {
            let s = if 100 >= threshold { 100 } else { 0 };
            memo.insert(q_norm, s);
            scores.push(s);
            continue;
        }

        let candidates = fetch_fuzzy_candidates(
            conn,
            &q_norm,
            BATCH_FTS_CANDIDATE_LIMIT,
            &src_filter,
            &tgt_filter,
        )?;
        let mut matcher = PreparedFuzzyQuery::new(q_norm.clone());
        let mut best = 0u8;
        for cand in &candidates {
            let dynamic_min = threshold.max(best.saturating_add(1));
            let s = matcher.score_against(&cand.source_normalized, dynamic_min);
            if s > best {
                best = s;
                if best >= 99 {
                    break;
                }
            }
        }
        memo.insert(q_norm, best);
        scores.push(best);
    }

    Ok(scores)
}

#[tauri::command]
pub async fn tm_upsert(
    state: State<'_, DbPool>,
    source_text: String,
    target_text: String,
    project_name: String,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<TmEntry, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_writer(|conn| {
            upsert_entry_inner(
                conn,
                &source_text,
                &target_text,
                &project_name,
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
    .map_err(|e| format!("TM kayıt görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn tm_bulk_upsert(
    state: State<'_, DbPool>,
    entries: Vec<TmUpsertInput>,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<usize, String> {
    if entries.is_empty() {
        return Ok(0);
    }
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_writer(|conn| {
            bulk_upsert_inner(
                conn,
                &entries,
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
    .map_err(|e| format!("Toplu TM kayıt görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn tm_fuzzy_search(
    state: State<'_, DbPool>,
    query: String,
    min_score: Option<u8>,
    limit: Option<usize>,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<TmMatch>, String> {
    let threshold = min_score.unwrap_or(50);
    let max_results = limit.unwrap_or(10);
    let pool = state.inner().clone();

    tokio::task::spawn_blocking(move || {
        pool.with_reader(|conn| {
            fuzzy_search_inner(
                conn,
                &query,
                threshold,
                max_results,
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
    .map_err(|e| format!("TM bulanık arama görevi başarısız oldu: {e}"))?
}

/// Legacy command alias delegating to the hybrid `tm_fuzzy_search` engine.
#[tauri::command]
pub async fn tm_search_fuzzy(
    state: State<'_, DbPool>,
    query: String,
    min_score: Option<u8>,
    limit: Option<usize>,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<TmMatch>, String> {
    tm_fuzzy_search(state, query, min_score, limit, source_lang, target_lang).await
}

#[tauri::command]
pub async fn tm_batch_best_scores(
    state: State<'_, DbPool>,
    queries: Vec<String>,
    min_score: Option<u8>,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<u8>, String> {
    if queries.is_empty() {
        return Ok(Vec::new());
    }
    let threshold = min_score.unwrap_or(60);
    let pool = state.inner().clone();

    tokio::task::spawn_blocking(move || {
        pool.with_reader(|conn| {
            batch_best_scores_inner(
                conn,
                &queries,
                threshold,
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
    .map_err(|e| format!("TM toplu analiz görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn tm_subsegment_search(
    state: State<'_, DbPool>,
    source: String,
    limit: Option<usize>,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<TmEntry>, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_reader(|conn| {
            subsegment_search_inner(
                conn,
                &source,
                limit.unwrap_or(30),
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
    .map_err(|e| format!("TM alt-parça arama görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn tm_concordance_search(
    state: State<'_, DbPool>,
    query: String,
    limit: Option<usize>,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<TmEntry>, String> {
    let max_results = limit.unwrap_or(50);
    let pool = state.inner().clone();

    tokio::task::spawn_blocking(move || {
        pool.with_reader(|conn| {
            concordance_search_inner(
                conn,
                &query,
                max_results,
                source_lang.as_deref(),
                target_lang.as_deref(),
            )
        })
    })
    .await
    .map_err(|e| format!("TM Concordance arama görevi başarısız oldu: {e}"))?
}

/// Legacy command alias delegating to the FTS5 `tm_concordance_search` engine.
#[tauri::command]
pub async fn tm_search_concordance(
    state: State<'_, DbPool>,
    query: String,
    limit: Option<usize>,
    source_lang: Option<String>,
    target_lang: Option<String>,
) -> Result<Vec<TmEntry>, String> {
    tm_concordance_search(state, query, limit, source_lang, target_lang).await
}

#[tauri::command]
pub async fn tm_list_all(state: State<'_, DbPool>) -> Result<Vec<TmEntry>, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_reader(|conn| {
            let mut stmt = conn
                .prepare_cached(
                    "SELECT id, source_text, target_text, project_name, created_at, updated_at, source_lang, target_lang
                     FROM tm_entries
                     ORDER BY updated_at DESC",
                )
                .map_err(|e| format!("TM listeleme hatası: {e}"))?;

            let rows = stmt
                .query_map([], |row| {
                    Ok(TmEntry {
                        id: row.get(0)?,
                        source_text: row.get(1)?,
                        target_text: row.get(2)?,
                        project_name: row.get(3)?,
                        created_at: row.get(4)?,
                        updated_at: row.get(5)?,
                        source_lang: row.get(6)?,
                        target_lang: row.get(7)?,
                    })
                })
                .map_err(|e| format!("TM verileri okunamadı: {e}"))?;

            let mut items = Vec::new();
            for r in rows {
                items.push(r.map_err(|e| format!("Satır hatası: {e}"))?);
            }
            Ok(items)
        })
    })
    .await
    .map_err(|e| format!("TM listeleme görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn tm_count(state: State<'_, DbPool>) -> Result<usize, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_reader(|conn| {
            let count: i64 = conn
                .query_row("SELECT COUNT(*) FROM tm_entries", [], |row| row.get(0))
                .map_err(|e| format!("TM sayımı yapılamadı: {e}"))?;
            Ok(count.max(0) as usize)
        })
    })
    .await
    .map_err(|e| format!("TM sayım görevi başarısız oldu: {e}"))?
}

#[tauri::command]
pub async fn tm_delete(state: State<'_, DbPool>, id: i64) -> Result<bool, String> {
    let pool = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        pool.with_writer(|conn| {
            let affected = conn
                .execute("DELETE FROM tm_entries WHERE id = ?1", params![id])
                .map_err(|e| format!("TM kaydı silinemedi: {e}"))?;
            Ok(affected > 0)
        })
    })
    .await
    .map_err(|e| format!("TM silme görevi başarısız oldu: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Instant;

    static TEST_DB_SEQ: AtomicU64 = AtomicU64::new(1);

    fn temp_db_path(label: &str) -> PathBuf {
        let seq = TEST_DB_SEQ.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "hermes_tm_{label}_{}_{seq}.db",
            std::process::id()
        ))
    }

    fn cleanup_db_files(path: &PathBuf) {
        let _ = std::fs::remove_file(path);
        let mut wal = path.as_os_str().to_os_string();
        wal.push("-wal");
        let _ = std::fs::remove_file(PathBuf::from(wal));
        let mut shm = path.as_os_str().to_os_string();
        shm.push("-shm");
        let _ = std::fs::remove_file(PathBuf::from(shm));
    }

    #[test]
    fn migrates_legacy_schema_without_normalized_columns_or_fts5_and_backfills() {
        let path = temp_db_path("legacy_migration");
        cleanup_db_files(&path);

        // 1. Create a v1.2 legacy database with NO source_normalized/target_normalized/FTS5
        {
            let legacy_conn = Connection::open(&path).expect("open legacy db");
            legacy_conn
                .execute_batch(
                    "
                    CREATE TABLE tm_entries (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        source_text TEXT NOT NULL,
                        source_norm TEXT NOT NULL UNIQUE,
                        target_text TEXT NOT NULL,
                        project_name TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );
                    INSERT INTO tm_entries (source_text, source_norm, target_text, project_name, created_at, updated_at)
                    VALUES
                        ('Welcome to Istanbul', 'welcome to istanbul', 'İSTANBUL şehrine hoş geldiniz', 'Eski Proje', 1000, 1000),
                        ('IĞDIR merkez şubesi', 'igdir merkez subesi', 'Iğdır central branch', 'Eski Proje', 1001, 1001),
                        ('Isparta rose garden', 'isparta rose garden', 'ISPARTA gül bahçesi', 'Eski Proje', 1002, 1002);
                    ",
                )
                .expect("seed legacy schema");
        }

        // 2. Open through DbPool with migration (must be idempotent as well)
        let pool = DbPool::open_with_init(&path, init_tm_schema_and_migrate)
            .expect("migrate legacy db");

        // Running migration a second time must succeed cleanly without duplicating or corrupting FTS5
        pool.with_writer(init_tm_schema_and_migrate)
            .expect("second idempotent migration");

        // 3. Verify WAL mode, backfilled columns, and Turkish FTS5 concordance search
        pool.with_reader(|conn| {
            let mode: String = conn
                .query_row("PRAGMA journal_mode", [], |r| r.get(0))
                .expect("journal_mode");
            assert_eq!(mode.to_lowercase(), "wal");

            let hits_istanbul =
                concordance_search_inner(conn, "istanbul", 10, Some("EN"), Some("TR"))?;
            assert_eq!(hits_istanbul.len(), 1);
            assert_eq!(hits_istanbul[0].target_text, "İSTANBUL şehrine hoş geldiniz");

            let hits_isparta =
                concordance_search_inner(conn, "ısparta", 10, Some("EN"), Some("TR"))?;
            assert_eq!(hits_isparta.len(), 1);
            assert_eq!(hits_isparta[0].target_text, "ISPARTA gül bahçesi");

            let hits_igdir =
                concordance_search_inner(conn, "ığdır", 10, Some("TR"), Some("EN"))?;
            assert_eq!(hits_igdir.len(), 1);
            assert_eq!(hits_igdir[0].source_text, "IĞDIR merkez şubesi");

            Ok(())
        })
        .expect("verify migrated reads");

        drop(pool);
        cleanup_db_files(&path);
    }

    #[test]
    fn subsegment_search_finds_shared_phrases_in_unlike_sentences() {
        let mut conn = Connection::open_in_memory().expect("in-memory sqlite");
        init_tm_schema_and_migrate(&mut conn).expect("schema");
        for (source, target, tgt_lang) in [
            ("Check the power supply before you call support", "Güç kaynağını kontrol edin", "TR"),
            ("The power supply is not included", "Güç kaynağı dahil değildir", "TR"),
            ("Power off the device", "Cihazı kapatın", "TR"),
            ("The power supply is included", "Netzteil enthalten", "DE"),
        ] {
            upsert_entry_inner(&mut conn, source, target, "P", Some("EN"), Some(tgt_lang))
                .expect("upsert");
        }

        let hits = subsegment_search_inner(
            &conn,
            "Replace the power supply every two years",
            30,
            Some("EN"),
            Some("TR"),
        )
        .expect("search");
        // "Power off" shares one word only; the German entry is another language pair
        assert_eq!(hits.len(), 2);
        assert!(hits.iter().all(|h| h.source_text.contains("power supply")));

        let none = subsegment_search_inner(&conn, "  ", 30, None, None).expect("empty");
        assert!(none.is_empty());
    }

    #[test]
    fn hybrid_fuzzy_search_returns_scores_diffs_and_handles_two_char_fallback() {
        let path = temp_db_path("hybrid_fuzzy");
        cleanup_db_files(&path);

        let pool = DbPool::open_with_init(&path, init_tm_schema_and_migrate)
            .expect("open pool");

        pool.with_writer(|conn| {
            upsert_entry_inner(
                conn,
                "Save the document before closing the window",
                "Pencereyi kapatmadan önce belgeyi kaydedin",
                "UI",
                Some("EN"),
                Some("TR"),
            )?;
            upsert_entry_inner(
                conn,
                "OK",
                "Tamam",
                "UI",
                Some("EN"),
                Some("TR"),
            )?;
            upsert_entry_inner(
                conn,
                "Ev",
                "Home",
                "Genel",
                Some("TR"),
                Some("EN"),
            )?;
            upsert_entry_inner(
                conn,
                "İSTANBUL havalimanı transferi",
                "Istanbul airport transfer",
                "Seyahat",
                Some("TR"),
                Some("EN"),
            )?;
            upsert_entry_inner(
                conn,
                "ISPARTA gül festivali",
                "Isparta rose festival",
                "Seyahat",
                Some("TR"),
                Some("EN"),
            )?;
            Ok(())
        })
        .expect("seed entries");

        pool.with_reader(|conn| {
            // Fuzzy match with 1 modified word + word-level diff verification
            let fuzzy = fuzzy_search_inner(
                conn,
                "Save the file before closing the window",
                50,
                5,
                Some("EN"), Some("TR")
            )?;
            assert!(!fuzzy.is_empty(), "expected fuzzy hit for modified sentence");
            assert!(fuzzy[0].score >= 70 && fuzzy[0].score < 100);
            assert!(fuzzy[0]
                .diff
                .iter()
                .any(|d| d.op == TmDiffOp::Delete && d.text == "file"));
            assert!(fuzzy[0]
                .diff
                .iter()
                .any(|d| d.op == TmDiffOp::Insert && d.text == "document"));

            // 2-character short query fallback (below trigram length)
            let ok_hits = fuzzy_search_inner(conn, "ok", 50, 5, Some("EN"), Some("TR"))?;
            assert_eq!(ok_hits.len(), 1);
            assert_eq!(ok_hits[0].score, 100);
            assert_eq!(ok_hits[0].target_text, "Tamam");

            let ev_hits = concordance_search_inner(conn, "ev", 10, Some("TR"), Some("EN"))?;
            assert!(ev_hits.iter().any(|e| e.source_text == "Ev"));

            // Turkish İ/ı exact match distinction
            let ist_hits =
                fuzzy_search_inner(conn, "istanbul havalimanı transferi", 50, 5, Some("TR"), Some("EN"))?;
            assert_eq!(ist_hits.len(), 1);
            assert_eq!(ist_hits[0].score, 100);

            let isp_hits =
                fuzzy_search_inner(conn, "ısparta gül festivali", 50, 5, Some("TR"), Some("EN"))?;
            assert_eq!(isp_hits.len(), 1);
            assert_eq!(isp_hits[0].score, 100);

            Ok(())
        })
        .expect("verify fuzzy & short queries");

        drop(pool);
        cleanup_db_files(&path);
    }

    #[test]
    fn handles_10k_entries_concurrent_wal_readers_and_writer_under_50ms() {
        let path = temp_db_path("perf_10k_wal");
        cleanup_db_files(&path);

        let pool = DbPool::open_with_init(&path, init_tm_schema_and_migrate)
            .expect("open pool");

        // Seed 10,000 diverse synthetic TM records in one transaction
        let domains = [
            "billing",
            "contract",
            "medical",
            "security",
            "analytics",
            "localization",
            "database",
            "workflow",
            "subtitles",
            "publishing",
        ];
        let verbs = [
            "verify",
            "export",
            "configure",
            "synchronize",
            "encrypt",
            "archive",
            "validate",
            "publish",
            "translate",
            "review",
        ];

        let mut bulk: Vec<TmUpsertInput> = Vec::with_capacity(10_000);
        for i in 0..10_000usize {
            let d = domains[i % domains.len()];
            let v = verbs[(i / 10) % verbs.len()];
            bulk.push(TmUpsertInput {
                source_text: format!(
                    "Please {v} the {d} module record #{i} for client workspace alpha{}",
                    i % 97
                ),
                target_text: format!(
                    "Lütfen müşteri alanı alpha{} için #{i} numaralı {d} modülü kaydını işleyin",
                    i % 97
                ),
                project_name: format!("Proje {}", i % 5),
                source_lang: Some("EN".to_string()),
                target_lang: Some("TR".to_string()),
            });
        }

        // Add one specific needle record for precision + timing verification
        bulk.push(TmUpsertInput {
            source_text: "Quarterly financial compliance audit report for Istanbul headquarters"
                .to_string(),
            target_text: "İSTANBUL genel merkezi üç aylık mali uyumluluk denetim raporu"
                .to_string(),
            project_name: "Finans".to_string(),
            source_lang: Some("EN".to_string()),
            target_lang: Some("TR".to_string()),
        });

        let inserted = pool
            .with_writer(|conn| bulk_upsert_inner(conn, &bulk, Some("EN"), Some("TR")))
            .expect("bulk insert 10k entries");
        assert!(inserted >= 10_000);

        // Measure hybrid FTS5 + Rust fuzzy search latency on 10,000+ rows
        let query = "Quarterly financial compliance audit summary for Istanbul headquarters";
        let start = Instant::now();
        let hits = pool
            .with_reader(|conn| fuzzy_search_inner(conn, query, 50, 5, Some("EN"), Some("TR")))
            .expect("fuzzy search 10k");
        let elapsed_ms = start.elapsed().as_millis();

        assert!(!hits.is_empty(), "expected hybrid match in 10k TM");
        assert!(
            hits[0].source_text.contains("compliance audit report"),
            "top match should be the audit report entry"
        );
        assert!(hits[0].score >= 80);
        assert!(
            elapsed_ms < 50,
            "hybrid search on 10,000+ entries took {elapsed_ms}ms (expected < 50ms)"
        );

        // Concurrent WAL stress: 4 reader threads + 1 writer thread executing simultaneously
        let mut handles = Vec::new();
        for reader_id in 0..4usize {
            let reader_pool = pool.clone();
            handles.push(std::thread::spawn(move || {
                for step in 0..25usize {
                    let q = if step % 2 == 0 {
                        "Quarterly financial compliance audit summary for Istanbul headquarters"
                            .to_string()
                    } else {
                        format!(
                            "Please verify the billing module record #{} for client workspace",
                            (reader_id * 100 + step * 10) % 10_000
                        )
                    };
                    let res = reader_pool
                        .with_reader(|conn| fuzzy_search_inner(conn, &q, 50, 5, Some("EN"), Some("TR")))
                        .expect("concurrent reader must not hit SQLITE_BUSY");
                    assert!(!res.is_empty());

                    let conc = reader_pool
                        .with_reader(|conn| {
                            concordance_search_inner(
                                conn,
                                "istanbul",
                                10,
                                Some("EN"),
                                Some("TR"),
                            )
                        })
                        .expect("concurrent concordance must not hit SQLITE_BUSY");
                    assert!(!conc.is_empty());
                }
            }));
        }

        let writer_pool = pool.clone();
        handles.push(std::thread::spawn(move || {
            for w in 0..30usize {
                writer_pool
                    .with_writer(|conn| {
                        upsert_entry_inner(
                            conn,
                            &format!("Concurrent WAL write segment #{w} for Isparta branch"),
                            &format!("ISPARTA şubesi için eşzamanlı WAL yazım segmenti #{w}"),
                            "WAL-Test",
                            Some("EN"),
                            Some("TR"),
                        )
                        .map(|_| ())
                    })
                    .expect("concurrent writer must not hit SQLITE_BUSY");
            }
        }));

        for h in handles {
            h.join().expect("thread finished cleanly without panic");
        }

        drop(pool);
        cleanup_db_files(&path);
    }

    #[test]
    fn keeps_translations_of_different_language_pairs_apart() {
        let path = temp_db_path("lang_pairs");
        cleanup_db_files(&path);
        let pool = DbPool::open_with_init(&path, init_tm_schema_and_migrate).expect("open pool");
        let src = "Save the document";

        pool.with_writer(|conn| {
            upsert_entry_inner(conn, src, "Belgeyi kaydet", "P", Some("EN"), Some("TR"))?;
            upsert_entry_inner(conn, src, "Dokument speichern", "P", Some("en-US"), Some("de-DE"))?;
            // Same pair again: updates in place
            upsert_entry_inner(conn, src, "Belgeyi kaydedin", "P", Some("en"), Some("tr-TR"))?;
            // Language unknown (legacy row): stays visible for every pair
            upsert_entry_inner(conn, "Save the document now", "?", "P", None, None)?;
            Ok(())
        })
        .expect("seed");

        pool.with_reader(|conn| {
            let count: i64 = conn
                .query_row("SELECT COUNT(*) FROM tm_entries", [], |r| r.get(0))
                .map_err(|e| e.to_string())?;
            assert_eq!(count, 3);

            for (lang, expected) in [("TR", "Belgeyi kaydedin"), ("DE", "Dokument speichern")] {
                let hits = fuzzy_search_inner(conn, src, 50, 5, Some("EN"), Some(lang))?;
                let targets: Vec<&str> = hits.iter().map(|h| h.target_text.as_str()).collect();
                assert_eq!(targets, [expected, "?"]);
                assert_eq!(hits[0].target_lang, lang);
                let top = fuzzy_search_inner(conn, src, 50, 1, Some("EN"), Some(lang))?;
                assert_eq!(top[0].target_text, expected);
                let conc = concordance_search_inner(conn, "document", 9, Some("EN"), Some(lang))?;
                assert_eq!(conc.len(), 2);
            }

            let q = [src.to_string()];
            assert_eq!(batch_best_scores_inner(conn, &q, 50, Some("EN"), Some("DE"))?, [100]);
            assert!(batch_best_scores_inner(conn, &q, 50, Some("EN"), Some("FR"))?[0] < 100);
            Ok(())
        })
        .expect("verify");

        drop(pool);
        cleanup_db_files(&path);
    }

    #[test]
    fn migrates_labelled_rows_to_language_aware_keys_without_losing_entries() {
        let path = temp_db_path("lang_key_migration");
        cleanup_db_files(&path);
        let pool = DbPool::open_with_init(&path, init_tm_schema_and_migrate).expect("open pool");

        pool.with_writer(|conn| {
            // Rows exactly as v1.3 - v1.7 stored them: bare source as unique key
            conn.execute_batch(
                "INSERT INTO tm_entries (source_text, source_norm, target_text, created_at, updated_at,
                    source_normalized, target_normalized, source_lang, target_lang) VALUES
                 ('Save file', 'save file', 'Dosyayı kaydet', 1, 1, 'save file', 'dosyayı kaydet', 'EN', 'TR'),
                 ('Open file', 'open file', 'Dosyayı aç', 2, 2, 'open file', 'dosyayı aç', '', '');",
            )
            .map_err(|e| e.to_string())?;
            init_tm_schema_and_migrate(conn)?;
            init_tm_schema_and_migrate(conn)?;

            // Re-confirming must update the migrated row, not duplicate it
            upsert_entry_inner(conn, "Save file", "Dosyayı kaydedin", "", Some("EN"), Some("TR"))?;
            upsert_entry_inner(conn, "Save file", "Datei speichern", "", Some("EN"), Some("DE"))?;

            // An older app version sharing the database writes a bare key again
            conn.execute(
                "INSERT INTO tm_entries (source_text, source_norm, target_text, created_at, updated_at,
                    source_normalized, target_normalized, source_lang, target_lang) VALUES
                 ('Save file', 'save file', 'ESKİ', 1, 1, 'save file', 'eski', 'EN', 'TR')",
                [],
            )
            .map_err(|e| e.to_string())?;
            init_tm_schema_and_migrate(conn)?;

            let mut stmt = conn
                .prepare("SELECT target_text FROM tm_entries ORDER BY id")
                .map_err(|e| e.to_string())?;
            let targets: Vec<String> = stmt
                .query_map([], |r| r.get(0))
                .map_err(|e| e.to_string())?
                .collect::<Result<_, _>>()
                .map_err(|e| e.to_string())?;
            assert_eq!(targets, ["Dosyayı kaydedin", "Dosyayı aç", "Datei speichern"]);

            // The full-text index must still agree with the table
            conn.execute(
                "INSERT INTO tm_entries_fts(tm_entries_fts, rank) VALUES('integrity-check', 1)",
                [],
            )
            .map_err(|e| e.to_string())?;
            Ok(())
        })
        .expect("migrate");

        drop(pool);
        cleanup_db_files(&path);
    }
}
