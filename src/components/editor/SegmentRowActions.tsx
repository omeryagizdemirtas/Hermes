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

/** Floating action strip: AI translate, lock, note, split, merge (no effect on row height). */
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
      className={`absolute right-2 top-0.5 z-20 inline-flex items-center gap-0.5 rounded-control border border-line bg-[var(--lg-surface)] px-1 py-0.5 shadow-sm transition-opacity duration-150 ${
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
          onToggleComment();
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
  );
}
