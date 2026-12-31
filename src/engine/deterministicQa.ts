import type { SpellChecker } from '../spell/spellChecker';
import {
  CATEGORY_LABELS,
  DEFAULT_QA_EDITOR_SETTINGS,
  type GlossaryTerm,
  type IssueCategory,
  type LanguageCode,
  type QaChecklistRule,
  type QaEditorSettings,
  type QaIssue,
  type Segment,
} from '../types/qa';
import { summarizeInvisibleChars } from '../utils/invisibleChars';
import {
  formatLongDate,
  groupsWithSpaces,
  monthNamesOf,
  usesDecimalComma,
} from '../utils/localDates';
import {
  comparableLength,
  hasRtlChars,
  toAsciiDigits,
  TOKEN_END,
  TOKEN_START,
} from '../utils/scripts';
import {
  computeSubtitleMetrics,
  countTextCharsWithoutTags,
  extractTags,
  maskTagsForNumberCheck,
} from '../utils/tagUtils';
import {
  containsTurkishSpecificChars,
  findNormalizedWordMatches,
  normalizeForSearch,
} from '../utils/textNorm';
import { hasInflectedTerm, matchesGlossaryTermInText } from '../utils/turkishMorph';

export interface DeterministicQaOptions {
  defaultMaxChars?: number;
  checklistRules?: QaChecklistRule[];
  ignoredFingerprints?: Record<string, boolean>;
  /** Loaded spelling checker; without it the spelling check is skipped. */
  spellChecker?: SpellChecker;
}

/**
 * Generates a stable, deterministic fingerprint for a QA finding so
 * "Ignore (False Positive)" persists reliably across re-runs even if
 * sequential issue IDs shift.
 */
export function computeQaIssueFingerprint(
  segmentId: string,
  category: IssueCategory,
  title: string
): string {
  const normTitle = normalizeForSearch(title, 'tr');
  return `${segmentId}::${category}::${normTitle}`;
}

interface ExtractedDate {
  raw: string;
  start: number;
  end: number;
  year: number;
  month: number;
  day: number;
  ambiguousSwap?: { year: number; month: number; day: number };
  style: 'tr-named' | 'named' | 'iso' | 'slash' | 'dot';
}

interface ExtractedNumber {
  raw: string;
  start: number;
  end: number;
  /** The number of a month, 5月: other languages write its name. */
  isMonth: boolean;
  candidates: number[]; // Possible numeric interpretations (handles 1,250 vs 1.250)
}

const MONTH_MAP: Record<string, number> = {
  january: 1,
  jan: 1,
  ocak: 1,
  oca: 1,
  february: 2,
  feb: 2,
  şubat: 2,
  subat: 2,
  şub: 2,
  march: 3,
  mar: 3,
  mart: 3,
  april: 4,
  apr: 4,
  nisan: 4,
  nis: 4,
  may: 5,
  mayıs: 5,
  mayis: 5,
  june: 6,
  jun: 6,
  haziran: 6,
  haz: 6,
  july: 7,
  jul: 7,
  temmuz: 7,
  tem: 7,
  august: 8,
  aug: 8,
  ağustos: 8,
  agustos: 8,
  ağu: 8,
  september: 9,
  sep: 9,
  sept: 9,
  eylül: 9,
  eylul: 9,
  eyl: 9,
  october: 10,
  oct: 10,
  ekim: 10,
  eki: 10,
  november: 11,
  nov: 11,
  kasım: 11,
  kasim: 11,
  kas: 11,
  december: 12,
  dec: 12,
  aralık: 12,
  aralik: 12,
  ara: 12,
};

const TR_MONTH_NAMES = [
  '',
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TR_MONTH_KEYS = new Set([
  'ocak',
  'şubat',
  'subat',
  'mart',
  'nisan',
  'mayıs',
  'mayis',
  'haziran',
  'temmuz',
  'ağustos',
  'agustos',
  'eylül',
  'eylul',
  'ekim',
  'kasım',
  'kasim',
  'aralık',
  'aralik',
]);

const ISO_DATE_RE = /\b(\d{4})([-/.])(\d{1,2})\2(\d{1,2})\b/g;
/** 2026年5月14日, 2026년 5월 14일 */
const CJK_DATE_RE = /(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일号]/g;
/** 14. 5. 2026 (Czech), 2026. 5. 14. (Korean, Hungarian) */
const SPACED_DMY_DATE_RE = /(?<!\d)(\d{1,2})\.\s(\d{1,2})\.\s(\d{4})(?!\d)/g;
const SPACED_YMD_DATE_RE = /(?<!\d)(\d{4})\.\s(\d{1,2})\.\s(\d{1,2})(?!\d)/g;

interface NamedDatePatterns {
  months: ReadonlyMap<string, number>;
  monthFirst: RegExp;
  dayFirst: RegExp;
  yearFirst: RegExp;
}

const namedDatePatterns = new Map<LanguageCode | undefined, NamedDatePatterns>();

/** Dates with a month name: English and Turkish ones, and those of the language. */
function namedDatesOf(lang: LanguageCode | undefined): NamedDatePatterns {
  const cached = namedDatePatterns.get(lang);
  if (cached) return cached;
  const months = new Map([
    ...Object.entries(MONTH_MAP),
    ...(lang && lang !== 'TR' && lang !== 'EN' ? monthNamesOf(lang) : []),
  ]);
  const month = [...months.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join('|');
  const patterns = {
    months,
    monthFirst: new RegExp(
      `(?<![\\p{L}\\p{N}])(${month})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,\\s*|\\s+)(\\d{4})(?![\\p{L}\\p{N}])`,
      'giu'
    ),
    dayFirst: new RegExp(
      `(?<![\\p{L}\\p{N}])(\\d{1,2})(?:er|[.º°])?\\s+(?:de\\s+)?(${month})\\.?,?\\s+(?:de\\s+|del\\s+)?(\\d{4})(?![\\p{L}\\p{N}])`,
      'giu'
    ),
    yearFirst: new RegExp(
      `(?<![\\p{L}\\p{N}])(\\d{4})\\.?\\s+(${month})\\.?\\s+(\\d{1,2})(?!\\d)`,
      'giu'
    ),
  };
  namedDatePatterns.set(lang, patterns);
  return patterns;
}

function monthNumber(
  name: string,
  months: ReadonlyMap<string, number>
): number | undefined {
  return months.get(name.toLocaleLowerCase('tr-TR')) ?? months.get(name.toLowerCase());
}

const NUMERIC_DATE_RE = /\b(\d{1,2})([-/.])(\d{1,2})\2(\d{2,4})\b/g;

function normalizeYear(rawYear: number): number {
  if (rawYear < 100) {
    return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
  }
  return rawYear;
}

function extractDates(original: string, lang?: LanguageCode): ExtractedDate[] {
  const text = toAsciiDigits(original);
  const { months, monthFirst, dayFirst, yearFirst } = namedDatesOf(lang);
  const results: ExtractedDate[] = [];
  const occupied: Array<[number, number]> = [];

  const isOverlapping = (start: number, end: number) =>
    occupied.some(([s, e]) => start < e && end > s);

  const addMatch = (d: ExtractedDate) => {
    if (d.month < 1 || d.month > 12 || d.day < 1 || d.day > 31) return;
    if (isOverlapping(d.start, d.end)) return;
    occupied.push([d.start, d.end]);
    results.push({ ...d, raw: original.slice(d.start, d.end) });
  };

  // 1. ISO dates: YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  for (const m of text.matchAll(ISO_DATE_RE)) {
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[1]),
      month: Number(m[3]),
      day: Number(m[4]),
      style: 'iso',
    });
  }

  for (const m of text.matchAll(CJK_DATE_RE)) {
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[1]),
      month: Number(m[2]),
      day: Number(m[3]),
      style: 'named',
    });
  }

  for (const m of text.matchAll(SPACED_YMD_DATE_RE)) {
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[1]),
      month: Number(m[2]),
      day: Number(m[3]),
      style: 'iso',
    });
  }

  for (const m of text.matchAll(SPACED_DMY_DATE_RE)) {
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[3]),
      month: Number(m[2]),
      day: Number(m[1]),
      style: 'dot',
    });
  }

  // 2. Named Month DD, YYYY (e.g., "May 14, 2026" or "May 14th, 2026")
  for (const m of text.matchAll(monthFirst)) {
    const month = monthNumber(m[1], months);
    if (!month) continue;
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[3]),
      month,
      day: Number(m[2]),
      style: 'named',
    });
  }

  // 3. DD Month YYYY (e.g., "14 Mayıs 2026", "14 May 2026")
  for (const m of text.matchAll(dayFirst)) {
    const monthKey = m[2].toLocaleLowerCase('tr-TR');
    const month = monthNumber(m[2], months);
    if (!month) continue;
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[3]),
      month,
      day: Number(m[1]),
      style: TR_MONTH_KEYS.has(monthKey) ? 'tr-named' : 'named',
    });
  }

  // YYYY Month DD (Hungarian)
  for (const m of text.matchAll(yearFirst)) {
    const month = monthNumber(m[2], months);
    if (!month) continue;
    const start = m.index ?? 0;
    addMatch({
      raw: m[0],
      start,
      end: start + m[0].length,
      year: Number(m[1]),
      month,
      day: Number(m[3]),
      style: 'named',
    });
  }

  // 4. Numeric DMY or MDY: DD/MM/YYYY, MM/DD/YYYY, DD.MM.YYYY, DD-MM-YYYY
  for (const m of text.matchAll(NUMERIC_DATE_RE)) {
    const start = m.index ?? 0;
    const p1 = Number(m[1]);
    const p2 = Number(m[3]);
    const year = normalizeYear(Number(m[4]));
    const sep = m[2];
    const style = sep === '.' ? 'dot' : 'slash';

    if (p1 > 12 && p2 <= 12) {
      addMatch({ raw: m[0], start, end: start + m[0].length, year, month: p2, day: p1, style });
    } else if (p2 > 12 && p1 <= 12) {
      addMatch({ raw: m[0], start, end: start + m[0].length, year, month: p1, day: p2, style });
    } else if (p1 <= 12 && p2 <= 12) {
      addMatch({
        raw: m[0],
        start,
        end: start + m[0].length,
        year,
        month: p2,
        day: p1,
        ambiguousSwap: { year, month: p1, day: p2 },
        style,
      });
    }
  }

  return results;
}

