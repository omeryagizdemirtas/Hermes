//! Language-aware text normalization shared across SQLite FTS5 indexing,
//! fuzzy TM matching, concordance search, and word-level diffs.
//!
//! Mirrors `src/utils/textNorm.ts` 1:1 so Rust and frontend produce identical
//! normalized strings for Turkish/Azerbaijani (`İ/i/I/ı`) and non-Turkic locales.

pub fn is_turkic_lang(lang: Option<&str>) -> bool {
    let Some(raw) = lang else {
        return false;
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower == "tr"
        || lower.starts_with("tr-")
        || lower.starts_with("tr_")
        || lower == "az"
        || lower.starts_with("az-")
        || lower.starts_with("az_")
}

/// Kana and Han: written without spaces. Mirrors `UNSPACED` in `src/utils/scripts.ts`.
pub fn is_unspaced(c: char) -> bool {
    matches!(c,
        '\u{3040}'..='\u{30ff}'
        | '\u{3400}'..='\u{4dbf}'
        | '\u{4e00}'..='\u{9fff}'
        | '\u{f900}'..='\u{faff}'
        | '\u{20000}'..='\u{3ffff}')
}

/// Words of a normalized text. Text without spaces has no visible words, so it
/// is cut into overlapping character pairs. Mirrors `splitWords` in `scripts.ts`.
pub fn split_words(norm: &str) -> Vec<&str> {
    let mut words = Vec::new();
    for run in norm.split(|c: char| !c.is_alphanumeric()).filter(|r| !r.is_empty()) {
        let chars: Vec<(usize, char)> = run.char_indices().collect();
        let end_of = |i: usize| chars.get(i + 1).map_or(run.len(), |(at, _)| *at);
        let mut start = 0;
        while start < chars.len() {
            let unspaced = is_unspaced(chars[start].1);
            let mut last = start;
            while last + 1 < chars.len() && is_unspaced(chars[last + 1].1) == unspaced {
                last += 1;
            }
            if unspaced && last > start {
                words.extend((start..last).map(|i| &run[chars[i].0..end_of(i + 1)]));
            } else {
                words.push(&run[chars[start].0..end_of(last)]);
            }
            start = last + 1;
        }
    }
    words
}

/// Heuristic helper used ONLY when migrating legacy rows that had no stored
/// `source_lang` / `target_lang` metadata.
pub fn contains_turkish_specific_chars(text: &str) -> bool {
    text.chars()
        .any(|c| matches!(c, 'İ' | 'ı' | 'ğ' | 'Ğ' | 'ş' | 'Ş'))
}

/// Normalizes text for search, indexing, and case-insensitive comparison.
///
/// - For Turkish/Azerbaijani (`tr`, `tr-TR`, `az`):
///   - `I` + `\u{0307}` (NFD decomposed `İ`) -> `i`
///   - `İ` (U+0130) -> `i`
///   - `I` (U+0049) -> `ı` (U+0131)
///   - Strips stray combining dot above (`\u{0307}`)
///   - Applies Unicode lowercasing to all other characters
/// - For English and other languages:
///   - `I` + `\u{0307}` and `İ` -> `i` (avoids stray `\u{0307}`)
///   - Standard Unicode lowercasing (`I` -> `i`)
///   - Strips stray `\u{0307}`
/// - Collapses all runs of Unicode whitespace into a single ASCII space and trims.
pub fn normalize_for_search(text: &str, lang: Option<&str>) -> String {
    let turkic = is_turkic_lang(lang);
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut pending_space = false;

    while let Some(ch) = chars.next() {
        if ch.is_whitespace() {
            if !out.is_empty() {
                pending_space = true;
            }
            continue;
        }

        // Arabic is searched without vowel signs and the stretching line
        if matches!(ch, '\u{0307}' | '\u{0640}' | '\u{064b}'..='\u{065f}' | '\u{0670}') {
            continue;
        }

        if pending_space {
            out.push(' ');
            pending_space = false;
        }

        if turkic {
            match ch {
                'İ' => out.push('i'),
                'I' => {
                    // Handle NFD decomposed 'I' + combining dot above -> 'i'
                    if matches!(chars.peek(), Some('\u{0307}')) {
                        chars.next();
                        out.push('i');
                    } else {
                        out.push('ı');
                    }
                }
                other => {
                    for lc in other.to_lowercase() {
                        if lc != '\u{0307}' {
                            out.push(lc);
                        }
                    }
                }
            }
        } else {
            match ch {
                'İ' => out.push('i'),
                'I' => {
                    if matches!(chars.peek(), Some('\u{0307}')) {
                        chars.next();
                    }
                    out.push('i');
                }
                other => {
                    for lc in other.to_lowercase() {
                        if lc != '\u{0307}' {
                            out.push(lc);
                        }
                    }
                }
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_turkish_dotted_and_dotless_i_accurately() {
        assert_eq!(normalize_for_search("İSTANBUL", Some("tr")), "istanbul");
        assert_eq!(normalize_for_search("İSTANBUL", Some("TR")), "istanbul");
        assert_eq!(normalize_for_search("İSTANBUL", Some("tr-TR")), "istanbul");
        assert_eq!(
            normalize_for_search("I\u{0307}STANBUL", Some("tr")),
            "istanbul"
        );
        assert_eq!(normalize_for_search("ISPARTA", Some("tr")), "ısparta");
        assert_eq!(normalize_for_search("ISPARTA", Some("tr-TR")), "ısparta");
        assert_eq!(normalize_for_search("IĞDIR", Some("tr")), "ığdır");
        assert_eq!(normalize_for_search("IĞDIR", Some("az")), "ığdır");
        assert_eq!(
            normalize_for_search("  ÇİĞDEM   ŞEHİR\t\nIŞIK  ", Some("tr")),
            "çiğdem şehir ışık"
        );
        assert_ne!(
            normalize_for_search("ISPARTA", Some("tr")),
            normalize_for_search("İSPARTA", Some("tr"))
        );
    }

    #[test]
    fn ignores_arabic_vowel_signs() {
        assert_eq!(normalize_for_search("كِتَابٌ  جديـد", Some("ar")), "كتاب جديد");
    }

    #[test]
    fn splits_text_without_spaces_into_character_pairs() {
        assert_eq!(split_words("save the file"), ["save", "the", "file"]);
        assert_eq!(split_words("保存文件"), ["保存", "存文", "文件"]);
        assert_eq!(split_words("使用api时。"), ["使用", "api", "时"]);
        assert_eq!(split_words("파일을 저장"), ["파일을", "저장"]);
    }

    #[test]
    fn normalizes_english_and_default_without_breaking_uppercase_i() {
        assert_eq!(normalize_for_search("INTERNET", Some("en")), "internet");
        assert_eq!(normalize_for_search("INTERNET", Some("EN")), "internet");
        assert_eq!(
            normalize_for_search("I am here", Some("en-US")),
            "i am here"
        );
        assert_eq!(normalize_for_search("INTERNET", None), "internet");
        // Turkish capital İ in English text still normalizes cleanly without stray U+0307
        assert_eq!(normalize_for_search("İstanbul", Some("en")), "istanbul");
        assert_eq!(
            normalize_for_search("  Hello   World  ", Some("en")),
            "hello world"
        );
    }
}
