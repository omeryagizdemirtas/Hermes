import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEditorCursorInsert } from '../hooks/useEditorCursorInsert';
import { useEditorFindReplace } from '../hooks/useEditorFindReplace';
import { useSegmentEditorShortcuts } from '../hooks/useEditorShortcuts';
import type { ErrorSpanAnnotation, Segment, WorkMode } from '../types/qa';
import { compileAutoSuggestGlossary } from '../utils/autoSuggest';
import { estimateParagraphHeight, groupFilesIntoParagraphs } from '../utils/documentFlow';
import { fileIdOf } from '../utils/projectFiles';
import { getLangIso } from '../utils/projectModel';
import {
  canMergeWithNext,
  getSplitSegmentCheck,
} from '../utils/segmentSplitMerge';
import { findNextMissingTag } from '../utils/tagUtils';
import {
  buildSegmentIndexMap,
  estimateSegmentRowHeight,
  filterSegmentsForView,
  resolveJumpTarget,
} from '../utils/virtualSegmentUtils';
import { ConfirmDialog } from './ConfirmDialog';
import { GoToSegmentModal } from './GoToSegmentModal';
import { compileGlossaryHighlighter } from './HighlightedSourceText';
import { QuickAddTermModal } from './QuickAddTermModal';
import { SplitSegmentModal } from './SplitSegmentModal';
import { EditorEmptyState } from './editor/EditorEmptyState';
import { EditorToolbar } from './editor/EditorToolbar';
import { FileHeading, FileSelector } from './editor/FileSelector';
import { ProofreadingParagraph } from './editor/ProofreadingParagraph';
import { SegmentRow } from './editor/SegmentRow';
import type { TargetEditorHandle } from './editor/AtomicTargetEditor';
import type {
  ClearAction,
  FilterCounts,
  SegmentFilter,
  SegmentIssueCounts,
  SideBySideEditorProps,
} from './editor/types';

export type { SegmentFilter };

/** First guess, before the row is measured. */
const FILE_HEADING_HEIGHT = 37;

interface ScrollFocusOptions {
  focusTextarea?: boolean;
  selectionRange?: { start: number; end: number };
  allowFilterReset?: boolean;
}

