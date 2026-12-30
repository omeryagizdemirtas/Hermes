import { parseAtomicTags } from './atomicTags';
import {
  extractActiveToken,
  extractSourcePlaceables,
  type CompiledAutoSuggestGlossary,
} from './autoSuggest';
import { findNormalizedWordMatches, normalizeForSearch } from './textNorm';

/** A piece of a TM translation that belongs to a piece of the current source. */
export interface TmPhrase {
  text: string;
  score: number;
}

export type PredictionKind = 'term' | 'phrase' | 'placeable';

export interface Prediction {
  /** What is missing after the caret; accepting inserts exactly this. */
  suffix: string;
  kind: PredictionKind;
}

interface Candidate {
  text: string;
  folded: string;
  kind: 'term' | 'phrase';
  score: number;
}

export interface PredictionIndex {
  source: string;
  lang: string;
  candidates: Candidate[];
  placeables: { text: string; isTag: boolean }[];
}

interface TmPair {
  source_text: string;
  target_text: string;
}

const MAX_ENTRIES = 30; // one bit each in a 32-bit mask
const MAX_PHRASE_WORDS = 6;
const MAX_SOURCE_NGRAM = 4;
const MAX_PHRASES = 250;
/** How many typed words before the caret can select a phrase. */
const MAX_CONTEXT_WORDS = 5;
/** How strongly a target phrase must follow a source phrase across TM entries. */
const MIN_ALIGNMENT = 0.65;
/** One entry alone is trusted only if most of its source is in this segment. */
const MIN_SINGLE_ENTRY_COVERAGE = 0.7;

const WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** Lower-cases without changing the length, so offsets stay valid. */
export function foldKeepingLength(text: string, lang: string): string {
  const locale = /^tr/i.test(lang) ? 'tr' : lang || 'en';
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const lower = ch === 'İ' ? 'i' : ch.toLocaleLowerCase(locale);
    out += lower.length === 1 ? lower : ch;
  }
  return out;
}

function popCount(mask: number): number {
  let m = mask;
  let n = 0;
  while (m) {
    m &= m - 1;
    n++;
  }
  return n;
}

/** Runs of words with nothing but a space between them; tags end a run. */
function wordRuns(text: string): { start: number; end: number }[][] {
  const tags = parseAtomicTags(text);
  const runs: { start: number; end: number }[][] = [];
  let previousEnd = -1;
  for (const m of text.matchAll(WORD_RE)) {
    const start = m.index;
    const end = start + m[0].length;
    if (tags.some((t) => start < t.end && end > t.start)) {
      previousEnd = -1;
      continue;
    }
    const joins =
      previousEnd >= 0 && /^[ \u00a0]$/.test(text.slice(previousEnd, start));
    if (joins) runs[runs.length - 1].push({ start, end });
    else runs.push([{ start, end }]);
    previousEnd = end;
  }
  return runs;
}

