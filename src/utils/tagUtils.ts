export interface TagMatch {
  tag: string;
  start: number;
  end: number;
  kind: 'docx' | 'html' | 'placeholder' | 'printf' | 'escape';
}

export interface SubtitleMetrics {
  durationSec: number;
  totalChars: number;
  cps: number;
  lineLengths: number[];
  maxLineLength: number;
  cpsExceeded: boolean;
  lineLengthExceeded: boolean;
}

/**
 * Combined regex matching common CAT / Word / Software / Subtitle tags:
 * 1. Numbered inline Word/CAT tags: [1], [/1]
 * 2. Double-brace placeholders: {{name}}, {{ user.name }}
 * 3. Single-brace placeholders: {0}, {name}, {count}
 * 4. HTML/XML inline tags: <b>, </b>, <i>, <br/>, <font color="...">
 * 5. Printf / iOS / Android specifiers: %s, %d, %1$s, %.2f (avoids matching Turkish %20!)
 * 6. Literal escape sequences: \n, \t
 */
const COMBINED_TAG_PATTERN =
  '(\\[\\/?\\d+\\])|(\\{\\{[^{}]+\\}\\})|(\\{[a-zA-Z0-9_.-]+\\})|(<\\/?[a-zA-Z][a-zA-Z0-9-]*(?:\\s+[^<>]*?)?\\s*\\/?>)|(%(?:\\d+\\$)?(?:\\.\\d+)?[sdifuxXoegc])|(\\\\[nt])';

export function extractTags(text: string): TagMatch[] {
  if (!text) return [];
  const regex = new RegExp(COMBINED_TAG_PATTERN, 'g');
  const matches: TagMatch[] = [];

  for (const m of text.matchAll(regex)) {
    const start = m.index ?? 0;
    const tag = m[0];
    let kind: TagMatch['kind'] = 'placeholder';
    if (m[1]) kind = 'docx';
    else if (m[2] || m[3]) kind = 'placeholder';
    else if (m[4]) kind = 'html';
    else if (m[5]) kind = 'printf';
    else if (m[6]) kind = 'escape';

    matches.push({
      tag,
      start,
      end: start + tag.length,
      kind,
    });
  }

  return matches;
}

/**
 * Masks tag spans with spaces so numeric digits inside tags like [1], {0}, %1$s
 * do not trigger false-positive number mismatch warnings.
 */
export function maskTagsForNumberCheck(text: string): string {
  const tags = extractTags(text);
  if (tags.length === 0) return text;
  const chars = text.split('');
  for (const t of tags) {
    for (let i = t.start; i < t.end && i < chars.length; i++) {
      chars[i] = ' ';
    }
  }
  return chars.join('');
}

/**
 * Computes Netflix/broadcast-style subtitle metrics for an .srt segment target text.
 * Strips HTML formatting tags (<i>, <b>, <font>, etc.) before counting characters.
 */
export function computeSubtitleMetrics(
  text: string,
  durationSec: number,
  maxCps = 20,
  maxLineLengthLimit = 42
): SubtitleMetrics {
  const safeDuration = Math.max(durationSec, 0.1);
  // Remove HTML subtitle tags before measuring visible characters
  const visible = text.replace(/<\/?[a-zA-Z][^<>]*>/g, '');
  const lines = visible.length > 0 ? visible.split(/\r?\n/) : [];
  const lineLengths = lines.map((line) => line.trim().length);
  const maxLineLength =
    lineLengths.length > 0 ? Math.max(...lineLengths) : 0;
  const totalChars = lineLengths.reduce((acc, len) => acc + len, 0);
  const cps = totalChars > 0 ? Number((totalChars / safeDuration).toFixed(1)) : 0;

  return {
    durationSec: Number(durationSec.toFixed(2)),
    totalChars,
    cps,
    lineLengths,
    maxLineLength,
    cpsExceeded: cps > maxCps,
    lineLengthExceeded: maxLineLength > maxLineLengthLimit,
  };
}

export interface TextMatchRange {
  start: number;
  end: number;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds all occurrences of `query` in `text`, optionally skipping occurrences
 * that overlap any protected tag span (`[1]`, `{name}`, `<b>`, `%s`, `\n`, etc.).
 */
export function findMatchesInText(
  text: string,
  query: string,
  caseSensitive: boolean,
  skipTags = false
): TextMatchRange[] {
  if (!text || !query) return [];
  const tags = skipTags ? extractTags(text) : [];
  const flags = caseSensitive ? 'gu' : 'giu';
  const re = new RegExp(escapeRegExp(query), flags);
  const ranges: TextMatchRange[] = [];

  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (end === start) continue;

    if (skipTags && tags.some((t) => start < t.end && end > t.start)) {
      continue;
    }
    ranges.push({ start, end });
  }

