import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Eraser,
  FileCode2,
  FileText,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Merge,
  MessageSquare,
  PanelRightOpen,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  StopCircle,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type {
  GlossaryTerm,
  ImportedFileInfo,
  QaEditorSettings,
  QaIssue,
  Segment,
  SegmentationMode,
} from '../types/qa';
import {
  compileAutoSuggestGlossary,
  computeAutoSuggestions,
  type ActiveToken,
  type AutoSuggestItem,
  type CompiledAutoSuggestGlossary,
} from '../utils/autoSuggest';
import {
  getTextareaCaretCoords,
  type CaretViewportCoords,
} from '../utils/caretCoords';
import {
  computeSubtitleMetrics,
  findMatchesInText,
  replaceAllOutsideTags,
  replaceRangeInText,
} from '../utils/tagUtils';
import {
  canMergeWithNext,
  getSplitSegmentCheck,
} from '../utils/segmentSplitMerge';
import { AutoSuggestPopover } from './AutoSuggestPopover';
import { ConfirmDialog } from './ConfirmDialog';
import { FindReplaceBar, type FindScope } from './FindReplaceBar';
import {
  compileGlossaryHighlighter,
  HighlightedSourceText,
  type CompiledGlossaryHighlighter,
} from './HighlightedSourceText';
import { SplitSegmentModal } from './SplitSegmentModal';

export type SegmentFilter =
  | 'all'
  | 'unconfirmed'
  | 'empty'
  | 'qa_errors'
  | 'ai_translated'
  | 'locked'
  | 'commented';

type ClearAction = 'targets' | 'reset';

interface BatchProgress {
  current: number;
  total: number;
}

interface SegmentIssueCounts {
  critical: number;
  warning: number;
  suggestion: number;
}

interface SideBySideEditorProps {
  segmentationMode: SegmentationMode;
  importedFile?: ImportedFileInfo;
  qaEditorSettings?: QaEditorSettings;
  targetLangIso?: string;
  segments: Segment[];
  glossaryTerms: GlossaryTerm[];
  confirmedSegmentIds: Record<string, boolean>;
  aiTranslatedSegmentIds: Record<string, boolean>;
  translatingSegmentId: string | null;
  batchProgress: BatchProgress | null;
  onPreTranslateSegment: (segmentId: string) => void;
  onPreTranslateEmptySegments: () => void;
  onCancelBatchPreTranslate: () => void;
  onToggleConfirmSegment: (segmentId: string) => void;
  onConfirmSegment: (segmentId: string) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onBulkUpdateTargets: (updates: Record<string, string>) => void;
  onToggleLockSegment: (segmentId: string) => void;
  onSetSegmentComment: (segmentId: string, comment: string) => void;
  onSplitSegment: (
    segmentId: string,
    sourceSplitPos: number,
    targetSplitPos?: number
  ) => void;
  onMergeSegmentWithNext: (segmentId: string) => void;
  onClearTargets: () => void;
  onResetProject: () => void;
  issues: QaIssue[];
  hasRunQa?: boolean;
  highlightedSegmentId: string | null;
  highlightToken: number;
  isRightPanelCollapsed?: boolean;
  onToggleRightPanel?: () => void;
  rightPanelBadgeCount?: number;
  layoutEpoch?: number;
  onSelectSegment: (segmentId: string) => void;
  onLoadSample: () => void;
  onTriggerFileImport: () => void;
  onOpenImportView: () => void;
  onNotify: (msg: string) => void;
}

interface FlatMatch {
  segmentId: string;
  field: 'source' | 'target';
  start: number;
  end: number;
}