export function SideBySideEditor({
  workMode,
  onWorkModeChange,
  isPreviewOpen,
  onTogglePreview,
  files,
  fileSummaries,
  activeFileId,
  onSelectFile,
  onAddFiles,
  allSegments,
  onFocusSegment,
  tmPhrases,
  segmentImageIds,
  revisionBaselines,
  reviewedSegmentIds,
  onAcceptChanges,
  onRejectChanges,
  onCommitProofread,
  segmentationMode,
  qaEditorSettings,
  shortcutBindings,
  showInvisibles,
  onToggleShowInvisibles,
  compactTags,
  onToggleCompactTags,
  defaultMaxChars,
  onSetProjectDefaultMaxChars,
  onSetSegmentMaxChars,
  toneProfile,
  onToneProfileChange,
  pendingSuggestions,
  onAcceptPendingSuggestion,
  onDismissPendingSuggestion,
  annotationMode = false,
  onToggleAnnotationMode,
  errorSpans,
  onAddErrorSpan,
  onDeleteErrorSpan,
  sourceLang,
  targetLang,
  targetLangIso = 'tr-TR',
  segments,
  glossaryTerms,
  confirmedSegmentIds,
  aiTranslatedSegmentIds,
  propagatedSegmentIds,
  translatingSegmentId,
  batchProgress,
  onPreTranslateSegment,
  onPreTranslateEmptySegments,
  onCancelBatchPreTranslate,
  onToggleConfirmSegment,
  onConfirmSegment,
  onConfirmSegmentWithoutTm,
  termLists,
  onAddGlossaryTerm,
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
  const [goToModalOpen, setGoToModalOpen] = useState(false);
  const [quickTermModal, setQuickTermModal] = useState<{
    source: string;
    target: string;
  } | null>(null);
  // Single active editing segment — mounts CodeMirror 6 ONLY on this row (0 instances on passive rows)
  const [activeEdit, setActiveEdit] = useState<{
    segmentId: string;
    clickCoords: { x: number; y: number } | null;
    selection: { start: number; end: number } | null;
  } | null>(null);

  const isRevision = workMode === 'revision';
  const isProofreading = workMode === 'proofreading';
  const [showSource, setShowSource] = useState(false);
  const toggleShowSource = useCallback(() => setShowSource((v) => !v), []);
  const [pendingBulk, setPendingBulk] = useState<'accept' | 'reject' | null>(null);

  const handleWorkModeChange = (mode: WorkMode) => {
    setActiveEdit(null);
    // The document is read whole; the revision filters exist only in Revizyon
    if (
      mode === 'proofreading' ||
      activeFilter === 'changed' ||
      activeFilter === 'unreviewed'
    ) {
      setActiveFilter('all');
    }
    onWorkModeChange(mode);
  };

  // Unmount active CodeMirror instance when replacing imported file or resetting project segments
  const prevFilesRef = useRef(files);
  useEffect(() => {
    if (prevFilesRef.current !== files || segments.length === 0) {
      prevFilesRef.current = files;
      setActiveEdit(null);
    }
  }, [files, segments.length]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const segmentRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const editorHandlesRef = useRef<Record<string, TargetEditorHandle | null>>({});
  const lastHighlightTokenRef = useRef<number>(highlightToken);
  const pendingScrollActionRef = useRef<{
    segmentId: string;
    options: ScrollFocusOptions;
  } | null>(null);
  const focusRetryRafRef = useRef<number>(0);
  const returnFocusSegmentIdRef = useRef<string | null>(null);

  useEffect(() => {
    let rafId = 0;
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => setResizeEpoch((v) => v + 1));
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(focusRetryRafRef.current);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const closeConfirmDialog = useCallback(() => setPendingClear(null), []);
  const effectiveLayoutEpoch = layoutEpoch + resizeEpoch;
  const isStructuredFile = files.length > 0;
  const infoById = useMemo(() => new Map(files.map((f) => [f.id, f.info])), [files]);
  const isSubtitle = (segment: Segment | undefined) =>
    infoById.get(fileIdOf(segment))?.format === 'srt';
  const summaryById = useMemo(
    () => new Map(fileSummaries?.map((f) => [f.id, f])),
    [fileSummaries]
  );
  const maxSubtitleCps = qaEditorSettings?.maxSubtitleCps ?? 20;
  const maxSubtitleLineLength = qaEditorSettings?.maxSubtitleLineLength ?? 42;
  const autoSuggestEnabled = qaEditorSettings?.autoSuggestEnabled ?? true;
  const predictiveTypingEnabled =
    qaEditorSettings?.predictiveTypingEnabled ?? true;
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
      if (issue.applied || issue.ignored) continue;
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

  const errorSpansBySegment = useMemo(() => {
    const map = new Map<string, ErrorSpanAnnotation[]>();
    if (!errorSpans || errorSpans.length === 0) return map;
    for (const span of errorSpans) {
      const arr = map.get(span.segmentId);
      if (arr) arr.push(span);
      else map.set(span.segmentId, [span]);
    }
    return map;
  }, [errorSpans]);

  const filterCounts = useMemo<FilterCounts>(() => {
    let unconfirmed = 0;
    let empty = 0;
    let emptyUnlocked = 0;
    let qaErrors = 0;
    let aiTranslated = 0;
    let locked = 0;
    let commented = 0;
    let changed = 0;
    let unreviewed = 0;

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
      if (revisionBaselines?.[seg.id]) changed++;
      if (!reviewedSegmentIds?.[seg.id]) unreviewed++;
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
      changed,
      unreviewed,
    };
  }, [
    segments,
    confirmedSegmentIds,
    aiTranslatedSegmentIds,
    issuesBySegment,
    revisionBaselines,
    reviewedSegmentIds,
  ]);

  const visibleSegments = useMemo(
    () =>
      filterSegmentsForView(segments, {
        activeFilter,
        confirmedSegmentIds,
        aiTranslatedSegmentIds,
        issuesBySegment,
        revisionBaselines,
        reviewedSegmentIds,
      }),
    [
      segments,
      activeFilter,
      confirmedSegmentIds,
      aiTranslatedSegmentIds,
      issuesBySegment,
      revisionBaselines,
      reviewedSegmentIds,
    ]
  );

  const realIndexById = useMemo(
    () => buildSegmentIndexMap(segments),
    [segments]
  );

  const visibleIndexById = useMemo(
    () => buildSegmentIndexMap(visibleSegments),
    [visibleSegments]
  );

  // Son Okuma lays out paragraphs instead of rows, in the same virtual list
  const paragraphs = useMemo(
    () => (isProofreading ? groupFilesIntoParagraphs(visibleSegments, files) : null),
    [isProofreading, visibleSegments, files]
  );
  /** The file that starts at this place in the list of all files. */
  const headingAt = (index: number) => {
    if (activeFileId || summaryById.size === 0) return undefined;
    const firstOf = (i: number) => (paragraphs ? paragraphs[i]?.[0] : visibleSegments[i]);
    const id = fileIdOf(firstOf(index));
    return index > 0 && fileIdOf(firstOf(index - 1)) === id
      ? undefined
      : summaryById.get(id);
  };
  const listIndexById = useMemo(() => {
    if (!paragraphs) return visibleIndexById;
    return new Map(
      paragraphs.flatMap((group, i) => group.map((s) => [s.id, i] as const))
    );
  }, [paragraphs, visibleIndexById]);
  const listIndexByIdRef = useRef(listIndexById);
  listIndexByIdRef.current = listIndexById;

  const segmentsByIdRef = useRef<Map<string, Segment>>(new Map());
  useEffect(() => {
    const map = new Map<string, Segment>();
    for (const seg of segments) map.set(seg.id, seg);
    segmentsByIdRef.current = map;
  }, [segments]);

  const visibleSegmentsRef = useRef<Segment[]>(visibleSegments);
  visibleSegmentsRef.current = visibleSegments;

  const visibleIndexByIdRef = useRef<Map<string, number>>(visibleIndexById);
  visibleIndexByIdRef.current = visibleIndexById;

  // "Next open segment" follows the approval the current mode gives
  const doneSegmentIds = isRevision
    ? (reviewedSegmentIds ?? {})
    : confirmedSegmentIds;
  const doneSegmentIdsRef = useRef<Record<string, boolean>>(doneSegmentIds);
  doneSegmentIdsRef.current = doneSegmentIds;

  // Variable-height virtualizer: renders only visible viewport + 8 overscan rows
  const rowVirtualizer = useVirtualizer({
    count: paragraphs?.length ?? visibleSegments.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (index) =>
      (headingAt(index) ? FILE_HEADING_HEIGHT : 0) +
      (paragraphs
        ? estimateParagraphHeight(paragraphs[index])
        : estimateSegmentRowHeight(visibleSegments[index], {
            isSubtitleMode: isSubtitle(visibleSegments[index]),
            hasDefaultMaxChars: Boolean(defaultMaxChars),
          })),
    getItemKey: (index) =>
      (paragraphs ? paragraphs[index]?.[0].id : visibleSegments[index]?.id) ??
      index,
    measureElement: (element, entry) => {
      const box = entry?.borderBoxSize?.[0];
      if (box && box.blockSize > 0) {
        return Math.ceil(box.blockSize);
      }
      return Math.ceil(element.getBoundingClientRect().height);
    },
    overscan: 8,
  });

  // Re-measure cached row heights AND immediately sync all mounted DOM nodes via
  // `resizeItem` so transient resize-induced scroll clamping (`isScrolling === true`)
  // never leaves visible rows stuck at `estimateSize`.
  const remeasureAllRows = useCallback(
    (resetCache: boolean) => {
      if (resetCache) {
        rowVirtualizer.measure();
      }
      const scroller = scrollContainerRef.current;
      if (!scroller) return;
      const nodes = scroller.querySelectorAll<HTMLElement>('[data-index]');
      nodes.forEach((node) => {
        const idxAttr = node.getAttribute('data-index');
        const idx = idxAttr !== null ? Number(idxAttr) : Number.NaN;
        const height = Math.ceil(node.getBoundingClientRect().height);
        if (!Number.isNaN(idx) && height > 0) {
          rowVirtualizer.resizeItem(idx, height);
        } else {
          rowVirtualizer.measureElement(node);
        }
      });
    },
    [rowVirtualizer]
  );

  // Re-measure reliably whenever layout mode, tags, invisibles, or LQA surface changes
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      remeasureAllRows(true);
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    effectiveLayoutEpoch,
    showInvisibles,
    compactTags,
    annotationMode,
    workMode,
    remeasureAllRows,
  ]);

  // Re-measure mounted rows when entering/exiting CodeMirror 6 editing on a segment
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      remeasureAllRows(false);
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeEdit?.segmentId, showSource, remeasureAllRows]);

  // Observe scroll container width directly (covers window resize, right panel toggle,
  // and sidebar CSS width transitions so line-wrap height changes never overlap)
  useEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller || typeof ResizeObserver === 'undefined') return;

    let lastWidth = Math.round(scroller.getBoundingClientRect().width);
    let rafId = 0;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      if (nextWidth === 0 || nextWidth === lastWidth) return;
      lastWidth = nextWidth;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        remeasureAllRows(true);
      });
    });

    observer.observe(scroller);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [remeasureAllRows, visibleSegments.length]);

  const handleActivateEdit = useCallback(
    (segmentId: string, clickCoords?: { x: number; y: number }) => {
      onSelectSegment(segmentId);
      setActiveEdit({
        segmentId,
        clickCoords: clickCoords ?? null,
        selection: null,
      });
    },
    [onSelectSegment]
  );

  const handleActivateSentence = useCallback(
    (segmentId: string, caret: number | null) => {
      onSelectSegment(segmentId);
      setActiveEdit({
        segmentId,
        clickCoords: null,
        selection: caret === null ? null : { start: caret, end: caret },
      });
    },
    [onSelectSegment]
  );

  /** Esc: back to reading, with the keyboard still on the same sentence. */
  const handleCloseSentence = useCallback((segmentId: string) => {
    setActiveEdit(null);
    requestAnimationFrame(() =>
      scrollContainerRef.current
        ?.querySelector<HTMLElement>(
          `[data-segment-target-id="${CSS.escape(segmentId)}"]`
        )
        ?.focus({ preventScroll: true })
    );
  }, []);

  /**
   * Reliable programmatic scroll + focus transfer for virtualized rows:
   * 1. Clears active filter if the target row is currently hidden.
   * 2. Mounts CodeMirror 6 on `segmentId` (and unmounts from previous row) & calls `scrollToIndex`.
   * 3. Retries across animation frames until `AtomicTargetEditor` registers its handle, then focuses it
   *    with `preventScroll: true` so the browser never fights the virtualizer offset.
   */
  const scrollToAndFocusSegment = useCallback(
    (segmentId: string, options: ScrollFocusOptions = {}) => {
      cancelAnimationFrame(focusRetryRafRef.current);

      const visIdx = visibleIndexByIdRef.current.get(segmentId);
      if (visIdx === undefined) {
        if (options.allowFilterReset !== false && activeFilter !== 'all') {
          pendingScrollActionRef.current = { segmentId, options };
          onSelectSegment(segmentId);
          setActiveFilter('all');
        }
        return;
      }

      onSelectSegment(segmentId);
      const shouldFocus = options.focusTextarea !== false;
      const selectionRange = options.selectionRange;
      if (shouldFocus || selectionRange) {
        setActiveEdit({
          segmentId,
          clickCoords: null,
          selection: selectionRange ?? null,
        });
      }

      rowVirtualizer.scrollToIndex(listIndexByIdRef.current.get(segmentId) ?? visIdx, {
        align: 'center',
        behavior: 'auto',
      });

      if (!shouldFocus && !selectionRange) return;

      let attempts = 0;
      const maxAttempts = 14;

      const tryFocus = () => {
        attempts++;
        const handle = editorHandlesRef.current[segmentId];
        if (handle && handle.isConnected()) {
          if (shouldFocus) {
            handle.focus({ preventScroll: true });
          }
          if (isProofreading) {
            // A long paragraph can be centred with the sentence out of view
            segmentRefs.current[segmentId]?.scrollIntoView({ block: 'nearest' });
          }
          if (selectionRange) {
            handle.setSelectionRange(selectionRange.start, selectionRange.end);
          } else if (shouldFocus) {
            const len = handle.getValue().length;
            handle.setSelectionRange(len, len);
          }
          return;
        }

        // Re-align scroll once or twice for long jumps whose estimated heights shifted
        if (attempts === 3 || attempts === 7) {
          const latestIdx = listIndexByIdRef.current.get(segmentId);
          if (latestIdx !== undefined) {
            rowVirtualizer.scrollToIndex(latestIdx, {
              align: 'center',
              behavior: 'auto',
            });
          }
        }

        if (attempts < maxAttempts) {
          focusRetryRafRef.current = requestAnimationFrame(tryFocus);
        }
      };

      focusRetryRafRef.current = requestAnimationFrame(tryFocus);
    },
    [activeFilter, isProofreading, onSelectSegment, rowVirtualizer]
  );

  // Keep the place in the text when the layout changes
  const shownModeRef = useRef(workMode);
  const shownFileRef = useRef(activeFileId);
  useEffect(() => {
    const isFileSwitch = shownFileRef.current !== activeFileId;
    if (shownModeRef.current === workMode && !isFileSwitch) return;
    shownModeRef.current = workMode;
    shownFileRef.current = activeFileId;
    // Going to a segment of a hidden file switches files and scrolls by itself
    if (isFileSwitch && highlightToken !== handledTokenRef.current) return;
    const index =
      highlightedSegmentId && listIndexByIdRef.current.get(highlightedSegmentId);
    const rafId = requestAnimationFrame(() =>
      rowVirtualizer.scrollToIndex(index || 0, { align: index ? 'center' : 'start' })
    );
    return () => cancelAnimationFrame(rafId);
    // Only a switch of mode or file scrolls, not each selection
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workMode, activeFileId]);

  const handledTokenRef = useRef(highlightToken);
  useEffect(() => {
    handledTokenRef.current = highlightToken;
  }, [highlightToken, activeFileId]);

  // Execute deferred scroll+focus right after a filter reset exposes the target row
  useEffect(() => {
    const pending = pendingScrollActionRef.current;
    if (!pending) return;
    if (!visibleIndexById.has(pending.segmentId)) return;
    pendingScrollActionRef.current = null;
    scrollToAndFocusSegment(pending.segmentId, {
      ...pending.options,
      allowFilterReset: false,
    });
  }, [visibleIndexById, scrollToAndFocusSegment]);

  // External highlight scroll (e.g., clicking a QA finding in QaReportPanel)
  useEffect(() => {
    if (highlightToken === lastHighlightTokenRef.current) return;
    lastHighlightTokenRef.current = highlightToken;
    if (!highlightedSegmentId) return;

    scrollToAndFocusSegment(highlightedSegmentId, {
      focusTextarea: true,
      allowFilterReset: true,
    });
  }, [highlightedSegmentId, highlightToken, scrollToAndFocusSegment]);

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
    infoById,
    isBatchRunning: Boolean(batchProgress),
  });
  splitMergeContextRef.current = {
    segments,
    realIndexById,
    infoById,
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
      scrollToAndFocusSegment(segmentId, { focusTextarea: true });
    },
    [onSplitSegment, scrollToAndFocusSegment]
  );

  const handleRequestMergeWithNext = useCallback(
    (segmentId: string) => {
      const ctx = splitMergeContextRef.current;
      if (ctx.isBatchRunning) return;
      const realIdx = ctx.realIndexById.get(segmentId);
      if (realIdx === undefined) return;

      const visibleList = visibleSegmentsRef.current;
      const visIdx = visibleIndexByIdRef.current.get(segmentId) ?? -1;
      const nextVisibleSegmentId =
        visIdx !== -1 ? (visibleList[visIdx + 1]?.id ?? null) : null;

      const check = canMergeWithNext(ctx.segments, realIdx, {
        importedFile: ctx.infoById.get(fileIdOf(ctx.segments[realIdx])),
        nextVisibleSegmentId,
      });
      if (!check.canMerge) {
        if (check.reason) onNotify(check.reason);
        return;
      }

      onMergeSegmentWithNext(segmentId);
      scrollToAndFocusSegment(segmentId, { focusTextarea: true });
    },
    [onMergeSegmentWithNext, onNotify, scrollToAndFocusSegment]
  );

  const restoreFocusToActiveSegment = useCallback(
    (segmentId: string | null) => {
      if (!segmentId) return;
      scrollToAndFocusSegment(segmentId, {
        focusTextarea: true,
        allowFilterReset: false,
      });
    },
    [scrollToAndFocusSegment]
  );

  const handleScrollToFindMatch = useCallback(
    (segmentId: string, selectionRange?: { start: number; end: number }) => {
      scrollToAndFocusSegment(segmentId, {
        focusTextarea: false,
        selectionRange,
        allowFilterReset: true,
      });
    },
    [scrollToAndFocusSegment]
  );

  const findReplace = useEditorFindReplace({
    segments,
    activeFilter,
    setActiveFilter,
    segmentRefs,
    editorHandlesRef,
    onSelectSegment,
    onScrollToMatch: handleScrollToFindMatch,
    onSegmentTargetChange,
    onBulkUpdateTargets,
    onNotify,
  });

  const handleActivateAndFocusSegment = useCallback(
    (segmentId: string, selectionRange?: { start: number; end: number }) => {
      scrollToAndFocusSegment(segmentId, {
        focusTextarea: true,
        selectionRange,
        allowFilterReset: false,
      });
    },
    [scrollToAndFocusSegment]
  );

  const { recordCursor, handleInsertGlossaryTerm, handleInsertTag } =
    useEditorCursorInsert({
      isStructuredFile,
      segmentationMode,
      segmentsByIdRef,
      editorHandlesRef,
      onSegmentTargetChange,
      onActivateAndFocusSegment: handleActivateAndFocusSegment,
      onNotify,
    });

  const handleCopySourceToTarget = useCallback(
    (segmentId: string) => {
      const seg = segmentsByIdRef.current.get(segmentId);
      if (!seg) return;
      if (seg.locked) {
        onNotify(`Segment #${seg.index} kilitli — kaynak metin kopyalanmadı.`);
        return;
      }
      onSegmentTargetChange(seg.id, seg.source);
      const len = seg.source.length;
      recordCursor(seg.id, len, len);
      requestAnimationFrame(() => {
        const handle = editorHandlesRef.current[seg.id];
        if (handle && handle.isConnected()) {
          handle.focus({ preventScroll: true });
          handle.setSelectionRange(len, len);
        }
      });
      onNotify(`Kaynak metin Segment #${seg.index} hedefine kopyalandı.`);
    },
    [onSegmentTargetChange, recordCursor, onNotify]
  );

  const handleInsertNextTag = useCallback(
    (segmentId: string) => {
      const seg = segmentsByIdRef.current.get(segmentId);
      if (!seg) return;
      if (seg.locked) {
        onNotify(`Segment #${seg.index} kilitli — etiket eklenmedi.`);
        return;
      }
      const nextTag = findNextMissingTag(seg.source, seg.target);
      if (!nextTag) {
        onNotify(`Segment #${seg.index} için eklenecek eksik etiket yok.`);
        return;
      }
      handleInsertTag(seg.id, nextTag);
    },
    [handleInsertTag, onNotify]
  );

  const handleOpenGoToSegment = useCallback(() => {
    returnFocusSegmentIdRef.current = highlightedSegmentId;
    setGoToModalOpen(true);
  }, [highlightedSegmentId]);

  const handleOpenQuickAddTerm = useCallback(
    (prefill: { source: string; target: string }) => {
      returnFocusSegmentIdRef.current = highlightedSegmentId;
      setQuickTermModal(prefill);
    },
    [highlightedSegmentId]
  );

  const handleShortcutScrollFocus = useCallback(
    (segmentId: string) => {
      scrollToAndFocusSegment(segmentId, {
        focusTextarea: true,
        allowFilterReset: false,
      });
    },
    [scrollToAndFocusSegment]
  );

  const { handleSegmentKeyDown } = useSegmentEditorShortcuts({
    bindings: shortcutBindings,
    highlightedSegmentId,
    hasSegments: segments.length > 0,
    isModalBlocking:
      Boolean(splittingSegmentId) ||
      pendingClear !== null ||
      goToModalOpen ||
      quickTermModal !== null ||
      pendingBulk !== null,
    visibleSegmentsRef,
    confirmedSegmentIdsRef: doneSegmentIdsRef,
    segmentRefs,
    editorHandlesRef,
    onOpenFind: findReplace.openFind,
    onOpenGoToSegment: handleOpenGoToSegment,
    onOpenQuickAddTerm: handleOpenQuickAddTerm,
    onRequestSplitSegment: handleRequestSplitSegment,
    onRequestMergeWithNext: handleRequestMergeWithNext,
    onPreTranslateSegment,
    onToggleLockSegment,
    onConfirmSegment,
    onConfirmSegmentWithoutTm,
    onCopySourceToTarget: handleCopySourceToTarget,
    onInsertNextTag: handleInsertNextTag,
    isProofreading,
    onTogglePeekSource: toggleShowSource,
    onSelectSegment,
    onScrollAndFocusSegment: handleShortcutScrollFocus,
    onNotify,
  });

  const handleJumpToSegmentIndex = useCallback(
    (segmentIndex: number) => {
      setGoToModalOpen(false);
      const resolved = resolveJumpTarget(
        allSegments,
        visibleIndexByIdRef.current,
        segmentIndex
      );
      if (!resolved.segment) return;
      if (!segmentsByIdRef.current.has(resolved.segment.id)) {
        setActiveFilter('all');
        onFocusSegment(resolved.segment.id);
        return;
      }

      scrollToAndFocusSegment(resolved.segment.id, {
        focusTextarea: true,
        allowFilterReset: true,
      });
    },
    [allSegments, onFocusSegment, scrollToAndFocusSegment]
  );

  const activeSegmentIndex = useMemo(() => {
    if (!highlightedSegmentId) return null;
    const idx = realIndexById.get(highlightedSegmentId);
    return idx !== undefined ? segments[idx].index : null;
  }, [segments, highlightedSegmentId, realIndexById]);

  const registerRowRef = useCallback(
    (segmentId: string, el: HTMLDivElement | null) => {
      if (el) segmentRefs.current[segmentId] = el;
      else delete segmentRefs.current[segmentId];
    },
    []
  );

  const registerEditorHandle = useCallback(
    (segmentId: string, handle: TargetEditorHandle | null) => {
      if (handle) editorHandlesRef.current[segmentId] = handle;
      else delete editorHandlesRef.current[segmentId];
    },
    []
  );

  const isBatchRunning = Boolean(batchProgress);
  const hasVisibleRows = segments.length > 0 && visibleSegments.length > 0;
  const virtualItems = rowVirtualizer.getVirtualItems();

  return (
    <section
      className={`bg-surface ${
        hasVisibleRows
          ? 'flex h-[72vh] flex-col lg:h-[calc(100vh-var(--hm-shell-offset))]'
          : 'min-h-[calc(100vh-var(--hm-shell-offset))]'
      }`}
    >
      <EditorToolbar
        isPreviewOpen={isPreviewOpen}
        onTogglePreview={onTogglePreview}
        workMode={workMode}
        onWorkModeChange={handleWorkModeChange}
        onRequestBulkDecision={setPendingBulk}
        showSource={showSource}
        onToggleShowSource={toggleShowSource}
        peekSourceShortcut={shortcutBindings.peek_source}
        fileSelector={
          fileSummaries && (
            <FileSelector
              files={fileSummaries}
              activeFileId={activeFileId}
              onSelect={onSelectFile}
              onAddFiles={onAddFiles}
            />
          )
        }
        hasSegments={segments.length > 0}
        activeFilter={activeFilter}
        onSelectFilter={setActiveFilter}
        filterCounts={filterCounts}
        batchProgress={batchProgress}
        onPreTranslateEmptySegments={onPreTranslateEmptySegments}
        onCancelBatchPreTranslate={onCancelBatchPreTranslate}
        onRequestClear={setPendingClear}
        showInvisibles={showInvisibles}
        onToggleShowInvisibles={onToggleShowInvisibles}
        compactTags={compactTags}
        onToggleCompactTags={onToggleCompactTags}
        annotationMode={annotationMode}
        onToggleAnnotationMode={onToggleAnnotationMode}
        errorSpanCount={errorSpans?.length ?? 0}
        defaultMaxChars={defaultMaxChars}
        onSetProjectDefaultMaxChars={onSetProjectDefaultMaxChars}
        toneProfile={toneProfile}
        onToneProfileChange={onToneProfileChange}
        isRightPanelCollapsed={isRightPanelCollapsed}
        onToggleRightPanel={onToggleRightPanel}
        rightPanelBadgeCount={rightPanelBadgeCount}
        findShortcut={shortcutBindings.find}
        findReplaceShortcut={shortcutBindings.find_replace}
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

      {!hasVisibleRows ? (
        <EditorEmptyState
          mode={segments.length === 0 ? 'no-segments' : 'no-filter-matches'}
          onTriggerFileImport={onTriggerFileImport}
          onOpenImportView={onOpenImportView}
          onLoadSample={onLoadSample}
          onResetFilter={() => setActiveFilter('all')}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Virtualized Variable-Height Viewport */}
          <div
            ref={scrollContainerRef}
            data-testid="segment-grid-viewport"
            className="min-h-0 flex-1 overflow-y-auto"
          >
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {virtualItems.map((virtualRow) => {
                const heading = headingAt(virtualRow.index);
                const paragraph = paragraphs?.[virtualRow.index];
                if (paragraph) {
                  return (
                    <div
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      ref={rowVirtualizer.measureElement}
                      className="absolute left-0 top-0 w-full"
                      style={{ transform: `translateY(${virtualRow.start}px)` }}
                    >
                      {heading && <FileHeading file={heading} />}
                      <ProofreadingParagraph
                        segments={paragraph}
                        activeSegmentId={activeEdit?.segmentId ?? null}
                        highlightedSegmentId={highlightedSegmentId}
                        initialSelection={activeEdit?.selection ?? null}
                        issuesBySegment={issuesBySegment}
                        baselines={revisionBaselines}
                        showSource={showSource}
                        onToggleSource={toggleShowSource}
                        sourceShortcut={shortcutBindings.peek_source}
                        sourceLangIso={getLangIso(sourceLang ?? 'EN')}
                        targetLangIso={targetLangIso}
                        spellCheckEnabled={spellCheckEnabled}
                        compactTags={compactTags}
                        showInvisibles={showInvisibles}
                        onActivate={handleActivateSentence}
                        onClose={handleCloseSentence}
                        onChange={onSegmentTargetChange}
                        onCommit={onCommitProofread}
                        onKeyDown={(event, segmentId) =>
                          handleSegmentKeyDown(
                            event,
                            segmentId,
                            visibleIndexById.get(segmentId) ?? -1
                          )
                        }
                        onRecordCursor={recordCursor}
                        registerRowRef={registerRowRef}
                        registerEditorHandle={registerEditorHandle}
                      />
                    </div>
                  );
                }
                const segment = visibleSegments[virtualRow.index];
                if (!segment || paragraphs) return null;

                const splitCheck = getSplitSegmentCheck(segment);
                const realIdx = realIndexById.get(segment.id) ?? -1;
                const nextVisibleSegmentId =
                  visibleSegments[virtualRow.index + 1]?.id ?? null;
                const mergeCheck = canMergeWithNext(segments, realIdx, {
                  importedFile: infoById.get(fileIdOf(segment)),
                  nextVisibleSegmentId,
                });

                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    data-active={highlightedSegmentId === segment.id || undefined}
                    className="hm-row border-b border-line-subtle"
                  >
                    {heading && <FileHeading file={heading} />}
                    <SegmentRow
                      segment={segment}
                      visibleIdx={virtualRow.index}
                      compiledGlossary={compiledGlossary}
                      autoSuggestGlossary={autoSuggestGlossary}
                      autoSuggestEnabled={autoSuggestEnabled}
                      predictiveTypingEnabled={predictiveTypingEnabled}
                      imageCount={segmentImageIds?.[segment.id]?.length ?? 0}
                      tmPhrases={
                        tmPhrases?.segmentId === segment.id
                          ? tmPhrases.phrases
                          : undefined
                      }
                      spellCheckEnabled={spellCheckEnabled}
                      showInvisibles={showInvisibles}
                      compactTags={compactTags}
                      defaultMaxChars={defaultMaxChars}
                      sourceLangIso={getLangIso(sourceLang ?? 'EN')}
                      targetLangIso={targetLangIso}
                      shortcutBindings={shortcutBindings}
                      issueCounts={issuesBySegment.get(segment.id)}
                      hasRunQa={hasRunQa}
                      layoutEpoch={effectiveLayoutEpoch}
                      isHighlighted={highlightedSegmentId === segment.id}
                      isEditingActive={activeEdit?.segmentId === segment.id}
                      initialClickCoords={
                        activeEdit?.segmentId === segment.id
                          ? activeEdit.clickCoords
                          : null
                      }
                      initialSelection={
                        activeEdit?.segmentId === segment.id
                          ? activeEdit.selection
                          : null
                      }
                      isConfirmed={Boolean(confirmedSegmentIds[segment.id])}
                      isAiDraft={Boolean(aiTranslatedSegmentIds[segment.id])}
                      isPropagated={
                        propagatedSegmentIds?.[segment.id] === 'propagated'
                      }
                      isRevision={isRevision}
                      baseline={revisionBaselines?.[segment.id]?.target}
                      isReviewed={Boolean(reviewedSegmentIds?.[segment.id])}
                      onAcceptChanges={onAcceptChanges}
                      onRejectChanges={onRejectChanges}
                      pendingSuggestion={pendingSuggestions?.[segment.id] ?? null}
                      onAcceptPendingSuggestion={onAcceptPendingSuggestion}
                      onDismissPendingSuggestion={onDismissPendingSuggestion}
                      annotationMode={annotationMode}
                      segmentErrorSpans={errorSpansBySegment.get(segment.id)}
                      onAddErrorSpan={onAddErrorSpan}
                      onDeleteErrorSpan={onDeleteErrorSpan}
                      isTranslatingThis={translatingSegmentId === segment.id}
                      isBatchRunning={isBatchRunning}
                      hasSearchMatch={
                        findReplace.findOpen &&
                        findReplace.findQuery.length > 0 &&
                        findReplace.matchSegmentIds.has(segment.id)
                      }
                      isSubtitleMode={isSubtitle(segment)}
                      maxSubtitleCps={maxSubtitleCps}
                      maxSubtitleLineLength={maxSubtitleLineLength}
                      canSplit={splitCheck.canSplit}
                      splitDisabledReason={splitCheck.reason}
                      canMergeNext={mergeCheck.canMerge}
                      mergeDisabledReason={mergeCheck.reason}
                      onSelectSegment={onSelectSegment}
                      onActivateEdit={handleActivateEdit}
                      onSegmentTargetChange={onSegmentTargetChange}
                      onToggleConfirmSegment={onToggleConfirmSegment}
                      onPreTranslateSegment={onPreTranslateSegment}
                      onToggleLockSegment={onToggleLockSegment}
                      onSetSegmentComment={onSetSegmentComment}
                      onSetSegmentMaxChars={onSetSegmentMaxChars}
                      onOpenSplitModal={handleRequestSplitSegment}
                      onMergeWithNext={handleRequestMergeWithNext}
                      onInsertTerm={handleInsertGlossaryTerm}
                      onInsertTag={handleInsertTag}
                      onKeyDown={handleSegmentKeyDown}
                      onRecordCursor={recordCursor}
                      registerRowRef={registerRowRef}
                      registerEditorHandle={registerEditorHandle}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <SplitSegmentModal
        segment={splittingSegment}
        onConfirmSplit={handleConfirmSplitModal}
        onCancel={() => setSplittingSegmentId(null)}
      />

      <GoToSegmentModal
        isOpen={goToModalOpen}
        totalSegments={allSegments.length}
        currentSegmentIndex={activeSegmentIndex}
        onJump={handleJumpToSegmentIndex}
        onCancel={() => {
          setGoToModalOpen(false);
          restoreFocusToActiveSegment(returnFocusSegmentIdRef.current);
        }}
      />

      <QuickAddTermModal
        isOpen={quickTermModal !== null}
        initialSource={quickTermModal?.source ?? ''}
        initialTarget={quickTermModal?.target ?? ''}
        sourceLang={sourceLang ?? 'EN'}
        targetLang={targetLang ?? 'TR'}
        lists={termLists}
        onConfirm={(term, listId) => {
          onAddGlossaryTerm(term, listId);
          setQuickTermModal(null);
          restoreFocusToActiveSegment(returnFocusSegmentIdRef.current);
        }}
        onCancel={() => {
          setQuickTermModal(null);
          restoreFocusToActiveSegment(returnFocusSegmentIdRef.current);
        }}
      />

      <ConfirmDialog
        isOpen={pendingBulk !== null}
        variant="warning"
        title={
          pendingBulk === 'reject'
            ? 'Tüm değişiklikler reddedilsin mi?'
            : 'Tüm değişiklikler kabul edilsin mi?'
        }
        description={
          <>
            <strong className="text-fg">{filterCounts.changed} segmentte</strong>{' '}
            {pendingBulk === 'reject'
              ? 'revizyondan önceki metin ve çevirmen onayı geri gelir; yapılan düzeltmeler silinir. Kilitli segmentler değişmez.'
              : 'yeni metin kalır ve değişiklik işaretleri kalkar. Önceki metinler artık görüntülenemez.'}{' '}
            Bu işlem geri alınamaz.
          </>
        }
        confirmLabel={
          pendingBulk === 'reject' ? 'Tümünü reddet' : 'Tümünü kabul et'
        }
        onCancel={() => setPendingBulk(null)}
        onConfirm={() => {
          const ids = Object.keys(revisionBaselines ?? {});
          if (pendingBulk === 'reject') onRejectChanges(ids);
          else onAcceptChanges(ids);
          setPendingBulk(null);
        }}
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
                {allSegments.length} segmentin
              </strong>{' '}
              kaynak ve hedef metinleri, onay durumları, kilitleri ve notları
              kalıcı olarak silinecek. Bu işlem geri alınamaz.
            </>
          ) : (
            <>
              {activeFileId ? 'Seçili dosyada kilitli olmayan' : 'Kilitli olmayan'}{' '}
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
