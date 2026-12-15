import { CheckCircle2, FileText } from 'lucide-react';
import type { Segment } from '../types/qa';

interface ProgressBarProps {
  segments: Segment[];
  confirmedSegmentIds: Record<string, boolean>;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function ProgressBar({
  segments,
  confirmedSegmentIds,
}: ProgressBarProps) {
  const totalSegments = segments.length;
  const confirmedCount = segments.filter(
    (s) => Boolean(confirmedSegmentIds[s.id])
  ).length;
  const percentage =
    totalSegments > 0 ? Math.round((confirmedCount / totalSegments) * 100) : 0;

  const sourceWordCount = segments.reduce(
    (sum, s) => sum + countWords(s.source),
    0
  );
  const targetWordCount = segments.reduce(
    (sum, s) => sum + countWords(s.target),
    0
  );

  return (
    <div className="rounded-card border border-line-subtle bg-surface px-4 py-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-[13px]">
        <div className="flex items-center gap-2">
          <CheckCircle2
            className={`h-4 w-4 ${
              percentage === 100 && totalSegments > 0
                ? 'text-success-icon'
                : 'text-accent-icon'
            }`}
          />
          <span className="font-semibold text-fg">
            Çeviri İlerlemesi:
          </span>
          <span className="font-semibold tabular-nums text-success-fg">
            %{percentage}
          </span>
          <span className="text-xs tabular-nums text-fg-muted">
            ({confirmedCount}/{totalSegments} segment onaylandı)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3.5 text-xs text-fg-muted">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <FileText className="h-3.5 w-3.5 text-accent-icon" />
            Kaynak: <strong className="font-semibold text-fg">{sourceWordCount}</strong> kelime
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <FileText className="h-3.5 w-3.5 text-success-icon" />
            Hedef: <strong className="font-semibold text-fg">{targetWordCount}</strong> kelime
          </span>
          <span className="hidden text-fg-subtle xl:inline">
            Kısayol: Hedef kutusunda{' '}
            <kbd className="rounded-xs border border-line bg-subtle px-1.5 py-0.5 font-mono text-xs text-fg-secondary">
              Ctrl+Enter
            </kbd>{' '}
            ile onayla &amp; sonrakine geç
          </span>
        </div>
      </div>

      {/* Thin Progress Track */}
      <div
        className="mt-2.5 h-1.5 w-full overflow-hidden rounded-xs bg-muted"
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Çeviri tamamlanma yüzdesi"
      >
        <div
          className={`h-full rounded-xs transition-all duration-300 ${
            percentage === 100 && totalSegments > 0
              ? 'bg-success-bar'
              : 'bg-gradient-to-r from-progress-from via-progress-via to-progress-to'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
