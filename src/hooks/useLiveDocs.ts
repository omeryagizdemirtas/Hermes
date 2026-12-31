import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addLiveDoc,
  deleteLiveDoc,
  isDocVisible,
  listLiveDocs,
  searchLiveDocs,
  searchLiveDocsConcordance,
  setLiveDocMemory,
  type LiveDoc,
  type LiveDocMatch,
} from '../services/liveDocsService';
import type { LanguageCode, Segment } from '../types/qa';
import {
  editAlignment,
  isCompletePair,
  type AlignEdit,
  type AlignRow,
} from '../utils/liveAlign';
import type { NotifyFn } from './useAppSettings';

/** An alignment that is being checked and is not saved yet. */
export interface AlignmentDraft {
  name: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  /** `null` = every project. */
  memoryId: number | null;
  rows: AlignRow[];
  /** Earlier states, for undo. */
  history: AlignRow[][];
}

const MAX_UNDO = 100;

interface UseLiveDocsOptions {
  activeSegment: Segment | null;
  concordanceQuery: string;
  /** Memories the active project is linked to. */
  memoryIds: readonly number[];
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  showToast: NotifyFn;
}

const messageOf = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : typeof err === 'string' && err ? err : fallback;

/** Runs a search a little after the last change and drops outdated answers. */
function useDebouncedMatches(
  search: (() => Promise<LiveDocMatch[]>) | null,
  delayMs: number
): LiveDocMatch[] {
  const [matches, setMatches] = useState<LiveDocMatch[]>([]);
  useEffect(() => {
    if (!search) {
      setMatches([]);
      return;
    }
    let cancelled = false;
    const show = (found: LiveDocMatch[]) => {
      if (!cancelled) setMatches(found);
    };
    const timer = setTimeout(() => void search().then(show, () => show([])), delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, delayMs]);
  return matches;
}

/** The reference corpus: documents, matches for the editor, and the open alignment. */
export function useLiveDocs({
  activeSegment,
  concordanceQuery,
  memoryIds,
  sourceLang,
  targetLang,
  showToast,
}: UseLiveDocsOptions) {
  const [documents, setDocuments] = useState<LiveDoc[]>([]);
  // Lives here so that a look at the editor does not lose the corrections
  const [draft, setDraft] = useState<AlignmentDraft | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDocuments(await listLiveDocs());
    } catch (err) {
      showToast(messageOf(err, 'LiveDocs belgeleri okunamadı.'), 'error');
    }
  }, [showToast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Whether the active project has any reference document at all. */
  const hasVisible = useMemo(
    () => documents.some((d) => isDocVisible(d, memoryIds)),
    [documents, memoryIds]
  );

  // `documents` changes with the corpus, so results follow it
  const source = hasVisible ? (activeSegment?.source.trim() ?? '') : '';
  const searchSegment = useCallback(
    () => searchLiveDocs(memoryIds, source, 50, 5, sourceLang, targetLang),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [memoryIds, source, sourceLang, targetLang, documents]
  );
  const matches = useDebouncedMatches(source ? searchSegment : null, 75);

  const query = hasVisible ? concordanceQuery.trim() : '';
  const searchQuery = useCallback(
    () => searchLiveDocsConcordance(memoryIds, query, 50, sourceLang, targetLang),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [memoryIds, query, sourceLang, targetLang, documents]
  );
  const concordance = useDebouncedMatches(query ? searchQuery : null, 100);

  const editDraft = useCallback((edit: AlignEdit) => {
    setDraft((d) => {
      if (!d) return d;
      const rows = editAlignment(d.rows, edit);
      if (rows === d.rows) return d;
      return { ...d, rows, history: [...d.history.slice(-MAX_UNDO + 1), d.rows] };
    });
  }, []);

  const undoDraftEdit = useCallback(() => {
    setDraft((d) =>
      d && d.history.length > 0
        ? { ...d, rows: d.history[d.history.length - 1], history: d.history.slice(0, -1) }
        : d
    );
  }, []);

  /** Returns whether the document was saved. */
  const saveDraft = useCallback(async (): Promise<boolean> => {
    if (!draft) return false;
    try {
      const saved = await addLiveDoc({
        name: draft.name,
        sourceLang: draft.sourceLang,
        targetLang: draft.targetLang,
        memoryId: draft.memoryId,
        pairs: draft.rows
          .filter(isCompletePair)
          .map((r) => ({ source_text: r.source, target_text: r.target })),
      });
      setDraft(null);
      await refresh();
      showToast(`"${saved.name}" LiveDocs'a eklendi (${saved.pair_count} çift).`);
      return true;
    } catch (err) {
      showToast(messageOf(err, 'Belge LiveDocs’a kaydedilemedi.'), 'error');
      return false;
    }
  }, [draft, refresh, showToast]);

  const setDocumentMemory = useCallback(
    async (doc: LiveDoc, memoryId: number | null) => {
      try {
        await setLiveDocMemory(doc.id, memoryId);
      } catch (err) {
        showToast(messageOf(err, 'Belgenin belleği değiştirilemedi.'), 'error');
      }
      await refresh();
    },
    [refresh, showToast]
  );

  const removeDocument = useCallback(
    async (doc: LiveDoc) => {
      try {
        await deleteLiveDoc(doc.id);
        showToast(`"${doc.name}" LiveDocs'tan silindi.`);
      } catch (err) {
        showToast(messageOf(err, 'Belge silinemedi.'), 'error');
      }
      await refresh();
    },
    [refresh, showToast]
  );

  return {
    documents,
    hasVisible,
    matches,
    concordance,
    draft,
    setDraft,
    editDraft,
    undoDraftEdit,
    saveDraft,
    setDocumentMemory,
    removeDocument,
  };
}

export type LiveDocsState = ReturnType<typeof useLiveDocs>;
