import { invoke } from '@tauri-apps/api/core';
import {
  matchesTmLangPair,
  toTmLang,
  type TmEntry,
  type TmMemory,
  type TmMatch,
  type TmUpsertInput,
} from '../types/qa';
import {
  containsTurkishSpecificChars,
  normalizeForSearch,
} from '../utils/textNorm';
import { splitWords } from '../utils/scripts';
import { GENERAL_MEMORY_ID } from '../utils/tmMemories';
import { computeTmDiffParts } from '../utils/wordDiff';

const TM_STORAGE_KEY = 'hermes_tm_fallback_v1';
const TM_MEMORIES_KEY = 'hermes_tm_memories_v1';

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

/** One entry per memory, sentence AND language pair. */
function tmUniqueKey(
  memoryId: number,
  sourceNorm: string,
  sourceLang?: string,
  targetLang?: string
): string {
  return [memoryId, sourceNorm, toTmLang(sourceLang), toTmLang(targetLang)].join('\u001f');
}

function memoryOf(entry: TmEntry): number {
  return entry.memory_id ?? GENERAL_MEMORY_ID;
}

/** Entries the given memories hold. There is no "all": a caller must name them. */
function loadScope(memoryIds: readonly number[]): StoredTmEntry[] {
  return loadLocalEntries().filter((e) => memoryIds.includes(memoryOf(e)));
}

function entryKey(entry: StoredTmEntry): string {
  return tmUniqueKey(memoryOf(entry), entry.source_norm, entry.source_lang, entry.target_lang);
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

  const diceSim = wordSorensenDice(qWords, splitWords(candidateNorm));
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
    memory_id: memoryOf(entry),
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
  memoryId: number,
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
      memoryId,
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
    (e) => entryKey(e) === tmUniqueKey(memoryId, norm, sourceLang, targetLang)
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
    memory_id: memoryId,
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
  memoryId: number,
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
      memoryId,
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
    const key = tmUniqueKey(memoryId, norm, item.source_lang, item.target_lang);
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
        memory_id: memoryId,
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
  memoryIds: readonly number[],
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
      memoryIds,
      query,
      minScore,
      limit,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const entries = loadScope(memoryIds).filter((e) =>
    matchesTmLangPair(e, sourceLang, targetLang)
  );
  const qChars = Array.from(queryNorm);
  const qWords = splitWords(queryNorm);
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

  // At equal scores the project's own memory comes first, then its references in order
  matches.sort(
    (a, b) =>
      b.score - a.score ||
      memoryIds.indexOf(memoryOf(a)) - memoryIds.indexOf(memoryOf(b)) ||
      b.updated_at - a.updated_at
  );
  // The same pair in two memories is one suggestion
  const seen = new Set<string>();
  return matches
    .filter((m) => {
      const pair = `${m.source_text}\u001f${m.target_text}`;
      return !seen.has(pair) && Boolean(seen.add(pair));
    })
    .slice(0, limit);
}