function datesEqual(a: ExtractedDate, b: ExtractedDate): boolean {
  const aVariants = [{ year: a.year, month: a.month, day: a.day }];
  if (a.ambiguousSwap) aVariants.push(a.ambiguousSwap);

  const bVariants = [{ year: b.year, month: b.month, day: b.day }];
  if (b.ambiguousSwap) bVariants.push(b.ambiguousSwap);

  return aVariants.some((av) =>
    bVariants.some((bv) => av.year === bv.year && av.month === bv.month && av.day === bv.day)
  );
}

function formatDateMatchingStyle(
  srcDate: ExtractedDate,
  targetStyle: ExtractedDate['style'],
  targetLang: LanguageCode = 'TR'
): string {
  if (targetLang !== 'TR' && (targetStyle === 'named' || targetStyle === 'tr-named')) {
    return formatLongDate(srcDate, targetLang);
  }
  const dd = String(srcDate.day).padStart(2, '0');
  const mm = String(srcDate.month).padStart(2, '0');
  switch (targetStyle) {
    case 'tr-named':
      return `${srcDate.day} ${TR_MONTH_NAMES[srcDate.month]} ${srcDate.year}`;
    case 'iso':
      return `${srcDate.year}-${mm}-${dd}`;
    case 'dot':
      return `${dd}.${mm}.${srcDate.year}`;
    case 'slash':
      return `${dd}/${mm}/${srcDate.year}`;
    default:
      return `${srcDate.day} ${TR_MONTH_NAMES[srcDate.month]} ${srcDate.year}`;
  }
}

const NUMBER = '\\d+(?:[.,]\\d+)*';
const NUMBER_RE = new RegExp(
  `${TOKEN_START}(?:\\d{1,3}(?:[\\u00a0\\u202f]\\d{3})+(?!\\d)(?:[.,]\\d+)*|${NUMBER})`,
  'gu'
);
const SPACE_GROUPED_NUMBER_RE = new RegExp(
  `${TOKEN_START}(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+(?!\\d)(?:[.,]\\d+)*|${NUMBER})`,
  'gu'
);

function parseNumberCandidates(raw: string): number[] {
  const hasDot = raw.includes('.');
  const hasComma = raw.includes(',');

  if (!hasDot && !hasComma) {
    const val = Number(raw);
    return Number.isFinite(val) ? [val] : [];
  }

  if (hasDot && hasComma) {
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    const normalized =
      lastDot > lastComma
        ? raw.replace(/,/g, '')
        : raw.replace(/\./g, '').replace(',', '.');
    const val = Number(normalized);
    return Number.isFinite(val) ? [val] : [];
  }

  const sep = hasComma ? ',' : '.';
  const parts = raw.split(sep);

  // Multiple separators => definitely thousands grouping (e.g. 1,250,000 or 1.250.000)
  if (parts.length > 2) {
    const val = Number(parts.join(''));
    return Number.isFinite(val) ? [val] : [];
  }

  const [left, right] = parts;
  // Single separator followed by exactly 3 digits could be thousands grouping OR decimal
  if (right.length === 3 && left.length >= 1 && left.length <= 3 && !left.startsWith('0')) {
    const asThousands = Number(left + right);
    const asDecimal = Number(`${left}.${right}`);
    return [asThousands, asDecimal].filter(Number.isFinite);
  }

  const asDecimal = Number(`${left}.${right}`);
  return Number.isFinite(asDecimal) ? [asDecimal] : [];
}

function extractNumbers(
  text: string,
  dateSpans: Array<[number, number]>,
  allowSpaceGroups = false
): ExtractedNumber[] {
  // Mask out date spans so date digits aren't double-checked as standalone numbers
  const chars = text.split('');
  for (const [start, end] of dateSpans) {
    for (let i = start; i < end && i < chars.length; i++) {
      chars[i] = ' ';
    }
  }
  const masked = chars.join('');

  const results: ExtractedNumber[] = [];
  const numRe = allowSpaceGroups ? SPACE_GROUPED_NUMBER_RE : NUMBER_RE;

  for (const m of toAsciiDigits(masked).matchAll(numRe)) {
    const start = m.index ?? 0;
    const raw = masked.slice(start, start + m[0].length);
    const candidates = parseNumberCandidates(m[0].replace(/\s/g, ''));
    if (candidates.length > 0) {
      results.push({
        raw,
        start,
        end: start + raw.length,
        candidates,
        isMonth: /^\s*[月월]/.test(masked.slice(start + raw.length)),
      });
    }
  }

  return results;
}