interface SegmentRowProps {
  segment: Segment;
  visibleIdx: number;
  compiledGlossary: CompiledGlossaryHighlighter | null;
  autoSuggestGlossary: CompiledAutoSuggestGlossary | null;
  autoSuggestEnabled: boolean;
  spellCheckEnabled: boolean;
  targetLangIso: string;
  issueCounts?: SegmentIssueCounts;
  hasRunQa: boolean;
  layoutEpoch: number;
  isHighlighted: boolean;
  isConfirmed: boolean;
  isAiDraft: boolean;
  isTranslatingThis: boolean;
  isBatchRunning: boolean;
  hasSearchMatch: boolean;
  isSubtitleMode: boolean;
  maxSubtitleCps: number;
  maxSubtitleLineLength: number;
  canSplit: boolean;
  splitDisabledReason?: string;
  canMergeNext: boolean;
  mergeDisabledReason?: string;
  onSelectSegment: (segmentId: string) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onToggleConfirmSegment: (segmentId: string) => void;
  onPreTranslateSegment: (segmentId: string) => void;
  onToggleLockSegment: (segmentId: string) => void;
  onSetSegmentComment: (segmentId: string, comment: string) => void;
  onOpenSplitModal: (segmentId: string) => void;
  onMergeWithNext: (segmentId: string) => void;
  onInsertTerm: (segmentId: string, targetTerm: string) => void;
  onInsertTag: (segmentId: string, tag: string) => void;
  onKeyDown: (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    segmentId: string,
    visibleIdx: number
  ) => void;
  onRecordCursor: (segmentId: string, el: HTMLTextAreaElement) => void;
  registerRowRef: (segmentId: string, el: HTMLDivElement | null) => void;
  registerTextareaRef: (
    segmentId: string,
    el: HTMLTextAreaElement | null
  ) => void;
}

