export type AtomicTagKind =
  | 'markup_open'
  | 'markup_close'
  | 'markup_self'
  | 'docx_open'
  | 'docx_close'
  | 'placeholder'
  | 'printf'
  | 'escape'
  | 'icu_open'
  | 'icu_branch'
  | 'icu_close'
  | 'icu_format';

export interface AtomicTagToken {
  raw: string;
  start: number;
  end: number;
  kind: AtomicTagKind;
  /** Compact chip label used when Compact Tag Mode (`<1>`) is enabled. */
  compactLabel: string;
  /** Tag name for HTML/XLIFF tags (e.g. `g`, `b`, `x`, `ph`, `pc`). */
  tagName?: string;
  /** Assigned paired/standalone number for markup/DOCX tags (e.g. `1`, `2`). */
  tagNumber?: number;
}

const ICU_BRANCH_TYPES = new Set(['plural', 'select', 'selectordinal']);
const ICU_SIMPLE_TYPES = new Set([
  'number',
  'date',
  'time',
  'spellout',
  'ordinal',
  'duration',
]);

// Matches inline tags & placeholders inside plain/editable text segments:
// 1. DOCX paired/reference tags: [1], [/1], [h1], [/h1], [fn1], [en1]
// 2. Template literals: ${var}, ${user.name}
// 3. Double-brace placeholders: {{count}}, {{ user.name }}
// 4. Single-brace placeholders: {username}, {0}, {user.name}
// 5. HTML / XML / XLIFF tags: <g id="1">, </g>, <x id="2"/>, <ph .../>, <pc ...>, </pc>, <b>, <br/>
// 6. Printf specifiers: %s, %1$s, %d, %.2f (avoids Turkish percentages like %20)
// 7. Literal escape sequences: \n, \t
const INLINE_NON_ICU_REGEX =
  /(\[(?:\/?(?:h)?\d+|(?:fn|en)\d+)\])|(\$\{[a-zA-Z0-9_.-]+\})|(\{\{[^{}]+\}\})|(\{[a-zA-Z0-9_.-]+\})|(<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*?)?\s*\/?>)|(%(?:\d+\$)?(?:\.\d+)?[sdifuxXoegc])|(\\[nt])/g;

interface RawSpan {
  raw: string;
  start: number;
  end: number;
  kind: AtomicTagKind;
  tagName?: string;
  explicitNum?: number;
  compactHint?: string;
}

function skipWs(text: string, pos: number, limit: number): number {
  let i = pos;
  while (i < limit && /\s/.test(text[i])) i++;
  return i;
}

/**
 * Finds the matching `}` for an opening `{` at `openBracePos`, accounting for
 * nested braces and ICU single-quoted escapes (`'{'`). Returns -1 if unclosed.
 */