function numbersMatch(a: ExtractedNumber, b: ExtractedNumber): boolean {
  return a.candidates.some((av) => b.candidates.some((bv) => Math.abs(av - bv) < 1e-9));
}

/** The source number as the target text would write it. */
function formatNumberForTarget(
  rawSourceNumber: string,
  replaced: string,
  targetLang: LanguageCode = 'TR'
): string {
  let number = toAsciiDigits(rawSourceNumber);
  if (usesDecimalComma(targetLang) && /^\d+\.\d{1,2}$/.test(number)) {
    number = number.replace('.', ',');
  }
  if (!/[\u0660-\u0669]/.test(replaced)) return number;
  return number
    .replace(/\d/g, (digit) => String.fromCharCode(0x660 + Number(digit)))
    .replace(/\./g, '\u066b')
    .replace(/,/g, '\u066c');
}

function replaceAtSpan(text: string, start: number, end: number, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(end);
}

// Chinese, Japanese and Korean text may follow a link without a space
const URL_RE =
  /(?:https?:\/\/|www\.)[^\s<>'")\]\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]+/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const ORDINAL_OR_UNIT_RE =
  /^\d+(?:st|nd|rd|th|px|em|rem|pt|ms|km|kg|mg|cm|mm|mb|gb|tb|kb|hz|khz|mhz|ghz|fps|cps|dpi|vw|vh|s|m|h|g|l|x)$/i;

function stripInlineTagsToPlain(text: string): string {
  const tags = extractTags(text);
  if (tags.length === 0) return text;
  let out = '';
  let cursor = 0;
  for (const t of tags) {
    if (t.start > cursor) out += text.slice(cursor, t.start);
    out += ' ';
    cursor = t.end;
  }
  if (cursor < text.length) out += text.slice(cursor);
  return out;
}

function maskSpansWithSpaces(
  text: string,
  spans: Array<[number, number]>
): string {
  if (spans.length === 0) return text;
  const chars = text.split('');
  for (const [start, end] of spans) {
    for (let i = start; i < end && i < chars.length; i++) {
      chars[i] = ' ';
    }
  }
  return chars.join('');
}

function extractUrlsAndEmails(text: string): {
  items: string[];
  spans: Array<[number, number]>;
} {
  const items: string[] = [];
  const spans: Array<[number, number]> = [];
  const seenSpan = (start: number, end: number) =>
    spans.some(([s, e]) => start < e && end > s);

  for (const m of text.matchAll(EMAIL_RE)) {
    const start = m.index ?? 0;
    const raw = m[0];
    spans.push([start, start + raw.length]);
    items.push(raw.toLowerCase());
  }

  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    const raw = m[0].replace(/[.,;:!?)»”…،؛؟]+$/, '');
    if (!raw || seenSpan(start, start + raw.length)) continue;
    spans.push([start, start + raw.length]);
    items.push(raw.toLowerCase());
  }

  return { items, spans };
}

function extractAlphanumericCodes(text: string): string[] {
  const tagMasked = maskTagsForNumberCheck(text);
  const { spans } = extractUrlsAndEmails(tagMasked);
  const cleaned = maskSpansWithSpaces(tagMasked, spans);

  const re = new RegExp(
    `${TOKEN_START}(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\\d)[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*${TOKEN_END}`,
    'gu'
  );
  const codes: string[] = [];
  for (const m of cleaned.matchAll(re)) {
    const token = m[0];
    if (token.length < 3 || ORDINAL_OR_UNIT_RE.test(token)) continue;
    codes.push(token);
  }
  return codes;
}

function findUnpairedBrackets(source: string, target: string): string[] {
  // Full-width brackets close the same pairs
  const clean = (text: string) =>
    stripInlineTagsToPlain(text).replace(/（/g, '(').replace(/）/g, ')');
  const cleanSrc = clean(source);
  const cleanTgt = clean(target);
  const pairs: Array<[string, string, string]> = [
    ['(', ')', '()'],
    ['[', ']', '[]'],
    ['{', '}', '{}'],
    ['「', '」', '「」'],
    ['『', '』', '『』'],
    ['【', '】', '【】'],
    ['《', '》', '《》'],
  ];

  const countChar = (s: string, ch: string) => {
    let n = 0;
    for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
    return n;
  };

  const issues: string[] = [];
  for (const [open, close, label] of pairs) {
    const tgtDiff = countChar(cleanTgt, open) - countChar(cleanTgt, close);
    if (tgtDiff === 0) continue;
    const srcDiff = countChar(cleanSrc, open) - countChar(cleanSrc, close);
    // Do not false-positive when source intentionally carries the exact same imbalance (e.g. "1) Item")
    if (srcDiff === tgtDiff) continue;
    issues.push(label);
  }
  return issues;
}

const LOW_OR_SAME_QUOTES = new Set<LanguageCode | undefined>([
  'BG', 'CS', 'DA', 'DE', 'FI', 'HU', 'PL', 'RO', 'RU', 'SV', 'UK',
]);

function findUnpairedQuotes(
  source: string,
  target: string,
  targetLang?: LanguageCode
): string[] {
  const cleanSrc = stripInlineTagsToPlain(source);
  const cleanTgt = stripInlineTagsToPlain(target);
  const countChar = (s: string, ch: string) => {
    let n = 0;
    for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
    return n;
  };

  const problems: string[] = [];

  // Straight double quotes "
  const tgtDouble = countChar(cleanTgt, '"');
  const srcDouble = countChar(cleanSrc, '"');
  if (tgtDouble % 2 !== 0 && srcDouble % 2 === 0) {
    problems.push('""');
  }

  // Guillemets « »
  const tgtGuilDiff = countChar(cleanTgt, '«') - countChar(cleanTgt, '»');
  const srcGuilDiff = countChar(cleanSrc, '«') - countChar(cleanSrc, '»');
  if (tgtGuilDiff !== 0 && tgtGuilDiff !== srcGuilDiff) {
    problems.push('«»');
  }

  // Curly double quotes “ ”
  const tgtCurlyDiff = countChar(cleanTgt, '“') - countChar(cleanTgt, '”');
  const srcCurlyDiff = countChar(cleanSrc, '“') - countChar(cleanSrc, '”');
  if (LOW_OR_SAME_QUOTES.has(targetLang) || cleanTgt.includes('„')) {
    // „…“, „…” and ”…”: the same mark opens in one language and closes in another
    const marks = (text: string) => (text.match(/[„“”]/g) ?? []).length;
    if (marks(cleanTgt) % 2 !== 0 && marks(cleanSrc) % 2 === 0) problems.push('“”');
  } else if (tgtCurlyDiff !== 0 && tgtCurlyDiff !== srcCurlyDiff) {
    problems.push('“”');
  }

  // Standalone single quotes ' (ignoring mid-word/Turkish apostrophes like İstanbul'da, don't, 2026'da)
  const countStandaloneSingle = (s: string) => {
    let n = 0;
    const re = /'/g;
    for (const m of s.matchAll(re)) {
      const idx = m.index ?? 0;
      const prev = idx > 0 ? s[idx - 1] : '';
      const next = idx + 1 < s.length ? s[idx + 1] : '';
      const isMidWordApos =
        /[\p{L}\p{N}]/u.test(prev) && /[\p{L}\p{N}]/u.test(next);
      if (!isMidWordApos) n++;
    }
    return n;
  };
  const tgtSingle = countStandaloneSingle(cleanTgt);
  const srcSingle = countStandaloneSingle(cleanSrc);
  if (tgtSingle % 2 !== 0 && srcSingle % 2 === 0) {
    problems.push("''");
  }

  return problems;
}

