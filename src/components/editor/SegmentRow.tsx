import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Circle,
  CircleDashed,
  Clock,
  FileCode2,
  Highlighter,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Merge,
  MessageSquare,
  Ruler,
  Scissors,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { resolveSegmentStatus } from '../../types/qa';
import {
  computeAutoSuggestions,
  type ActiveToken,
  type AutoSuggestItem,
} from '../../utils/autoSuggest';
import type { CaretViewportCoords } from '../../utils/caretCoords';
import { summarizeInvisibleChars } from '../../utils/invisibleChars';
import { matchesShortcut } from '../../utils/shortcutProfiles';
import {
  computeSubtitleMetrics,
  countTextCharsWithoutTags,
  evaluateCharLimit,
} from '../../utils/tagUtils';
import { AutoSuggestPopover } from '../AutoSuggestPopover';
import { HighlightedSourceText } from '../HighlightedSourceText';
import {
  AtomicTargetEditor,
  type TargetEditorHandle,
} from './AtomicTargetEditor';
import { PassiveTargetDisplay } from './PassiveTargetDisplay';
import {
  ErrorSpanChipsStrip,
  TargetErrorSpanSurface,
} from './TargetErrorSpanSurface';
import type { SegmentRowProps } from './types';

/**
 * Memoized single source/target segment row. Keeps AutoSuggest, comment draft,
 * focus, and auto-resize state strictly row-local so sibling rows never
 * re-render on keystrokes (ready to slot directly into `@tanstack/react-virtual`).
 */
