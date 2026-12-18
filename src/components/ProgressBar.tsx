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
    <div className="rounded-card border border-line-subtle bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-ui">
        <div className="flex items-center gap-1.5">
          <CheckCircle2
            aria-hidden="true"
            className={`h-3.5 w-3.5 ${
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
          <span className="text-meta tabular-nums text-fg-muted">
            ({confirmedCount}/{totalSegments} segment onaylandı)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-meta text-fg-muted">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <FileText className="h-3.5 w-3.5 text-accent-icon" aria-hidden="true" />
            Kaynak: <strong className="font-semibold text-fg">{sourceWordCount}</strong> kelime
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <FileText className="h-3.5 w-3.5 text-success-icon" aria-hidden="true" />
            Hedef: <strong className="font-semibold text-fg">{targetWordCount}</strong> kelime
          </span>
          <span className="hidden text-fg-subtle xl:inline">
            Kısayol: Hedef kutusunda{' '}
            <kbd className="rounded-xs border border-line bg-subtle px-1 py-0.5 font-mono text-micro text-fg-secondary">
              Ctrl+Enter
            </kbd>{' '}
            ile onayla &amp; sonrakine geç
          </span>
        </div>
      </div>

      {/* Thin Progress Track */}
      <div
        className="mt-2 h-1 w-full overflow-hidden rounded-xs bg-muted"
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Çeviri tamamlanma yüzdesi"
      >
        <div
          className={`ui-bar-transition h-full rounded-xs ${
            percentage === 100 && totalSegments > 0
              ? 'bg-success-bar'
              : 'bg-accent'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