function findRepeatedWordInTarget(
  target: string,
  targetLang?: LanguageCode
): { word: string; start: number; end: number; firstEnd: number } | null {
  const tagMasked = maskTagsForNumberCheck(target);
  const re = /(?<![\p{L}\p{N}])(\p{L}{2,})[ \t]+(\p{L}{2,})(?![\p{L}\p{N}])/gu;
  const lang = targetLang ?? 'tr';

  for (const m of tagMasked.matchAll(re)) {
    const w1 = m[1];
    const w2 = m[2];
    if (normalizeForSearch(w1, lang) === normalizeForSearch(w2, lang)) {
      const start = m.index ?? 0;
      return {
        word: w1,
        start,
        end: start + m[0].length,
        firstEnd: start + w1.length,
      };
    }
  }
  return null;
}

function extractCamelCaseWords(text: string): string[] {
  const tagMasked = maskTagsForNumberCheck(text);
  const { spans } = extractUrlsAndEmails(tagMasked);
  const cleaned = maskSpansWithSpaces(tagMasked, spans);
  const re = new RegExp(
    `${TOKEN_START}(?:[a-z]+[A-Z][a-zA-Z0-9]*|[A-Z][a-z]+[A-Z][a-zA-Z0-9]*)${TOKEN_END}`,
    'gu'
  );
  const found = new Set<string>();
  for (const m of cleaned.matchAll(re)) {
    found.add(m[0]);
  }
  return Array.from(found);
}

function extractAllCapsWords(text: string): string[] {
  const tagMasked = maskTagsForNumberCheck(text);
  const { spans } = extractUrlsAndEmails(tagMasked);
  const cleaned = maskSpansWithSpaces(tagMasked, spans);

  // Skip if the entire source segment is written in ALL CAPS (e.g. headings)
  const lettersOnly = cleaned.replace(/[^\p{L}]/gu, '');
  if (
    lettersOnly.length >= 4 &&
    // Scripts without capitals are never "all caps"
    !/\p{Lo}/u.test(lettersOnly) &&
    lettersOnly === lettersOnly.toLocaleUpperCase('tr-TR')
  ) {
    return [];
  }

  const re = new RegExp(`${TOKEN_START}\\p{Lu}{2,}${TOKEN_END}`, 'gu');
  const found = new Set<string>();
  for (const m of cleaned.matchAll(re)) {
    found.add(m[0]);
  }
  return Array.from(found);
}

function targetContainsTokenWithInflection(
  target: string,
  token: string,
  caseSensitive: boolean
): boolean {
  const flags = caseSensitive ? 'u' : 'iu';
  const escaped = escapeRegex(token);
  const re = new RegExp(
    `${TOKEN_START}${escaped}(?:['’]?[\\p{L}]*)?${TOKEN_END}`,
    flags
  );
  return re.test(target);
}

function matchesChecklistPattern(
  text: string,
  pattern: string,
  isRegex: boolean,
  caseSensitive: boolean
): boolean {
  if (!pattern) return false;
  if (isRegex) {
    try {
      const re = new RegExp(pattern, caseSensitive ? 'u' : 'iu');
      return re.test(text);
    } catch {
      return false;
    }
  }
  if (caseSensitive) {
    return text.includes(pattern);
  }
  return normalizeForSearch(text, 'tr').includes(
    normalizeForSearch(pattern, 'tr')
  );
}

function normalizeForInconsistency(text: string, lang?: string): string {
  const effLang =
    lang ?? (containsTurkishSpecificChars(text) ? 'tr' : 'en');
  return normalizeForSearch(text, effLang);
}

function formatConflictingSegmentsLabel(indices: number[]): string {
  const uniqueSorted = Array.from(new Set(indices)).sort((a, b) => a - b);
  if (uniqueSorted.length <= 1) {
    return `Segment #${uniqueSorted[0] ?? ''}`;
  }
  if (uniqueSorted.length === 2) {
    return `Segment #${uniqueSorted[0]} ve #${uniqueSorted[1]} çelişiyor`;
  }
  const head = uniqueSorted
    .slice(0, -1)
    .map((n) => `#${n}`)
    .join(', ');
  const tail = `#${uniqueSorted[uniqueSorted.length - 1]}`;
  return `Segment ${head} ve ${tail} çelişiyor`;
}

/** One finding for each distinct misspelled word of a segment. */
export function runSpellingQa(
  segments: Segment[],
  spellChecker: SpellChecker,
  ignoredFingerprints: Record<string, boolean> = {}
): QaIssue[] {
  return segments.flatMap((segment) => {
    // A missing translation or source is reported on its own
    if (!segment.source.trim() || !segment.target.trim()) return [];
    return spellChecker
      .check(segment.target, segment.source)
      .map(({ word, ranges, suggestions }): QaIssue => {
        const title = `Yazım hatası: "${word}"`;
        const fingerprint = computeQaIssueFingerprint(segment.id, 'spelling', title);
        const count = ranges.length > 1 ? ` (${ranges.length} kez geçiyor)` : '';
        return {
          id: `spell-${segment.id}-${word}`,
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'spelling',
          categoryLabel: CATEGORY_LABELS.spelling,
          severity: 'warning',
          mqmSeverity: 'minor',
          title,
          description:
            suggestions.length > 0
              ? `Sözlükte bulunamadı${count}. Öneriler: ${suggestions.join(', ')}.`
              : `Sözlükte bulunamadı${count}.`,
          spelling: { word, suggestions },
          fingerprint,
          ...(ignoredFingerprints[fingerprint] ? { ignored: true } : {}),
        };
      });
  });
}

