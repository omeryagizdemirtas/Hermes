/**
 * Language-aware Unicode normalization utilities mirroring `src-tauri/src/text_norm.rs`.
 *
 * Ensures Turkish / Azerbaijani (`İ/i/I/ı`) and non-Turkic (`I/i`) casing behave
 * identically across Rust SQLite FTS5 indexing and frontend matching/highlighting.
 */

import { hasHangul, hasUnspacedChars } from './scripts';

export function isTurkicLang(lang?: string): boolean {
  if (!lang) return false;
  const lower = lang.trim().toLowerCase();
  if (!lower) return false;
  return (
    lower === 'tr' ||
    lower.startsWith('tr-') ||
    lower.startsWith('tr_') ||
    lower === 'az' ||
    lower.startsWith('az-') ||
    lower.startsWith('az_')
  );
}

export function containsTurkishSpecificChars(text: string): boolean {
  return /[İığĞşŞ]/.test(text);
}

interface NormalizedWithMap {
  normalized: string;
  /** Original UTF-16 start offset for each UTF-16 code unit in `normalized` */
  origStarts: number[];
  /** Original UTF-16 exclusive end offset for each UTF-16 code unit in `normalized` */
  origEnds: number[];
}

const WHITESPACE_CHAR_RE = /^\s$/;
/** Vowel signs and the stretching line: Arabic is searched without them. */
const ARABIC_MARK_RE = /^[\u0640\u064b-\u065f\u0670]$/;

function normalizeWithMap(text: string, lang?: string): NormalizedWithMap {
  const turkic = isTurkicLang(lang);
  let normalized = '';
  const origStarts: number[] = [];
  const origEnds: number[] = [];

  let i = 0;
  let pendingSpaceStart = -1;
  let pendingSpaceEnd = -1;

  const appendMapped = (mapped: string, start: number, end: number) => {
    for (let k = 0; k < mapped.length; k++) {
      normalized += mapped[k];
      origStarts.push(start);
      origEnds.push(end);
    }
  };

  while (i < text.length) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + step);
    const charStart = i;
    let charEnd = i + step;
    i = charEnd;

    if (WHITESPACE_CHAR_RE.test(ch)) {
      if (normalized.length > 0) {
        if (pendingSpaceStart === -1) pendingSpaceStart = charStart;
        pendingSpaceEnd = charEnd;
      }
      continue;
    }

    if (ch === '\u0307' || ARABIC_MARK_RE.test(ch)) {
      continue;
    }

    if (pendingSpaceStart !== -1) {
      appendMapped(' ', pendingSpaceStart, pendingSpaceEnd);
      pendingSpaceStart = -1;
      pendingSpaceEnd = -1;
    }

    if (turkic) {
      if (ch === 'İ') {
        appendMapped('i', charStart, charEnd);
      } else if (ch === 'I') {
        if (i < text.length && text[i] === '\u0307') {
          charEnd = i + 1;
          i = charEnd;
          appendMapped('i', charStart, charEnd);
        } else {
          appendMapped('ı', charStart, charEnd);
        }
      } else {
        const lower = ch.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
        if (lower) appendMapped(lower, charStart, charEnd);
      }
    } else {
      if (ch === 'İ') {
        appendMapped('i', charStart, charEnd);
      } else if (ch === 'I') {
        if (i < text.length && text[i] === '\u0307') {
          charEnd = i + 1;
          i = charEnd;
        }
        appendMapped('i', charStart, charEnd);
      } else {
        const lower = ch.toLowerCase().replace(/\u0307/g, '');
        if (lower) appendMapped(lower, charStart, charEnd);
      }
    }
  }

  return { normalized, origStarts, origEnds };
}

/**
 * Normalizes text for search, TM matching, glossary lookup, and repetition checks.
 *
 * - For `tr` / `tr-TR` / `az`: `'İ' -> 'i'`, `'I\u0307' -> 'i'`, `'I' -> 'ı'`, strips stray `'\u0307'`,
 *   applies Turkish lowercasing, and collapses whitespace.
 * - For `en` and other languages: `'I' -> 'i'`, `'İ' -> 'i'`, strips `'\u0307'`,
 *   applies Unicode lowercasing, and collapses whitespace.
 * - Arabic vowel signs and tatweel are dropped for every language.
 */
export function normalizeForSearch(text: string, lang?: string): string {
  if (!text) return '';
  return normalizeWithMap(text, lang).normalized;
}

const collatorCache = new Map<string, Intl.Collator>();

/**
 * Locale-aware alphabetical comparison using `Intl.Collator('tr')` for Turkish
 * and `Intl.Collator(lang)` for other locales.
 */
export function compareLocalized(a: string, b: string, lang?: string): number {
  const locale = isTurkicLang(lang) ? 'tr' : lang?.trim() || 'tr';
  let collator = collatorCache.get(locale);
  if (!collator) {
    collator = new Intl.Collator(locale, { sensitivity: 'base' });
    collatorCache.set(locale, collator);
  }
  return collator.compare(a, b);
}

export interface HighlightChunk {
  text: string;
  matched: boolean;
}