function normalizedWords(text: string, lang: string): string[] {
  return normalizeForSearch(text, lang)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Finds which parts of similar TM translations belong to this source, without a
 * word aligner: a target phrase that shows up in the same entries as a source
 * phrase is very likely its translation.
 */
export function extractTmPhrases(
  source: string,
  entries: readonly TmPair[],
  sourceLang: string,
  targetLang: string
): TmPhrase[] {
  const sourceWords = normalizedWords(source, sourceLang);
  if (sourceWords.length === 0 || entries.length === 0) return [];
  const used = entries.slice(0, MAX_ENTRIES);

  // Which entries contain each 1–4 word piece of the source
  const padded = used.map(
    (e) => ` ${normalizedWords(e.source_text, sourceLang).join(' ')} `
  );
  const sourceMasks = new Set<number>();
  for (let n = 1; n <= MAX_SOURCE_NGRAM; n++) {
    for (let i = 0; i + n <= sourceWords.length; i++) {
      const gram = sourceWords.slice(i, i + n).join(' ');
      if (n === 1 && gram.length < 4) continue;
      let mask = 0;
      padded.forEach((text, e) => {
        if (text.includes(` ${gram} `)) mask |= 1 << e;
      });
      if (popCount(mask) > 1) sourceMasks.add(mask);
    }
  }

  const sourceWordSet = new Set(sourceWords);
  const coverage = padded.map((text) => {
    const words = text.trim().split(' ');
    return words.filter((w) => sourceWordSet.has(w)).length / words.length;
  });

  // Every 1–6 word piece of the translations, and the entries it appears in
  const grams = new Map<string, { text: string; mask: number; words: number }>();
  used.forEach((entry, e) => {
    const folded = foldKeepingLength(entry.target_text, targetLang);
    for (const run of wordRuns(entry.target_text)) {
      for (let i = 0; i < run.length; i++) {
        for (let n = 1; n <= MAX_PHRASE_WORDS && i + n <= run.length; n++) {
          const from = run[i].start;
          const to = run[i + n - 1].end;
          if (n === 1 && to - from < 5) continue;
          const key = folded.slice(from, to);
          const known = grams.get(key);
          if (known) known.mask |= 1 << e;
          else {
            grams.set(key, {
              text: entry.target_text.slice(from, to),
              mask: 1 << e,
              words: n,
            });
          }
        }
      }
    }
  });

  const phrases: (TmPhrase & { key: string; mask: number })[] = [];
  for (const [key, { text, mask, words }] of grams) {
    const support = popCount(mask);
    let score = 0;
    if (support > 1) {
      for (const sourceMask of sourceMasks) {
        const shared = popCount(mask & sourceMask);
        if (shared < 2) continue;
        const dice = (2 * shared) / (support + popCount(sourceMask));
        if (dice >= MIN_ALIGNMENT) score = Math.max(score, 1 + dice);
      }
    }
    if (score === 0) {
      const best = Math.max(
        ...coverage.map((c, e) => (mask & (1 << e) ? c : 0))
      );
      if (best >= MIN_SINGLE_ENTRY_COVERAGE) score = best;
    }
    if (score > 0) {
      phrases.push({ text, key, mask, score: score + words * 0.02 });
    }
  }

  // "güç" says nothing that "güç kaynağı" does not, if both come from the same entries
  const longer = new Set<string>();
  for (const { key, mask } of phrases) {
    const cut = key.search(/[ \u00a0][^ \u00a0]*$/);
    if (cut > 0) longer.add(`${mask}:${key.slice(0, cut)}`);
  }
  return phrases
    .filter((p) => !longer.has(`${p.mask}:${p.key}`))
    .sort((a, b) => b.score - a.score || b.text.length - a.text.length)
    .slice(0, MAX_PHRASES)
    .map(({ text, score }) => ({ text, score }));
}

/** Everything that can be predicted for one segment; built once, not per keystroke. */
export function buildPredictionIndex(
  source: string,
  targetLang: string,
  glossary: CompiledAutoSuggestGlossary | null,
  phrases: readonly TmPhrase[]
): PredictionIndex {
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  const add = (text: string, kind: Candidate['kind'], score: number) => {
    const folded = foldKeepingLength(text, targetLang);
    if (seen.has(folded)) return;
    seen.add(folded);
    candidates.push({ text, folded, kind, score });
  };

  if (glossary && glossary.uniqueSources.length > 0) {
    for (const hit of findNormalizedWordMatches(
      source,
      glossary.uniqueSources,
      glossary.sourceLang
    )) {
      for (const { targetTrim } of glossary.bySourceLower.get(hit.normalizedTerm) ?? []) {
        add(targetTrim, 'term', 3);
      }
    }
  }
  for (const phrase of phrases) add(phrase.text, 'phrase', phrase.score);

  return {
    source,
    lang: targetLang,
    candidates,
    placeables: extractSourcePlaceables(source).map((p) => ({
      text: p.text,
      isTag: p.category === 'tag',
    })),
  };
}

function countOf(text: string, needle: string): number {
  return needle ? text.split(needle).length - 1 : 0;
}

function predictPlaceable(
  index: PredictionIndex,
  target: string,
  caret: number
): string | null {
  const { prefix, start } = extractActiveToken(target, caret);
  if (!/^[\d%$€£₺{<[]/.test(prefix)) return null;
  const others = `${target.slice(0, start)} ${target.slice(caret)}`;
  const hit = index.placeables.find(
    (p) =>
      p.text.length > prefix.length &&
      p.text.startsWith(prefix) &&
      countOf(others, p.text) <
        index.placeables.filter((q) => q.text === p.text).length
  );
  return hit ? hit.text.slice(prefix.length) : null;
}

/** The completion to show after the caret, or null. Runs on every keystroke. */
export function predictCompletion(
  index: PredictionIndex | null,
  target: string,
  caret: number
): Prediction | null {
  if (!index || caret <= 0 || caret > target.length) return null;
  // Only at the end of a word
  if (/^[\p{L}\p{N}]/u.test(target.slice(caret))) return null;

  const tags = parseAtomicTags(target, { referenceSource: index.source });
  if (tags.some((t) => t.start < caret && caret < t.end)) return null;

  const placeable = predictPlaceable(index, target, caret);
  if (placeable) return { suffix: placeable, kind: 'placeable' };

  // Context never reaches back over a tag, a line break or punctuation
  const lastTagEnd = tags.reduce((end, t) => (t.end <= caret ? t.end : end), 0);
  const before = target.slice(lastTagEnd, caret);
  const run = /(?:[\p{L}\p{N}'’-]+[ \u00a0])*[\p{L}\p{N}'’-]*$/u.exec(before)?.[0] ?? '';
  if (!run.trim()) return null;

  const foldedTarget = foldKeepingLength(target, index.lang);
  const starts = [...run.matchAll(/[\p{L}\p{N}'’-]+/gu)]
    .map((m) => m.index)
    .slice(-MAX_CONTEXT_WORDS);

  for (const [i, start] of starts.entries()) {
    const typed = run.slice(start);
    const isPartialWord = i === starts.length - 1 && !/\s$/.test(typed);
    if (typed.trim().length < (isPartialWord ? 2 : 3)) continue;

    const from = caret - typed.length;
    const foldedTyped = foldedTarget.slice(from, caret);
    let best: Candidate | null = null;
    for (const c of index.candidates) {
      if (best && c.score <= best.score) continue;
      if (c.folded.length < foldedTyped.length + 2) continue;
      if (!c.folded.startsWith(foldedTyped)) continue;
      // Already translated somewhere else in the segment, or right after the caret
      if (foldedTarget.includes(c.folded)) continue;
      best = c;
    }
    if (best) {
      const suffix = best.text.slice(typed.length);
      const isUpper =
        /\p{Lu}.*\p{Lu}/u.test(typed) &&
        typed === typed.toLocaleUpperCase(index.lang);
      return {
        suffix: isUpper ? suffix.toLocaleUpperCase(index.lang) : suffix,
        kind: best.kind,
      };
    }
  }
  return null;
}
