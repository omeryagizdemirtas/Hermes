import { AlertTriangle, Clock } from 'lucide-react';
import type { SegmentMeta } from '../../types/qa';
import type { computeSubtitleMetrics } from '../../utils/tagUtils';

interface SegmentSubtitleStripProps {
  meta: SegmentMeta;
  metrics: ReturnType<typeof computeSubtitleMetrics>;
}

/** Subtitle timecodes with reading speed (CPS) and line length checks. */
export function SegmentSubtitleStrip({
  meta,
  metrics,
}: SegmentSubtitleStripProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle pb-2 text-xs tabular-nums">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 font-medium text-fuchsia-fg">
          <Clock className="h-3.5 w-3.5" />
          {meta.startTime} → {meta.endTime}
        </span>
        <span className="text-fg-muted">
          {metrics.durationSec} sn
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
        <span
          className={`inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 font-semibold ${
            metrics.cpsExceeded
              ? 'bg-danger-soft text-danger-fg'
              : 'text-fg-secondary'
          }`}
        >
          {metrics.cpsExceeded && (
            <AlertTriangle className="h-3 w-3 text-danger-icon" />
          )}
          {metrics.cps} CPS
        </span>

        <span
          className={`inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 font-semibold ${
            metrics.lineLengthExceeded
              ? 'bg-warning-soft text-warning-fg'
              : 'text-fg-secondary'
          }`}
        >
          {metrics.lineLengthExceeded && (
            <AlertTriangle className="h-3 w-3 text-warning-icon" />
          )}
          {metrics.lineLengths.length > 0
            ? `Satır: ${metrics.lineLengths.join(' / ')} krk`
            : '0 krk'}
        </span>
      </div>
    </div>
  );
}
