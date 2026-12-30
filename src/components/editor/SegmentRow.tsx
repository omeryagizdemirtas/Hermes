import { memo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Highlighter,
  Image as ImageIcon,
  Info,
  MessageSquare,
  Repeat2,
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
import { TrackedChangeBar } from './TrackedChangeBar';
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
  predictiveTypingEnabled,
  imageCount,
  tmPhrases,
  spellCheckEnabled,
  showInvisibles,
  compactTags,
  defaultMaxChars,
  sourceLangIso,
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
  isPropagated,
  isRevision,
  baseline,
  isReviewed,
  onAcceptChanges,
  onRejectChanges,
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
    predictiveTypingEnabled,
    tmPhrases,
    targetLangIso,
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
  const trackedBaseline = isRevision ? baseline : undefined;
  const isMachineDraft = segmentStatus === 'machine_draft';

  // Only the row being worked on draws a box; every other target reads as plain text.
  const isActiveRow = isHighlighted || isEditingActive;
  const targetSurfaceClass = isLocked
    ? 'cursor-default border-transparent bg-transparent text-fg-muted focus-within:border-warning-border'
    : !isActiveRow
      ? 'border-transparent bg-transparent text-fg hover:border-line-subtle focus-within:border-accent-icon focus-within:bg-input'
      : isQaFlagged || isCharLimitExceeded
        ? 'border-danger-bar bg-input text-fg focus-within:shadow-[0_0_0_3px_var(--hm-danger-ring)]'
        : hasSubtitleAlert || charMetrics?.status === 'warning'
          ? 'border-warning-bar bg-input text-fg focus-within:shadow-[0_0_0_3px_var(--hm-warning-ring)]'
          : 'border-accent-border bg-input text-fg focus-within:border-accent-icon focus-within:shadow-[0_0_0_3px_var(--hm-accent-ring)]';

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
      data-segment-row={segment.id}
      ref={(el) => registerRowRef(segment.id, el)}
      onClick={() => onSelectSegment(segment.id)}
      className={`ui-transition group/row relative flex flex-col gap-1 px-3 py-1.5 ${
        isHighlighted
          ? 'segment-highlight-pulse bg-accent-row'
          : hasSearchMatch
            ? 'bg-warning-row'
            : isLocked
              ? 'bg-row-locked'
              : 'bg-surface hover:bg-subtle'
      }`}
    >
      {isHighlighted && (
        <span
          className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-accent-icon"
          aria-hidden="true"
        />
      )}

      {isSubtitleMode && segment.meta && subMetrics && (
        <SegmentSubtitleStrip meta={segment.meta} metrics={subMetrics} />
      )}

      {/* Main 3+1 Spine Row: # (42px) | Source (1fr) | Status Spine (32px) | Target (1fr) */}
      <div className="grid gap-2 md:grid-cols-[42px_minmax(0,1fr)_32px_minmax(0,1fr)]">
        {/* Column 1: Compact Index + Issue / LQA Counters */}
        <div className="flex flex-row items-center justify-between gap-1 pt-[7px] md:flex-col md:justify-start">
          <span
            className={`text-meta leading-5 tabular-nums ${
              isHighlighted ? 'font-semibold text-accent-fg' : 'text-fg-subtle'
            }`}
          >
            {segment.index}
          </span>

          <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-micro font-medium tabular-nums">
            {isMachineDraft && (
              <span
                className="inline-flex items-center gap-0.5 text-info-fg"
                title="Makine Taslağı (machine_draft) — çevirmen onayı bekliyor"
              >
                <Bot className="h-3 w-3" aria-hidden="true" />
                MT
              </span>
            )}
            {hasCritical && (
              <span
                className="inline-flex items-center gap-0.5 text-danger-fg"
                title={`${issueCounts?.critical} kritik hata`}
              >
                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                {issueCounts?.critical}
              </span>
            )}
            {hasWarning && (
              <span
                className="inline-flex items-center gap-0.5 text-warning-fg"
                title={`${issueCounts?.warning} uyarı`}
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {issueCounts?.warning}
              </span>
            )}
            {hasSuggestion && (
              <span
                className="inline-flex items-center gap-0.5 text-info-fg"
                title={`${issueCounts?.suggestion} öneri`}
              >
                <Info className="h-3 w-3" aria-hidden="true" />
                {issueCounts?.suggestion}
              </span>
            )}
            {imageCount > 0 && (
              <span
                className="inline-flex items-center gap-0.5 text-fg-muted"
                title={`${imageCount} ekran görüntüsü (Bağlam panelinde)`}
              >
                <ImageIcon className="h-3 w-3" role="img" aria-label="Ekran görüntüsü var" />
                {imageCount > 1 && imageCount}
              </span>
            )}
            {segmentErrorSpans && segmentErrorSpans.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 text-warning-fg"
                title={`${segmentErrorSpans.length} LQA Error Span işareti`}
              >
                <Highlighter className="h-3 w-3" aria-hidden="true" />
                {segmentErrorSpans.length}
              </span>
            )}
          </div>
        </div>

        {/* Column 2: Source Segment */}
        <SegmentSourceCell
          segment={segment}
          langIso={sourceLangIso}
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
          hasError={hasCritical || isCharLimitExceeded || hasSubtitleAlert}
          hasWarning={hasWarning}
          isConfirmed={isConfirmed}
          isRevision={isRevision}
          isReviewed={isReviewed}
          isLocked={isLocked}
          isMachineDraft={isMachineDraft}
          isPropagated={isPropagated}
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
            {isEditingActive ? (
              <AtomicTargetEditor
                segmentId={segment.id}
                value={segment.target}
                sourceText={segment.source}
                readOnly={isLocked}
                spellCheck={spellCheckEnabled}
                lang={targetLangIso}
                placeholder={activePlaceholder}
                compactTags={compactTags}
                showInvisibles={showInvisibles}
                ariaLabel={`Hedef segment ${segment.index}`}
                ariaAutocomplete={
                  isLocked
                    ? 'none'
                    : autoSuggestEnabled
                      ? predictiveTypingEnabled
                        ? 'both'
                        : 'list'
                      : predictiveTypingEnabled
                        ? 'inline'
                        : 'none'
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
                langIso={targetLangIso}
                targetText={segment.target}
                sourceText={segment.source}
                baseline={trackedBaseline}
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

          {trackedBaseline !== undefined && !annotationMode && (
            <TrackedChangeBar
              segmentIndex={segment.index}
              baseline={trackedBaseline}
              target={segment.target}
              sourceText={segment.source}
              compactTags={compactTags}
              showInvisibles={showInvisibles}
              isLocked={isLocked}
              isEditing={isEditingActive}
              onAccept={() => onAcceptChanges([segment.id])}
              onReject={() => onRejectChanges([segment.id])}
            />
          )}

          {isPropagated && (
            <p
              className="mt-0.5 inline-flex items-center gap-1 rounded-control border border-dashed border-accent-border px-1.5 text-micro font-medium text-accent-fg"
              title="Çeviri, aynı kaynak metne sahip onaylı bir segmentten geldi. Düzenlediğinizde veya onayladığınızda bu işaret kalkar."
            >
              <Repeat2 className="h-3 w-3" aria-hidden="true" />
              Tekrardan yayıldı
            </p>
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
            className="ui-transition flex items-start gap-1.5 rounded-control px-1.5 py-1 text-left text-meta text-fg-muted hover:bg-subtle-hover hover:text-fg md:ml-[50px]"
          >
            <MessageSquare className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="line-clamp-2 whitespace-pre-wrap break-words">
              {comment}
            </span>
          </button>
        )
      )}
    </div>
  );
});
