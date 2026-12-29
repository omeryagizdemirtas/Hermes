import {
  AlertCircle,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Circle,
  CircleDashed,
  Lock,
  MessageSquare,
} from 'lucide-react';
import type { SegmentRowProps } from './types';

interface SegmentStatusSpineProps
  extends Pick<
    SegmentRowProps,
    'isConfirmed' | 'shortcutBindings' | 'onToggleConfirmSegment'
  > {
  segmentId: string;
  segmentIndex: number;
  comment: string;
  /** Critical QA finding, exceeded character limit or subtitle alert. */
  hasError: boolean;
  hasWarning: boolean;
  isLocked: boolean;
  isMachineDraft: boolean;
  isEmptyTarget: boolean;
}

/** Middle column: color-blind safe status glyph that toggles confirmation. */
export function SegmentStatusSpine({
  segmentId,
  segmentIndex,
  comment,
  hasError,
  hasWarning,
  isConfirmed,
  isLocked,
  isMachineDraft,
  isEmptyTarget,
  shortcutBindings,
  onToggleConfirmSegment,
}: SegmentStatusSpineProps) {
  return (
    <div className="relative flex flex-row items-center justify-start gap-1.5 md:flex-col md:items-center md:justify-start md:pt-1">
      <span
        aria-hidden="true"
        className={`pointer-events-none hidden md:block absolute bottom-0 top-0 left-1/2 w-[2px] -translate-x-1/2 rounded-xs ${
          hasError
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
          onToggleConfirmSegment(segmentId);
        }}
        aria-pressed={isConfirmed}
        aria-label={
          isConfirmed
            ? `Segment #${segmentIndex} onaylandı — taslağa almak için tıklayın`
            : `Segment #${segmentIndex} durum: ${
                hasError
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
                hasError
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
          hasError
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
        {hasError ? (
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

      {comment.trim().length > 0 && (
        <span
          className="relative z-[1] inline-flex h-4 w-4 items-center justify-center rounded-xs bg-surface text-accent-icon"
          title={`Not: ${comment}`}
        >
          <MessageSquare className="h-3 w-3" aria-hidden="true" />
        </span>
      )}
    </div>
  );
}