const SegmentRow = memo(function SegmentRow({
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

      // Close popover on modifier shortcuts (Ctrl+Enter, Ctrl+L, Ctrl+1/2/3, Ctrl+F/H, Alt+T)
      // and let the existing shortcut proceed untouched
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

        {/* Action Column — Progressive Disclosure (minimal status when passive; borderless ghost controls on active/hover) */}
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

          {/* Progressive Disclosure Stack (zero layout shift between passive indicators and full ghost actions) */}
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

export function SideBySideEditor({
  segmentationMode,
  importedFile,
  qaEditorSettings,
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

  const effectiveLayoutEpoch = layoutEpoch + resizeEpoch;

  // "Temizle" dropdown + confirmation modal state
  const [clearMenuOpen, setClearMenuOpen] = useState(false);
  const [pendingClear, setPendingClear] = useState<ClearAction | null>(null);
  const clearMenuRef = useRef<HTMLDivElement | null>(null);

  // Split Segment Modal state
  const [splittingSegmentId, setSplittingSegmentId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!clearMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        clearMenuRef.current &&
        !clearMenuRef.current.contains(e.target as Node)
      ) {
        setClearMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setClearMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [clearMenuOpen]);

  const closeConfirmDialog = useCallback(() => setPendingClear(null), []);

  // Find & Replace bar state
  const [findOpen, setFindOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findScope, setFindScope] = useState<FindScope>('both');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [currentMatchIdx, setCurrentMatchIdx] = useState(0);

  const segmentRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const lastHighlightTokenRef = useRef<number>(highlightToken);
  const pendingScrollIdRef = useRef<string | null>(null);
  const cursorPositionsRef = useRef<
    Record<string, { start: number; end: number }>
  >({});

  const isStructuredFile = Boolean(importedFile);
  const isSubtitleMode = importedFile?.format === 'srt';
  const maxSubtitleCps = qaEditorSettings?.maxSubtitleCps ?? 20;
  const maxSubtitleLineLength = qaEditorSettings?.maxSubtitleLineLength ?? 42;
  const autoSuggestEnabled = qaEditorSettings?.autoSuggestEnabled ?? true;
  const spellCheckEnabled = qaEditorSettings?.spellCheckEnabled ?? false;

  // Precompile glossary regex & lookup maps ONCE per glossary change instead of N times per render
  const compiledGlossary = useMemo(
    () => compileGlossaryHighlighter(glossaryTerms),
    [glossaryTerms]
  );

  const autoSuggestGlossary = useMemo(
    () => compileAutoSuggestGlossary(glossaryTerms),
    [glossaryTerms]
  );

  // Group open QA issues by segment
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

  // Filter counts
  const filterCounts = useMemo(() => {
    let unconfirmed = 0;
    let empty = 0;
    let emptyUnlocked = 0;
    let qaErrors = 0;
    let aiTranslated = 0;
    let locked = 0;
    let commented = 0;
    for (const s of segments) {
      const isEmpty = s.source.trim().length > 0 && s.target.trim().length === 0;
      if (!confirmedSegmentIds[s.id]) unconfirmed++;
      if (isEmpty) {
        empty++;
        if (!s.locked) emptyUnlocked++;
      }
      if (issuesBySegment.has(s.id)) qaErrors++;
      if (aiTranslatedSegmentIds[s.id]) aiTranslated++;
      if (s.locked) locked++;
      if (s.comment && s.comment.trim()) commented++;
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
  }, [segments, confirmedSegmentIds, issuesBySegment, aiTranslatedSegmentIds]);

  const visibleSegments = useMemo(() => {
    switch (activeFilter) {
      case 'unconfirmed':
        return segments.filter((s) => !confirmedSegmentIds[s.id]);
      case 'empty':
        return segments.filter(
          (s) => s.source.trim().length > 0 && s.target.trim().length === 0
        );
      case 'qa_errors':
        return segments.filter((s) => issuesBySegment.has(s.id));
      case 'ai_translated':
        return segments.filter((s) => Boolean(aiTranslatedSegmentIds[s.id]));
      case 'locked':
        return segments.filter((s) => Boolean(s.locked));
      case 'commented':
        return segments.filter((s) => Boolean(s.comment && s.comment.trim()));
      default:
        return segments;
    }
  }, [
    segments,
    activeFilter,
    confirmedSegmentIds,
    issuesBySegment,
    aiTranslatedSegmentIds,
  ]);

  // Keep refs to latest arrays so memoized row callbacks never change identity on keystrokes
  const segmentsByIdRef = useRef<Map<string, Segment>>(new Map());
  useEffect(() => {
    const map = new Map<string, Segment>();
    for (const s of segments) {
      map.set(s.id, s);
    }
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
    [splittingSegmentId, segments]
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
    (
      segmentId: string,
      sourceSplitPos: number,
      targetSplitPos?: number
    ) => {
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

  // Only auto-reset filter & scroll when a new external highlight is triggered (e.g., QA report click)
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

    const node = segmentRefs.current[highlightedSegmentId];
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedSegmentId, highlightToken, visibleSegments, activeFilter]);

  // Complete deferred scroll after filter resets to 'all'
  useEffect(() => {
    if (!pendingScrollIdRef.current) return;
    const targetId = pendingScrollIdRef.current;
    const node = segmentRefs.current[targetId];
    if (node) {
      pendingScrollIdRef.current = null;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [visibleSegments]);

  // Keyboard shortcuts: Ctrl+F (Find), Ctrl+H (Find & Replace),
  // Alt+Shift+S (Split active segment), Alt+Shift+M (Merge active segment with next)
  // NOTE: Never use Ctrl+Alt on Turkish Q keyboards (acts as AltGr).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'f') {
          e.preventDefault();
          setFindOpen(true);
          setShowReplace(false);
          requestAnimationFrame(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          });
          return;
        }
        if (key === 'h') {
          e.preventDefault();
          setFindOpen(true);
          setShowReplace(true);
          requestAnimationFrame(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          });
          return;
        }
      }

      if (
        highlightedSegmentId &&
        !splittingSegmentId &&
        pendingClear === null &&
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.getModifierState?.('AltGraph')
      ) {
        const lowerKey = e.key.toLowerCase();
        if (e.code === 'KeyS' || lowerKey === 's') {
          e.preventDefault();
          handleRequestSplitSegment(highlightedSegmentId);
        } else if (e.code === 'KeyM' || lowerKey === 'm') {
          e.preventDefault();
          handleRequestMergeWithNext(highlightedSegmentId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    highlightedSegmentId,
    splittingSegmentId,
    pendingClear,
    handleRequestSplitSegment,
    handleRequestMergeWithNext,
  ]);

  // Compute all matches across segments for Find & Replace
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

  // Target-only tag-safe match count (for Replace / Replace All) — locked segments are excluded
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
    if (activeFilter !== 'all') setActiveFilter('all');
    onSelectSegment(match.segmentId);
    requestAnimationFrame(() => {
      const row = segmentRefs.current[match.segmentId];
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (match.field === 'target') {
        const ta = textareaRefs.current[match.segmentId];
        if (ta) {
          ta.setSelectionRange(match.start, match.end);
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
        ? targetMatches.find(
            (m) =>
              m.segmentId === currentFlat.segmentId &&
              m.start === currentFlat.start
          ) ?? targetMatches[0]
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

  const registerRowRef = useCallback(
    (segmentId: string, el: HTMLDivElement | null) => {
      if (el) {
        segmentRefs.current[segmentId] = el;
      } else {
        delete segmentRefs.current[segmentId];
      }
    },
    []
  );

  const registerTextareaRef = useCallback(
    (segmentId: string, el: HTMLTextAreaElement | null) => {
      if (el) {
        textareaRefs.current[segmentId] = el;
      } else {
        delete textareaRefs.current[segmentId];
      }
    },
    []
  );

  const recordCursor = useCallback(
    (segmentId: string, el: HTMLTextAreaElement) => {
      cursorPositionsRef.current[segmentId] = {
        start: el.selectionStart ?? el.value.length,
        end: el.selectionEnd ?? el.value.length,
      };
    },
    []
  );

  const getInsertionRange = useCallback((segment: Segment) => {
    const textarea = textareaRefs.current[segment.id];
    const currentVal = segment.target;

    if (textarea && document.activeElement === textarea) {
      return {
        start: textarea.selectionStart ?? currentVal.length,
        end: textarea.selectionEnd ?? currentVal.length,
      };
    }
    if (cursorPositionsRef.current[segment.id]) {
      return {
        start: Math.min(
          cursorPositionsRef.current[segment.id].start,
          currentVal.length
        ),
        end: Math.min(
          cursorPositionsRef.current[segment.id].end,
          currentVal.length
        ),
      };
    }
    return { start: currentVal.length, end: currentVal.length };
  }, []);

  const commitInsertion = useCallback(
    (segmentId: string, nextValue: string, nextCaret: number) => {
      onSegmentTargetChange(segmentId, nextValue);
      cursorPositionsRef.current[segmentId] = {
        start: nextCaret,
        end: nextCaret,
      };
      requestAnimationFrame(() => {
        const el = textareaRefs.current[segmentId];
        if (el) {
          el.focus();
          el.setSelectionRange(nextCaret, nextCaret);
        }
      });
    },
    [onSegmentTargetChange]
  );

  const handleInsertGlossaryTerm = useCallback(
    (segmentId: string, targetTerm: string) => {
      const segment = segmentsByIdRef.current.get(segmentId);
      if (!segment) return;
      if (segment.locked) {
        onNotify(`Segment #${segment.index} kilitli — terim eklenmedi.`);
        return;
      }
      const currentVal = segment.target;
      let { start, end } = getInsertionRange(segment);

      if (
        !isStructuredFile &&
        segmentationMode === 'auto' &&
        start === end &&
        start === currentVal.length &&
        /[.!?]$/.test(currentVal)
      ) {
        start = currentVal.length - 1;
        end = currentVal.length - 1;
      }

      const before = currentVal.slice(0, start);
      const after = currentVal.slice(end);
      const needsLeadingSpace =
        before.length > 0 && !/[\s([{'"“‘>-]$/.test(before);
      const needsTrailingSpace =
        after.length > 0 && !/^[\s.,!?;:)\]}'"”’<-]/.test(after);

      const insertion = `${needsLeadingSpace ? ' ' : ''}${targetTerm}${
        needsTrailingSpace ? ' ' : ''
      }`;
      commitInsertion(
        segmentId,
        before + insertion + after,
        before.length + insertion.length
      );
    },
    [
      isStructuredFile,
      segmentationMode,
      getInsertionRange,
      commitInsertion,
      onNotify,
    ]
  );

  const handleInsertTag = useCallback(
    (segmentId: string, tag: string) => {
      const segment = segmentsByIdRef.current.get(segmentId);
      if (!segment) return;
      if (segment.locked) {
        onNotify(`Segment #${segment.index} kilitli — etiket eklenmedi.`);
        return;
      }
      const currentVal = segment.target;
      const { start, end } = getInsertionRange(segment);
      const before = currentVal.slice(0, start);
      const after = currentVal.slice(end);
      const nextValue = before + tag + after;
      commitInsertion(segmentId, nextValue, before.length + tag.length);
    },
    [getInsertionRange, commitInsertion, onNotify]
  );

  const handleSegmentKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLTextAreaElement>,
      segmentId: string,
      visibleIdx: number
    ) => {
      // Alt+Shift+S (Split) & Alt+Shift+M (Merge with next) — Turkish Q / AltGr safe (no Ctrl/Meta)
      if (
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.nativeEvent.getModifierState?.('AltGraph')
      ) {
        const lowerKey = e.key.toLowerCase();
        if (e.code === 'KeyS' || lowerKey === 's') {
          e.preventDefault();
          e.stopPropagation();
          handleRequestSplitSegment(segmentId);
          return;
        }
        if (e.code === 'KeyM' || lowerKey === 'm') {
          e.preventDefault();
          e.stopPropagation();
          handleRequestMergeWithNext(segmentId);
          return;
        }
      }

      // Alt+T -> Context-Aware AI Translate this segment
      if (
        e.altKey &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.key.toLowerCase() === 't'
      ) {
        e.preventDefault();
        e.stopPropagation();
        onPreTranslateSegment(segmentId);
        return;
      }

      // Ctrl+L -> Lock / Unlock this segment
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'l'
      ) {
        e.preventDefault();
        e.stopPropagation();
        onToggleLockSegment(segmentId);
        return;
      }

      // Ctrl+Enter -> Confirm segment & advance focus to next visible segment
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        onConfirmSegment(segmentId);

        const nextSegment = visibleSegmentsRef.current[visibleIdx + 1];
        if (nextSegment) {
          onSelectSegment(nextSegment.id);
          requestAnimationFrame(() => {
            const nextTextarea = textareaRefs.current[nextSegment.id];
            if (nextTextarea) {
              nextTextarea.focus();
              const len = nextTextarea.value.length;
              nextTextarea.setSelectionRange(len, len);
            }
            const nextRow = segmentRefs.current[nextSegment.id];
            if (nextRow) {
              nextRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          });
        }
      }
    },
    [
      onPreTranslateSegment,
      onConfirmSegment,
      onSelectSegment,
      onToggleLockSegment,
      handleRequestSplitSegment,
      handleRequestMergeWithNext,
    ]
  );

  const matchSegmentIds = useMemo(
    () => new Set(flatMatches.map((m) => m.segmentId)),
    [flatMatches]
  );

  const isBatchRunning = Boolean(batchProgress);

  return (
    <section className="overflow-hidden rounded-card border border-line-subtle bg-surface shadow-xs">
      {/* Unified Single-Row Toolbar: Filters + Actions */}
      {(segments.length > 0 || (isRightPanelCollapsed && onToggleRightPanel)) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line-subtle bg-subtle/60 px-3.5 py-2">
          {/* Left: Compact Filter Strip */}
          {segments.length > 0 ? (
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Segment filtreleri"
            >
              {(
                [
                  { id: 'all', label: 'Tümü', count: filterCounts.all },
                  {
                    id: 'unconfirmed',
                    label: 'Onaylanmamış',
                    count: filterCounts.unconfirmed,
                  },
                  { id: 'empty', label: 'Boş', count: filterCounts.empty },
                  {
                    id: 'qa_errors',
                    label: 'Hatalı',
                    count: filterCounts.qa_errors,
                  },
                  {
                    id: 'ai_translated',
                    label: 'AI',
                    count: filterCounts.ai_translated,
                  },
                  { id: 'locked', label: 'Kilitli', count: filterCounts.locked },
                  {
                    id: 'commented',
                    label: 'Yorumlu',
                    count: filterCounts.commented,
                  },
                ] as const
              ).map((f) => {
                const isSelected = activeFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setActiveFilter(f.id)}
                    className={`inline-flex items-center gap-1.5 rounded-control px-2.5 py-1 text-xs font-medium transition ${
                      isSelected
                        ? f.id === 'qa_errors'
                          ? 'bg-danger-soft text-danger-fg ring-1 ring-danger-border'
                          : f.id === 'ai_translated' || f.id === 'commented'
                            ? 'bg-ai-soft text-ai-fg ring-1 ring-ai-border'
                            : f.id === 'locked'
                              ? 'bg-warning-soft text-warning-fg ring-1 ring-warning-border'
                              : 'bg-accent-soft text-accent-fg ring-1 ring-accent-border'
                        : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
                    }`}
                  >
                    <span>{f.label}</span>
                    <span
                      className={`rounded-xs px-1.5 py-0.5 text-xs font-medium leading-none tabular-nums ${
                        isSelected
                          ? 'bg-counter-active text-current'
                          : 'bg-muted text-fg-muted'
                      }`}
                    >
                      {f.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          {/* Right: Compact Action Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            {segments.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={isBatchRunning || filterCounts.emptyUnlocked === 0}
                  onClick={onPreTranslateEmptySegments}
                  title="Boş hedef segmentleri bağlam, terimce ve TM ile toplu ön çevir (kilitli segmentler atlanır)"
                  className="inline-flex items-center gap-1.5 rounded-control border border-ai-btn-border bg-ai-btn-bg px-2.5 py-1.5 text-xs font-semibold text-ai-btn-fg shadow-xs transition hover:border-ai-btn-border-hover hover:bg-ai-btn-bg-hover disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {batchProgress ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-ai-btn-icon" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-ai-btn-icon" />
                  )}
                  <span>
                    Boşları Ön Çevir
                    {filterCounts.emptyUnlocked > 0
                      ? ` (${filterCounts.emptyUnlocked})`
                      : ''}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFindOpen((prev) => {
                      const next = !prev;
                      if (next) {
                        requestAnimationFrame(() =>
                          findInputRef.current?.focus()
                        );
                      }
                      return next;
                    });
                  }}
                  aria-expanded={findOpen}
                  title="Bul & Değiştir (Ctrl+F / Ctrl+H)"
                  className={`inline-flex items-center gap-1 rounded-control border px-2.5 py-1.5 text-xs font-medium transition ${
                    findOpen
                      ? 'border-accent-border bg-accent-soft text-accent-fg'
                      : 'border-line bg-surface text-fg-secondary hover:bg-subtle'
                  }`}
                >
                  <Search className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Bul / Değiştir</span>
                </button>

                {/* "Temizle" dropdown: Hedefleri Temizle / Projeyi Sıfırla */}
                <div className="relative" ref={clearMenuRef}>
                  <button
                    type="button"
                    disabled={isBatchRunning}
                    onClick={() => setClearMenuOpen((v) => !v)}
                    aria-haspopup="menu"
                    aria-expanded={clearMenuOpen}
                    title="Hedefleri temizle veya projeyi sıfırla"
                    className={`inline-flex items-center gap-1 rounded-control border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      clearMenuOpen
                        ? 'border-danger-border bg-danger-soft text-danger-fg'
                        : 'border-line bg-surface text-fg-secondary hover:bg-subtle'
                    }`}
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Temizle</span>
                    <ChevronDown
                      className={`h-3 w-3 transition ${
                        clearMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {clearMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-full z-30 mt-1.5 w-72 overflow-hidden rounded-card border border-line bg-elevated p-1.5 shadow-popover"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setClearMenuOpen(false);
                          setPendingClear('targets');
                        }}
                        className="flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left transition hover:bg-subtle"
                      >
                        <Eraser className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-icon" />
                        <span>
                          <span className="block text-[13px] font-semibold text-fg">
                            Hedefleri Temizle
                          </span>
                          <span className="mt-0.5 block text-xs leading-snug text-fg-muted">
                            Kilitli olmayan hedefleri ve onay durumlarını siler;
                            kaynak metinler korunur.
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setClearMenuOpen(false);
                          setPendingClear('reset');
                        }}
                        className="flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left transition hover:bg-danger-soft"
                      >
                        <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-icon" />
                        <span>
                          <span className="block text-[13px] font-semibold text-danger-fg">
                            Projeyi Sıfırla
                          </span>
                          <span className="mt-0.5 block text-xs leading-snug text-fg-muted">
                            Aktif sekmedeki tüm segmentleri (kaynak + hedef)
                            tamamen temizler.
                          </span>
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {isRightPanelCollapsed && onToggleRightPanel && (
              <button
                type="button"
                onClick={onToggleRightPanel}
                title="Hata Raporu / Çeviri Belleği (TM) panelini aç"
                aria-label="Sağ paneli aç"
                className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-2.5 py-1.5 text-xs font-semibold text-accent-fg transition hover:bg-accent-soft-hover"
              >
                <PanelRightOpen className="h-3.5 w-3.5 text-accent-icon" />
                <span>QA / TM Paneli</span>
                {rightPanelBadgeCount !== undefined &&
                  rightPanelBadgeCount > 0 && (
                    <span className="rounded-xs bg-counter-active px-1.5 py-0.5 text-xs font-semibold leading-none tabular-nums">
                      {rightPanelBadgeCount}
                    </span>
                  )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Batch Pre-Translation Progress Bar */}
      {batchProgress && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ai-border bg-ai-soft px-4 py-2.5 text-[13px]">
          <div className="flex flex-1 items-center gap-3">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-ai-icon" />
            <div className="flex-1">
              <div className="flex items-center justify-between text-ai-fg">
                <span className="font-semibold">
                  Bağlamlı AI Ön Çeviri çalışıyor:{' '}
                  <span className="tabular-nums">
                    {batchProgress.current} / {batchProgress.total}
                  </span>{' '}
                  segment çevriliyor...
                </span>
                <span className="text-xs font-semibold tabular-nums text-ai-fg">
                  %
                  {Math.round(
                    (batchProgress.current / Math.max(1, batchProgress.total)) *
                      100
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-xs bg-muted">
                <div
                  className="h-full rounded-xs bg-gradient-to-r from-ai-solid to-accent transition-all duration-300"
                  style={{
                    width: `${Math.round(
                      (batchProgress.current /
                        Math.max(1, batchProgress.total)) *
                        100
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelBatchPreTranslate}
            className="inline-flex items-center gap-1 rounded-control border border-danger-border bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger-fg transition hover:bg-danger-soft-hover"
          >
            <StopCircle className="h-3.5 w-3.5" />
            İptal
          </button>
        </div>
      )}

      {/* Collapsible Find & Replace Bar */}
      <FindReplaceBar
        isOpen={findOpen}
        showReplace={showReplace}
        onToggleReplace={() => setShowReplace((v) => !v)}
        onClose={() => setFindOpen(false)}
        findQuery={findQuery}
        onFindQueryChange={setFindQuery}
        replaceText={replaceText}
        onReplaceTextChange={setReplaceText}
        scope={findScope}
        onScopeChange={setFindScope}
        caseSensitive={caseSensitive}
        onToggleCaseSensitive={() => setCaseSensitive((v) => !v)}
        totalMatches={flatMatches.length}
        currentMatchIndex={safeMatchIdx}
        targetMatchCount={targetMatches.length}
        onNextMatch={handleNextMatch}
        onPrevMatch={handlePrevMatch}
        onReplaceCurrent={handleReplaceCurrent}
        onReplaceAll={handleReplaceAll}
        findInputRef={findInputRef}
      />

      {/* Segment Body */}
      {segments.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3.5 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-card border border-line-subtle bg-subtle text-fg-subtle">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <p className="font-heading text-[15px] font-semibold text-fg">
              Bu projede henüz segment yok
            </p>
            <p className="mt-1 max-w-lg text-[13px] leading-relaxed text-fg-muted">
              Bir <strong className="font-semibold text-fg">.docx</strong>,{' '}
              <strong className="font-semibold text-fg">.txt</strong>,{' '}
              <strong className="font-semibold text-fg">.srt</strong>,{' '}
              <strong className="font-semibold text-fg">.json</strong> veya{' '}
              <strong className="font-semibold text-fg">.xliff</strong> dosyasını
              pencereye sürükleyip bırakın, soldaki{' '}
              <strong className="font-semibold text-fg">İçe / Dışa Aktar</strong>{' '}
              sekmesinden metin yapıştırın ya da hazır örneği yükleyin.
            </p>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onTriggerFileImport}
              className="inline-flex items-center gap-1.5 rounded-control border border-cyan-border bg-cyan-soft px-3.5 py-2 text-[13px] font-semibold text-cyan-fg transition hover:bg-cyan-soft-hover"
            >
              <Upload className="h-3.5 w-3.5" />
              Dosya İçe Aktar
            </button>
            <button
              type="button"
              onClick={onOpenImportView}
              className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-3.5 py-2 text-[13px] font-semibold text-accent-fg transition hover:bg-accent-soft-hover"
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              İçe / Dışa Aktar Sekmesine Git
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-fg-secondary transition hover:bg-subtle"
            >
              <FileText className="h-3.5 w-3.5 text-accent-icon" />
              Örnek Yükle (EN→TR)
            </button>
          </div>
        </div>
      ) : visibleSegments.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-[13px] font-medium text-fg-secondary">
            Seçili filtreye uyan segment bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className="mt-2 text-[13px] font-semibold text-accent-fg underline underline-offset-2 hover:text-accent"
          >
            Tüm segmentleri göster
          </button>
        </div>
      ) : (
        <div className="divide-y divide-line-subtle">
          {/* Table Column Header */}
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
                  findOpen &&
                  findQuery.length > 0 &&
                  matchSegmentIds.has(segment.id)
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

      {/* Split Segment Modal */}
      <SplitSegmentModal
        segment={splittingSegment}
        onConfirmSplit={handleConfirmSplitModal}
        onCancel={() => setSplittingSegmentId(null)}
      />

      {/* Destructive action confirmation (themed modal instead of window.confirm) */}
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