export function runDeterministicQa(
  segments: Segment[],
  glossaryTerms: GlossaryTerm[],
  qaSettings: QaEditorSettings = DEFAULT_QA_EDITOR_SETTINGS,
  sourceLang?: LanguageCode,
  targetLang?: LanguageCode,
  defaultMaxCharsOrOptions?: number | DeterministicQaOptions
): QaIssue[] {
  const opts: DeterministicQaOptions =
    typeof defaultMaxCharsOrOptions === 'number'
      ? { defaultMaxChars: defaultMaxCharsOrOptions }
      : (defaultMaxCharsOrOptions ?? {});

  const defaultMaxChars = opts.defaultMaxChars;
  const activeChecklistRules = (opts.checklistRules ?? []).filter(
    (r) => r.enabled && r.targetPattern.trim().length > 0
  );
  const ignoredFingerprints = opts.ignoredFingerprints ?? {};

  const issues: QaIssue[] = [];
  let issueCounter = 1;

  const pushIssue = (draft: Omit<QaIssue, 'id' | 'fingerprint' | 'ignored'>) => {
    const fingerprint = computeQaIssueFingerprint(
      draft.segmentId,
      draft.category,
      draft.title
    );
    issues.push({
      ...draft,
      id: `det-${issueCounter++}`,
      fingerprint,
      ...(ignoredFingerprints[fingerprint] ? { ignored: true } : {}),
    });
  };

  const activeGlossary = qaSettings.checkGlossary ? glossaryTerms : [];

  for (const segment of segments) {
    const src = segment.source.trim();
    const tgt = segment.target.trim();

    // 1. Missing Translation Check
    if (src.length > 0 && tgt.length === 0) {
      pushIssue({
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'missing_translation',
        categoryLabel: CATEGORY_LABELS.missing_translation,
        severity: 'critical',
        title: 'Eksik çeviri tespit edildi',
        description:
          'Kaynak segment metin içeriyor ancak karşılık gelen hedef çeviri tamamen boş bırakılmış.',
      });
      continue; // Skip other checks for an empty target segment
    }

    if (src.length === 0 && tgt.length > 0) {
      pushIssue({
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'missing_translation',
        categoryLabel: CATEGORY_LABELS.missing_translation,
        severity: 'warning',
        title: 'Kaynağı olmayan hedef segment',
        description:
          'Hedef metinde içerik bulunuyor ancak karşılık gelen kaynak segment boş. Segment hizalamasını kontrol edin.',
      });
      continue;
    }

    if (!src && !tgt) continue;

    // 1b. Identical Source & Target Check (Xbench #3 — optional, default OFF)
    if (qaSettings.checkIdenticalSourceTarget) {
      const plainSrc = stripInlineTagsToPlain(src).trim();
      const plainTgt = stripInlineTagsToPlain(tgt).trim();
      if (
        plainSrc.length >= 3 &&
        /\p{L}{3,}/u.test(plainSrc) &&
        plainSrc === plainTgt
      ) {
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'identical_source_target',
          categoryLabel: CATEGORY_LABELS.identical_source_target,
          severity: 'warning',
          title: 'Hedef metin kaynakla birebir aynı',
          description:
            'Çeviri metni kaynak metinle tamamen özdeş görünüyor; çevrilmeden kopyalanmış olabilir.',
        });
      }
    }

    // 2. Date & Number Mismatch Check
    if (qaSettings.checkNumbersAndDates) {
    const rawSrc = segment.source;
    const rawTgt = segment.target;
    const srcDates = extractDates(rawSrc, sourceLang);
    const tgtDates = extractDates(rawTgt, targetLang);

    const matchedTgtDateIndices = new Set<number>();
    const missingSrcDates: ExtractedDate[] = [];

    for (const sd of srcDates) {
      const matchIdx = tgtDates.findIndex(
        (td, idx) => !matchedTgtDateIndices.has(idx) && datesEqual(sd, td)
      );
      if (matchIdx !== -1) {
        matchedTgtDateIndices.add(matchIdx);
      } else {
        missingSrcDates.push(sd);
      }
    }

    const extraTgtDates = tgtDates.filter((_, idx) => !matchedTgtDateIndices.has(idx));

    if (missingSrcDates.length > 0 || extraTgtDates.length > 0) {
      const parts: string[] = [];
      if (missingSrcDates.length > 0) {
        parts.push(
          `Kaynakta olup hedefte eşleşmeyen tarih(ler): ${missingSrcDates
            .map((d) => `"${d.raw}"`)
            .join(', ')}`
        );
      }
      if (extraTgtDates.length > 0) {
        parts.push(
          `Hedefte farklı/fazla tarih(ler): ${extraTgtDates
            .map((d) => `"${d.raw}"`)
            .join(', ')}`
        );
      }

      let suggestedFix: string | undefined;
      if (missingSrcDates.length === 1 && extraTgtDates.length === 1) {
        const replacement = formatDateMatchingStyle(
          missingSrcDates[0],
          extraTgtDates[0].style,
          targetLang
        );
        suggestedFix = replaceAtSpan(
          segment.target,
          extraTgtDates[0].start,
          extraTgtDates[0].end,
          replacement
        );
      }

      pushIssue({
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'number_date_mismatch',
        categoryLabel: CATEGORY_LABELS.number_date_mismatch,
        severity: 'critical',
        title: 'Tarih uyuşmazlığı tespit edildi',
        description: `${parts.join('. ')}.`,
        suggestedFix,
      });
    }

    const srcUrlSpans = extractUrlsAndEmails(rawSrc).spans;
    const tgtUrlSpans = extractUrlsAndEmails(rawTgt).spans;

    const allowSpaceGroups =
      groupsWithSpaces(sourceLang) || groupsWithSpaces(targetLang);
    const srcNumbers = extractNumbers(
      maskSpansWithSpaces(maskTagsForNumberCheck(rawSrc), srcUrlSpans),
      srcDates.map((d) => [d.start, d.end]),
      allowSpaceGroups
    );
    const tgtNumbers = extractNumbers(
      maskSpansWithSpaces(maskTagsForNumberCheck(rawTgt), tgtUrlSpans),
      tgtDates.map((d) => [d.start, d.end]),
      allowSpaceGroups
    );

    const matchedTgtNumIndices = new Set<number>();
    const missingSrcNums: ExtractedNumber[] = [];

    for (const sn of srcNumbers) {
      const matchIdx = tgtNumbers.findIndex(
        (tn, idx) => !matchedTgtNumIndices.has(idx) && numbersMatch(sn, tn)
      );
      if (matchIdx !== -1) {
        matchedTgtNumIndices.add(matchIdx);
      } else if (!sn.isMonth || /[月월]/.test(rawTgt)) {
        missingSrcNums.push(sn);
      }
    }

    const extraTgtNums = tgtNumbers.filter(
      (tn, idx) =>
        !matchedTgtNumIndices.has(idx) && (!tn.isMonth || /[月월]/.test(rawSrc))
    );

    if (missingSrcNums.length > 0 || extraTgtNums.length > 0) {
      const parts: string[] = [];
      if (missingSrcNums.length > 0) {
        parts.push(
          `Kaynakta geçen ancak hedefte eksik/farklı sayı(lar): ${missingSrcNums
            .map((n) => `"${n.raw}"`)
            .join(', ')}`
        );
      }
      if (extraTgtNums.length > 0) {
        parts.push(
          `Hedefte beklenmeyen/farklı sayı(lar): ${extraTgtNums
            .map((n) => `"${n.raw}"`)
            .join(', ')}`
        );
      }

      let suggestedFix: string | undefined;
      if (missingSrcNums.length === 1 && extraTgtNums.length === 1) {
        const replacement = formatNumberForTarget(
          missingSrcNums[0].raw,
          extraTgtNums[0].raw,
          targetLang
        );
        suggestedFix = replaceAtSpan(
          segment.target,
          extraTgtNums[0].start,
          extraTgtNums[0].end,
          replacement
        );
      }

      pushIssue({
        segmentId: segment.id,
        segmentIndex: segment.index,
        engine: 'deterministic',
        category: 'number_date_mismatch',
        categoryLabel: CATEGORY_LABELS.number_date_mismatch,
        severity: 'critical',
        title: 'Sayı uyuşmazlığı tespit edildi',
        description: `${parts.join('. ')}.`,
        suggestedFix,
      });
    }
    }

    // 3. Length Anomaly Check
    const srcLength = comparableLength(src);
    if (qaSettings.checkLengthAnomaly && srcLength >= 18) {
      const tgtLength = comparableLength(tgt);
      const weighted =
        srcLength !== src.length || tgtLength !== tgt.length
          ? '; Çince, Japonca ve Korece harfler 2–3 sayılır'
          : '';
      const ratio = tgtLength / srcLength;
      const pct = Math.round(ratio * 100);
      const minRatio = qaSettings.minLengthRatioPct / 100;
      const maxRatio = qaSettings.maxLengthRatioPct / 100;

      if (ratio < minRatio) {
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'length_anomaly',
          categoryLabel: CATEGORY_LABELS.length_anomaly,
          severity: 'warning',
          title: 'Hedef metin aşırı kısa',
          description: `Hedef metin, kaynak metnin yalnızca %${pct}'i uzunluğunda (${tgtLength} / ${srcLength} karakter; alt sınır: %${qaSettings.minLengthRatioPct}${weighted}). Atlanmış bilgi veya eksik çeviri olabilir.`,
        });
      } else if (ratio > maxRatio) {
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'length_anomaly',
          categoryLabel: CATEGORY_LABELS.length_anomaly,
          severity: 'warning',
          title: 'Hedef metin aşırı uzun',
          description: `Hedef metin, kaynak metnin %${pct}'i uzunluğunda (${tgtLength} / ${srcLength} karakter; üst sınır: %${qaSettings.maxLengthRatioPct}${weighted}). Gereksiz ekleme veya tekrar bulunabilir.`,
        });
      }
    }

    // 4. Glossary Violation & Forbidden Term Checks (Turkish morphology + softening tolerant)
    if (qaSettings.checkGlossary && activeGlossary.length > 0) {
      const effectiveSrcLang =
        sourceLang ?? (containsTurkishSpecificChars(src) ? 'TR' : 'EN');
      const effectiveTgtLang = targetLang ?? 'TR';

      for (const term of activeGlossary) {
        const srcTrim = term.source.trim();
        const tgtTrim = term.target.trim();
        if (!tgtTrim) continue;

        const hasTarget = matchesGlossaryTermInText(
          tgt,
          tgtTrim,
          effectiveTgtLang
        );

        // 4a. Forbidden Term Check (Critical!)
        if (term.forbidden) {
          const sourceApplies =
            !srcTrim || matchesGlossaryTermInText(src, srcTrim, effectiveSrcLang);
          if (sourceApplies && hasTarget) {
            const noteSuffix = term.note ? ` Not: ${term.note}` : '';
            pushIssue({
              segmentId: segment.id,
              segmentIndex: segment.index,
              engine: 'deterministic',
              category: 'forbidden_term',
              categoryLabel: CATEGORY_LABELS.forbidden_term,
              severity: 'critical',
              title: `Yasaklı terim kullanımı: "${term.target}"`,
              description: `Hedef çeviride [${term.domain}] alanı için yasaklı olarak işaretlenen "${term.target}" ifadesi geçiyor.${noteSuffix}`,
            });
          }
          continue;
        }

        // 4b. Approved Term Compliance Check
        if (
          srcTrim &&
          matchesGlossaryTermInText(src, srcTrim, effectiveSrcLang) &&
          !hasTarget &&
          !hasInflectedTerm(tgt, tgtTrim, effectiveTgtLang)
        ) {
          let suggestedFix: string | undefined;
          const normSrcTerm = normalizeForSearch(srcTrim, effectiveSrcLang);
          if (normSrcTerm) {
            const targetMatches = findNormalizedWordMatches(
              segment.target,
              [normSrcTerm],
              effectiveSrcLang
            );
            if (targetMatches.length > 0) {
              suggestedFix = replaceAtSpan(
                segment.target,
                targetMatches[0].start,
                targetMatches[0].end,
                term.target
              );
            }
          }

          const noteSuffix = term.note ? ` (${term.note})` : '';
          pushIssue({
            segmentId: segment.id,
            segmentIndex: segment.index,
            engine: 'deterministic',
            category: 'glossary_violation',
            categoryLabel: CATEGORY_LABELS.glossary_violation,
            severity: 'warning',
            title: `Terimce ihlali: "${term.source}"`,
            description: `Kaynak metinde "${term.source}" terimi geçiyor; [${term.domain}] terimcesine göre hedefte "${term.target}" karşılığı kullanılmalı ancak bulunamadı.${noteSuffix}`,
            suggestedFix,
          });
        }
      }
    }

    // 4b. Tag Mismatch Check (Missing / Extra placeholders & inline tags)
    if (qaSettings.checkTags) {
    const srcTags = extractTags(src);
    const tgtTags = extractTags(tgt);
    if (srcTags.length > 0 || tgtTags.length > 0) {
      const tgtPool = tgtTags.map((t) => t.tag);
      const missingTags: string[] = [];

      for (const st of srcTags) {
        const foundIdx = tgtPool.indexOf(st.tag);
        if (foundIdx !== -1) {
          tgtPool.splice(foundIdx, 1);
        } else {
          missingTags.push(st.tag);
        }
      }

      const extraTags = tgtPool;
      if (missingTags.length > 0 || extraTags.length > 0) {
        const parts: string[] = [];
        if (missingTags.length > 0) {
          parts.push(
            `Kaynakta olup hedefte eksik etiket(ler): ${missingTags
              .map((t) => `"${t}"`)
              .join(', ')}`
          );
        }
        if (extraTags.length > 0) {
          parts.push(
            `Hedefte fazla/eşleşmeyen etiket(ler): ${extraTags
              .map((t) => `"${t}"`)
              .join(', ')}`
          );
        }

        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'tag_mismatch',
          categoryLabel: CATEGORY_LABELS.tag_mismatch,
          severity: 'critical',
          title:
            missingTags.length > 0 && extraTags.length === 0
              ? `Eksik etiket: ${missingTags.join(', ')}`
              : 'Etiket (Tag) uyuşmazlığı tespit edildi',
          description: `${parts.join('. ')}. Kaynak segmentteki etiket rozetlerine tıklayarak hedefe ekleyebilirsiniz.`,
        });
      }
    }
    }

    // 4c. Subtitle (.srt) Constraints Check
    if (segment.meta?.durationSec !== undefined) {
      const subMetrics = computeSubtitleMetrics(
        tgt,
        segment.meta.durationSec,
        qaSettings.maxSubtitleCps,
        qaSettings.maxSubtitleLineLength
      );
      if (subMetrics.cpsExceeded || subMetrics.lineLengthExceeded) {
        const alerts: string[] = [];
        if (subMetrics.cpsExceeded) {
          alerts.push(
            `okuma hızı ${subMetrics.cps} CPS (limit: ${qaSettings.maxSubtitleCps} CPS)`
          );
        }
        if (subMetrics.lineLengthExceeded) {
          alerts.push(
            `en uzun satır ${subMetrics.maxLineLength} karakter (limit: ${qaSettings.maxSubtitleLineLength} karakter)`
          );
        }
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'subtitle_limit',
          categoryLabel: CATEGORY_LABELS.subtitle_limit,
          severity: 'warning',
          title: 'Altyazı kısıtı aşıldı',
          description: `Altyazı segmentinde ${alerts.join(' ve ')}. Okunabilirlik için metni kısaltın veya satıra bölün.`,
        });
      }
    }

    // 4d. Segment / Project Character Limit Check (tag-stripped character count)
    const effectiveMaxChars = segment.maxChars ?? defaultMaxChars;
    if (
      effectiveMaxChars !== undefined &&
      effectiveMaxChars > 0 &&
      segment.target.trim().length > 0
    ) {
      const cleanLen = countTextCharsWithoutTags(segment.target);
      if (cleanLen > effectiveMaxChars) {
        const overflow = cleanLen - effectiveMaxChars;
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'char_limit_exceeded',
          categoryLabel: CATEGORY_LABELS.char_limit_exceeded,
          severity: 'warning',
          title: `Karakter limiti aşıldı (${cleanLen}/${effectiveMaxChars}, +${overflow})`,
          description: `Hedef metin satır içi etiketler hariç ${cleanLen} karakter; tanımlı ${effectiveMaxChars} karakter limitini ${overflow} karakter aşıyor.`,
        });
      }
    }

    // 4e. URL & Email Mismatch Check (Xbench #6)
    if (qaSettings.checkUrlsAndEmails) {
      const srcItems = extractUrlsAndEmails(src).items;
      const tgtItems = extractUrlsAndEmails(tgt).items;
      if (srcItems.length > 0 || tgtItems.length > 0) {
        const tgtPool = [...tgtItems];
        const missingUrls: string[] = [];
        for (const item of srcItems) {
          const foundIdx = tgtPool.indexOf(item);
          if (foundIdx !== -1) tgtPool.splice(foundIdx, 1);
          else missingUrls.push(item);
        }
        const extraUrls = tgtPool;
        if (missingUrls.length > 0 || extraUrls.length > 0) {
          const detailParts: string[] = [];
          if (missingUrls.length > 0) {
            detailParts.push(
              `Kaynakta olup hedefte eksik/değişmiş: ${missingUrls.join(', ')}`
            );
          }
          if (extraUrls.length > 0) {
            detailParts.push(`Hedefte farklı/ek: ${extraUrls.join(', ')}`);
          }
          pushIssue({
            segmentId: segment.id,
            segmentIndex: segment.index,
            engine: 'deterministic',
            category: 'url_email_mismatch',
            categoryLabel: CATEGORY_LABELS.url_email_mismatch,
            severity: 'critical',
            title:
              missingUrls.length > 0
                ? `URL / E-posta uyuşmazlığı: ${missingUrls[0]}`
                : 'URL / E-posta uyuşmazlığı tespit edildi',
            description: `${detailParts.join('. ')}.`,
          });
        }
      }
    }

    // 4f. Alphanumeric Code Mismatch Check (Xbench #7 — e.g. ERR-404, SKU92A)
    if (qaSettings.checkAlphanumericCodes) {
      const srcCodes = extractAlphanumericCodes(src);
      const tgtCodesLower = new Set(
        extractAlphanumericCodes(tgt).map((c) => c.toLowerCase())
      );
      const missingCodes = srcCodes.filter(
        (code) => !tgtCodesLower.has(code.toLowerCase())
      );
      if (missingCodes.length > 0) {
        const uniqueMissing = Array.from(new Set(missingCodes));
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'alphanumeric_mismatch',
          categoryLabel: CATEGORY_LABELS.alphanumeric_mismatch,
          severity: 'warning',
          title: `Alfasayısal kod uyuşmazlığı: ${uniqueMissing.join(', ')}`,
          description: `Kaynak metindeki teknik/ürün kodu (${uniqueMissing.join(', ')}) hedef metinde eksik veya değiştirilmiş görünüyor.`,
        });
      }
    }

    // 4g. Unpaired Brackets Check (Xbench #8 — (), [], {})
    if (qaSettings.checkUnpairedBrackets) {
      const unpairedBrackets = findUnpairedBrackets(segment.source, segment.target);
      if (unpairedBrackets.length > 0) {
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'unpaired_brackets',
          categoryLabel: CATEGORY_LABELS.unpaired_brackets,
          severity: 'warning',
          title: `Eşleşmemiş parantez: ${unpairedBrackets.join(' ')}`,
          description: `Hedef metinde açma/kapama sayısı uyuşmayan parantez tespit edildi (${unpairedBrackets.join(', ')}).`,
        });
      }
    }

    // 4h. Unpaired Quotes Check (Xbench #9 — "", '', «», “”)
    if (qaSettings.checkUnpairedQuotes) {
      const unpairedQuotes = findUnpairedQuotes(
        segment.source,
        segment.target,
        targetLang
      );
      if (unpairedQuotes.length > 0) {
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'unpaired_quotes',
          categoryLabel: CATEGORY_LABELS.unpaired_quotes,
          severity: 'warning',
          title: `Eşleşmemiş tırnak işareti: ${unpairedQuotes.join(' ')}`,
          description: `Hedef metinde kapatılmamış veya eşleşmemiş tırnak işareti tespit edildi (${unpairedQuotes.join(', ')}).`,
        });
      }
    }

    // 4i. Repeated Consecutive Words Check (Xbench #10 — e.g. "ve ve", "bir bir")
    if (qaSettings.checkRepeatedWords) {
      const repeated = findRepeatedWordInTarget(segment.target, targetLang);
      if (repeated) {
        const fixed =
          segment.target.slice(0, repeated.firstEnd) +
          segment.target.slice(repeated.end);
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'repeated_words',
          categoryLabel: CATEGORY_LABELS.repeated_words,
          severity: 'warning',
          title: `Ardışık tekrarlanan kelime: "${repeated.word} ${repeated.word}"`,
          description: `Hedef metinde "${repeated.word}" kelimesi art arda iki kez yazılmış.`,
          suggestedFix: fixed,
          applyButtonLabel: 'Tekrarı kaldır',
        });
      }
    }

    // 4j. Double Spaces, Stray Leading/Trailing Spaces & Hidden Unicode (Xbench #11)
    if (qaSettings.checkWhitespaceAndUnicode) {
      // Joiners and direction marks belong to right-to-left text
      const isRtlText = hasRtlChars(segment.target);
      const summary = summarizeInvisibleChars(
        isRtlText
          ? segment.target.replace(/[\u200C-\u200F]/g, '\u0640')
          : segment.target
      );
      const srcLeading = /^[ \t]+/.test(segment.source);
      const tgtLeading = /^[ \t]+/.test(segment.target);
      const srcTrailing = /[ \t]+$/.test(segment.source);
      const tgtTrailing = /[ \t]+$/.test(segment.target);
      const strayEdgeSpace =
        (tgtLeading && !srcLeading) || (tgtTrailing && !srcTrailing);

      if (
        summary.doubleSpaces > 0 ||
        summary.zeroWidthCount > 0 ||
        strayEdgeSpace
      ) {
        const reasons: string[] = [];
        if (summary.doubleSpaces > 0) {
          reasons.push(`${summary.doubleSpaces}× çift boşluk`);
        }
        if (strayEdgeSpace) {
          reasons.push('baş/son fazla boşluk');
        }
        if (summary.zeroWidthCount > 0) {
          reasons.push(`${summary.zeroWidthCount}× gizli Unicode karakter`);
        }

        let cleanedTarget = segment.target
          .replace(
            isRtlText
              ? /[\u200B\u2060\uFEFF\u00AD]/g
              : /[\u200B\u200C\u200D\u2060\uFEFF\u00AD\u200E\u200F]/g,
            ''
          )
          .replace(/ {2,}/g, ' ');
        if (tgtLeading && !srcLeading) {
          cleanedTarget = cleanedTarget.replace(/^[ \t]+/, '');
        }
        if (tgtTrailing && !srcTrailing) {
          cleanedTarget = cleanedTarget.replace(/[ \t]+$/, '');
        }

        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'whitespace_unicode',
          categoryLabel: CATEGORY_LABELS.whitespace_unicode,
          severity: 'suggestion',
          title: `Boşluk / gizli karakter: ${reasons.join(', ')}`,
          description: `Hedef metinde biçimlendirme gürültüsü tespit edildi (${reasons.join(', ')}).`,
          suggestedFix: cleanedTarget,
          applyButtonLabel: 'Boşlukları temizle',
        });
      }
    }

    // 4k. Unmatched CamelCase Words (Xbench #14 — optional, default OFF)
    if (qaSettings.checkCamelCase) {
      const srcCamel = extractCamelCaseWords(src);
      const missingCamel = srcCamel.filter(
        (word) => !targetContainsTokenWithInflection(tgt, word, true)
      );
      if (missingCamel.length > 0) {
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'unmatched_camelcase',
          categoryLabel: CATEGORY_LABELS.unmatched_camelcase,
          severity: 'suggestion',
          title: `Karşılıksız CamelCase: ${missingCamel.join(', ')}`,
          description: `Kaynak metindeki CamelCase ürün/teknik adı (${missingCamel.join(', ')}) hedef metinde aynı yazımla bulunamadı.`,
        });
      }
    }

    // 4l. Unmatched ALL-CAPS Acronyms (Xbench #15 — optional, default OFF)
    if (qaSettings.checkAllCaps) {
      const srcCaps = extractAllCapsWords(src);
      const missingCaps = srcCaps.filter(
        (word) => !targetContainsTokenWithInflection(tgt, word, true)
      );
      if (missingCaps.length > 0) {
        pushIssue({
          segmentId: segment.id,
          segmentIndex: segment.index,
          engine: 'deterministic',
          category: 'unmatched_allcaps',
          categoryLabel: CATEGORY_LABELS.unmatched_allcaps,
          severity: 'suggestion',
          title: `Karşılıksız büyük harfli kısaltma: ${missingCaps.join(', ')}`,
          description: `Kaynak metindeki TÜMÜ BÜYÜK HARF kısaltma/kod (${missingCaps.join(', ')}) hedef metinde bulunamadı.`,
        });
      }
    }

    // 4m. Personal & Project Custom Checklist Rules (Xbench #17)
    if (qaSettings.checkChecklist && activeChecklistRules.length > 0) {
      for (const rule of activeChecklistRules) {
        const cs = Boolean(rule.caseSensitive);
        const srcCond = rule.sourcePattern?.trim() ?? '';
        if (
          srcCond &&
          !matchesChecklistPattern(segment.source, srcCond, rule.isRegex, cs)
        ) {
          continue;
        }
        const tgtMatched = matchesChecklistPattern(
          segment.target,
          rule.targetPattern,
          rule.isRegex,
          cs
        );
        const violated =
          rule.mode === 'must_match' ? !tgtMatched : tgtMatched;
        if (violated) {
          const scopeLabel = rule.scope === 'project' ? 'Proje' : 'Genel';
          pushIssue({
            segmentId: segment.id,
            segmentIndex: segment.index,
            engine: 'deterministic',
            category: 'checklist_violation',
            categoryLabel: CATEGORY_LABELS.checklist_violation,
            severity: rule.severity,
            title: `Kontrol listesi (${scopeLabel}): ${rule.name}`,
            description:
              rule.mode === 'must_match'
                ? `Hedef metin beklenen "${rule.targetPattern}" ${
                    rule.isRegex ? '(Regex)' : 'ifadesi'
                  } ile eşleşmiyor.`
                : `Hedef metinde yasaklı/istenmeyen "${rule.targetPattern}" ${
                    rule.isRegex ? '(Regex)' : 'ifadesi'
                  } tespit edildi.`,
          });
        }
      }
    }
  }

  // Spelling, against the built-in offline dictionaries
  if (qaSettings.checkSpelling && opts.spellChecker) {
    issues.push(...runSpellingQa(segments, opts.spellChecker, ignoredFingerprints));
  }

  // 5. ApSIC Xbench-style Inconsistency Checks (Cross-segment)
  if (!qaSettings.checkInconsistency) {
    return issues;
  }
  const translatedSegments = segments.filter(
    (s) => s.source.trim().length > 0 && s.target.trim().length > 0
  );

  // 5a. Source-to-Target Inconsistency: same normalized source -> different normalized targets
  const bySource = new Map<string, Segment[]>();
  for (const seg of translatedSegments) {
    const key = normalizeForInconsistency(seg.source, sourceLang);
    const list = bySource.get(key) ?? [];
    list.push(seg);
    bySource.set(key, list);
  }

  for (const group of bySource.values()) {
    if (group.length < 2) continue;

    const distinctTargets = new Set(
      group.map((s) => normalizeForInconsistency(s.target, targetLang ?? 'TR'))
    );
    if (distinctTargets.size < 2) continue;

    const allIndices = group.map((s) => s.index);
    const conflictTitle = formatConflictingSegmentsLabel(allIndices);

    for (const seg of group) {
      const segNormTarget = normalizeForInconsistency(
        seg.target,
        targetLang ?? 'TR'
      );
      const conflictingPeers = group
        .filter(
          (other) =>
            other.id !== seg.id &&
            normalizeForInconsistency(other.target, targetLang ?? 'TR') !==
              segNormTarget
        )
        .map((other) => ({
          segmentId: other.id,
          segmentIndex: other.index,
          source: other.source,
          target: other.target,
        }));

      if (conflictingPeers.length === 0) continue;

      pushIssue({
        segmentId: seg.id,
        segmentIndex: seg.index,
        engine: 'deterministic',
        category: 'source_to_target_inconsistency',
        categoryLabel: CATEGORY_LABELS.source_to_target_inconsistency,
        severity: 'warning',
        title: conflictTitle,
        description:
          'Aynı kaynak metin farklı segmentlerde farklı şekillerde çevrilmiş. Tutarlılığı sağlamak için diğer segmentteki çeviriyi bu segmente uygulayabilirsiniz.',
        suggestedFix: conflictingPeers[0].target,
        applyButtonLabel: 'Diğer segmentteki çeviriyi buraya uygula',
        conflictingSegments: conflictingPeers,
      });
    }
  }

  // 5b. Target-to-Source Inconsistency: different normalized sources -> same normalized target
  const byTarget = new Map<string, Segment[]>();
  for (const seg of translatedSegments) {
    const key = normalizeForInconsistency(seg.target, targetLang ?? 'TR');
    const list = byTarget.get(key) ?? [];
    list.push(seg);
    byTarget.set(key, list);
  }

  for (const group of byTarget.values()) {
    if (group.length < 2) continue;

    const distinctSources = new Set(
      group.map((s) => normalizeForInconsistency(s.source, sourceLang))
    );
    if (distinctSources.size < 2) continue;

    const allIndices = group.map((s) => s.index);
    const conflictTitle = formatConflictingSegmentsLabel(allIndices);

    for (const seg of group) {
      const segNormSource = normalizeForInconsistency(seg.source, sourceLang);
      const conflictingPeers = group
        .filter(
          (other) =>
            other.id !== seg.id &&
            normalizeForInconsistency(other.source, sourceLang) !==
              segNormSource
        )
        .map((other) => ({
          segmentId: other.id,
          segmentIndex: other.index,
          source: other.source,
          target: other.target,
        }));

      if (conflictingPeers.length === 0) continue;

      pushIssue({
        segmentId: seg.id,
        segmentIndex: seg.index,
        engine: 'deterministic',
        category: 'target_to_source_inconsistency',
        categoryLabel: CATEGORY_LABELS.target_to_source_inconsistency,
        severity: 'warning',
        title: conflictTitle,
        description:
          'Kaynak metinde farklı anlamlara sahip segmentler hedef metinde birebir aynı şekilde çevrilmiş. Anlam ayrımını korumak için çelişen segmentleri inceleyin.',
        conflictingSegments: conflictingPeers,
      });
    }
  }

  return issues;
}
