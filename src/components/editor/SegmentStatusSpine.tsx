import {
  AlertCircle,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Circle,
  CircleDashed,
  Lock,
  Repeat2,
} from 'lucide-react';
import type { SegmentRowProps } from './types';

interface SegmentStatusSpineProps
  extends Pick<
    SegmentRowProps,
    'isConfirmed' | 'shortcutBindings' | 'onToggleConfirmSegment'
  > {
  segmentId: string;
  segmentIndex: number;
  /** Critical QA finding, exceeded character limit or subtitle alert. */
  hasError: boolean;
  hasWarning: boolean;
  isLocked: boolean;
  isMachineDraft: boolean;
  isPropagated: boolean;
  isEmptyTarget: boolean;
}

/** Middle column: color-blind safe status glyph that toggles confirmation. */
export function SegmentStatusSpine({
  segmentId,
  segmentIndex,
  hasError,
  hasWarning,
  isConfirmed,
  isLocked,
  isMachineDraft,
  isPropagated,
  isEmptyTarget,
  shortcutBindings,
  onToggleConfirmSegment,
}: SegmentStatusSpineProps) {
  return (
    <div className="relative flex flex-row items-center justify-start gap-1.5 md:flex-col md:items-center md:justify-start md:pt-[5px]">
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-1.5 -top-1.5 left-1/2 hidden w-px -translate-x-1/2 md:block ${
          hasError
            ? 'bg-danger-bar'
            : isConfirmed
              ? 'bg-success-bar'
              : isLocked || hasWarning
                ? 'bg-warning-bar'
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
                      : isPropagated
                        ? 'tekrardan yayılmış taslak'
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
                      : isPropagated
                        ? 'Tekrardan Yayılmış Taslak'
                      : isEmptyTarget
                        ? 'Boş'
                        : 'Taslak'
              } — Onaylamak için tıklayın${
                shortcutBindings.confirm_next_unconfirmed
                  ? ` (${shortcutBindings.confirm_next_unconfirmed})`
                  : ''
              }`
        }
        className={`ui-transition relative z-[1] inline-flex h-6 w-6 items-center justify-center rounded-full ${
          hasError
            ? 'bg-danger-soft text-danger-icon hover:bg-danger-soft-hover'
            : isConfirmed
              ? 'bg-success-soft text-success-icon hover:bg-success-soft-hover'
              : isLocked || hasWarning
                ? 'bg-warning-soft text-warning-icon hover:bg-warning-soft-hover'
                : 'bg-surface text-fg-subtle hover:bg-accent-soft hover:text-accent-fg'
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
        ) : isPropagated ? (
          <Repeat2 className="h-3.5 w-3.5" aria-hidden="true" />
        ) : hasWarning ? (
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        ) : isEmptyTarget ? (
          <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Circle className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>

    </div>
  );
}
