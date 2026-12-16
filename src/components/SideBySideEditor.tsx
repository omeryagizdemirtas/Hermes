import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditorCursorInsert } from '../hooks/useEditorCursorInsert';
import { useEditorFindReplace } from '../hooks/useEditorFindReplace';
import { useSegmentEditorShortcuts } from '../hooks/useEditorShortcuts';
import type { Segment } from '../types/qa';
import { compileAutoSuggestGlossary } from '../utils/autoSuggest';
import {
  canMergeWithNext,
  getSplitSegmentCheck,
} from '../utils/segmentSplitMerge';
import { ConfirmDialog } from './ConfirmDialog';
import { compileGlossaryHighlighter } from './HighlightedSourceText';
import { SplitSegmentModal } from './SplitSegmentModal';
import { EditorEmptyState } from './editor/EditorEmptyState';
import { EditorToolbar } from './editor/EditorToolbar';
import { SegmentRow } from './editor/SegmentRow';
import type {
  ClearAction,
  FilterCounts,
  SegmentFilter,
  SegmentIssueCounts,
  SideBySideEditorProps,
} from './editor/types';

export type { SegmentFilter };

export function SideBySideEditor({
  segmentationMode,
  importedFile,
  qaEditorSettings,
  sourceLang,
  targetLang,
  targetLangIso = 'tr-TR',
  segments,
  glossaryTerms,
  confirmedSegmentIds,
  aiTranslatedSegmentIds,
  translatingSegmentId,
  batchProgress,
  onPreTranslateSegment,
  onPreTranslateEmptySegments,
  onCancelBatchPreTranslate,
  onToggleConfirmSegment,
  onConfirmSegment,
  onSegmentTargetChange,
  onBulkUpdateTargets,
  onToggleLockSegment,
  onSetSegmentComment,
  onSplitSegment,
  onMergeSegmentWithNext,
  onClearTargets,
  onResetProject,
  issues,
  hasRunQa = false,
  highlightedSegmentId,
  highlightToken,
  isRightPanelCollapsed = false,
  onToggleRightPanel,
  rightPanelBadgeCount,
  layoutEpoch = 0,
  onSelectSegment,
  onLoadSample,
  onTriggerFileImport,
  onOpenImportView,
  onNotify,
}: SideBySideEditorProps) {
  const [activeFilter, setActiveFilter] = useState<SegmentFilter>('all');
  const [resizeEpoch, setResizeEpoch] = useState(0);
  const [pendingClear, setPendingClear] = useState<ClearAction | null>(null);
  const [splittingSegmentId, setSplittingSegmentId] = useState<string | null>(
    null
  );

  const segmentRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const lastHighlightTokenRef = useRef<number>(highlightToken);
  const pendingScrollIdRef = useRef<string | null>(null);

  useEffect(() => {
    let rafId = 0;
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => setResizeEpoch((v) => v + 1));
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const closeConfirmDialog = useCallback(() => setPendingClear(null), []);
  const effectiveLayoutEpoch = layoutEpoch + resizeEpoch;
  const isStructuredFile = Boolean(importedFile);
  const isSubtitleMode = importedFile?.format === 'srt';
  const maxSubtitleCps = qaEditorSettings?.maxSubtitleCps ?? 20;
  const maxSubtitleLineLength = qaEditorSettings?.maxSubtitleLineLength ?? 42;
  const autoSuggestEnabled = qaEditorSettings?.autoSuggestEnabled ?? true;
  const spellCheckEnabled = qaEditorSettings?.spellCheckEnabled ?? false;

  const compiledGlossary = useMemo(
    () => compileGlossaryHighlighter(glossaryTerms, sourceLang),
    [glossaryTerms, sourceLang]
  );

  const autoSuggestGlossary = useMemo(
    () => compileAutoSuggestGlossary(glossaryTerms, sourceLang, targetLang),
    [glossaryTerms, sourceLang, targetLang]
  );

  const issuesBySegment = useMemo(() => {
    const map = new Map<string, SegmentIssueCounts>();
    for (const issue of issues) {
      if (issue.applied) continue;
      const entry = map.get(issue.segmentId) ?? {
        critical: 0,
        warning: 0,
        suggestion: 0,
      };
      entry[issue.severity]++;
      map.set(issue.segmentId, entry);
    }
    return map;
  }, [issues]);

  const filterCounts = useMemo<FilterCounts>(() => {
    let unconfirmed = 0;
    let empty = 0;
    let emptyUnlocked = 0;
    let qaErrors = 0;
    let aiTranslated = 0;
    let locked = 0;
    let commented = 0;

    for (const seg of segments) {
      const isConfirmed = Boolean(confirmedSegmentIds[seg.id]);
      const isEmpty =
        seg.source.trim().length > 0 && seg.target.trim().length === 0;
      const isLocked = Boolean(seg.locked);
      const hasComment = Boolean(seg.comment && seg.comment.trim().length > 0);
      const counts = issuesBySegment.get(seg.id);
      const hasIssue = Boolean(
        counts && counts.critical + counts.warning + counts.suggestion > 0
      );
      if (!isConfirmed) unconfirmed++;
      if (isEmpty) {
        empty++;
        if (!isLocked) emptyUnlocked++;
      }
      if (hasIssue) qaErrors++;
      if (aiTranslatedSegmentIds[seg.id] && !isConfirmed) aiTranslated++;
      if (isLocked) locked++;
      if (hasComment) commented++;
    }

    return {
      all: segments.length,
      unconfirmed,
      empty,
      emptyUnlocked,
      qa_errors: qaErrors,
      ai_translated: aiTranslated,
      locked,
      commented,
    };
  }, [segments, confirmedSegmentIds, aiTranslatedSegmentIds, issuesBySegment]);

  const visibleSegments = useMemo(() => {
    switch (activeFilter) {
      case 'unconfirmed':
        return segments.filter((s) => !confirmedSegmentIds[s.id]);
      case 'empty':
        return segments.filter(
          (s) => s.source.trim().length > 0 && s.target.trim().length === 0
        );
      case 'qa_errors':
        return segments.filter((s) => {
          const c = issuesBySegment.get(s.id);
          return Boolean(c && c.critical + c.warning + c.suggestion > 0);
        });
      case 'ai_translated':
        return segments.filter(
          (s) => aiTranslatedSegmentIds[s.id] && !confirmedSegmentIds[s.id]
        );
      case 'locked':
        return segments.filter((s) => Boolean(s.locked));
      case 'commented':
        return segments.filter((s) => Boolean(s.comment?.trim()));
      case 'all':
      default:
        return segments;
    }
  }, [
    segments,
    activeFilter,
    confirmedSegmentIds,
    aiTranslatedSegmentIds,
    issuesBySegment,
  ]);

  const segmentsByIdRef = useRef<Map<string, Segment>>(new Map());
  useEffect(() => {
    const map = new Map<string, Segment>();
    for (const seg of segments) map.set(seg.id, seg);
    segmentsByIdRef.current = map;
  }, [segments]);

  const visibleSegmentsRef = useRef<Segment[]>(visibleSegments);
  visibleSegmentsRef.current = visibleSegments;

  const realIndexById = useMemo(() => {
    const map = new Map<string, number>();
    segments.forEach((s, idx) => map.set(s.id, idx));
    return map;
  }, [segments]);

  const splittingSegment = useMemo(
    () =>
      splittingSegmentId
        ? (segments.find((s) => s.id === splittingSegmentId) ?? null)
        : null,
    [segments, splittingSegmentId]
  );

  const splitMergeContextRef = useRef({
    segments,
    realIndexById,
    importedFile,
    isBatchRunning: Boolean(batchProgress),
  });
  splitMergeContextRef.current = {
    segments,
    realIndexById,
    importedFile,
    isBatchRunning: Boolean(batchProgress),
  };

  const handleRequestSplitSegment = useCallback(
    (segmentId: string) => {
      const ctx = splitMergeContextRef.current;
      if (ctx.isBatchRunning) return;
      const idx = ctx.realIndexById.get(segmentId);
      const seg = idx !== undefined ? ctx.segments[idx] : undefined;
      const check = getSplitSegmentCheck(seg);
      if (!check.canSplit) {
        if (check.reason) onNotify(check.reason);
        return;
      }
      onSelectSegment(segmentId);
      setSplittingSegmentId(segmentId);
    },
    [onNotify, onSelectSegment]
  );

  const handleConfirmSplitModal = useCallback(
    (segmentId: string, sourceSplitPos: number, targetSplitPos?: number) => {
      setSplittingSegmentId(null);
      onSplitSegment(segmentId, sourceSplitPos, targetSplitPos);
      requestAnimationFrame(() => {
        const ta = textareaRefs.current[segmentId];
        if (ta) {
          ta.focus();
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      });
    },
    [onSplitSegment]
  );

  const handleRequestMergeWithNext = useCallback(
    (segmentId: string) => {
      const ctx = splitMergeContextRef.current;
      if (ctx.isBatchRunning) return;
      const realIdx = ctx.realIndexById.get(segmentId);
      if (realIdx === undefined) return;

      const visibleList = visibleSegmentsRef.current;
      const visIdx = visibleList.findIndex((s) => s.id === segmentId);
      const nextVisibleSegmentId =
        visIdx !== -1 ? (visibleList[visIdx + 1]?.id ?? null) : null;

      const check = canMergeWithNext(ctx.segments, realIdx, {
        importedFile: ctx.importedFile,
        nextVisibleSegmentId,
      });
      if (!check.canMerge) {
        if (check.reason) onNotify(check.reason);
        return;
      }

      onMergeSegmentWithNext(segmentId);
      requestAnimationFrame(() => {
        const ta = textareaRefs.current[segmentId];
        if (ta && !ta.readOnly) {
          ta.focus();
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      });
    },
    [onMergeSegmentWithNext, onNotify]
  );

  // External highlight scroll (e.g., clicking a QA finding)
  useEffect(() => {
    if (highlightToken === lastHighlightTokenRef.current) return;
    lastHighlightTokenRef.current = highlightToken;
    if (!highlightedSegmentId) return;

    const isVisible = visibleSegments.some(
      (s) => s.id === highlightedSegmentId
    );
    if (!isVisible && activeFilter !== 'all') {
      pendingScrollIdRef.current = highlightedSegmentId;
      setActiveFilter('all');
      return;
    }

    segmentRefs.current[highlightedSegmentId]?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [highlightedSegmentId, highlightToken, visibleSegments, activeFilter]);

  useEffect(() => {
    if (!pendingScrollIdRef.current) return;
    const node = segmentRefs.current[pendingScrollIdRef.current];
    if (node) {
      pendingScrollIdRef.current = null;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [visibleSegments]);

  const findReplace = useEditorFindReplace({
    segments,
    activeFilter,
    setActiveFilter,
    segmentRefs,
    textareaRefs,
    onSelectSegment,
    onSegmentTargetChange,
    onBulkUpdateTargets,
    onNotify,
  });

  const { handleSegmentKeyDown } = useSegmentEditorShortcuts({
    highlightedSegmentId,
    isModalBlocking: Boolean(splittingSegmentId) || pendingClear !== null,
    visibleSegmentsRef,
    segmentRefs,
    textareaRefs,
    onOpenFind: findReplace.openFind,
    onRequestSplitSegment: handleRequestSplitSegment,
    onRequestMergeWithNext: handleRequestMergeWithNext,
    onPreTranslateSegment,
    onToggleLockSegment,
    onConfirmSegment,
    onSelectSegment,
  });

  const { recordCursor, handleInsertGlossaryTerm, handleInsertTag } =
    useEditorCursorInsert({
      isStructuredFile,
      segmentationMode,
      segmentsByIdRef,
      textareaRefs,
      onSegmentTargetChange,
      onNotify,
    });

  const registerRowRef = useCallback(
    (segmentId: string, el: HTMLDivElement | null) => {
      if (el) segmentRefs.current[segmentId] = el;
      else delete segmentRefs.current[segmentId];
    },
    []
  );

  const registerTextareaRef = useCallback(
    (segmentId: string, el: HTMLTextAreaElement | null) => {
      if (el) textareaRefs.current[segmentId] = el;
      else delete textareaRefs.current[segmentId];
    },
    []
  );

  const isBatchRunning = Boolean(batchProgress);

  return (
    <section className="overflow-hidden rounded-card border border-line-subtle bg-surface shadow-xs">
      <EditorToolbar
        hasSegments={segments.length > 0}
        activeFilter={activeFilter}
        onSelectFilter={setActiveFilter}
        filterCounts={filterCounts}
        batchProgress={batchProgress}
        onPreTranslateEmptySegments={onPreTranslateEmptySegments}
        onCancelBatchPreTranslate={onCancelBatchPreTranslate}
        onRequestClear={setPendingClear}
        isRightPanelCollapsed={isRightPanelCollapsed}
        onToggleRightPanel={onToggleRightPanel}
        rightPanelBadgeCount={rightPanelBadgeCount}
        findOpen={findReplace.findOpen}
        onToggleFindOpen={findReplace.toggleFindOpen}
        onCloseFind={findReplace.closeFind}
        showReplace={findReplace.showReplace}
        onToggleReplace={findReplace.toggleReplace}
        findQuery={findReplace.findQuery}
        onFindQueryChange={findReplace.setFindQuery}
        replaceText={findReplace.replaceText}
        onReplaceTextChange={findReplace.setReplaceText}
        findScope={findReplace.findScope}
        onFindScopeChange={findReplace.setFindScope}
        caseSensitive={findReplace.caseSensitive}
        onToggleCaseSensitive={findReplace.toggleCaseSensitive}
        totalMatches={findReplace.totalMatches}
        currentMatchIndex={findReplace.safeMatchIdx}
        targetMatchCount={findReplace.targetMatchCount}
        onNextMatch={findReplace.handleNextMatch}
        onPrevMatch={findReplace.handlePrevMatch}
        onReplaceCurrent={findReplace.handleReplaceCurrent}
        onReplaceAll={findReplace.handleReplaceAll}
        findInputRef={findReplace.findInputRef}
      />

      {segments.length === 0 || visibleSegments.length === 0 ? (
        <EditorEmptyState
          mode={segments.length === 0 ? 'no-segments' : 'no-filter-matches'}
          onTriggerFileImport={onTriggerFileImport}
          onOpenImportView={onOpenImportView}
          onLoadSample={onLoadSample}
          onResetFilter={() => setActiveFilter('all')}
        />
      ) : (
        <div className="divide-y divide-line-subtle">
          <div className="hidden grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)_112px] gap-4 bg-subtle/50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-fg-muted md:grid">
            <div className="text-center">#</div>
            <div className="px-1">Kaynak Segment</div>
            <div className="px-3">Hedef Segment</div>
            <div className="text-center">İşlem</div>
          </div>

          {visibleSegments.map((segment, visibleIdx) => {
            const splitCheck = getSplitSegmentCheck(segment);
            const realIdx = realIndexById.get(segment.id) ?? -1;
            const nextVisibleSegmentId =
              visibleSegments[visibleIdx + 1]?.id ?? null;
            const mergeCheck = canMergeWithNext(segments, realIdx, {
              importedFile,
              nextVisibleSegmentId,
            });

            return (
              <SegmentRow
                key={segment.id}
                segment={segment}
                visibleIdx={visibleIdx}
                compiledGlossary={compiledGlossary}
                autoSuggestGlossary={autoSuggestGlossary}
                autoSuggestEnabled={autoSuggestEnabled}
                spellCheckEnabled={spellCheckEnabled}
                targetLangIso={targetLangIso}
                issueCounts={issuesBySegment.get(segment.id)}
                hasRunQa={hasRunQa}
                layoutEpoch={effectiveLayoutEpoch}
                isHighlighted={highlightedSegmentId === segment.id}
                isConfirmed={Boolean(confirmedSegmentIds[segment.id])}
                isAiDraft={Boolean(aiTranslatedSegmentIds[segment.id])}
                isTranslatingThis={translatingSegmentId === segment.id}
                isBatchRunning={isBatchRunning}
                hasSearchMatch={
                  findReplace.findOpen &&
                  findReplace.findQuery.length > 0 &&
                  findReplace.matchSegmentIds.has(segment.id)
                }
                isSubtitleMode={isSubtitleMode}
                maxSubtitleCps={maxSubtitleCps}
                maxSubtitleLineLength={maxSubtitleLineLength}
                canSplit={splitCheck.canSplit}
                splitDisabledReason={splitCheck.reason}
                canMergeNext={mergeCheck.canMerge}
                mergeDisabledReason={mergeCheck.reason}
                onSelectSegment={onSelectSegment}
                onSegmentTargetChange={onSegmentTargetChange}
                onToggleConfirmSegment={onToggleConfirmSegment}
                onPreTranslateSegment={onPreTranslateSegment}
                onToggleLockSegment={onToggleLockSegment}
                onSetSegmentComment={onSetSegmentComment}
                onOpenSplitModal={handleRequestSplitSegment}
                onMergeWithNext={handleRequestMergeWithNext}
                onInsertTerm={handleInsertGlossaryTerm}
                onInsertTag={handleInsertTag}
                onKeyDown={handleSegmentKeyDown}
                onRecordCursor={recordCursor}
                registerRowRef={registerRowRef}
                registerTextareaRef={registerTextareaRef}
              />
            );
          })}
        </div>
      )}

      <SplitSegmentModal
        segment={splittingSegment}
        onConfirmSplit={handleConfirmSplitModal}
        onCancel={() => setSplittingSegmentId(null)}
      />

      <ConfirmDialog
        isOpen={pendingClear !== null}
        variant={pendingClear === 'reset' ? 'danger' : 'warning'}
        title={
          pendingClear === 'reset'
            ? 'Projeyi sıfırlamak istediğinize emin misiniz?'
            : 'Hedef metinler temizlensin mi?'
        }
        description={
          pendingClear === 'reset' ? (
            <>
              Aktif sekmedeki{' '}
              <strong className="text-fg">
                {segments.length} segmentin
              </strong>{' '}
              kaynak ve hedef metinleri, onay durumları, kilitleri ve notları
              kalıcı olarak silinecek. Bu işlem geri alınamaz.
            </>
          ) : (
            <>
              Kilitli olmayan{' '}
              <strong className="text-fg">
                {segments.length - filterCounts.locked} segmentin
              </strong>{' '}
              hedef metni ve onay durumu temizlenecek; kaynak metinler korunur.
              {filterCounts.locked > 0 && (
                <>
                  {' '}
                  <span className="font-medium text-warning-fg">
                    {filterCounts.locked} kilitli segmente dokunulmayacak.
                  </span>
                </>
              )}
            </>
          )
        }
        confirmLabel={
          pendingClear === 'reset' ? 'Projeyi Sıfırla' : 'Hedefleri Temizle'
        }
        onCancel={closeConfirmDialog}
        onConfirm={() => {
          const action = pendingClear;
          setPendingClear(null);
          if (action === 'reset') {
            setActiveFilter('all');
            onResetProject();
          } else if (action === 'targets') {
            onClearTargets();
          }
        }}
      />
    </section>
  );
}
