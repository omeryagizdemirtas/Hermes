import { invoke } from '@tauri-apps/api/core';
import { matchesTmLangPair, toTmLang, type TmDiffPart } from '../types/qa';
import { splitWords } from '../utils/scripts';
import { normalizeForSearch } from '../utils/textNorm';
import { computeTmDiffParts } from '../utils/wordDiff';
import {
  computeSimilarityScore,
  isTauriRuntime,
  normalizeTmText,
  resolveFallbackLang,
} from './tmService';

export interface LiveDocPair {
  source_text: string;
  target_text: string;
}

export interface LiveDoc {
  id: number;
  name: string;
  source_lang: string;
  target_lang: string;
  pair_count: number;
  created_at: number;
  /** Only projects linked to this memory see the document; without one, all do. */
  memory_id?: number | null;
}

/** A sentence pair found in a reference document, with its neighbours. */
export interface LiveDocMatch extends LiveDocPair {
  id: number;
  document_id: number;
  document_name: string;
  /** 0-based place in the document. */
  position: number;
  previous?: LiveDocPair | null;
  next?: LiveDocPair | null;
  /** 0 for concordance results. */
  score: number;
  diff: TmDiffPart[];
}

export interface NewLiveDoc {
  name: string;
  sourceLang: string;
  targetLang: string;
  memoryId: number | null;
  pairs: LiveDocPair[];
}

/** Whether a project linked to the given memories may use the document. */
export function isDocVisible(
  doc: Pick<LiveDoc, 'memory_id'>,
  memoryIds: readonly number[]
): boolean {
  return doc.memory_id == null || memoryIds.includes(doc.memory_id);
}

/* Browser preview only: the desktop app keeps the corpus in SQLite. */
const STORAGE_KEY = 'hermes_livedocs_fallback_v1';

interface StoredDoc extends LiveDoc {
  pairs: LiveDocPair[];
}

function loadDocs(): StoredDoc[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as StoredDoc[]) : [];
  } catch {
    return [];
  }
}

function saveDocs(docs: StoredDoc[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(docs));
  } catch {
    throw new Error('Tarayıcı depolama alanı dolu veya erişilemiyor (localStorage).');
  }
}

/** Newest document first, like the SQLite store. */
function docsForPair(sourceLang?: string, targetLang?: string): StoredDoc[] {
  return loadDocs()
    .filter((d) => matchesTmLangPair(d, sourceLang, targetLang))
    .sort((a, b) => b.id - a.id);
}

function toMatch(
  doc: StoredDoc,
  position: number,
  score: number,
  diff: TmDiffPart[]
): LiveDocMatch {
  return {
    ...doc.pairs[position],
    id: doc.id * 1_000_000 + position,
    document_id: doc.id,
    document_name: doc.name,
    position,
    previous: doc.pairs[position - 1] ?? null,
    next: doc.pairs[position + 1] ?? null,
    score,
    diff,
  };
}

export async function addLiveDoc(doc: NewLiveDoc): Promise<LiveDoc> {
  if (isTauriRuntime()) return invoke<LiveDoc>('livedocs_add_document', { ...doc });

  const pairs = doc.pairs.filter((p) => p.source_text.trim() && p.target_text.trim());
  const name = doc.name.trim();
  if (!name) throw new Error('Belge adı boş olamaz.');
  if (pairs.length === 0) throw new Error('Kaydedilecek tam çift yok.');
  const docs = loadDocs();
  const saved: LiveDoc = {
    id: docs.reduce((max, d) => Math.max(max, d.id), 0) + 1,
    name,
    source_lang: toTmLang(doc.sourceLang),
    target_lang: toTmLang(doc.targetLang),
    pair_count: pairs.length,
    created_at: Date.now(),
    memory_id: doc.memoryId,
  };
  saveDocs([...docs, { ...saved, pairs }]);
  return saved;
}

export async function listLiveDocs(): Promise<LiveDoc[]> {
  if (isTauriRuntime()) return invoke<LiveDoc[]>('livedocs_list_documents');
  return docsForPair().map(({ pairs: _pairs, ...doc }) => doc);
}

export async function setLiveDocMemory(
  documentId: number,
  memoryId: number | null
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<boolean>('livedocs_set_document_memory', { documentId, memoryId });
    return;
  }
  saveDocs(
    loadDocs().map((d) => (d.id === documentId ? { ...d, memory_id: memoryId } : d))
  );
}

export async function getLiveDocPairs(documentId: number): Promise<LiveDocPair[]> {
  if (isTauriRuntime()) {
    return invoke<LiveDocPair[]>('livedocs_document_pairs', { documentId });
  }
  return loadDocs().find((d) => d.id === documentId)?.pairs ?? [];
}

export async function deleteLiveDoc(documentId: number): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('livedocs_delete_document', { documentId });
  }
  const docs = loadDocs();
  const kept = docs.filter((d) => d.id !== documentId);
  saveDocs(kept);
  return kept.length < docs.length;
}

/** Sentences like this one, from the reference documents the memories give access to. */
export async function searchLiveDocs(
  memoryIds: readonly number[],
  query: string,
  minScore: number,
  limit: number,
  sourceLang: string,
  targetLang: string
): Promise<LiveDocMatch[]> {
  if (!query.trim()) return [];
  if (isTauriRuntime()) {
    return invoke<LiveDocMatch[]>('livedocs_search', {
      memoryIds,
      query,
      minScore,
      limit,
      sourceLang,
      targetLang,
    });
  }

  const lang = resolveFallbackLang(query, sourceLang);
  const norm = normalizeForSearch(query, lang);
  if (!norm) return [];
  const chars = Array.from(norm);
  const words = splitWords(norm);
  const matches: LiveDocMatch[] = [];
  for (const doc of docsForPair(sourceLang, targetLang)) {
    if (!isDocVisible(doc, memoryIds)) continue;
    doc.pairs.forEach((pair, position) => {
      const candidate = normalizeForSearch(pair.source_text, lang);
      const score = computeSimilarityScore(norm, chars, words, candidate, minScore);
      if (score < minScore) return;
      const diff = computeTmDiffParts(query, pair.source_text, lang);
      matches.push(toMatch(doc, position, score, diff));
    });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Sentences that contain the text, on either side. */
export async function searchLiveDocsConcordance(
  memoryIds: readonly number[],
  query: string,
  limit: number,
  sourceLang: string,
  targetLang: string
): Promise<LiveDocMatch[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  if (isTauriRuntime()) {
    return invoke<LiveDocMatch[]>('livedocs_concordance', {
      memoryIds,
      query: trimmed,
      limit,
      sourceLang,
      targetLang,
    });
  }

  const inSource = normalizeTmText(trimmed, sourceLang);
  const inTarget = normalizeTmText(trimmed, targetLang);
  const results: LiveDocMatch[] = [];
  for (const doc of docsForPair(sourceLang, targetLang)) {
    if (!isDocVisible(doc, memoryIds)) continue;
    for (let i = 0; i < doc.pairs.length && results.length < limit; i++) {
      const pair = doc.pairs[i];
      if (
        normalizeTmText(pair.source_text, sourceLang).includes(inSource) ||
        normalizeTmText(pair.target_text, targetLang).includes(inTarget)
      ) {
        results.push(toMatch(doc, i, 0, []));
      }
    }
  }
  return results;
}