  return ranges;
}

/**
 * Replaces a single match range (or all matches) in `text` while strictly
 * protecting all tag spans (`[1]`, `{name}`, `<b>`, `%s`, `\n`, etc.).
 */
export function replaceAllOutsideTags(
  text: string,
  query: string,
  replacement: string,
  caseSensitive: boolean
): { text: string; count: number } {
  const ranges = findMatchesInText(text, query, caseSensitive, true);
  if (ranges.length === 0) return { text, count: 0 };

  let out = '';
  let cursor = 0;
  for (const r of ranges) {
    out += text.slice(cursor, r.start) + replacement;
    cursor = r.end;
  }
  out += text.slice(cursor);
  return { text: out, count: ranges.length };
}

export function replaceRangeInText(
  text: string,
  range: TextMatchRange,
  replacement: string
): string {
  return text.slice(0, range.start) + replacement + text.slice(range.end);
}

/**
 * Finds the first inline tag present in `source` whose occurrence count in
 * `target` is still lower than in `source` (order-preserving, duplicate-aware).
 * Supports XLIFF/HTML (`<g id="1">`, `</g>`, `<x id="2"/>`, `<b>`), DOCX
 * (`[1]`, `[/1]`), placeholders (`{0}`, `{{var}}`), printf (`%s`), and `\n`/`\t`.
 */
export function findNextMissingTag(
  source: string,
  target: string
): string | null {
  const sourceTags = extractTags(source);
  if (sourceTags.length === 0) return null;

  const targetCounts = new Map<string, number>();
  for (const t of extractTags(target)) {
    targetCounts.set(t.tag, (targetCounts.get(t.tag) ?? 0) + 1);
  }

  for (const s of sourceTags) {
    const remaining = targetCounts.get(s.tag) ?? 0;
    if (remaining > 0) {
      targetCounts.set(s.tag, remaining - 1);
    } else {
      return s.tag;
    }
  }

  return null;
}

export type CharLimitStatus = 'neutral' | 'warning' | 'exceeded';

export interface CharLimitMetrics {
  charCount: number;
  maxChars: number;
  ratio: number;
  percentage: number;
  overflow: number;
  status: CharLimitStatus;
}

/**
 * Counts visible characters in `text` after stripping inline CAT/markup tags
 * (`<g id="1">`, `</g>`, `<x id="2"/>`, `<ph .../>`, `<b>`, `[1]`, `[/1]`, etc.).
 * Uses Unicode code points (`Array.from`) so surrogate pairs count as 1 character.
 */
export function countTextCharsWithoutTags(text: string): number {
  if (!text) return 0;
  const tags = extractTags(text).filter(
    (t) => t.kind === 'html' || t.kind === 'docx'
  );
  if (tags.length === 0) {
    return Array.from(text).length;
  }

  let stripped = '';
  let cursor = 0;
  for (const t of tags) {
    if (t.start > cursor) {
      stripped += text.slice(cursor, t.start);
    }
    cursor = t.end;
  }
  if (cursor < text.length) {
    stripped += text.slice(cursor);
  }
  return Array.from(stripped).length;
}

/**
 * Evaluates tag-stripped character count against a `maxChars` limit:
 * - `< 85%`: `'neutral'`
 * - `85% .. 100%`: `'warning'`
 * - `> 100%`: `'exceeded'`
 */
export function evaluateCharLimit(
  text: string,
  maxChars: number
): CharLimitMetrics {
  const safeLimit = Math.max(1, Math.trunc(maxChars));
  const charCount = countTextCharsWithoutTags(text);
  const ratio = charCount / safeLimit;
  const percentage = Math.round(ratio * 100);
  const overflow = Math.max(0, charCount - safeLimit);

  let status: CharLimitStatus = 'neutral';
  if (charCount > safeLimit) {
    status = 'exceeded';
  } else if (ratio >= 0.85) {
    status = 'warning';
  }

  return {
    charCount,
    maxChars: safeLimit,
    ratio,
    percentage,
    overflow,
    status,
  };
}