function findMatchingBrace(
  text: string,
  openBracePos: number,
  limit: number
): number {
  let depth = 0;
  let inQuote = false;
  for (let i = openBracePos; i < limit; i++) {
    const ch = text[i];
    if (ch === "'") {
      if (i + 1 < limit && text[i + 1] === "'") {
        i++; // escaped apostrophe ''
        continue;
      }
      if (
        !inQuote &&
        i + 1 < limit &&
        (text[i + 1] === '{' || text[i + 1] === '}' || text[i + 1] === '#')
      ) {
        inQuote = true;
        continue;
      }
      if (inQuote) {
        inQuote = false;
        continue;
      }
    }
    if (inQuote) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Attempts to parse an ICU MessageFormat construct starting at `openPos` (`{`).
 * - For `plural` / `select` / `selectordinal`: emits locked atomic spans for
 *   `{count, plural, =0 {`, subsequent branch headers (`one {`, `other {`),
 *   and closing `}` braces while recursively scanning each branch body so the
 *   translator can freely edit human text (with nested tags still atomic!).
 * - For simple ICU formatters (`{price, number, currency}`): emits a single
 *   atomic `icu_format` span.
 * Returns the index immediately after the closing `}`, or -1 if not valid ICU.
 */
function tryParseIcuBlock(
  text: string,
  openPos: number,
  limit: number,
  out: RawSpan[]
): number {
  if (text[openPos] !== '{') return -1;
  // Ignore double-brace placeholders like {{count}}
  if (openPos + 1 < limit && text[openPos + 1] === '{') return -1;

  const closePos = findMatchingBrace(text, openPos, limit);
  if (closePos === -1) return -1;

  // Inspect header inside `{varName, type, ...}`
  const headerSlice = text.slice(openPos + 1, closePos);
  const headerMatch = headerSlice.match(
    /^\s*([a-zA-Z0-9_.-]+)\s*,\s*(plural|select|selectordinal|number|date|time|spellout|ordinal|duration)\b/
  );
  if (!headerMatch) return -1;

  const varName = headerMatch[1];
  const icuType = headerMatch[2];

  // Simple ICU formatter (no human-editable sub-branches): whole expression is atomic
  if (ICU_SIMPLE_TYPES.has(icuType)) {
    const raw = text.slice(openPos, closePos + 1);
    out.push({
      raw,
      start: openPos,
      end: closePos + 1,
      kind: 'icu_format',
      compactHint: raw.length <= 20 ? raw : `{${varName}: ${icuType}}`,
    });
    return closePos + 1;
  }

  if (!ICU_BRANCH_TYPES.has(icuType)) return -1;

  // Locate comma after icuType
  const afterTypeLocal = headerMatch[0].length;
  let cursor = openPos + 1 + afterTypeLocal;
  cursor = skipWs(text, cursor, closePos);
  if (cursor >= closePos || text[cursor] !== ',') return -1;
  cursor++; // consume ','
  cursor = skipWs(text, cursor, closePos);

  // Optional `offset:N` for plural/selectordinal
  const offsetMatch = text
    .slice(cursor, closePos)
    .match(/^offset\s*:\s*-?\d+\s+/);
  if (offsetMatch) {
    cursor += offsetMatch[0].length;
    cursor = skipWs(text, cursor, closePos);
  }

  // Parse 1+ branches: `<selector> { <human text> }`
  const branches: Array<{
    selectorStart: number;
    selector: string;
    bodyOpenBrace: number;
    bodyCloseBrace: number;
  }> = [];

  let scan = cursor;
  while (scan < closePos) {
    scan = skipWs(text, scan, closePos);
    if (scan >= closePos) break;

    const selMatch = text
      .slice(scan, closePos)
      .match(/^(=-?\d+|[a-zA-Z0-9_.-]+)\s*\{/);
    if (!selMatch) {
      return -1; // malformed ICU block -> do not swallow text
    }

    const selector = selMatch[1];
    const bodyOpenBrace = scan + selMatch[0].length - 1;
    const bodyCloseBrace = findMatchingBrace(text, bodyOpenBrace, closePos);
    if (bodyCloseBrace === -1 || bodyCloseBrace >= closePos) {
      return -1;
    }

    branches.push({
      selectorStart: scan,
      selector,
      bodyOpenBrace,
      bodyCloseBrace,
    });

    scan = bodyCloseBrace + 1;
  }

  if (branches.length === 0) return -1;

  // Emit locked structural spans & recurse into each branch body
  const first = branches[0];
  const openRaw = text.slice(openPos, first.bodyOpenBrace + 1);
  out.push({
    raw: openRaw,
    start: openPos,
    end: first.bodyOpenBrace + 1,
    kind: 'icu_open',
    compactHint: `{${varName}, ${icuType}: ${first.selector} {`,
  });

  // Scan inside first branch body
  scanRange(text, first.bodyOpenBrace + 1, first.bodyCloseBrace, out);

  // Close first branch
  out.push({
    raw: '}',
    start: first.bodyCloseBrace,
    end: first.bodyCloseBrace + 1,
    kind: 'icu_close',
    compactHint: '}',
  });

  // Remaining branches
  for (let b = 1; b < branches.length; b++) {
    const br = branches[b];
    const branchHeaderRaw = text.slice(br.selectorStart, br.bodyOpenBrace + 1);
    out.push({
      raw: branchHeaderRaw,
      start: br.selectorStart,
      end: br.bodyOpenBrace + 1,
      kind: 'icu_branch',
      compactHint: `${br.selector} {`,
    });

    scanRange(text, br.bodyOpenBrace + 1, br.bodyCloseBrace, out);

    out.push({
      raw: '}',
      start: br.bodyCloseBrace,
      end: br.bodyCloseBrace + 1,
      kind: 'icu_close',
      compactHint: '}',
    });
  }

  // Final outer ICU closing brace
  out.push({
    raw: '}',
    start: closePos,
    end: closePos + 1,
    kind: 'icu_close',
    compactHint: '}',
  });

  return closePos + 1;
}

function classifyMarkupSpan(raw: string, start: number, end: number): RawSpan {
  const isClosing = raw.startsWith('</');
  const isSelfClosing = !isClosing && /\/\s*>$/.test(raw);
  const nameMatch = raw.match(/^<\/?([a-zA-Z][a-zA-Z0-9-]*)/);
  const tagName = (nameMatch?.[1] ?? '').toLowerCase();

  // Extract explicit numeric id attribute if present (e.g. <g id="1">, <x id="2"/>, <ph id="3"/>)
  const idMatch = raw.match(/\bid\s*=\s*["'](\d+)["']/i);
  const explicitNum = idMatch ? Number.parseInt(idMatch[1], 10) : undefined;

  const kind: AtomicTagKind = isClosing
    ? 'markup_close'
    : isSelfClosing
      ? 'markup_self'
      : 'markup_open';

  return { raw, start, end, kind, tagName, explicitNum };
}

function scanNonIcuSegment(
  text: string,
  from: number,
  to: number,
  out: RawSpan[]
): void {
  if (to <= from) return;
  const slice = text.slice(from, to);
  const regex = new RegExp(INLINE_NON_ICU_REGEX.source, 'g');

  for (const m of slice.matchAll(regex)) {
    const start = from + (m.index ?? 0);
    const raw = m[0];
    const end = start + raw.length;

    if (m[1]) {
      const isNoteRef = /^\[(?:fn|en)\d+\]$/.test(raw);
      if (isNoteRef) {
        out.push({
          raw,
          start,
          end,
          kind: 'placeholder',
          compactHint: raw,
        });
      } else {
        const isClose = raw.startsWith('[/');
        const isHyperlink = /^\[\/?h\d+\]$/.test(raw);
        const num = Number.parseInt(raw.replace(/[^\d]/g, ''), 10);
        out.push({
          raw,
          start,
          end,
          kind: isClose ? 'docx_close' : 'docx_open',
          tagName: isHyperlink ? 'docx-link' : 'docx',
          explicitNum: Number.isFinite(num) ? num : undefined,
          compactHint: isHyperlink ? raw : undefined,
        });
      }
    } else if (m[2] || m[3] || m[4]) {
      out.push({
        raw,
        start,
        end,
        kind: 'placeholder',
        compactHint: raw,
      });
    } else if (m[5]) {
      out.push(classifyMarkupSpan(raw, start, end));
    } else if (m[6]) {
      out.push({
        raw,
        start,
        end,
        kind: 'printf',
        compactHint: raw,
      });
    } else if (m[7]) {
      out.push({
        raw,
        start,
        end,
        kind: 'escape',
        compactHint: raw,
      });
    }
  }
}

/**
 * Recursively scans `[from, to)` for ICU MessageFormat blocks first, then
 * parses all HTML/XLIFF/DOCX/placeholder/printf/escape tags inside the
 * non-ICU text stretches.
 */
function scanRange(
  text: string,
  from: number,
  to: number,
  out: RawSpan[]
): void {
  let cursor = from;
  let plainStart = from;

  while (cursor < to) {
    if (text[cursor] === '{') {
      const icuEnd = tryParseIcuBlock(text, cursor, to, out);
      if (icuEnd !== -1) {
        if (cursor > plainStart) {
          // Insert inline tags that appeared BEFORE the ICU block
          const preSpans: RawSpan[] = [];
          scanNonIcuSegment(text, plainStart, cursor, preSpans);
          if (preSpans.length > 0) {
            out.push(...preSpans);
          }
        }
        cursor = icuEnd;
        plainStart = icuEnd;
        continue;
      }
    }
    cursor++;
  }

  if (to > plainStart) {
    scanNonIcuSegment(text, plainStart, to, out);
  }
}

/**
 * Trados PerfectMatch copies a translation from an older file and gives its tags new
 * random IDs: `<g id="5">` becomes `<g id="pm7d570a0a-…">`.
 */
const PERFECT_MATCH_TAG = /^<([a-z][a-z0-9-]*)\s[^<>]*?\bid=["']pm[0-9a-f]{8}-[0-9a-f-]{27}["'][^<>]*?(\/?)>$/i;

/**
 * Pairs the tags of a translation with those of its source, whatever their order.
 * `renamed` maps PerfectMatch tags to the source tags they stand for; those are only
 * taken from what no other tag of the translation matches.
 */
export function matchTags(
  source: readonly string[],
  target: readonly string[]
): { missing: number[]; extra: number[]; renamed: Map<number, number> } {
  const free = new Map<string, number[]>();
  target.forEach((raw, i) => free.set(raw, [...(free.get(raw) ?? []), i]));
  const missing: number[] = [];
  source.forEach((raw, i) => {
    if (free.get(raw)?.shift() === undefined) missing.push(i);
  });

  const renamed = new Map<number, number>();
  const extra = [...free.values()].flat().sort((a, b) => a - b);
  const unknown = extra.filter((i) => {
    const copied = PERFECT_MATCH_TAG.exec(target[i]);
    if (!copied) return true;
    const at = missing.findIndex((s) => {
      const own = /^<([a-z][a-z0-9-]*)\b[^<>]*?(\/?)>$/i.exec(source[s]);
      return own !== null && own[1] === copied[1] && own[2] === copied[2];
    });
    if (at === -1) return true;
    renamed.set(i, missing[at]);
    missing.splice(at, 1);
    return false;
  });
  return { missing, extra: unknown, renamed };
}

interface SourceTagNumbering {
  /** Opening and self-closing tags in order, with their numbers. */
  opening: { raw: string; num: number }[];
  /** Queue of assigned numbers per raw opening/self-closing tag string. */
  byRaw: Map<string, number[]>;
  /** Fallback number per raw tag string (when target has extra copies). */
  fallbackByRaw: Map<string, number>;
  /** Highest number used in source so extra target tags don't collide. */
  maxNumber: number;
}

function assignCompactLabels(
  rawSpans: RawSpan[],
  sourceNumbering?: SourceTagNumbering
): { tokens: AtomicTagToken[]; numbering: SourceTagNumbering } {
  // Ensure strict ascending offset order
  const sorted = rawSpans
    .slice()
    .sort((a, b) => a.start - b.start || a.end - b.end);

  // Deduplicate/remove any accidental overlapping ranges
  const clean: RawSpan[] = [];
  let lastEnd = -1;
  for (const sp of sorted) {
    if (sp.start >= lastEnd && sp.end > sp.start) {
      clean.push(sp);
      lastEnd = sp.end;
    }
  }

  const usedNumbers = new Set<number>();
  // Reserve explicit numeric IDs first so auto-numbering skips them
  for (const sp of clean) {
    if (
      sp.explicitNum !== undefined &&
      (sp.kind === 'markup_open' ||
        sp.kind === 'markup_self' ||
        sp.kind === 'docx_open')
    ) {
      usedNumbers.add(sp.explicitNum);
    }
  }

  const sourceQueues = new Map<string, number[]>();
  if (sourceNumbering) {
    for (const [k, q] of sourceNumbering.byRaw.entries()) {
      sourceQueues.set(k, [...q]);
      for (const n of q) usedNumbers.add(n);
    }
  }

  // A renamed tag shows the number of the source tag it stands for
  const renamedNums = new Map<RawSpan, number>();
  if (sourceNumbering) {
    const { opening } = sourceNumbering;
    const own = clean.filter((sp) => sp.kind === 'markup_open' || sp.kind === 'markup_self');
    const { renamed } = matchTags(
      opening.map((t) => t.raw),
      own.map((sp) => sp.raw)
    );
    for (const [i, s] of renamed) renamedNums.set(own[i], opening[s].num);
  }

  let nextAutoNum = sourceNumbering ? sourceNumbering.maxNumber + 1 : 1;
  const allocateNum = (sp: RawSpan): number => {
    if (sp.explicitNum !== undefined) {
      usedNumbers.add(sp.explicitNum);
      return sp.explicitNum;
    }
    const renamedNum = renamedNums.get(sp);
    if (renamedNum !== undefined) return renamedNum;
    if (sourceNumbering) {
      const q = sourceQueues.get(sp.raw);
      if (q && q.length > 0) {
        return q.shift()!;
      }
      const fb = sourceNumbering.fallbackByRaw.get(sp.raw);
      if (fb !== undefined) return fb;
    }
    while (usedNumbers.has(nextAutoNum)) nextAutoNum++;
    const assigned = nextAutoNum++;
    usedNumbers.add(assigned);
    return assigned;
  };

  const openStack: Array<{ tagName: string; num: number }> = [];
  const opening: SourceTagNumbering['opening'] = [];
  const recordedByRaw = new Map<string, number[]>();
  const fallbackByRaw = new Map<string, number>();
  let maxNumber = sourceNumbering?.maxNumber ?? 0;

  const recordNum = (raw: string, num: number) => {
    opening.push({ raw, num });
    const arr = recordedByRaw.get(raw);
    if (arr) arr.push(num);
    else recordedByRaw.set(raw, [num]);
    if (!fallbackByRaw.has(raw)) fallbackByRaw.set(raw, num);
    if (num > maxNumber) maxNumber = num;
  };

  const tokens: AtomicTagToken[] = clean.map((sp) => {
    if (sp.kind === 'docx_open') {
      const num = sp.explicitNum ?? allocateNum(sp);
      recordNum(sp.raw, num);
      return {
        raw: sp.raw,
        start: sp.start,
        end: sp.end,
        kind: sp.kind,
        tagName: sp.tagName,
        tagNumber: num,
        compactLabel: String(num),
      };
    }

    if (sp.kind === 'docx_close') {
      const num = sp.explicitNum;
      return {
        raw: sp.raw,
        start: sp.start,
        end: sp.end,
        kind: sp.kind,
        tagName: sp.tagName,
        tagNumber: num,
        compactLabel: num !== undefined ? `/${num}` : sp.raw,
      };
    }

    if (sp.kind === 'markup_open') {
      const num = allocateNum(sp);
      recordNum(sp.raw, num);
      openStack.push({ tagName: sp.tagName ?? '', num });
      return {
        raw: sp.raw,
        start: sp.start,
        end: sp.end,
        kind: sp.kind,
        tagName: sp.tagName,
        tagNumber: num,
        compactLabel: String(num),
      };
    }

    if (sp.kind === 'markup_self') {
      const num = allocateNum(sp);
      recordNum(sp.raw, num);
      return {
        raw: sp.raw,
        start: sp.start,
        end: sp.end,
        kind: sp.kind,
        tagName: sp.tagName,
        tagNumber: num,
        compactLabel: `${num}/`,
      };
    }

    if (sp.kind === 'markup_close') {
      const name = sp.tagName ?? '';
      let matchedNum: number | undefined;
      for (let i = openStack.length - 1; i >= 0; i--) {
        if (openStack[i].tagName === name) {
          matchedNum = openStack[i].num;
          openStack.splice(i, 1);
          break;
        }
      }
      return {
        raw: sp.raw,
        start: sp.start,
        end: sp.end,
        kind: sp.kind,
        tagName: name,
        tagNumber: matchedNum,
        compactLabel:
          matchedNum !== undefined ? `/${matchedNum}` : `/${name || 'tag'}`,
      };
    }

    // Placeholders, printf, escapes, ICU headers/branches/closes
    return {
      raw: sp.raw,
      start: sp.start,
      end: sp.end,
      kind: sp.kind,
      compactLabel: sp.compactHint ?? sp.raw,
    };
  });

  return {
    tokens,
    numbering: {
      opening,
      byRaw: recordedByRaw,
      fallbackByRaw,
      maxNumber,
    },
  };
}

export interface ParseAtomicTagsOptions {
  /**
   * Optional source text used to keep compact tag numbering (`1`, `/1`, `2/`)
   * synchronized between the source and target columns even when tags are
   * reordered in the target translation.
   */
  referenceSource?: string;
}

/**
 * Parses all atomic inline tags, software placeholders (`{username}`, `{{count}}`,
 * `${var}`, `%1$s`), DOCX tags (`[1]`), and ICU MessageFormat structural tokens
 * (`{count, plural, =0 {`, `one {`, `other {`, `}`) with exact UTF-16 offsets
 * and compact CAT numbering (`<g id="1">` → `1`, `</g>` → `/1`, `<x id="2"/>` → `2/`).
 */
export function parseAtomicTags(
  text: string,
  options?: ParseAtomicTagsOptions
): AtomicTagToken[] {
  if (!text) return [];

  let sourceNumbering: SourceTagNumbering | undefined;
  if (options?.referenceSource) {
    const srcRaw: RawSpan[] = [];
    scanRange(options.referenceSource, 0, options.referenceSource.length, srcRaw);
    sourceNumbering = assignCompactLabels(srcRaw).numbering;
  }

  const rawSpans: RawSpan[] = [];
  scanRange(text, 0, text.length, rawSpans);
  if (rawSpans.length === 0) return [];

  return assignCompactLabels(rawSpans, sourceNumbering).tokens;
}

/**
 * Returns a Set of indices (into `parseAtomicTags(source)`) representing source
 * tags that are still missing in `target` (order-preserving, duplicate-aware).
 */
export function getMissingSourceTagIndices(
  source: string,
  target: string
): Set<number> {
  const sourceTokens = parseAtomicTags(source);
  if (sourceTokens.length === 0) return new Set();
  const { missing } = matchTags(
    sourceTokens.map((t) => t.raw),
    parseAtomicTags(target).map((t) => t.raw)
  );
  return new Set(missing);
}

/**
 * Returns the raw text of the first atomic tag present in `source` whose
 * occurrence count in `target` is still lower than in `source`.
 */
export function findNextMissingAtomicTag(
  source: string,
  target: string
): string | null {
  const sourceTokens = parseAtomicTags(source);
  if (sourceTokens.length === 0) return null;

  const missingIndices = getMissingSourceTagIndices(source, target);
  if (missingIndices.size === 0) return null;

  for (let i = 0; i < sourceTokens.length; i++) {
    if (missingIndices.has(i)) {
      return sourceTokens[i].raw;
    }
  }
  return null;
}

/**
 * Returns CSS theme token classes for rendering an atomic tag chip consistently
 * across Studio Light & Classic Dark themes (both inside CodeMirror widgets and
 * passive / source DOM chips).
 */
export function getAtomicTagChipClasses(
  kind: AtomicTagKind,
  isMissing = false
): string {
  if (isMissing) {
    return 'border-danger-solid bg-danger-soft text-danger-fg ring-1 ring-danger-border hover:bg-danger-soft-hover';
  }
  switch (kind) {
    case 'docx_open':
    case 'docx_close':
      return 'border-cyan-border bg-cyan-soft text-cyan-fg hover:bg-cyan-soft-hover';
    case 'markup_open':
    case 'markup_close':
    case 'markup_self':
      return 'border-fuchsia-border bg-fuchsia-soft text-fuchsia-fg hover:bg-fuchsia-soft-hover';
    case 'placeholder':
      return 'border-warning-border bg-warning-soft text-warning-fg hover:bg-warning-soft-hover';
    case 'printf':
      return 'border-orange-border bg-orange-soft text-orange-fg hover:bg-orange-soft-hover';
    case 'escape':
      return 'border-info-border bg-info-soft text-info-fg hover:bg-info-soft-hover';
    case 'icu_open':
    case 'icu_branch':
    case 'icu_close':
    case 'icu_format':
      return 'border-accent-border bg-accent-soft text-accent-fg hover:bg-accent-soft-hover';
  }
}