/**
 * Splits `text` into matched and unmatched chunks using language-aware
 * normalization so Turkish `İ/i/I/ı` concordance queries highlight accurately
 * (e.g. searching `"istanbul"` highlights `"İSTANBUL"`, searching `"ısparta"`
 * highlights `"ISPARTA"` without false-matching `"İsparta"`).
 */
export function splitTextForHighlight(
  text: string,
  query: string,
  lang?: string
): HighlightChunk[] {
  if (!text) return [];
  const effLang =
    lang?.trim() ||
    (containsTurkishSpecificChars(text) || containsTurkishSpecificChars(query)
      ? 'tr'
      : 'en');
  const normQuery = normalizeForSearch(query, effLang);
  if (!normQuery) return [{ text, matched: false }];

  const { normalized, origStarts, origEnds } = normalizeWithMap(text, effLang);
  if (!normalized) return [{ text, matched: false }];

  const spans: Array<[number, number]> = [];
  let searchFrom = 0;

  while (searchFrom <= normalized.length - normQuery.length) {
    const foundIdx = normalized.indexOf(normQuery, searchFrom);
    if (foundIdx === -1) break;
    const origStart = origStarts[foundIdx];
    const origEnd = origEnds[foundIdx + normQuery.length - 1];
    if (
      spans.length > 0 &&
      origStart <= spans[spans.length - 1][1]
    ) {
      spans[spans.length - 1][1] = Math.max(spans[spans.length - 1][1], origEnd);
    } else {
      spans.push([origStart, origEnd]);
    }
    searchFrom = foundIdx + normQuery.length;
  }

  if (spans.length === 0) {
    return [{ text, matched: false }];
  }

  const chunks: HighlightChunk[] = [];
  let cursor = 0;
  for (const [start, end] of spans) {
    if (start > cursor) {
      chunks.push({ text: text.slice(cursor, start), matched: false });
    }
    chunks.push({ text: text.slice(start, end), matched: true });
    cursor = end;
  }
  if (cursor < text.length) {
    chunks.push({ text: text.slice(cursor), matched: false });
  }
  return chunks;
}

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

/** Whether two neighbouring characters belong to one word. */
function isInsideWord(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right || !WORD_CHAR_RE.test(left) || !WORD_CHAR_RE.test(right)) return false;
  return !hasUnspacedChars(left) && !hasUnspacedChars(right);
}

/** and, so, with, like, for, the: written on the next word (والبرنامج). */
const ARABIC_PREFIX_RE = /(?:^|[^\p{L}\p{N}])(?:[وف]?[بكل]?(?:ال)?|[وف]?لل)$/u;

function followsArabicPrefix(normalized: string, idx: number): boolean {
  return (
    /[\u0620-\u064a]/.test(normalized[idx]) &&
    ARABIC_PREFIX_RE.test(normalized.slice(Math.max(0, idx - 6), idx))
  );
}

/**
 * Finds all whole-word occurrences of normalized `terms` inside `text` using
 * Unicode `\p{L}\p{N}` word boundaries and language-aware normalization
 * (completely avoiding JS RegExp `'i'`-flag Turkish `İ/I` mismatches).
 */
export function findNormalizedWordMatches(
  text: string,
  normalizedTerms: string[],
  lang?: string
): Array<{ start: number; end: number; normalizedTerm: string }> {
  if (!text || normalizedTerms.length === 0) return [];
  const { normalized, origStarts, origEnds } = normalizeWithMap(text, lang);
  if (!normalized) return [];

  // Longest terms first so multi-word glossary entries win over substrings
  const sorted = Array.from(new Set(normalizedTerms.filter(Boolean))).sort(
    (a, b) => b.length - a.length
  );

  const rawHits: Array<{ start: number; end: number; normalizedTerm: string }> = [];

  for (const term of sorted) {
    let from = 0;
    while (from <= normalized.length - term.length) {
      const idx = normalized.indexOf(term, from);
      if (idx === -1) break;

      const beforeOk =
        !isInsideWord(normalized[idx - 1], normalized[idx]) ||
        followsArabicPrefix(normalized, idx);
      const afterPos = idx + term.length;
      // Korean particles are written on the word: 회의 -> 회의를
      const afterOk =
        hasHangul(normalized[afterPos - 1]) ||
        !isInsideWord(normalized[afterPos - 1], normalized[afterPos]);

      if (beforeOk && afterOk) {
        rawHits.push({
          start: origStarts[idx],
          end: origEnds[afterPos - 1],
          normalizedTerm: term,
        });
      }
      from = idx + 1;
    }
  }

  // Sort by start offset asc, then longest span first, and drop overlapping hits
  rawHits.sort((a, b) => a.start - b.start || b.end - a.end);
  const nonOverlapping: Array<{
    start: number;
    end: number;
    normalizedTerm: string;
  }> = [];
  let lastEnd = 0;
  for (const hit of rawHits) {
    if (hit.start >= lastEnd) {
      nonOverlapping.push(hit);
      lastEnd = hit.end;
    }
  }
  return nonOverlapping;
}
