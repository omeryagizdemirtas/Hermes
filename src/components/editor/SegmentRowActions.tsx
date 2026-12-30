import {
  Loader2,
  Lock,
  Merge,
  MessageSquare,
  Scissors,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type { SegmentRowProps } from './types';

const ACTION_CLASS =
  'ui-transition inline-flex h-[22px] w-7 items-center justify-center rounded-badge text-fg-muted hover:bg-subtle-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-fg-muted';

interface SegmentRowActionsProps
  extends Pick<
    SegmentRowProps,
    | 'segment'
    | 'isTranslatingThis'
    | 'isBatchRunning'
    | 'canSplit'
    | 'splitDisabledReason'
    | 'canMergeNext'
    | 'mergeDisabledReason'
    | 'shortcutBindings'
    | 'onPreTranslateSegment'
    | 'onToggleLockSegment'
    | 'onOpenSplitModal'
    | 'onMergeWithNext'
  > {
  isVisible: boolean;
  commentOpen: boolean;
  onToggleComment: () => void;
}

/**
 * Floating action strip: AI translate, lock, note, split, merge.
 * Centred on the row's bottom hairline at the start of the target column, where
 * both neighbouring rows only have padding: it never covers text and never
 * changes the row height.
 */
export function SegmentRowActions({
  segment,
  isVisible,
  commentOpen,
  onToggleComment,
  isTranslatingThis,
  isBatchRunning,
  canSplit,
  splitDisabledReason,
  canMergeNext,
  mergeDisabledReason,
  shortcutBindings,
  onPreTranslateSegment,
  onToggleLockSegment,
  onOpenSplitModal,
  onMergeWithNext,
}: SegmentRowActionsProps) {
  const isLocked = Boolean(segment.locked);
  const comment = segment.comment ?? '';
  const hasComment = comment.trim().length > 0;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`absolute bottom-0 left-3 z-20 inline-flex h-6 translate-y-1/2 items-center rounded-control border border-line-subtle bg-elevated shadow-xs transition-opacity duration-100 md:left-[calc(50%+49px)] ${
        isVisible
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
        className={ACTION_CLASS}
      >
        {isTranslatingThis ? (
          <Loader2
            className="h-3.5 w-3.5 animate-spin"
            aria-hidden="true"
          />
        ) : (
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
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
        className={`${ACTION_CLASS} ${
          isLocked ? 'bg-warning-soft text-warning-fg' : ''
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
          onToggleComment();
        }}
        aria-expanded={commentOpen}
        aria-label={`Segment ${segment.index} notu`}
        title={hasComment ? `Not: ${comment}` : 'Not / yorum ekle'}
        className={`${ACTION_CLASS} ${
          commentOpen || hasComment ? 'bg-accent-soft text-accent-fg' : ''
        }`}
      >
        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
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
          className={ACTION_CLASS}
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
          className={ACTION_CLASS}
        >
          <Merge className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
