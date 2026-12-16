import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { FindScope } from '../components/FindReplaceBar';
import type { TargetEditorHandle } from '../components/editor/AtomicTargetEditor';
import type { FlatMatch, SegmentFilter } from '../components/editor/types';
import type { Segment } from '../types/qa';
import {
  findMatchesInText,
  replaceAllOutsideTags,
  replaceRangeInText,
} from '../utils/tagUtils';

export interface UseEditorFindReplaceOptions {
  segments: Segment[];
  activeFilter: SegmentFilter;
  setActiveFilter: (filter: SegmentFilter) => void;
  segmentRefs: RefObject<Record<string, HTMLDivElement | null>>;
  editorHandlesRef: RefObject<Record<string, TargetEditorHandle | null>>;
  onSelectSegment: (segmentId: string) => void;
  onScrollToMatch?: (
    segmentId: string,
    selectionRange?: { start: number; end: number }
  ) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onBulkUpdateTargets: (updates: Record<string, string>) => void;
  onNotify: (msg: string) => void;
}

/**
 * Manages editor Find & Replace state, tag-safe match computation, match
 * navigation, single replace, and bulk tag-preserving replace-all.
 */
export function useEditorFindReplace({
  segments,
  activeFilter,
  setActiveFilter,
  segmentRefs,
  editorHandlesRef,
  onSelectSegment,
  onScrollToMatch,
  onSegmentTargetChange,
  onBulkUpdateTargets,
  onNotify,
}: UseEditorFindReplaceOptions) {
  const [findOpen, setFindOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findScope, setFindScope] = useState<FindScope>('both');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [currentMatchIdx, setCurrentMatchIdx] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const openFind = useCallback((withReplace: boolean) => {
    setFindOpen(true);
    setShowReplace(withReplace);
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, []);

  const toggleFindOpen = useCallback(() => {
    setFindOpen((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => findInputRef.current?.focus());
      }
      return next;
    });
  }, []);

  const closeFind = useCallback(() => setFindOpen(false), []);
  const toggleReplace = useCallback(() => setShowReplace((v) => !v), []);
  const toggleCaseSensitive = useCallback(() => setCaseSensitive((v) => !v), []);

  const flatMatches = useMemo<FlatMatch[]>(() => {
    if (!findOpen || !findQuery) return [];
    const results: FlatMatch[] = [];
    for (const seg of segments) {
      if (findScope === 'both' || findScope === 'source') {
        for (const r of findMatchesInText(
          seg.source,
          findQuery,
          caseSensitive,
          false
        )) {
          results.push({
            segmentId: seg.id,
            field: 'source',
            start: r.start,
            end: r.end,
          });
        }
      }
      if (findScope === 'both' || findScope === 'target') {
        for (const r of findMatchesInText(
          seg.target,
          findQuery,
          caseSensitive,
          showReplace
        )) {
          results.push({
            segmentId: seg.id,
            field: 'target',
            start: r.start,
            end: r.end,
          });
        }
      }
    }
    return results;
  }, [findOpen, findQuery, segments, findScope, caseSensitive, showReplace]);

  const targetMatches = useMemo<FlatMatch[]>(() => {
    if (!findOpen || !findQuery) return [];
    const results: FlatMatch[] = [];
    for (const seg of segments) {
      if (seg.locked) continue;
      for (const r of findMatchesInText(
        seg.target,
        findQuery,
        caseSensitive,
        true
      )) {
        results.push({
          segmentId: seg.id,
          field: 'target',
          start: r.start,
          end: r.end,
        });
      }
    }
    return results;
  }, [findOpen, findQuery, segments, caseSensitive]);

  const safeMatchIdx =
    flatMatches.length > 0 ? currentMatchIdx % flatMatches.length : 0;

  useEffect(() => {
    setCurrentMatchIdx(0);
  }, [findQuery, findScope, caseSensitive]);

  const focusMatch = (match: FlatMatch | undefined) => {
    if (!match) return;
    if (onScrollToMatch) {
      onScrollToMatch(
        match.segmentId,
        match.field === 'target'
          ? { start: match.start, end: match.end }
          : undefined
      );
      return;
    }
    if (activeFilter !== 'all') setActiveFilter('all');
    onSelectSegment(match.segmentId);
    requestAnimationFrame(() => {
      const row = segmentRefs.current?.[match.segmentId];
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (match.field === 'target') {
        const handle = editorHandlesRef.current?.[match.segmentId];
        if (handle) {
          handle.setSelectionRange(match.start, match.end);
        }
      }
    });
  };

  const handleNextMatch = () => {
    if (flatMatches.length === 0) return;
    const next = (safeMatchIdx + 1) % flatMatches.length;
    setCurrentMatchIdx(next);
    focusMatch(flatMatches[next]);
  };

  const handlePrevMatch = () => {
    if (flatMatches.length === 0) return;
    const prev = (safeMatchIdx - 1 + flatMatches.length) % flatMatches.length;
    setCurrentMatchIdx(prev);
    focusMatch(flatMatches[prev]);
  };

  const handleReplaceCurrent = () => {
    if (!findQuery || targetMatches.length === 0) return;
    const currentFlat = flatMatches[safeMatchIdx];
    const targetMatch =
      currentFlat && currentFlat.field === 'target'
        ? (targetMatches.find(
            (m) =>
              m.segmentId === currentFlat.segmentId &&
              m.start === currentFlat.start
          ) ?? targetMatches[0])
        : targetMatches[0];

    const seg = segments.find((s) => s.id === targetMatch.segmentId);
    if (!seg || seg.locked) return;

    const updated = replaceRangeInText(
      seg.target,
      { start: targetMatch.start, end: targetMatch.end },
      replaceText
    );
    onSegmentTargetChange(seg.id, updated);
    onSelectSegment(seg.id);
    onNotify(`Segment #${seg.index} içinde 1 eşleşme değiştirildi.`);
  };

  const handleReplaceAll = () => {
    if (!findQuery || targetMatches.length === 0) return;
    const updates: Record<string, string> = {};
    let totalReplaced = 0;
    let skippedLocked = 0;

    for (const seg of segments) {
      const res = replaceAllOutsideTags(
        seg.target,
        findQuery,
        replaceText,
        caseSensitive
      );
      if (res.count > 0) {
        if (seg.locked) {
          skippedLocked++;
          continue;
        }
        updates[seg.id] = res.text;
        totalReplaced += res.count;
      }
    }

    if (totalReplaced > 0) {
      onBulkUpdateTargets(updates);
      onNotify(
        `${totalReplaced} eşleşme değiştirildi (etiketler korundu)${
          skippedLocked > 0
            ? ` — ${skippedLocked} kilitli segment atlandı`
            : ''
        }.`
      );
    }
  };

  const matchSegmentIds = useMemo(
    () => new Set(flatMatches.map((m) => m.segmentId)),
    [flatMatches]
  );

  return {
    findOpen,
    showReplace,
    findQuery,
    setFindQuery,
    replaceText,
    setReplaceText,
    findScope,
    setFindScope,
    caseSensitive,
    findInputRef,
    totalMatches: flatMatches.length,
    safeMatchIdx,
    targetMatchCount: targetMatches.length,
    matchSegmentIds,
    openFind,
    toggleFindOpen,
    closeFind,
    toggleReplace,
    toggleCaseSensitive,
    handleNextMatch,
    handlePrevMatch,
    handleReplaceCurrent,
    handleReplaceAll,
  };
}