export async function batchBestTmScores(
  memoryIds: readonly number[],
  queries: string[],
  minScore = 60,
  sourceLang?: string,
  targetLang?: string
): Promise<number[]> {
  if (queries.length === 0) return [];

  if (isTauriRuntime()) {
    return invoke<number[]>('tm_batch_best_scores', {
      memoryIds,
      queries,
      minScore,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const entries = loadScope(memoryIds).filter((e) =>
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
    const qWords = splitWords(qNorm);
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
  memoryIds: readonly number[],
  source: string,
  limit = 30,
  sourceLang?: string,
  targetLang?: string
): Promise<TmEntry[]> {
  if (!source.trim()) return [];
  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_subsegment_search', {
      memoryIds,
      source,
      limit,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const effLang = resolveFallbackLang(source, sourceLang, 'en');
  const words = splitWords(normalizeForSearch(source, effLang));
  return loadScope(memoryIds)
    .filter((e) => matchesTmLangPair(e, sourceLang, targetLang))
    .map((entry) => ({
      entry,
      ...sharedWords(words, splitWords(normalizeForSearch(entry.source_text, effLang))),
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
  memoryIds: readonly number[],
  query: string,
  limit = 50,
  sourceLang?: string,
  targetLang?: string
): Promise<TmEntry[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_concordance_search', {
      memoryIds,
      query: trimmed,
      limit,
      sourceLang: sourceLang ?? null,
      targetLang: targetLang ?? null,
    });
  }

  const srcNeedle = normalizeTmText(trimmed, sourceLang, 'en');
  const tgtNeedle = normalizeTmText(trimmed, targetLang, 'tr');
  if (!srcNeedle && !tgtNeedle) return [];

  const entries = loadScope(memoryIds)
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

export async function listTmEntries(memoryIds: readonly number[]): Promise<TmEntry[]> {
  if (isTauriRuntime()) {
    return invoke<TmEntry[]>('tm_list_all', { memoryIds });
  }
  return loadScope(memoryIds)
    .sort((a, b) => b.updated_at - a.updated_at)
    .map(stripNorm);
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

// --- Memories ---------------------------------------------------------------

type StoredMemory = Pick<TmMemory, 'id' | 'name'>;

function loadLocalMemories(): StoredMemory[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TM_MEMORIES_KEY) ?? '');
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as StoredMemory[];
  } catch {
    // Nothing stored yet
  }
  return [{ id: GENERAL_MEMORY_ID, name: 'Genel' }];
}

function saveLocalMemories(memories: StoredMemory[]): void {
  localStorage.setItem(TM_MEMORIES_KEY, JSON.stringify(memories));
}

function checkMemoryName(raw: string, ownId?: number): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name || Array.from(name).length > 80) {
    throw new Error('Bellek adı 1–80 karakter olmalı.');
  }
  const wanted = normalizeForSearch(name, 'tr');
  if (
    loadLocalMemories().some(
      (m) => m.id !== ownId && normalizeForSearch(m.name, 'tr') === wanted
    )
  ) {
    throw new Error(`“${name}” adında bir bellek zaten var.`);
  }
  return name;
}

export async function listTmMemories(): Promise<TmMemory[]> {
  if (isTauriRuntime()) return invoke<TmMemory[]>('tm_list_memories');
  const entries = loadLocalEntries();
  return loadLocalMemories().map((m) => ({
    ...m,
    entry_count: entries.filter((e) => memoryOf(e) === m.id).length,
  }));
}

export async function createTmMemory(name: string): Promise<TmMemory> {
  if (isTauriRuntime()) return invoke<TmMemory>('tm_create_memory', { name });
  // Never reuses the ID of a deleted memory that a project may still refer to
  const memory = { id: Date.now(), name: checkMemoryName(name) };
  saveLocalMemories([...loadLocalMemories(), memory]);
  return { ...memory, entry_count: 0 };
}

export async function renameTmMemory(id: number, name: string): Promise<void> {
  if (isTauriRuntime()) return invoke('tm_rename_memory', { id, name });
  const checked = checkMemoryName(name, id);
  saveLocalMemories(
    loadLocalMemories().map((m) => (m.id === id ? { ...m, name: checked } : m))
  );
}

/**
 * Puts the Trados memories of a package into one new memory, which the later files
 * have the last word in. Null when they hold nothing in these languages.
 */
export async function importPackagedMemories(
  wantedName: string,
  files: readonly { fileName: string; read: () => Promise<Uint8Array> }[],
  sourceLang: string,
  targetLang: string
): Promise<{ memory: TmMemory | null; failed: { fileName: string; message: string }[] }> {
  const taken = new Set(
    (await listTmMemories()).map((m) => normalizeForSearch(m.name, 'tr'))
  );
  const base = Array.from(wantedName.trim()).slice(0, 70).join('').trim();
  let name = base;
  // Two packages may share a name without being for the same client
  for (let n = 2; taken.has(normalizeForSearch(name, 'tr')); n++) name = `${base} (${n})`;

  const memory = await createTmMemory(name);
  const failed: { fileName: string; message: string }[] = [];
  for (const file of files) {
    try {
      await invoke<number>('tm_import_sdltm', await file.read(), {
        headers: {
          'memory-id': String(memory.id),
          'source-lang': sourceLang,
          'target-lang': targetLang,
        },
      });
    } catch (err) {
      failed.push({
        fileName: file.fileName,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  const filled = (await listTmMemories()).find((m) => m.id === memory.id);
  if (filled && filled.entry_count > 0) return { memory: filled, failed };
  await deleteTmMemory(memory.id);
  return { memory: null, failed };
}

/** Deletes the memory with all its entries. */
export async function deleteTmMemory(id: number): Promise<void> {
  if (isTauriRuntime()) return invoke('tm_delete_memory', { id });
  if (id === GENERAL_MEMORY_ID) throw new Error('Genel bellek silinemez.');
  saveLocalEntries(loadLocalEntries().filter((e) => memoryOf(e) !== id));
  saveLocalMemories(loadLocalMemories().filter((m) => m.id !== id));
}

/**
 * Moves the entries that came from the given projects. Where the other memory already
 * has the sentence, the most recent translation stays.
 */
export async function moveTmEntries(
  from: number,
  to: number,
  projectNames: readonly string[]
): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>('tm_move_entries', { from, to, projectNames });
  }
  if (from === to) return 0;
  const byKey = new Map<string, StoredTmEntry>();
  let moved = 0;
  for (const entry of loadLocalEntries()) {
    const isMoving = memoryOf(entry) === from && projectNames.includes(entry.project_name);
    if (isMoving) moved++;
    const next = isMoving ? { ...entry, memory_id: to } : entry;
    const other = byKey.get(entryKey(next));
    if (!other || next.updated_at >= other.updated_at) byKey.set(entryKey(next), next);
  }
  saveLocalEntries([...byKey.values()]);
  return moved;
}
