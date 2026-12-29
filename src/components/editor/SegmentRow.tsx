import { memo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Highlighter,
  Info,
  Lock,
  MessageSquare,
} from 'lucide-react';
import { resolveSegmentStatus } from '../../types/qa';
import { computeSubtitleMetrics, evaluateCharLimit } from '../../utils/tagUtils';
import { AutoSuggestPopover } from '../AutoSuggestPopover';
import { AtomicTargetEditor } from './AtomicTargetEditor';
import { PassiveTargetDisplay } from './PassiveTargetDisplay';
import { PendingSuggestionCard } from './PendingSuggestionCard';
import { SegmentCharFooter } from './SegmentCharFooter';
import { SegmentCommentEditor } from './SegmentCommentEditor';
import { SegmentRowActions } from './SegmentRowActions';
import { SegmentSourceCell } from './SegmentSourceCell';
import { SegmentStatusSpine } from './SegmentStatusSpine';
import { SegmentSubtitleStrip } from './SegmentSubtitleStrip';
import {
  ErrorSpanChipsStrip,
  TargetErrorSpanSurface,
} from './TargetErrorSpanSurface';
import type { SegmentRowProps } from './types';
import { useRowAutoSuggest } from './useRowAutoSuggest';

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
  // Row-local state (never touches sibling rows)
  const [commentOpen, setCommentOpen] = useState(false);
  const [isEditorFocused, setIsEditorFocused] = useState(false);

  const isLocked = Boolean(segment.locked);
  const comment = segment.comment ?? '';
  const hasComment = comment.trim().length > 0;

  const {
    suggestState,
    setSuggestState,
    closeSuggest,
    applySuggestion,
    handleTyped,
    handleRegisterLocalHandle,
    handleCodeMirrorKeyDown,
  } = useRowAutoSuggest({
    segment,
    visibleIdx,
    isLocked,
    isEditingActive,
    autoSuggestEnabled,
    autoSuggestGlossary,
    shortcutBindings,
    pendingSuggestion,
    onAcceptPendingSuggestion,
    onDismissPendingSuggestion,
    onSegmentTargetChange,
    onRecordCursor,
    onKeyDown,
    registerEditorHandle,
  });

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

  const segmentStatus = resolveSegmentStatus(
    segment,
    isConfirmed ? { [segment.id]: true } : undefined,
    isAiDraft ? { [segment.id]: true } : undefined
  );
  const isMachineDraft = segmentStatus === 'machine_draft';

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

      {isSubtitleMode && segment.meta && subMetrics && (
        <SegmentSubtitleStrip meta={segment.meta} metrics={subMetrics} />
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

        {/* Column 2: Source Segment */}
        <SegmentSourceCell
          segment={segment}
          compiledGlossary={compiledGlossary}
          showInvisibles={showInvisibles}
          compactTags={compactTags}
          onInsertTerm={onInsertTerm}
          onInsertTag={onInsertTag}
        />

        {/* Column 3: Status Spine (32px) */}
        <SegmentStatusSpine
          segmentId={segment.id}
          segmentIndex={segment.index}
          comment={comment}
          hasError={hasCritical || isCharLimitExceeded || hasSubtitleAlert}
          hasWarning={hasWarning}
          isConfirmed={isConfirmed}
          isLocked={isLocked}
          isMachineDraft={isMachineDraft}
          isEmptyTarget={isEmptyTarget}
          shortcutBindings={shortcutBindings}
          onToggleConfirmSegment={onToggleConfirmSegment}
        />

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
                  handleTyped(nextVal, caretPos);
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

          {pendingSuggestion && !isLocked && (
            <PendingSuggestionCard
              segmentId={segment.id}
              suggestion={pendingSuggestion}
              isTargetEmpty={segment.target.trim().length === 0}
              onAccept={onAcceptPendingSuggestion}
              onDismiss={onDismissPendingSuggestion}
            />
          )}

          <SegmentCharFooter
            segmentId={segment.id}
            target={segment.target}
            segmentMaxChars={segment.maxChars}
            charMetrics={charMetrics}
            isActive={isHighlighted || isEditorFocused}
            showAnomalies={showInvisibles && isEditorFocused}
            onSetSegmentMaxChars={onSetSegmentMaxChars}
          />
        </div>
      </div>

      <SegmentRowActions
        segment={segment}
        isVisible={
          isHighlighted || isEditorFocused || commentOpen || isTranslatingThis
        }
        commentOpen={commentOpen}
        onToggleComment={() => setCommentOpen(!commentOpen)}
        isTranslatingThis={isTranslatingThis}
        isBatchRunning={isBatchRunning}
        canSplit={canSplit}
        splitDisabledReason={splitDisabledReason}
        canMergeNext={canMergeNext}
        mergeDisabledReason={mergeDisabledReason}
        shortcutBindings={shortcutBindings}
        onPreTranslateSegment={onPreTranslateSegment}
        onToggleLockSegment={onToggleLockSegment}
        onOpenSplitModal={onOpenSplitModal}
        onMergeWithNext={onMergeWithNext}
      />

      {commentOpen ? (
        <SegmentCommentEditor
          segmentId={segment.id}
          segmentIndex={segment.index}
          comment={comment}
          onSave={onSetSegmentComment}
          onClose={() => setCommentOpen(false)}
        />
      ) : (
        hasComment && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCommentOpen(true);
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
