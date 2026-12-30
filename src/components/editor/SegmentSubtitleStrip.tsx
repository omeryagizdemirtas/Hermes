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
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-[54px] text-micro tabular-nums text-fg-subtle">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          {meta.startTime} → {meta.endTime}
        </span>
        <span>
          {metrics.durationSec} sn
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
        <span
          className={`inline-flex items-center gap-1  ${
            metrics.cpsExceeded
              ? 'font-semibold text-danger-fg'
              : ''
          }`}
        >
          {metrics.cpsExceeded && (
            <AlertTriangle className="h-3 w-3 text-danger-icon" />
          )}
          {metrics.cps} CPS
        </span>

        <span
          className={`inline-flex items-center gap-1  ${
            metrics.lineLengthExceeded
              ? 'font-semibold text-warning-fg'
              : ''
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
