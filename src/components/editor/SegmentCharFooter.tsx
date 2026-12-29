import { useState } from 'react';
import { AlertCircle, AlertTriangle, Ruler } from 'lucide-react';
import { summarizeInvisibleChars } from '../../utils/invisibleChars';
import {
  countTextCharsWithoutTags,
  type evaluateCharLimit,
} from '../../utils/tagUtils';

interface SegmentCharFooterProps {
  segmentId: string;
  target: string;
  segmentMaxChars?: number;
  /** Usage of the effective (segment or project) limit; null without a limit. */
  charMetrics: ReturnType<typeof evaluateCharLimit> | null;
  /** The row is selected or being edited: show the counter even without a limit. */
  isActive: boolean;
  showAnomalies: boolean;
  onSetSegmentMaxChars: (segmentId: string, maxChars: number | undefined) => void;
}

/** Live character counter, limit progress with inline editor, invisible-character warnings. */
export function SegmentCharFooter({
  segmentId,
  target,
  segmentMaxChars,
  charMetrics,
  isActive,
  showAnomalies,
  onSetSegmentMaxChars,
}: SegmentCharFooterProps) {
  const [limitEditorOpen, setLimitEditorOpen] = useState(false);
  const [limitDraft, setLimitDraft] = useState('');

  const targetInvisibleSummary =
    showAnomalies && target.length > 0 ? summarizeInvisibleChars(target) : null;

  if (
    !charMetrics &&
    !isActive &&
    !limitEditorOpen &&
    !targetInvisibleSummary?.hasAnomalies
  ) {
    return null;
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
      {/* Left: Focused invisible anomalies (if any) */}
      <div className="flex flex-wrap items-center gap-1.5">
        {targetInvisibleSummary?.hasAnomalies && (
          <>
            {targetInvisibleSummary.doubleSpaces > 0 && (
              <span className="inline-flex items-center gap-1 rounded-xs bg-warning-soft px-1.5 py-0.5 text-xs font-medium tabular-nums text-warning-fg">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Çift boşluk ({targetInvisibleSummary.doubleSpaces})
              </span>
            )}
            {targetInvisibleSummary.nbspCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-xs bg-warning-soft px-1.5 py-0.5 text-xs font-medium tabular-nums text-warning-fg">
                ° NBSP ({targetInvisibleSummary.nbspCount})
              </span>
            )}
            {targetInvisibleSummary.zeroWidthCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-xs bg-danger-soft px-1.5 py-0.5 text-xs font-medium tabular-nums text-danger-fg">
                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                Gizli Unicode ({targetInvisibleSummary.zeroWidthCount})
              </span>
            )}
          </>
        )}
      </div>

      {/* Right: Live Character Counter + Limit Progress / Inline Limit Editor */}
      {limitEditorOpen ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const trimmed = limitDraft.trim();
            if (!trimmed) {
              onSetSegmentMaxChars(segmentId, undefined);
              setLimitEditorOpen(false);
              return;
            }
            const parsed = Number.parseInt(trimmed, 10);
            if (Number.isFinite(parsed) && parsed > 0) {
              onSetSegmentMaxChars(segmentId, parsed);
              setLimitEditorOpen(false);
            }
          }}
          onClick={(e) => e.stopPropagation()}
          className="ml-auto flex items-center gap-1"
        >
          <label
            htmlFor={`seg-limit-${segmentId}`}
            className="text-xs font-medium text-fg-muted"
          >
            Limit:
          </label>
          <input
            id={`seg-limit-${segmentId}`}
            type="number"
            min={1}
            max={100000}
            autoFocus
            value={limitDraft}
            onChange={(e) => setLimitDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setLimitEditorOpen(false);
              }
            }}
            placeholder="Örn. 60"
            className="w-18 rounded-xs border border-line bg-input px-1.5 py-0.5 text-xs tabular-nums text-fg focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-xs bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
          >
            Kaydet
          </button>
          {segmentMaxChars !== undefined && (
            <button
              type="button"
              onClick={() => {
                onSetSegmentMaxChars(segmentId, undefined);
                setLimitEditorOpen(false);
              }}
              className="rounded-xs border border-line bg-surface px-1.5 py-0.5 text-xs text-danger-fg hover:bg-danger-soft"
            >
              Kaldır
            </button>
          )}
          <button
            type="button"
            onClick={() => setLimitEditorOpen(false)}
            className="rounded-xs px-1.5 py-0.5 text-xs text-fg-muted hover:text-fg"
          >
            İptal
          </button>
        </form>
      ) : charMetrics ? (
        <div className="ml-auto flex items-center gap-2">
          <div
            className="h-1.5 w-20 overflow-hidden rounded-xs bg-muted sm:w-28"
            role="progressbar"
            aria-label="Karakter limiti doluluk oranı"
            aria-valuenow={Math.min(100, charMetrics.percentage)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`ui-bar-transition h-full rounded-xs ${
                charMetrics.status === 'exceeded'
                  ? 'bg-danger-bar'
                  : charMetrics.status === 'warning'
                    ? 'bg-warning-bar'
                    : 'bg-accent/70'
              }`}
              style={{
                width: `${Math.min(100, charMetrics.percentage)}%`,
              }}
            />
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLimitDraft(String(charMetrics.maxChars));
              setLimitEditorOpen(true);
            }}
            title={
              segmentMaxChars !== undefined
                ? `Segment karakter limiti (${segmentMaxChars}) — düzenlemek için tıklayın`
                : `Proje karakter limiti (${charMetrics.maxChars}) — bu segment için özel limit atamak için tıklayın`
            }
            className={`ui-transition inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-xs tabular-nums hover:bg-subtle-hover ${
              charMetrics.status === 'exceeded'
                ? 'bg-danger-soft font-semibold text-danger-fg'
                : charMetrics.status === 'warning'
                  ? 'bg-warning-soft font-semibold text-warning-fg'
                  : 'text-fg-muted'
            }`}
          >
            {charMetrics.status === 'exceeded' && (
              <AlertCircle className="h-3 w-3 shrink-0 text-danger-icon" aria-hidden="true" />
            )}
            {charMetrics.status === 'warning' && (
              <AlertTriangle className="h-3 w-3 shrink-0 text-warning-icon" aria-hidden="true" />
            )}
            <span>
              {charMetrics.charCount} / {charMetrics.maxChars}
            </span>
            {charMetrics.overflow > 0 && (
              <span className="rounded-xs bg-danger-solid px-1 py-0 text-xs font-bold text-danger-on-solid">
                +{charMetrics.overflow}
              </span>
            )}
          </button>
        </div>
      ) : (
        <div className="ml-auto flex items-center gap-2 text-xs tabular-nums text-fg-subtle">
          <span>{countTextCharsWithoutTags(target)} krk</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLimitDraft('');
              setLimitEditorOpen(true);
            }}
            title="Bu segment için karakter limiti belirle"
            className="ui-transition inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-xs font-medium text-fg-muted hover:bg-subtle-hover hover:text-fg"
          >
            <Ruler className="h-3 w-3" />
            <span>Limit</span>
          </button>
        </div>
      )}
    </div>
  );
}
