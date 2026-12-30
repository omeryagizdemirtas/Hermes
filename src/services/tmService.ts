import { invoke } from '@tauri-apps/api/core';
import {
  matchesTmLangPair,
  toTmLang,
  type TmEntry,
  type TmMatch,
  type TmUpsertInput,
} from '../types/qa';
import {
  containsTurkishSpecificChars,
  normalizeForSearch,
} from '../utils/textNorm';
import { computeTmDiffParts } from '../utils/wordDiff';

const TM_STORAGE_KEY = 'hermes_tm_fallback_v1';

interface StoredTmEntry extends TmEntry {
  source_norm: string;
  target_norm?: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isSqliteTmBackend(): boolean {
  return isTauriRuntime();
}

export function getTmBackendLabel(): 'SQLite (WAL + FTS5)' | 'localStorage' {
  return isTauriRuntime() ? 'SQLite (WAL + FTS5)' : 'localStorage';
}

export function resolveFallbackLang(text: string, lang?: string, fallback = 'en'): string {
  const trimmed = lang?.trim();
  if (trimmed) return trimmed;
  return containsTurkishSpecificChars(text) ? 'tr' : fallback;
}

export function normalizeTmText(text: string, lang?: string, fallback = 'en'): string {
  return normalizeForSearch(text, resolveFallbackLang(text, lang, fallback));
}

/** One entry per sentence AND language pair. */
function tmUniqueKey(
  sourceNorm: string,
  sourceLang?: string,
  targetLang?: string
): string {
  return [sourceNorm, toTmLang(sourceLang), toTmLang(targetLang)].join('\u001f');
}

function entryKey(entry: StoredTmEntry): string {
  return tmUniqueKey(entry.source_norm, entry.source_lang, entry.target_lang);
}

function loadLocalEntries(): StoredTmEntry[] {
  try {
    const raw = localStorage.getItem(TM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredTmEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalEntries(entries: StoredTmEntry[]): void {
  try {
    localStorage.setItem(TM_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    throw new Error(
      'Tarayıcı depolama alanı dolu veya erişilemiyor (localStorage).'
    );
  }
}

function levenshteinBounded(
  a: string[],
  b: string[],
  maxDist: number
): number | null {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return null;
  if (m === 0) return n <= maxDist ? n : null;
  if (n === 0) return m <= maxDist ? m : null;

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1).fill(0);

  for (let i = 0; i < m; i++) {
    curr[0] = i + 1;
    let rowMin = curr[0];
    for (let j = 0; j < n; j++) {
      const cost = a[i] === b[j] ? 0 : 1;
      const val = Math.min(prev[j + 1] + 1, curr[j] + 1, prev[j] + cost);
      curr[j + 1] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return null;
    [prev, curr] = [curr, prev];
  }

  return prev[n] <= maxDist ? prev[n] : null;
}

export function tokenizeWords(norm: string): string[] {
  return norm.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
}

function wordSorensenDice(aWords: string[], bWords: string[]): number {
  if (aWords.length === 0 && bWords.length === 0) return 1;
  if (aWords.length === 0 || bWords.length === 0) return 0;

  const counts = new Map<string, number>();
  for (const w of aWords) {
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }

  let intersection = 0;
  for (const w of bWords) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      counts.set(w, c - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (aWords.length + bWords.length);
}

export function computeSimilarityScore(
  queryNorm: string,
  qChars: string[],
  qWords: string[],
  candidateNorm: string,
  minScore: number
): number {
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 100;

  const cChars = Array.from(candidateNorm);
  const maxLen = Math.max(qChars.length, cChars.length);
  const minLen = Math.min(qChars.length, cChars.length);

  if (maxLen === 0) return 0;
  const lenRatio = minLen / maxLen;
  if (lenRatio < 0.35) return 0;

  const minRequiredBlended = Math.max(0, minScore - 0.5);
  if ((0.65 * lenRatio + 0.35) * 100 < minRequiredBlended) {
    return 0;
  }

  const diceSim = wordSorensenDice(qWords, tokenizeWords(candidateNorm));
  if ((0.65 * lenRatio + 0.35 * diceSim) * 100 < minRequiredBlended) {
    return 0;
  }

  const minCharSim = Math.max(
    0,
    (minRequiredBlended / 100 - 0.35 * diceSim) / 0.65
  );
  if (minCharSim > 1) return 0;

  const maxDist = Math.floor((1 - minCharSim) * maxLen + 1e-9);
  const dist = levenshteinBounded(qChars, cChars, maxDist);
  if (dist === null) return 0;

  const charSim = 1 - dist / maxLen;
  const blended = Math.round((0.65 * charSim + 0.35 * diceSim) * 100);
  return Math.max(0, Math.min(99, blended));
}

function stripNorm(entry: StoredTmEntry): TmEntry {
  return {
    id: entry.id,
    source_text: entry.source_text,
    target_text: entry.target_text,
    project_name: entry.project_name,
    created_at: entry.created_at,
    updated_at: entry.updated_at,
    source_lang: entry.source_lang ?? '',
    target_lang: entry.target_lang ?? '',
  };
}

export async function upsertTmEntry(
  sourceText: string,
  targetText: string,
  projectName: string,
  sourceLang?: string,
  targetLang?: string
): Promise<TmEntry | null> {
  const src = sourceText.trim();
  const tgt = targetText.trim();
  if (!src || !tgt) return null;

  if (isTauriRuntime()) {
    return invoke<TmEntry>('tm_upsert', {
      sourceText: src,
      targetText: tgt,
      projectName,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const entries = loadLocalEntries();
  const norm = normalizeTmText(src, sourceLang, 'en');
  const tgtNorm = normalizeTmText(tgt, targetLang, 'tr');
  const now = Date.now();
  const existingIdx = entries.findIndex(
    (e) => entryKey(e) === tmUniqueKey(norm, sourceLang, targetLang)
  );

  if (existingIdx !== -1) {
    const updated: StoredTmEntry = {
      ...entries[existingIdx],
      source_text: src,
      source_norm: norm,
      target_text: tgt,
      target_norm: tgtNorm,
      project_name: projectName,
      updated_at: now,
    };
    entries[existingIdx] = updated;
    saveLocalEntries(entries);
    return stripNorm(updated);
  }

  const nextId =
    entries.length > 0 ? entries.reduce((mx, e) => Math.max(mx, e.id), 0) + 1 : 1;
  const created: StoredTmEntry = {
    id: nextId,
    source_text: src,
    source_norm: norm,
    target_text: tgt,
    target_norm: tgtNorm,
    project_name: projectName,
    created_at: now,
    updated_at: now,
    source_lang: toTmLang(sourceLang),
    target_lang: toTmLang(targetLang),
  };
  entries.push(created);
  saveLocalEntries(entries);
  return stripNorm(created);
}

export async function bulkUpsertTmEntries(
  items: TmUpsertInput[],
  sourceLang?: string,
  targetLang?: string
): Promise<number> {
  const valid = items
    .map((item) => ({
      source_text: item.source_text.trim(),
      target_text: item.target_text.trim(),
      project_name: item.project_name.trim() || 'TMX İçe Aktarım',
      source_lang: item.source_lang ?? sourceLang,
      target_lang: item.target_lang ?? targetLang,
    }))
    .filter(
      (item) => item.source_text.length > 0 && item.target_text.length > 0
    );

  if (valid.length === 0) return 0;

  if (isTauriRuntime()) {
    return invoke<number>('tm_bulk_upsert', {
      entries: valid,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const entries = loadLocalEntries();
  let nextId =
    entries.length > 0 ? entries.reduce((mx, e) => Math.max(mx, e.id), 0) + 1 : 1;
  const byKey = new Map<string, number>();
  entries.forEach((e, idx) => byKey.set(entryKey(e), idx));
  const now = Date.now();

  for (const item of valid) {
    const norm = normalizeTmText(item.source_text, item.source_lang, 'en');
    const tgtNorm = normalizeTmText(item.target_text, item.target_lang, 'tr');
    const key = tmUniqueKey(norm, item.source_lang, item.target_lang);
    const existingIdx = byKey.get(key);
    if (existingIdx !== undefined) {
      entries[existingIdx] = {
        ...entries[existingIdx],
        source_text: item.source_text,
        source_norm: norm,
        target_text: item.target_text,
        target_norm: tgtNorm,
        project_name: item.project_name,
        updated_at: now,
      };
    } else {
      byKey.set(key, entries.length);
      entries.push({
        id: nextId++,
        source_text: item.source_text,
        source_norm: norm,
        target_text: item.target_text,
        target_norm: tgtNorm,
        project_name: item.project_name,
        created_at: now,
        updated_at: now,
        source_lang: toTmLang(item.source_lang),
        target_lang: toTmLang(item.target_lang),
      });
    }
  }

  saveLocalEntries(entries);
  return valid.length;
}

export async function searchTmFuzzy(
  query: string,
  minScore = 50,
  limit = 10,
  sourceLang?: string,
  targetLang?: string
): Promise<TmMatch[]> {
  const effLang = resolveFallbackLang(query, sourceLang, 'en');
  const queryNorm = normalizeForSearch(query, effLang);
  if (!queryNorm) return [];

  if (isTauriRuntime()) {
    return invoke<TmMatch[]>('tm_fuzzy_search', {
      query,
      minScore,
      limit,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const entries = loadLocalEntries().filter((e) =>
    matchesTmLangPair(e, sourceLang, targetLang)
  );
  const qChars = Array.from(queryNorm);
  const qWords = tokenizeWords(queryNorm);
  const matches: TmMatch[] = [];

  for (const entry of entries) {
    const candNorm = normalizeForSearch(entry.source_text, effLang);
    const score = computeSimilarityScore(
      queryNorm,
      qChars,
      qWords,
      candNorm,
      minScore
    );
    if (score >= minScore) {
      matches.push({
        ...stripNorm(entry),
        score,
        diff: computeTmDiffParts(query, entry.source_text, effLang),
      });
    }
  }

  matches.sort((a, b) => b.score - a.score || b.updated_at - a.updated_at);
  return matches.slice(0, limit);
}

export async function batchBestTmScores(
  queries: string[],
  minScore = 60,
  sourceLang?: string,
  targetLang?: string
): Promise<number[]> {
  if (queries.length === 0) return [];

  if (isTauriRuntime()) {
    return invoke<number[]>('tm_batch_best_scores', {
      queries,
      minScore,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const entries = loadLocalEntries().filter((e) =>
    matchesTmLangPair(e, sourceLang, targetLang)
  );
  if (entries.length === 0) {
    return queries.map(() => 0);
  }

  const norms = entries.map((e) =>
    normalizeTmText(e.source_text, sourceLang, 'en')
  );
  const exactSet = new Set(norms);
  const memo = new Map<string, number>();

  return queries.map((q) => {
    const qNorm = normalizeTmText(q, sourceLang, 'en');
    if (!qNorm) return 0;
    const cached = memo.get(qNorm);
    if (cached !== undefined) return cached;

    if (exactSet.has(qNorm)) {
      const s = 100 >= minScore ? 100 : 0;
      memo.set(qNorm, s);
      return s;
    }

    const qChars = Array.from(qNorm);
    const qWords = tokenizeWords(qNorm);
    let best = 0;
    for (const cand of norms) {
      const dynamicMin = Math.max(minScore, best + 1);
      const s = computeSimilarityScore(qNorm, qChars, qWords, cand, dynamicMin);
      if (s > best) {
        best = s;
        if (best >= 99) break;
      }
    }
    memo.set(qNorm, best);
    return best;
  });
}

/** Longest run of words both lists share, and how many words they share at all. */
function sharedWords(a: string[], b: string[]): { run: number; count: number } {
  let run = 0;
  let row = new Array<number>(b.length + 1).fill(0);
  for (const word of a) {
    const next = new Array<number>(b.length + 1).fill(0);
    b.forEach((other, j) => {
      if (word !== other) return;
      next[j + 1] = row[j] + 1;
      run = Math.max(run, next[j + 1]);
    });
    row = next;
  }
  const known = new Set(b);
  return { run, count: new Set(a.filter((w) => known.has(w))).size };
}

/** TM entries that share a phrase with the source, however different the rest is. */
export async function searchTmSubsegments(
  source: string,
  limit = 30,
  sourceLang?: string,
  targetLang?: string
): Promise<TmEntry[]> {
  if (!source.trim()) return [];
  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_subsegment_search', {
      source,
      limit,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const effLang = resolveFallbackLang(source, sourceLang, 'en');
  const words = tokenizeWords(normalizeForSearch(source, effLang));
  return loadLocalEntries()
    .filter((e) => matchesTmLangPair(e, sourceLang, targetLang))
    .map((entry) => ({
      entry,
      ...sharedWords(words, tokenizeWords(normalizeForSearch(entry.source_text, effLang))),
    }))
    .filter(({ run, count }) => run >= 2 || (words.length === 1 && count === 1))
    .sort(
      (a, b) =>
        b.run - a.run ||
        b.count - a.count ||
        b.entry.updated_at - a.entry.updated_at
    )
    .slice(0, limit)
    .map(({ entry }) => stripNorm(entry));
}

export async function searchTmConcordance(
  query: string,
  limit = 50,
  sourceLang?: string,
  targetLang?: string
): Promise<TmEntry[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_concordance_search', {
      query: trimmed,
      limit,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const srcNeedle = normalizeTmText(trimmed, sourceLang, 'en');
  const tgtNeedle = normalizeTmText(trimmed, targetLang, 'tr');
  if (!srcNeedle && !tgtNeedle) return [];

  const entries = loadLocalEntries()
    .filter((e) => matchesTmLangPair(e, sourceLang, targetLang))
    .sort((a, b) => b.updated_at - a.updated_at);

  const results: TmEntry[] = [];
  for (const entry of entries) {
    const srcNorm = normalizeTmText(entry.source_text, sourceLang, 'en');
    const tgtNorm = normalizeTmText(entry.target_text, targetLang, 'tr');
    if (
      (srcNeedle && (srcNorm.includes(srcNeedle) || tgtNorm.includes(srcNeedle))) ||
      (tgtNeedle && (srcNorm.includes(tgtNeedle) || tgtNorm.includes(tgtNeedle)))
    ) {
      results.push(stripNorm(entry));
      if (results.length >= limit) break;
    }
  }
  return results;
}

export async function listAllTmEntries(): Promise<TmEntry[]> {
  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_list_all');
  }
  return loadLocalEntries()
    .slice()
    .sort((a, b) => b.updated_at - a.updated_at)
    .map(stripNorm);
}

export async function getTmCount(): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>('tm_count');
  }
  return loadLocalEntries().length;
}

export async function deleteTmEntry(id: number): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('tm_delete', { id });
  }
  const entries = loadLocalEntries();
  const next = entries.filter((e) => e.id !== id);
  if (next.length === entries.length) return false;
  saveLocalEntries(next);
  return true;
}
