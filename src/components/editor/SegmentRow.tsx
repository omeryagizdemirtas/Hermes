import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  FileCode2,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Merge,
  MessageSquare,
  Scissors,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  computeAutoSuggestions,
  type ActiveToken,
  type AutoSuggestItem,
} from '../../utils/autoSuggest';
import {
  getTextareaCaretCoords,
  type CaretViewportCoords,
} from '../../utils/caretCoords';
import { computeSubtitleMetrics } from '../../utils/tagUtils';
import { AutoSuggestPopover } from '../AutoSuggestPopover';
import { HighlightedSourceText } from '../HighlightedSourceText';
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
  targetLangIso,
  issueCounts,
  hasRunQa,
  layoutEpoch,
  isHighlighted,
  isConfirmed,
  isAiDraft,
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
  onSegmentTargetChange,
  onToggleConfirmSegment,
  onPreTranslateSegment,
  onToggleLockSegment,
  onSetSegmentComment,
  onOpenSplitModal,
  onMergeWithNext,
  onInsertTerm,
  onInsertTag,
  onKeyDown,
  onRecordCursor,
  registerRowRef,
  registerTextareaRef,
}: SegmentRowProps) {
  // Row-local comment editor & focus state (never touches sibling rows)
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [isTextareaFocused, setIsTextareaFocused] = useState(false);

  // Row-local AutoSuggest state (keeps typing & popover navigation isolated to this row)
  const localTextareaRef = useRef<HTMLTextAreaElement | null>(null);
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

  const adjustTextareaHeight = useCallback(() => {
    const el = localTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(56, el.scrollHeight)}px`;
  }, []);

  useLayoutEffect(() => {
    adjustTextareaHeight();
  }, [segment.target, layoutEpoch, adjustTextareaHeight]);

  const closeSuggest = useCallback(() => {
    setSuggestState(null);
  }, []);

  useEffect(() => {
    if (isLocked || !autoSuggestEnabled) {
      setSuggestState(null);
    }
  }, [isLocked, autoSuggestEnabled]);

  const runAutoSuggest = (
    textarea: HTMLTextAreaElement,
    targetValue: string,
    caretPos: number,
    manual: boolean
  ) => {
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
    const coords = getTextareaCaretCoords(textarea, caretPos);
    setSuggestState({
      items,
      token,
      activeIndex: 0,
      coords,
    });
  };

  const applySuggestion = (item: AutoSuggestItem) => {
    if (isLocked || !suggestState) return;
    const { token } = suggestState;
    const currentVal = segment.target;
    const safeStart = Math.max(0, Math.min(token.start, currentVal.length));
    const safeEnd = Math.max(safeStart, Math.min(token.end, currentVal.length));
    const nextVal =
      currentVal.slice(0, safeStart) + item.text + currentVal.slice(safeEnd);
    const nextCaret = safeStart + item.text.length;

    onSegmentTargetChange(segment.id, nextVal);
    suggestDismissedRef.current = false;
    setSuggestState(null);

    requestAnimationFrame(() => {
      const el = localTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
        onRecordCursor(segment.id, el);
      }
    });
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    const isCtrlOrMeta = e.ctrlKey || e.metaKey;

    // Manual AutoSuggest trigger: Ctrl+Space (works even with 0 characters)
    if (
      !isLocked &&
      autoSuggestEnabled &&
      isCtrlOrMeta &&
      !e.altKey &&
      !e.shiftKey &&
      (e.code === 'Space' || e.key === ' ')
    ) {
      e.preventDefault();
      e.stopPropagation();
      suggestDismissedRef.current = false;
      const ta = e.currentTarget;
      const caretPos = ta.selectionStart ?? ta.value.length;
      runAutoSuggest(ta, ta.value, caretPos, true);
      return;
    }

    if (suggestState && suggestState.items.length > 0) {
      if (!isCtrlOrMeta && !e.altKey) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          setSuggestState((prev) =>
            prev
              ? {
                  ...prev,
                  activeIndex: (prev.activeIndex + 1) % prev.items.length,
                }
              : null
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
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
          return;
        }
        if ((e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          const chosen =
            suggestState.items[suggestState.activeIndex] ??
            suggestState.items[0];
          if (chosen) {
            applySuggestion(chosen);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          suggestDismissedRef.current = true;
          setSuggestState(null);
          return;
        }
      }

      if (isCtrlOrMeta || e.altKey) {
        setSuggestState(null);
      }
    }

    onKeyDown(e, segment.id, visibleIdx);
  };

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

  const showRowActions =
    isHighlighted || isTextareaFocused || commentOpen || isTranslatingThis;

  return (
    <div
      id={segment.id}
      ref={(el) => registerRowRef(segment.id, el)}
      onClick={() => onSelectSegment(segment.id)}
      className={`group/row relative flex flex-col gap-2.5 px-4 py-3 transition-colors ${
        isHighlighted
          ? 'segment-highlight-pulse bg-accent-row'
          : hasSearchMatch
            ? 'bg-warning-row'
            : isLocked
              ? 'bg-row-locked hover:bg-subtle/70'
              : hasCritical || hasSubtitleAlert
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
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line-subtle bg-subtle px-3 py-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-mono text-fuchsia-fg">
              <Clock className="h-3.5 w-3.5" />
              {segment.meta.startTime} → {segment.meta.endTime}
            </span>
            <span className="rounded-xs bg-muted px-1.5 py-0.5 tabular-nums text-fg-secondary">
              {subMetrics.durationSec} sn
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span
              className={`inline-flex items-center gap-1 rounded-badge border px-2 py-0.5 font-semibold ${
                subMetrics.cpsExceeded
                  ? 'border-danger-border bg-danger-soft text-danger-fg'
                  : 'border-line bg-surface text-fg-secondary'
              }`}
            >
              {subMetrics.cpsExceeded && (
                <AlertTriangle className="h-3 w-3 text-danger-icon" />
              )}
              {subMetrics.cps} CPS
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-badge border px-2 py-0.5 font-semibold ${
                subMetrics.lineLengthExceeded
                  ? 'border-warning-border bg-warning-soft text-warning-fg'
                  : 'border-line bg-surface text-fg-secondary'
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

      {/* Main 4-Column Row (Document Surface — no nested boxes) */}
      <div className="grid gap-4 md:grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)_112px]">
        {/* Index + Issue + AI Draft Badge */}
        <div className="flex flex-row items-center justify-between gap-1.5 pt-1 md:flex-col md:items-center md:justify-start">
          <span
            className={`inline-flex h-6 min-w-[34px] items-center justify-center rounded-badge px-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
              isHighlighted
                ? 'bg-accent text-on-accent'
                : isConfirmed
                  ? 'bg-success-soft text-success-fg'
                  : 'text-fg-muted'
            }`}
          >
            #{segment.index}
          </span>

          <div className="flex flex-wrap items-center justify-center gap-1">
            {isAiDraft && !isConfirmed && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs border border-ai-border bg-ai-soft px-1 py-0.5 text-[11px] font-semibold text-ai-fg"
                title="AI Ön Çeviri taslağı — insan incelemesi bekliyor"
              >
                <Sparkles className="h-2.5 w-2.5" />
                AI
              </span>
            )}
            {hasCritical && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs bg-danger-soft px-1 py-0.5 text-xs font-semibold tabular-nums text-danger-fg"
                title={`${issueCounts?.critical} kritik hata`}
              >
                <AlertCircle className="h-3 w-3" />
                {issueCounts?.critical}
              </span>
            )}
            {hasWarning && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs bg-warning-soft px-1 py-0.5 text-xs font-semibold tabular-nums text-warning-fg"
                title={`${issueCounts?.warning} uyarı`}
              >
                <AlertTriangle className="h-3 w-3" />
                {issueCounts?.warning}
              </span>
            )}
            {hasSuggestion && (
              <span
                className="inline-flex items-center gap-0.5 rounded-xs bg-info-soft px-1 py-0.5 text-xs font-semibold tabular-nums text-info-fg"
                title={`${issueCounts?.suggestion} öneri`}
              >
                <Info className="h-3 w-3" />
                {issueCounts?.suggestion}
              </span>
            )}
          </div>
        </div>

        {/* Source Segment — Clean borderless document typography */}
        <div className="min-w-0 break-words px-1 py-1.5 text-[14.5px] font-normal leading-relaxed text-fg">
          {segment.meta?.keyPath && (
            <div className="mb-1.5 inline-flex items-center gap-1 rounded-xs border border-warning-border bg-warning-soft px-1.5 py-0.5 font-mono text-xs text-warning-fg">
              <KeyRound className="h-3 w-3" />
              {segment.meta.keyPath}
            </div>
          )}
          {segment.meta?.unitId && (
            <div className="mb-1.5 inline-flex items-center gap-1 rounded-xs border border-success-border bg-success-soft px-1.5 py-0.5 font-mono text-xs text-success-fg">
              <FileCode2 className="h-3 w-3" />
              {segment.meta.unitId}
            </div>
          )}
          <div>
            {segment.source ? (
              <HighlightedSourceText
                text={segment.source}
                compiledGlossary={compiledGlossary}
                segmentId={segment.id}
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

        {/* Target Segment — Quiet passive surface, crisp cobalt border on focus */}
        <div className="relative min-w-0">
          {isLocked && (
            <span
              className="pointer-events-none absolute right-2 top-2 z-[1] inline-flex items-center gap-1 rounded-badge border border-warning-border bg-warning-soft px-1.5 py-0.5 text-xs font-semibold text-warning-fg"
              aria-hidden="true"
            >
              <Lock className="h-3 w-3" />
              Salt-okunur
            </span>
          )}
          <textarea
            ref={(el) => {
              localTextareaRef.current = el;
              registerTextareaRef(segment.id, el);
            }}
            aria-label={`Hedef segment ${segment.index}`}
            aria-readonly={isLocked}
            aria-autocomplete={autoSuggestEnabled && !isLocked ? 'list' : 'none'}
            readOnly={isLocked}
            spellCheck={spellCheckEnabled}
            lang={spellCheckEnabled ? targetLangIso : undefined}
            value={segment.target}
            onChange={(e) => {
              if (isLocked) return;
              const nextVal = e.target.value;
              const caretPos = e.target.selectionStart ?? nextVal.length;
              onSegmentTargetChange(segment.id, nextVal);
              onRecordCursor(segment.id, e.target);
              suggestDismissedRef.current = false;
              runAutoSuggest(e.target, nextVal, caretPos, false);
            }}
            onFocus={(e) => {
              setIsTextareaFocused(true);
              onSelectSegment(segment.id);
              onRecordCursor(segment.id, e.currentTarget);
            }}
            onSelect={(e) => onRecordCursor(segment.id, e.currentTarget)}
            onKeyUp={(e) => {
              onRecordCursor(segment.id, e.currentTarget);
              if (
                suggestState &&
                (e.key === 'ArrowLeft' ||
                  e.key === 'ArrowRight' ||
                  e.key === 'Home' ||
                  e.key === 'End')
              ) {
                setSuggestState(null);
              }
            }}
            onClick={(e) => {
              onRecordCursor(segment.id, e.currentTarget);
              if (suggestState) {
                setSuggestState(null);
              }
            }}
            onBlur={(e) => {
              setIsTextareaFocused(false);
              onRecordCursor(segment.id, e.currentTarget);
              setSuggestState(null);
            }}
            onKeyDown={handleTextareaKeyDown}
            rows={2}
            placeholder={
              isLocked
                ? isTextareaFocused
                  ? 'Kilitli segment — düzenlemek için kilidi açın (Ctrl+L)'
                  : ''
                : isTextareaFocused
                  ? isSubtitleMode
                    ? 'Altyazı çevirisini buraya yazın (satır kırmak için Enter)...'
                    : isQaFlagged && isEmptyTarget
                      ? 'Çeviri eksik — yazın veya Alt+T ile AI Çevir kullanın...'
                      : 'Çevirinizi buraya yazın veya Alt+T ile AI Çevir kullanın...'
                  : isEmptyTarget
                    ? isQaFlagged
                      ? 'Çeviri eksik...'
                      : 'Çeviri...'
                    : ''
            }
            className={`w-full overflow-hidden resize-none rounded-control border px-3 py-1.5 text-[14.5px] font-normal leading-relaxed transition focus:outline-none focus:ring-2 ${
              isLocked
                ? 'cursor-default border-transparent bg-input-readonly/60 pr-24 text-fg-muted opacity-85 placeholder:text-fg-subtle focus:border-warning-border focus:ring-warning-ring'
                : isQaFlagged
                  ? 'border-qa-flagged-border bg-qa-flagged-bg text-fg placeholder:text-qa-flagged-placeholder focus:border-danger-solid focus:ring-danger-ring'
                  : hasSubtitleAlert
                    ? 'border-warning-border bg-warning-soft/30 text-fg focus:border-warning-solid focus:ring-warning-ring'
                    : isHighlighted
                      ? 'border-line-subtle bg-input text-fg placeholder:text-fg-subtle focus:border-accent focus:ring-accent-ring'
                      : 'border-transparent bg-transparent text-fg placeholder:text-fg-subtle/75 hover:border-line-subtle hover:bg-input/70 focus:border-accent focus:bg-input focus:ring-accent-ring'
            }`}
          />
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

        {/* Action Column — Progressive Disclosure */}
        <div className="flex flex-row items-center justify-end gap-1 pt-0.5 md:flex-col md:items-stretch md:justify-start">
          {/* Minimal Status Toggle (always visible) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleConfirmSegment(segment.id);
            }}
            aria-pressed={isConfirmed}
            title={
              isConfirmed
                ? 'Onaylandı — Taslak durumuna almak için tıklayın'
                : 'Taslak — Onaylamak için tıklayın (veya Ctrl+Enter)'
            }
            className={`inline-flex items-center justify-center gap-1 rounded-badge px-2 py-1 text-xs font-medium transition ${
              isConfirmed
                ? 'text-success-fg hover:bg-success-soft'
                : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
            }`}
          >
            {isConfirmed ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success-icon" />
                <span>Onaylandı</span>
              </>
            ) : (
              <>
                <Circle className="h-3.5 w-3.5 shrink-0 text-fg-subtle/65" />
                <span>Taslak</span>
              </>
            )}
          </button>

          {/* Progressive Disclosure Stack */}
          <div className="relative">
            {!showRowActions && (isLocked || hasComment) && (
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-center gap-1.5 transition-opacity duration-150 group-hover/row:opacity-0 group-focus-within/row:opacity-0">
                {isLocked && (
                  <span
                    className="inline-flex h-6 w-6 items-center justify-center rounded-xs text-warning-icon"
                    title="Kilitli segment (Ctrl+L)"
                  >
                    <Lock className="h-3.5 w-3.5" />
                  </span>
                )}
                {hasComment && (
                  <span
                    className="inline-flex h-6 w-6 items-center justify-center rounded-xs text-accent-icon"
                    title={`Not: ${comment}`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>
            )}

            <div
              className={`flex flex-col gap-1 transition-opacity duration-150 ${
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
                    : 'Bağlamlı AI Ön Çevir (Alt+T)'
                }
                className="inline-flex items-center justify-center gap-1 rounded-badge px-2 py-1 text-xs font-medium text-ai-btn-fg transition hover:bg-ai-btn-bg-hover disabled:cursor-not-allowed disabled:opacity-35"
              >
                {isTranslatingThis ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-ai-btn-icon" />
                    <span>Çevir...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-ai-btn-icon" />
                    <span>AI Çevir</span>
                  </>
                )}
              </button>

              {/* Single Clean Row of 4 Borderless Ghost Icons */}
              <div className="flex items-center justify-center gap-0.5">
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
                      ? 'Kilitli — Kilidi açmak için tıklayın (Ctrl+L)'
                      : 'Segmenti kilitle (Ctrl+L)'
                  }
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-xs transition ${
                    isLocked
                      ? 'bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
                      : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
                  }`}
                >
                  {isLocked ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5" />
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
                  className={`relative inline-flex h-6 w-6 items-center justify-center rounded-xs transition ${
                    commentOpen || hasComment
                      ? 'bg-ai-soft text-ai-fg hover:bg-ai-soft-hover'
                      : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {hasComment && (
                    <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-ai-icon" />
                  )}
                </button>

                <span
                  title={
                    isBatchRunning
                      ? 'Toplu ön çeviri çalışırken bölme yapılamaz'
                      : canSplit
                        ? 'Segmenti böl (Alt+Shift+S)'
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
                    className="inline-flex h-6 w-6 items-center justify-center rounded-xs text-fg-muted transition hover:bg-accent-soft hover:text-accent-fg disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-fg-muted"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                  </button>
                </span>

                <span
                  title={
                    isBatchRunning
                      ? 'Toplu ön çeviri çalışırken birleştirme yapılamaz'
                      : canMergeNext
                        ? 'Sonraki segment ile birleştir (Alt+Shift+M)'
                        : (mergeDisabledReason ??
                          'Sonraki segment ile birleştirilemez')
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
                    className="inline-flex h-6 w-6 items-center justify-center rounded-xs text-fg-muted transition hover:bg-cyan-soft hover:text-cyan-fg disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-fg-muted"
                  >
                    <Merge className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
            </div>
          </div>
        </div>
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