export const SegmentRow = memo(function SegmentRow({
  segment,
  visibleIdx,
  compiledGlossary,
  autoSuggestGlossary,
  autoSuggestEnabled,
  spellCheckEnabled,
  showInvisibles,
  compactTags,
  defaultMaxChars,
  targetLangIso,
  shortcutBindings,
  issueCounts,
  hasRunQa,
  isHighlighted,
  isEditingActive,
  initialClickCoords,
  initialSelection,
  isConfirmed,
  isAiDraft,
  pendingSuggestion,
  onAcceptPendingSuggestion,
  onDismissPendingSuggestion,
  annotationMode = false,
  segmentErrorSpans,
  onAddErrorSpan,
  onDeleteErrorSpan,
  isTranslatingThis,
  isBatchRunning,
  hasSearchMatch,
  isSubtitleMode,
  maxSubtitleCps,
  maxSubtitleLineLength,
  canSplit,
  splitDisabledReason,
  canMergeNext,
  mergeDisabledReason,
  onSelectSegment,
  onActivateEdit,
  onSegmentTargetChange,
  onToggleConfirmSegment,
  onPreTranslateSegment,
  onToggleLockSegment,
  onSetSegmentComment,
  onSetSegmentMaxChars,
  onOpenSplitModal,
  onMergeWithNext,
  onInsertTerm,
  onInsertTag,
  onKeyDown,
  onRecordCursor,
  registerRowRef,
  registerEditorHandle,
}: SegmentRowProps) {
  // Row-local comment, limit editor & focus state (never touches sibling rows)
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [limitEditorOpen, setLimitEditorOpen] = useState(false);
  const [limitDraft, setLimitDraft] = useState('');
  const [isEditorFocused, setIsEditorFocused] = useState(false);

  // Row-local CodeMirror handle & AutoSuggest state (isolated to this active row)
  const localHandleRef = useRef<TargetEditorHandle | null>(null);
  const suggestDismissedRef = useRef(false);
  const [suggestState, setSuggestState] = useState<{
    items: AutoSuggestItem[];
    token: ActiveToken;
    activeIndex: number;
    coords: CaretViewportCoords;
  } | null>(null);

  const isLocked = Boolean(segment.locked);
  const comment = segment.comment ?? '';
  const hasComment = comment.trim().length > 0;

  const closeSuggest = useCallback(() => {
    setSuggestState(null);
  }, []);

  useEffect(() => {
    if (isLocked || !autoSuggestEnabled || !isEditingActive) {
      setSuggestState(null);
    }
  }, [isLocked, autoSuggestEnabled, isEditingActive]);

  const handleRegisterLocalHandle = useCallback(
    (handle: TargetEditorHandle | null) => {
      localHandleRef.current = handle;
      registerEditorHandle(segment.id, handle);
    },
    [registerEditorHandle, segment.id]
  );

  const runAutoSuggest = useCallback(
    (targetValue: string, caretPos: number, manual: boolean) => {
      if (isLocked || !autoSuggestEnabled) {
        setSuggestState(null);
        return;
      }
      if (!manual && suggestDismissedRef.current) {
        return;
      }
      const { items, token } = computeAutoSuggestions({
        source: segment.source,
        target: targetValue,
        caretPos,
        glossary: autoSuggestGlossary,
        manual,
      });
      if (items.length === 0) {
        setSuggestState(null);
        return;
      }
      const coords = localHandleRef.current?.getCaretCoords(caretPos);
      if (!coords) {
        setSuggestState(null);
        return;
      }
      setSuggestState({
        items,
        token,
        activeIndex: 0,
        coords,
      });
    },
    [isLocked, autoSuggestEnabled, segment.source, autoSuggestGlossary]
  );

  const applySuggestion = useCallback(
    (item: AutoSuggestItem) => {
      if (isLocked || !suggestState) return;
      const { token } = suggestState;
      const currentVal = localHandleRef.current?.getValue() ?? segment.target;
      const safeStart = Math.max(0, Math.min(token.start, currentVal.length));
      const safeEnd = Math.max(
        safeStart,
        Math.min(token.end, currentVal.length)
      );
      const nextCaret = safeStart + item.text.length;

      suggestDismissedRef.current = false;
      setSuggestState(null);

      if (localHandleRef.current && localHandleRef.current.isConnected()) {
        localHandleRef.current.insertTextAtCursor(item.text, safeStart, safeEnd);
        onRecordCursor(segment.id, nextCaret, nextCaret);
      } else {
        const nextVal =
          currentVal.slice(0, safeStart) + item.text + currentVal.slice(safeEnd);
        onSegmentTargetChange(segment.id, nextVal);
        onRecordCursor(segment.id, nextCaret, nextCaret);
      }
    },
    [
      isLocked,
      suggestState,
      segment.id,
      segment.target,
      onRecordCursor,
      onSegmentTargetChange,
    ]
  );

  const handleCodeMirrorKeyDown = useCallback(
    (nativeEvent: KeyboardEvent, view: EditorView): boolean => {
      const isCtrlOrMeta = nativeEvent.ctrlKey || nativeEvent.metaKey;

      // 1. Manual AutoSuggest trigger (profile-driven, default Ctrl+Space)
      if (
        !isLocked &&
        autoSuggestEnabled &&
        shortcutBindings.auto_suggest &&
        matchesShortcut(nativeEvent, shortcutBindings.auto_suggest)
      ) {
        nativeEvent.preventDefault();
        nativeEvent.stopPropagation();
        suggestDismissedRef.current = false;
        const docText = view.state.doc.toString();
        const caretPos = view.state.selection.main.head;
        runAutoSuggest(docText, caretPos, true);
        return true;
      }

      // 2. Active AutoSuggest popover navigation
      if (suggestState && suggestState.items.length > 0) {
        if (!isCtrlOrMeta && !nativeEvent.altKey) {
          if (nativeEvent.key === 'ArrowDown') {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            setSuggestState((prev) =>
              prev
                ? {
                    ...prev,
                    activeIndex: (prev.activeIndex + 1) % prev.items.length,
                  }
                : null
            );
            return true;
          }
          if (nativeEvent.key === 'ArrowUp') {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            setSuggestState((prev) =>
              prev
                ? {
                    ...prev,
                    activeIndex:
                      (prev.activeIndex - 1 + prev.items.length) %
                      prev.items.length,
                  }
                : null
            );
            return true;
          }
          if (
            (nativeEvent.key === 'Tab' || nativeEvent.key === 'Enter') &&
            !nativeEvent.shiftKey
          ) {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            const chosen =
              suggestState.items[suggestState.activeIndex] ??
              suggestState.items[0];
            if (chosen) {
              applySuggestion(chosen);
            }
            return true;
          }
          if (nativeEvent.key === 'Escape') {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            suggestDismissedRef.current = true;
            setSuggestState(null);
            return true;
          }
          if (
            nativeEvent.key === 'ArrowLeft' ||
            nativeEvent.key === 'ArrowRight' ||
            nativeEvent.key === 'Home' ||
            nativeEvent.key === 'End'
          ) {
            setSuggestState(null);
          }
        }

        if (isCtrlOrMeta || nativeEvent.altKey) {
          setSuggestState(null);
        }
      }

      // 3. Ghost AGT suggestion keyboard controls: Tab accepts (when target empty), Esc dismisses
      if (pendingSuggestion && !isLocked && !isCtrlOrMeta && !nativeEvent.altKey) {
        const currentText = view.state.doc.toString();
        if (
          nativeEvent.key === 'Tab' &&
          !nativeEvent.shiftKey &&
          currentText.trim().length === 0 &&
          onAcceptPendingSuggestion
        ) {
          nativeEvent.preventDefault();
          nativeEvent.stopPropagation();
          onAcceptPendingSuggestion(segment.id);
          return true;
        }
        if (nativeEvent.key === 'Escape' && onDismissPendingSuggestion) {
          nativeEvent.preventDefault();
          nativeEvent.stopPropagation();
          onDismissPendingSuggestion(segment.id);
          return true;
        }
      }

      // 4. Profile-driven CAT shortcuts (Hermes / Trados / memoQ)
      return onKeyDown(nativeEvent, segment.id, visibleIdx);
    },
    [
      isLocked,
      autoSuggestEnabled,
      shortcutBindings.auto_suggest,
      suggestState,
      pendingSuggestion,
      onAcceptPendingSuggestion,
      onDismissPendingSuggestion,
      onKeyDown,
      segment.id,
      visibleIdx,
      runAutoSuggest,
      applySuggestion,
    ]
  );

  const openCommentEditor = () => {
    setCommentDraft(comment);
    setCommentOpen(true);
  };

  const saveComment = () => {
    onSetSegmentComment(segment.id, commentDraft);
    setCommentOpen(false);
  };

  const deleteComment = () => {
    onSetSegmentComment(segment.id, '');
    setCommentDraft('');
    setCommentOpen(false);
  };

  const hasCritical = (issueCounts?.critical ?? 0) > 0;
  const hasWarning = (issueCounts?.warning ?? 0) > 0;
  const hasSuggestion = (issueCounts?.suggestion ?? 0) > 0;
  const isEmptyTarget =
    segment.source.trim().length > 0 && segment.target.trim().length === 0;
  const isQaFlagged = hasCritical || (hasRunQa && isEmptyTarget);

  const subMetrics =
    isSubtitleMode && segment.meta?.durationSec !== undefined
      ? computeSubtitleMetrics(
          segment.target,
          segment.meta.durationSec,
          maxSubtitleCps,
          maxSubtitleLineLength
        )
      : null;

  const hasSubtitleAlert = Boolean(
    subMetrics && (subMetrics.cpsExceeded || subMetrics.lineLengthExceeded)
  );

  const effectiveMaxChars = segment.maxChars ?? defaultMaxChars;
  const charMetrics =
    effectiveMaxChars !== undefined && effectiveMaxChars > 0
      ? evaluateCharLimit(segment.target, effectiveMaxChars)
      : null;
  const isCharLimitExceeded = charMetrics?.status === 'exceeded';
  const showCharFooter =
    charMetrics !== null ||
    isHighlighted ||
    isEditorFocused ||
    limitEditorOpen;
  const displayCharCount = charMetrics
    ? charMetrics.charCount
    : showCharFooter
      ? countTextCharsWithoutTags(segment.target)
      : 0;

  const targetInvisibleSummary =
    showInvisibles && isEditorFocused && segment.target.length > 0
      ? summarizeInvisibleChars(segment.target)
      : null;

  const segmentStatus = resolveSegmentStatus(
    segment,
    isConfirmed ? { [segment.id]: true } : undefined,
    isAiDraft ? { [segment.id]: true } : undefined
  );
  const isMachineDraft = segmentStatus === 'machine_draft';
  const showRowActions =
    isHighlighted || isEditorFocused || commentOpen || isTranslatingThis;

  const targetSurfaceClass = isLocked
    ? 'cursor-default border-dashed border-warning-border/60 bg-input-readonly/60 pr-24 text-fg-muted opacity-90 focus-within:border-warning-border focus-within:ring-warning-ring'
    : isQaFlagged || isCharLimitExceeded
      ? 'border-qa-flagged-border bg-qa-flagged-bg text-fg focus-within:border-danger-solid focus-within:ring-danger-ring'
      : hasSubtitleAlert || charMetrics?.status === 'warning'
        ? 'border-warning-border bg-warning-soft/30 text-fg focus-within:border-warning-solid focus-within:ring-warning-ring'
        : isHighlighted || isEditingActive
          ? 'border-line-subtle bg-input text-fg focus-within:border-accent focus-within:ring-accent-ring'
          : 'border-transparent bg-transparent text-fg hover:border-line-subtle hover:bg-input/70 focus-within:border-accent focus-within:bg-input focus-within:ring-accent-ring';

  const activePlaceholder = isLocked
    ? `Kilitli segment — düzenlemek için kilidi açın${
        shortcutBindings.toggle_lock
          ? ` (${shortcutBindings.toggle_lock})`
          : ''
      }`
    : isSubtitleMode
      ? 'Altyazı çevirisini buraya yazın (satır kırmak için Enter)...'
      : isQaFlagged && isEmptyTarget
        ? `Çeviri eksik — yazın${
            shortcutBindings.ai_translate
              ? ` veya ${shortcutBindings.ai_translate} ile AI Çevir kullanın`
              : ''
          }...`
        : `Çevirinizi buraya yazın${
            shortcutBindings.ai_translate
              ? ` veya ${shortcutBindings.ai_translate} ile AI Çevir kullanın`
              : ''
          }...`;

  const passivePlaceholder = isLocked
    ? ''
    : isEmptyTarget
      ? isQaFlagged
        ? 'Çeviri eksik...'
        : 'Çeviri...'
      : '';

  return (
    <div
      id={segment.id}
      ref={(el) => registerRowRef(segment.id, el)}
      onClick={() => onSelectSegment(segment.id)}
      className={`group/row relative flex flex-col gap-1.5 px-3 py-1.5 transition-colors ${
        isHighlighted
          ? 'segment-highlight-pulse bg-accent-row'
          : hasSearchMatch
            ? 'bg-warning-row'
            : isLocked
              ? 'bg-row-locked hover:bg-subtle/70'
              : hasCritical || hasSubtitleAlert || isCharLimitExceeded
                ? 'bg-danger-row hover:bg-subtle/70'
                : 'hover:bg-subtle/50'
      }`}
    >
      {isHighlighted && (
        <span
          className="pointer-events-none absolute bottom-0 left-0 top-0 w-[3px] bg-active-row-bar"
          aria-hidden="true"
        />
      )}

      {/* Subtitle Metadata Strip */}
      {isSubtitleMode && segment.meta && subMetrics && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle pb-2 text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium text-fuchsia-fg">
              <Clock className="h-3.5 w-3.5" />
              {segment.meta.startTime} → {segment.meta.endTime}
            </span>
            <span className="text-fg-muted">
              {subMetrics.durationSec} sn
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
            <span
              className={`inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 font-semibold ${
                subMetrics.cpsExceeded
                  ? 'bg-danger-soft text-danger-fg'
                  : 'text-fg-secondary'
              }`}
            >
              {subMetrics.cpsExceeded && (
                <AlertTriangle className="h-3 w-3 text-danger-icon" />
              )}
              {subMetrics.cps} CPS
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 font-semibold ${
                subMetrics.lineLengthExceeded
                  ? 'bg-warning-soft text-warning-fg'
                  : 'text-fg-secondary'
              }`}
            >
              {subMetrics.lineLengthExceeded && (
                <AlertTriangle className="h-3 w-3 text-warning-icon" />
              )}
              {subMetrics.lineLengths.length > 0
                ? `Satır: ${subMetrics.lineLengths.join(' / ')} krk`
                : '0 krk'}
            </span>
          </div>
        </div>
      )}

      {/* Main 3+1 Spine Row: # (42px) | Source (1fr) | Status Spine (32px) | Target (1fr) */}
      <div className="grid gap-2 md:grid-cols-[42px_minmax(0,1fr)_32px_minmax(0,1fr)]">
        {/* Column 1: Compact Index + Issue / LQA Counters */}
        <div className="flex flex-row items-center justify-between gap-1 pt-0.5 md:flex-col md:items-center md:justify-start">
          <span
            className={`ui-transition inline-flex h-5 min-w-[32px] items-center justify-center rounded-badge px-1 text-micro font-semibold tabular-nums ${
              isHighlighted
                ? 'bg-accent text-on-accent'
                : isConfirmed
                  ? 'bg-success-soft text-success-fg'
                  : 'text-fg-muted'
            }`}
          >
            #{segment.index}
          </span>

          <div className="flex flex-wrap items-center justify-center gap-0.5">
            {isMachineDraft && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs border border-dashed border-ai-border bg-ai-soft px-1 py-0 text-[10px] font-semibold text-ai-fg"
                title="Makine Taslağı (machine_draft) — çevirmen onayı bekliyor"
              >
                <Bot className="h-2.5 w-2.5" aria-hidden="true" />
                MT
              </span>
            )}
            {hasCritical && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs bg-danger-soft px-1 py-0 text-[10px] font-semibold tabular-nums text-danger-fg"
                title={`${issueCounts?.critical} kritik hata`}
              >
                <AlertCircle className="h-2.5 w-2.5" aria-hidden="true" />
                {issueCounts?.critical}
              </span>
            )}
            {hasWarning && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs bg-warning-soft px-1 py-0 text-[10px] font-semibold tabular-nums text-warning-fg"
                title={`${issueCounts?.warning} uyarı`}
              >
                <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                {issueCounts?.warning}
              </span>
            )}
            {hasSuggestion && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs bg-info-soft px-1 py-0 text-[10px] font-semibold tabular-nums text-info-fg"
                title={`${issueCounts?.suggestion} öneri`}
              >
                <Info className="h-2.5 w-2.5" aria-hidden="true" />
                {issueCounts?.suggestion}
              </span>
            )}
            {segmentErrorSpans && segmentErrorSpans.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs border border-warning-border bg-warning-soft px-1 py-0 text-[10px] font-semibold tabular-nums text-warning-fg"
                title={`${segmentErrorSpans.length} LQA Error Span işareti`}
              >
                <Highlighter className="h-2.5 w-2.5" aria-hidden="true" />
                {segmentErrorSpans.length}
              </span>
            )}
          </div>
        </div>

        {/* Column 2: Source Segment — Clean borderless document typography */}
        <div
          data-segment-source-id={segment.id}
          className="min-w-0 break-words px-1 py-1 text-[14.5px] font-normal leading-[var(--lg-editor-line-height)] text-fg"
        >
          {(segment.meta?.keyPath ||
            segment.meta?.unitId ||
            segment.meta?.poPluralIndex !== undefined) && (
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
              {segment.meta?.keyPath && (
                <span className="inline-flex items-center gap-1 rounded-xs border border-warning-border bg-warning-soft px-1.5 py-0.5 font-mono text-xs text-warning-fg">
                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                  {segment.meta.keyPath}
                </span>
              )}
              {segment.meta?.unitId && (
                <span className="inline-flex items-center gap-1 rounded-xs border border-success-border bg-success-soft px-1.5 py-0.5 font-mono text-xs text-success-fg">
                  <FileCode2 className="h-3 w-3" aria-hidden="true" />
                  {segment.meta.unitId}
                </span>
              )}
              {segment.meta?.poPluralIndex !== undefined && (
                <span className="inline-flex items-center rounded-xs border border-accent-border bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-fg">
                  Çoğul [{segment.meta.poPluralIndex}]
                </span>
              )}
            </div>
          )}
          {segment.meta?.poDeveloperComment && (
            <div
              title="Geliştirici bağlam notu (.po / .pot — salt-okunur)"
              className="mb-1.5 rounded-xs border border-info-border bg-info-soft/70 px-2 py-1 text-xs leading-snug text-info-fg"
            >
              <span className="font-semibold">Geliştirici notu:</span>{' '}
              {segment.meta.poDeveloperComment}
            </div>
          )}
          {segment.meta?.resxComment && (
            <div
              title="Kaynak bağlam notu (.resx — salt-okunur)"
              className="mb-1.5 rounded-xs border border-info-border bg-info-soft/70 px-2 py-1 text-xs leading-snug text-info-fg"
            >
              <span className="font-semibold">RESX bağlam notu:</span>{' '}
              {segment.meta.resxComment}
            </div>
          )}
          <div>
            {segment.source ? (
              <HighlightedSourceText
                text={segment.source}
                targetText={segment.target}
                compiledGlossary={compiledGlossary}
                segmentId={segment.id}
                showInvisibles={showInvisibles}
                compactTags={compactTags}
                onInsertTerm={onInsertTerm}
                onInsertTag={onInsertTag}
              />
            ) : (
              <span className="italic text-fg-subtle">
                (Boş kaynak segment)
              </span>
            )}
          </div>
        </div>

        {/* Column 3: Middle Status Spine (32px — color-blind safe glyph + thin vertical rail) */}
        <div className="relative flex flex-row items-center justify-start gap-1.5 md:flex-col md:items-center md:justify-start md:pt-1">
          <span
            aria-hidden="true"
            className={`pointer-events-none hidden md:block absolute bottom-0 top-0 left-1/2 w-[2px] -translate-x-1/2 rounded-xs ${
              hasCritical || isCharLimitExceeded || hasSubtitleAlert
                ? 'bg-danger-bar'
                : isConfirmed
                  ? 'bg-success-bar'
                  : isLocked || hasWarning
                    ? 'bg-warning-bar'
                    : isMachineDraft
                      ? 'bg-ai-icon'
                      : 'bg-line-subtle'
            }`}
          />

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleConfirmSegment(segment.id);
            }}
            aria-pressed={isConfirmed}
            aria-label={
              isConfirmed
                ? `Segment #${segment.index} onaylandı — taslağa almak için tıklayın`
                : `Segment #${segment.index} durum: ${
                    hasCritical || isCharLimitExceeded || hasSubtitleAlert
                      ? 'QA hatalı'
                      : isLocked
                        ? 'kilitli'
                        : isMachineDraft
                          ? 'MT taslak'
                          : isEmptyTarget
                            ? 'boş'
                            : 'taslak'
                  } — onaylamak için tıklayın`
            }
            title={
              isConfirmed
                ? 'Onaylandı — Taslak durumuna almak için tıklayın'
                : `${
                    hasCritical || isCharLimitExceeded || hasSubtitleAlert
                      ? 'QA Hatalı'
                      : isLocked
                        ? 'Kilitli'
                        : isMachineDraft
                          ? 'MT Taslak'
                          : isEmptyTarget
                            ? 'Boş'
                            : 'Taslak'
                  } — Onaylamak için tıklayın${
                    shortcutBindings.confirm_next_unconfirmed
                      ? ` (${shortcutBindings.confirm_next_unconfirmed})`
                      : ''
                  }`
            }
            className={`ui-transition relative z-[1] inline-flex h-6 w-6 items-center justify-center rounded-badge border ${
              hasCritical || isCharLimitExceeded || hasSubtitleAlert
                ? 'border-danger-border bg-danger-soft text-danger-icon hover:bg-danger-soft-hover'
                : isConfirmed
                  ? 'border-success-border bg-success-soft text-success-icon hover:bg-success-soft-hover'
                  : isLocked
                    ? 'border-warning-border bg-warning-soft text-warning-icon hover:bg-warning-soft-hover'
                    : isMachineDraft
                      ? 'border-dashed border-ai-border bg-ai-soft text-ai-icon hover:bg-ai-soft-hover'
                      : hasWarning
                        ? 'border-warning-border bg-warning-soft text-warning-icon hover:bg-warning-soft-hover'
                        : 'border-line-subtle bg-surface text-fg-subtle hover:border-line hover:bg-subtle hover:text-fg'
            }`}
          >
            {hasCritical || isCharLimitExceeded || hasSubtitleAlert ? (
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            ) : isConfirmed ? (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : isLocked ? (
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            ) : isMachineDraft ? (
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            ) : hasWarning ? (
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            ) : isEmptyTarget ? (
              <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Circle className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {hasComment && (
            <span
              className="relative z-[1] inline-flex h-4 w-4 items-center justify-center rounded-xs bg-surface text-accent-icon"
              title={`Not: ${comment}`}
            >
              <MessageSquare className="h-3 w-3" aria-hidden="true" />
            </span>
          )}
        </div>

        {/* Column 4: Target Segment — Quiet passive surface, crisp cobalt border on focus (or Error Span LQA Surface) */}
        <div className="min-w-0">
          {annotationMode && onAddErrorSpan && onDeleteErrorSpan ? (
            <TargetErrorSpanSurface
              segmentId={segment.id}
              targetText={segment.target}
              spans={segmentErrorSpans ?? []}
              onAddErrorSpan={onAddErrorSpan}
              onDeleteErrorSpan={onDeleteErrorSpan}
            />
          ) : (
          <div className="relative">
            {isLocked && (
              <span
                className="pointer-events-none absolute right-2 top-1.5 z-[2] inline-flex items-center gap-1 rounded-badge border border-warning-border bg-warning-soft px-1.5 py-0.5 text-micro font-semibold text-warning-fg transition-opacity group-hover/row:opacity-0 group-focus-within/row:opacity-0"
                aria-hidden="true"
              >
                <Lock className="h-3 w-3" />
                Salt-okunur
              </span>
            )}

            {isEditingActive ? (
              <AtomicTargetEditor
                segmentId={segment.id}
                value={segment.target}
                sourceText={segment.source}
                readOnly={isLocked}
                spellCheck={spellCheckEnabled}
                lang={spellCheckEnabled ? targetLangIso : undefined}
                placeholder={activePlaceholder}
                compactTags={compactTags}
                showInvisibles={showInvisibles}
                ariaLabel={`Hedef segment ${segment.index}`}
                ariaAutocomplete={
                  autoSuggestEnabled && !isLocked ? 'list' : 'none'
                }
                surfaceClassName={targetSurfaceClass}
                autoFocus
                initialClickCoords={initialClickCoords}
                initialSelection={initialSelection}
                onChange={(nextVal, caretPos) => {
                  if (isLocked) return;
                  onSegmentTargetChange(segment.id, nextVal);
                  onRecordCursor(segment.id, caretPos, caretPos);
                  suggestDismissedRef.current = false;
                  runAutoSuggest(nextVal, caretPos, false);
                }}
                onSelectionChange={(start, end) => {
                  onRecordCursor(segment.id, start, end);
                }}
                onFocus={() => {
                  setIsEditorFocused(true);
                  onSelectSegment(segment.id);
                }}
                onBlur={() => {
                  setIsEditorFocused(false);
                  setSuggestState(null);
                }}
                onKeyDown={handleCodeMirrorKeyDown}
                onRegisterHandle={handleRegisterLocalHandle}
              />
            ) : (
              <PassiveTargetDisplay
                segmentId={segment.id}
                segmentIndex={segment.index}
                targetText={segment.target}
                sourceText={segment.source}
                placeholder={passivePlaceholder}
                compactTags={compactTags}
                showInvisibles={showInvisibles}
                isLocked={isLocked}
                surfaceClassName={targetSurfaceClass}
                onActivate={(coords) => onActivateEdit(segment.id, coords)}
              />
            )}

            {suggestState && (
              <AutoSuggestPopover
                items={suggestState.items}
                activeIndex={suggestState.activeIndex}
                coords={suggestState.coords}
                onSelect={applySuggestion}
                onHoverIndex={(idx) =>
                  setSuggestState((prev) =>
                    prev ? { ...prev, activeIndex: idx } : null
                  )
                }
                onDismiss={closeSuggest}
              />
            )}
          </div>
          )}

          {/* Compact saved Error Span chips shown below textarea during normal edit mode */}
          {!annotationMode && segmentErrorSpans && segmentErrorSpans.length > 0 && (
            <ErrorSpanChipsStrip
              spans={segmentErrorSpans}
              onDeleteErrorSpan={onDeleteErrorSpan}
            />
          )}

          {/* Inline AGT Ghost Suggestion Card (reduces MT-speak priming; Tab accepts, Esc dismisses) */}
          {pendingSuggestion && !isLocked && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-1.5 rounded-control border border-dashed border-ai-border bg-ai-soft/50 px-2.5 py-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ai-fg">
                  <Bot className="h-3 w-3 text-ai-icon" aria-hidden="true" />
                  AGT Hayalet Öneri
                  <span className="font-normal text-fg-muted">
                    ({pendingSuggestion.tmMatchCount} TM •{' '}
                    {pendingSuggestion.glossaryTermCount} terim)
                  </span>
                </span>
                <div className="flex items-center gap-1">
                  {onAcceptPendingSuggestion && (
                    <button
                      type="button"
                      onClick={() => onAcceptPendingSuggestion(segment.id)}
                      className="inline-flex items-center gap-1 rounded-xs bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent hover:bg-accent-hover"
                    >
                      <Check className="h-3 w-3" />
                      Kabul Et{segment.target.trim().length === 0 ? ' (Tab)' : ''}
                    </button>
                  )}
                  {onDismissPendingSuggestion && (
                    <button
                      type="button"
                      onClick={() => onDismissPendingSuggestion(segment.id)}
                      className="inline-flex items-center gap-0.5 rounded-xs border border-line bg-surface px-1.5 py-0.5 text-[11px] font-medium text-fg-muted hover:text-fg"
                    >
                      <X className="h-3 w-3" />
                      Reddet
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-[13.5px] italic leading-relaxed text-fg-secondary">
                {pendingSuggestion.translation}
              </p>
            </div>
          )}

          {/* Live Tag-Stripped Character Counter, Progress Bar & Focused Invisible Anomaly Cues */}
          {(showCharFooter || targetInvisibleSummary?.hasAnomalies) && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
              {/* Left: Focused invisible anomalies (if any) */}
              <div className="flex flex-wrap items-center gap-1.5">
                {targetInvisibleSummary?.hasAnomalies && (
                  <>
                    {targetInvisibleSummary.doubleSpaces > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-xs bg-warning-soft px-1.5 py-0.5 text-xs font-medium tabular-nums text-warning-fg">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        Çift boşluk ({targetInvisibleSummary.doubleSpaces})
                      </span>
                    )}
                    {targetInvisibleSummary.nbspCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-xs bg-warning-soft px-1.5 py-0.5 text-xs font-medium tabular-nums text-warning-fg">
                        ° NBSP ({targetInvisibleSummary.nbspCount})
                      </span>
                    )}
                    {targetInvisibleSummary.zeroWidthCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-xs bg-danger-soft px-1.5 py-0.5 text-xs font-medium tabular-nums text-danger-fg">
                        <AlertCircle className="h-3 w-3" aria-hidden="true" />
                        Gizli Unicode ({targetInvisibleSummary.zeroWidthCount})
                      </span>
                    )}
                  </>
                )}
              </div>

              {/* Right: Live Character Counter + Limit Progress / Inline Limit Editor */}
              {limitEditorOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const trimmed = limitDraft.trim();
                    if (!trimmed) {
                      onSetSegmentMaxChars(segment.id, undefined);
                      setLimitEditorOpen(false);
                      return;
                    }
                    const parsed = Number.parseInt(trimmed, 10);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      onSetSegmentMaxChars(segment.id, parsed);
                      setLimitEditorOpen(false);
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="ml-auto flex items-center gap-1"
                >
                  <label
                    htmlFor={`seg-limit-${segment.id}`}
                    className="text-xs font-medium text-fg-muted"
                  >
                    Limit:
                  </label>
                  <input
                    id={`seg-limit-${segment.id}`}
                    type="number"
                    min={1}
                    max={100000}
                    autoFocus
                    value={limitDraft}
                    onChange={(e) => setLimitDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setLimitEditorOpen(false);
                      }
                    }}
                    placeholder="Örn. 60"
                    className="w-18 rounded-xs border border-line bg-input px-1.5 py-0.5 text-xs tabular-nums text-fg focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-xs bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                  >
                    Kaydet
                  </button>
                  {segment.maxChars !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        onSetSegmentMaxChars(segment.id, undefined);
                        setLimitEditorOpen(false);
                      }}
                      className="rounded-xs border border-line bg-surface px-1.5 py-0.5 text-xs text-danger-fg hover:bg-danger-soft"
                    >
                      Kaldır
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLimitEditorOpen(false)}
                    className="rounded-xs px-1.5 py-0.5 text-xs text-fg-muted hover:text-fg"
                  >
                    İptal
                  </button>
                </form>
              ) : charMetrics ? (
                <div className="ml-auto flex items-center gap-2">
                  <div
                    className="h-1.5 w-20 overflow-hidden rounded-xs bg-muted sm:w-28"
                    role="progressbar"
                    aria-label="Karakter limiti doluluk oranı"
                    aria-valuenow={Math.min(100, charMetrics.percentage)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`ui-bar-transition h-full rounded-xs ${
                        charMetrics.status === 'exceeded'
                          ? 'bg-danger-bar'
                          : charMetrics.status === 'warning'
                            ? 'bg-warning-bar'
                            : 'bg-accent/70'
                      }`}
                      style={{
                        width: `${Math.min(100, charMetrics.percentage)}%`,
                      }}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLimitDraft(String(segment.maxChars ?? effectiveMaxChars ?? ''));
                      setLimitEditorOpen(true);
                    }}
                    title={
                      segment.maxChars !== undefined
                        ? `Segment karakter limiti (${segment.maxChars}) — düzenlemek için tıklayın`
                        : `Proje karakter limiti (${effectiveMaxChars}) — bu segment için özel limit atamak için tıklayın`
                    }
                    className={`ui-transition inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-xs tabular-nums hover:bg-subtle-hover ${
                      charMetrics.status === 'exceeded'
                        ? 'bg-danger-soft font-semibold text-danger-fg'
                        : charMetrics.status === 'warning'
                          ? 'bg-warning-soft font-semibold text-warning-fg'
                          : 'text-fg-muted'
                    }`}
                  >
                    {charMetrics.status === 'exceeded' && (
                      <AlertCircle className="h-3 w-3 shrink-0 text-danger-icon" aria-hidden="true" />
                    )}
                    {charMetrics.status === 'warning' && (
                      <AlertTriangle className="h-3 w-3 shrink-0 text-warning-icon" aria-hidden="true" />
                    )}
                    <span>
                      {charMetrics.charCount} / {charMetrics.maxChars}
                    </span>
                    {charMetrics.overflow > 0 && (
                      <span className="rounded-xs bg-danger-solid px-1 py-0 text-xs font-bold text-danger-on-solid">
                        +{charMetrics.overflow}
                      </span>
                    )}
                  </button>
                </div>
              ) : (
                <div className="ml-auto flex items-center gap-2 text-xs tabular-nums text-fg-subtle">
                  <span>{displayCharCount} krk</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLimitDraft('');
                      setLimitEditorOpen(true);
                    }}
                    title="Bu segment için karakter limiti belirle"
                    className="ui-transition inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-xs font-medium text-fg-muted hover:bg-subtle-hover hover:text-fg"
                  >
                    <Ruler className="h-3 w-3" />
                    <span>Limit</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

      </div>

      {/* Floating Compact Row Action Strip (zero impact on row height) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute right-2 top-0.5 z-20 inline-flex items-center gap-0.5 rounded-control border border-line bg-[var(--lg-surface)] px-1 py-0.5 shadow-sm transition-opacity duration-150 ${
          showRowActions
            ? 'opacity-100'
            : 'pointer-events-none opacity-0 group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100'
        }`}
      >
        <button
          type="button"
          disabled={
            isLocked ||
            isTranslatingThis ||
            isBatchRunning ||
            !segment.source.trim()
          }
          onClick={(e) => {
            e.stopPropagation();
            onPreTranslateSegment(segment.id);
          }}
          aria-label={`Segment ${segment.index} için AI Çevir`}
          title={
            isLocked
              ? 'Kilitli segment — AI Çevir devre dışı'
              : `AI Çevir — Bağlamlı ön çeviri${
                  shortcutBindings.ai_translate
                    ? ` (${shortcutBindings.ai_translate})`
                    : ''
                }`
          }
          className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-xs text-ai-btn-fg transition hover:bg-ai-btn-bg-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          {isTranslatingThis ? (
            <Loader2
              className="h-3.5 w-3.5 animate-spin text-ai-btn-icon"
              aria-hidden="true"
            />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-ai-btn-icon" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleLockSegment(segment.id);
          }}
          aria-pressed={isLocked}
          aria-label={
            isLocked
              ? `Segment ${segment.index} kilidini aç`
              : `Segment ${segment.index} kilitle`
          }
          title={
            isLocked
              ? `Kilitli — Kilidi açmak için tıklayın${
                  shortcutBindings.toggle_lock
                    ? ` (${shortcutBindings.toggle_lock})`
                    : ''
                }`
              : `Segmenti kilitle${
                  shortcutBindings.toggle_lock
                    ? ` (${shortcutBindings.toggle_lock})`
                    : ''
                }`
          }
          className={`inline-flex h-[22px] w-[22px] items-center justify-center rounded-xs transition ${
            isLocked
              ? 'bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
              : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
          }`}
        >
          {isLocked ? (
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (commentOpen) {
              setCommentOpen(false);
            } else {
              openCommentEditor();
            }
          }}
          aria-expanded={commentOpen}
          aria-label={`Segment ${segment.index} notu`}
          title={hasComment ? `Not: ${comment}` : 'Not / yorum ekle'}
          className={`relative inline-flex h-[22px] w-[22px] items-center justify-center rounded-xs transition ${
            commentOpen || hasComment
              ? 'bg-ai-soft text-ai-fg hover:bg-ai-soft-hover'
              : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          {hasComment && (
            <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-xs bg-ai-icon" />
          )}
        </button>

        <span
          title={
            isBatchRunning
              ? 'Toplu ön çeviri çalışırken bölme yapılamaz'
              : canSplit
                ? `Segmenti böl${
                    shortcutBindings.split_segment
                      ? ` (${shortcutBindings.split_segment})`
                      : ''
                  }`
                : (splitDisabledReason ?? 'Bu segment bölünemez')
          }
        >
          <button
            type="button"
            disabled={!canSplit || isBatchRunning}
            onClick={(e) => {
              e.stopPropagation();
              onOpenSplitModal(segment.id);
            }}
            aria-label={`Segment ${segment.index} böl`}
            className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-xs text-fg-muted transition hover:bg-accent-soft hover:text-accent-fg disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-fg-muted"
          >
            <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>

        <span
          title={
            isBatchRunning
              ? 'Toplu ön çeviri çalışırken birleştirme yapılamaz'
              : canMergeNext
                ? `Sonraki segment ile birleştir${
                    shortcutBindings.merge_segment
                      ? ` (${shortcutBindings.merge_segment})`
                      : ''
                  }`
                : (mergeDisabledReason ?? 'Sonraki segment ile birleştirilemez')
          }
        >
          <button
            type="button"
            disabled={!canMergeNext || isBatchRunning}
            onClick={(e) => {
              e.stopPropagation();
              onMergeWithNext(segment.id);
            }}
            aria-label={`Segment ${segment.index} sonrakiyle birleştir`}
            className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-xs text-fg-muted transition hover:bg-cyan-soft hover:text-cyan-fg disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-fg-muted"
          >
            <Merge className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      </div>

      {/* Inline Comment / Note Editor */}
      {commentOpen ? (
        <div
          className="rounded-control border border-ai-border bg-ai-soft p-3 md:ml-[58px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ai-fg">
              <MessageSquare className="h-3.5 w-3.5" />
              Segment #{segment.index} Notu
            </span>
            <span className="hidden text-xs text-fg-subtle sm:inline">
              <kbd className="font-mono">Ctrl+Enter</kbd>: Kaydet •{' '}
              <kbd className="font-mono">Esc</kbd>: Kapat
            </span>
          </div>
          <textarea
            autoFocus
            value={commentDraft}
            onChange={(e) => setCommentDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                saveComment();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setCommentOpen(false);
              }
            }}
            rows={2}
            placeholder="Çevirmen / redaktör notu ekleyin (örn. terim teyidi, müşteri sorusu)..."
            className="w-full resize-y rounded-badge border border-line bg-input px-2.5 py-2 text-[13px] leading-relaxed text-fg placeholder:text-fg-subtle focus:border-ai-solid focus:outline-none focus:ring-2 focus:ring-ai-ring"
          />
          <div className="mt-2 flex items-center justify-end gap-1.5">
            {hasComment && (
              <button
                type="button"
                onClick={deleteComment}
                className="mr-auto inline-flex items-center gap-1 rounded-badge border border-danger-border bg-danger-soft px-2.5 py-1 text-xs font-medium text-danger-fg transition hover:bg-danger-soft-hover"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Notu Sil
              </button>
            )}
            <button
              type="button"
              onClick={() => setCommentOpen(false)}
              className="rounded-badge border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-secondary transition hover:bg-subtle-hover"
            >
              İptal
            </button>
            <button
              type="button"
              disabled={commentDraft.trim() === comment.trim()}
              onClick={saveComment}
              className="rounded-badge bg-ai-solid px-2.5 py-1 text-xs font-semibold text-ai-on-solid transition hover:bg-ai-solid-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              Kaydet
            </button>
          </div>
        </div>
      ) : (
        hasComment && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openCommentEditor();
            }}
            title="Notu düzenlemek için tıklayın"
            className="flex items-start gap-1.5 rounded-badge border border-ai-border bg-ai-soft px-2.5 py-1.5 text-left text-xs leading-relaxed text-ai-fg transition hover:bg-ai-soft-hover md:ml-[58px]"
          >
            <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ai-icon" />
            <span className="line-clamp-2 whitespace-pre-wrap break-words">
              {comment}
            </span>
          </button>
        )
      )}
    </div>
  );
});
