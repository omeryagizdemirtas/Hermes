/** Writing-system facts shared by segmentation, matching, checks and display. */

/** Kana and Han: written without spaces. Mirrors `is_unspaced` in `text_norm.rs`. */
const UNSPACED =
  '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\u{20000}-\\u{3ffff}';
const HANGUL = '\\uac00-\\ud7af';

/** Scripts whose letters touch a number or a Latin name without a space: 第3章, 3월, بـUSB. */
const ATTACHING = `${UNSPACED}${HANGUL}\\u0620-\\u064a\\u0671-\\u06d3`;

const UNSPACED_RE = new RegExp(`[${UNSPACED}]`, 'u');
const HANGUL_RE = new RegExp(`[${HANGUL}]`, 'u');
const UNSPACED_RUNS_RE = new RegExp(`[${UNSPACED}]+|[^${UNSPACED}]+`, 'gu');

const RTL_RE = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

export function hasRtlChars(text: string): boolean {
  return RTL_RE.test(text);
}

export function isRtlLang(lang: string | undefined): boolean {
  return /^(?:ar|fa|he|ur)(?:[-_]|$)/i.test(lang ?? '');
}

/** For the `dir` attribute; a text of unknown language decides by its first letter. */
export function textDir(lang: string | undefined): 'rtl' | 'ltr' | 'auto' {
  if (!lang) return 'auto';
  return isRtlLang(lang) ? 'rtl' : 'ltr';
}

/** Regex source for a word edge that a number or Latin token may have in any script. */
export const TOKEN_START = `(?:(?<![\\p{L}\\p{N}])|(?<=[${ATTACHING}]))`;
export const TOKEN_END = `(?:(?![\\p{L}\\p{N}])|(?=[${ATTACHING}]))`;

export function hasUnspacedChars(text: string): boolean {
  return UNSPACED_RE.test(text);
}

export function hasHangul(text: string): boolean {
  return HANGUL_RE.test(text);
}

/**
 * Words of a normalized text. Text without spaces has no visible words, so it
 * is cut into overlapping character pairs. Mirrors `split_words` in `tm.rs`.
 */
export function splitWords(norm: string): string[] {
  const words: string[] = [];
  for (const run of norm.split(/[^\p{L}\p{N}]+/u)) {
    if (!run) continue;
    if (!hasUnspacedChars(run)) {
      words.push(run);
      continue;
    }
    for (const part of run.match(UNSPACED_RUNS_RE) ?? []) {
      const chars = Array.from(part);
      if (!hasUnspacedChars(part) || chars.length < 2) words.push(part);
      else for (let i = 1; i < chars.length; i++) words.push(chars[i - 1] + chars[i]);
    }
  }
  return words;
}

const FULL_WIDTH_PUNCTUATION_RE = /[\u3001-\u3003\u3008-\u3011\uff01-\uff0f\uff1a-\uff1f]$/;

/** What stands between two sentences of a paragraph: nothing in Chinese and Japanese. */
export function sentenceGap(before: string, after: string): ' ' | '' {
  const tag = String.raw`(?:\[\/?[a-z]*\d+\]|<[^<>]*>)`;
  const head = before.replace(new RegExp(`(?:\\s|${tag})+$`), '');
  const tail = after.replace(new RegExp(`^(?:\\s|${tag})+`), '');
  if (FULL_WIDTH_PUNCTUATION_RE.test(head)) return '';
  const last = Array.from(head).at(-1) ?? '';
  const first = Array.from(tail)[0] ?? '';
  return hasUnspacedChars(last) && hasUnspacedChars(first) ? '' : ' ';
}

/** Length in Latin letters: a Han character says about as much as three of them. */
export function comparableLength(text: string): number {
  let length = 0;
  for (const ch of text) {
    if (/[\u3040-\u30ff\uac00-\ud7af]/.test(ch)) length += 2;
    else length += hasUnspacedChars(ch) ? 3 : ch.length;
  }
  return length;
}

/** Arabic-Indic and full-width digits as 0-9; every character keeps its position. */
export function toAsciiDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9\uff10-\uff19\u066b\u066c]/g, (ch) => {
    if (ch === '\u066b') return '.';
    if (ch === '\u066c') return ',';
    return String(ch.charCodeAt(0) & 0xf);
  });
}
