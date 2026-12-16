import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Highlighter,
  Info,
  Trash2,
  X,
} from 'lucide-react';
import type { ErrorSpanAnnotation, MqmDimension } from '../../types/qa';
import {
  buildAnnotatedTextRuns,
  createErrorSpan,
  getSelectionOffsetsFromRuns,
  SPAN_SEVERITY_META,
  type SpanSeverity,
} from '../../utils/errorSpans';
import { MQM_DIMENSIONS } from '../../utils/mqmUtils';

interface TargetErrorSpanSurfaceProps {
  segmentId: string;
  targetText: string;
  spans: ErrorSpanAnnotation[];
  onAddErrorSpan: (span: ErrorSpanAnnotation) => void;
  onDeleteErrorSpan: (spanId: string) => void;
}

const SPAN_UNDERLINE_CLASSES: Record<SpanSeverity, string> = {
  minor:
    'bg-info-soft/80 text-fg underline decoration-info-bar decoration-dotted decoration-2 underline-offset-4',
  major:
    'bg-warning-soft/90 text-fg underline decoration-warning-bar decoration-dashed decoration-2 underline-offset-4',
  critical:
    'bg-danger-soft/90 text-fg underline decoration-danger-bar decoration-wavy decoration-2 underline-offset-4',
};

const SPAN_BADGE_CLASSES: Record<SpanSeverity, string> = {
  minor: 'border-info-border bg-info-soft text-info-fg',
  major: 'border-warning-border bg-warning-soft text-warning-fg',
  critical: 'border-danger-border bg-danger-soft text-danger-fg',
};

/**
 * Interactive Error Span Annotation surface for LQA reviewers.
 * Highlighting any word or phrase in the target text opens a fast 1-click
 * severity bar (Minor / Major / Critical) with an optional note & dimension.
 */
export function TargetErrorSpanSurface({
  segmentId,
  targetText,
  spans,
  onAddErrorSpan,
  onDeleteErrorSpan,
}: TargetErrorSpanSurfaceProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [pendingSelection, setPendingSelection] = useState<{
    start: number;
    end: number;
    text: string;
  } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [dimensionDraft, setDimensionDraft] = useState<MqmDimension>('accuracy');

  const runs = useMemo(
    () => buildAnnotatedTextRuns(targetText, spans),
    [targetText, spans]
  );

  const captureSelection = useCallback(() => {
    const el = surfaceRef.current;
    if (!el || !targetText.trim()) return;
    const offsets = getSelectionOffsetsFromRuns(el);
    if (!offsets) return;
    const snippet = targetText.slice(offsets.start, offsets.end).trim();
    if (!snippet) return;
    setPendingSelection({
      start: offsets.start,
      end: offsets.end,
      text: snippet,
    });
  }, [targetText]);

  const handleCommitSpan = (severity: SpanSeverity) => {
    if (!pendingSelection) return;
    const created = createErrorSpan({
      segmentId,
      targetText,
      start: pendingSelection.start,
      end: pendingSelection.end,
      severity,
      dimension: dimensionDraft,
      note: noteDraft,
    });
    if (created) {
      onAddErrorSpan(created);
    }
    setPendingSelection(null);
    setNoteDraft('');
    window.getSelection()?.removeAllRanges();
  };

  return (
    <div
      className="space-y-2"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Selectable target text surface with color-blind accessible underlines + symbols */}
      <div
        ref={surfaceRef}
        role="region"
        aria-label="Hata işaretleme (Error Span) hedef metin alanı"
        onMouseUp={captureSelection}
        onKeyUp={captureSelection}
        className="min-h-[56px] w-full cursor-text select-text whitespace-pre-wrap break-words rounded-control border border-dashed border-accent-border bg-input px-3 py-2 text-[14.5px] font-normal leading-[var(--lg-editor-line-height)] text-fg transition hover:border-accent"
      >
        {targetText.trim().length === 0 ? (
          <span className="select-none text-xs italic text-fg-subtle">
            Hedef metin boş — hata işaretlemek için önce çeviri girin.
          </span>
        ) : (
          runs.map((run) => {
            if (!run.span) {
              return (
                <span key={`${run.start}-${run.end}`} data-run-start={run.start}>
                  {run.text}
                </span>
              );
            }
            const meta = SPAN_SEVERITY_META[run.span.severity];
            const dimLabel =
              MQM_DIMENSIONS.find((d) => d.id === (run.span?.dimension ?? 'accuracy'))
                ?.shortTr ?? 'Doğruluk';
            return (
              <mark
                key={run.span.id}
                data-run-start={run.start}
                title={`${meta.label} (${dimLabel})${run.span.note ? `: ${run.span.note}` : ''}`}
                className={`rounded-xs px-0.5 ${SPAN_UNDERLINE_CLASSES[run.span.severity]}`}
              >
                <span
                  data-span-chrome="true"
                  aria-hidden="true"
                  className="mr-0.5 inline-block select-none font-mono text-[11px] font-bold"
                >
                  {meta.symbol}
                </span>
                {run.text}
              </mark>
            );
          })
        )}
      </div>

      {/* Fast 1-click severity picker shown immediately after selecting text */}
      {pendingSelection && (
        <div
          role="dialog"
          aria-label="Hata şiddeti seç"
          className="rounded-control border border-accent-border bg-elevated p-2.5 shadow-popover"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <Highlighter className="h-3.5 w-3.5 shrink-0 text-accent-icon" />
              <span className="truncate font-semibold text-fg">
                &ldquo;{pendingSelection.text}&rdquo;
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingSelection(null);
                setNoteDraft('');
              }}
              aria-label="Seçimi iptal et"
              className="rounded-xs p-0.5 text-fg-muted hover:bg-subtle-hover hover:text-fg"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Kısa not (isteğe bağlı)..."
              className="min-w-[140px] flex-1 rounded-xs border border-line bg-input px-2 py-1 text-xs text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
            />
            <select
              aria-label="MQM boyutu (isteğe bağlı)"
              value={dimensionDraft}
              onChange={(e) => setDimensionDraft(e.target.value as MqmDimension)}
              className="rounded-xs border border-line bg-input px-2 py-1 text-xs text-fg-secondary focus:border-accent focus:outline-none"
            >
              {MQM_DIMENSIONS.map((d) => (
                <option key={d.id} value={d.id} className="bg-elevated text-fg">
                  {d.shortTr}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleCommitSpan('minor')}
              className="inline-flex items-center gap-1 rounded-xs border border-info-border bg-info-soft px-2.5 py-1 text-xs font-semibold text-info-fg transition hover:bg-info-soft-hover"
            >
              <Info className="h-3 w-3" />
              Minor (×1)
            </button>
            <button
              type="button"
              onClick={() => handleCommitSpan('major')}
              className="inline-flex items-center gap-1 rounded-xs border border-warning-border bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning-fg transition hover:bg-warning-soft-hover"
            >
              <AlertTriangle className="h-3 w-3" />
              Major (×5)
            </button>
            <button
              type="button"
              onClick={() => handleCommitSpan('critical')}
              className="inline-flex items-center gap-1 rounded-xs border border-danger-border bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger-fg transition hover:bg-danger-soft-hover"
            >
              <AlertCircle className="h-3 w-3" />
              Critical (×25)
            </button>
          </div>
        </div>
      )}

      {/* Hint when annotation mode is active and nothing selected yet */}
      {!pendingSelection && targetText.trim().length > 0 && spans.length === 0 && (
        <p className="px-1 text-[11px] text-fg-subtle">
          Hata işaretlemek için hedef metinde bir kelime veya öbek seçin.
        </p>
      )}

      {/* Existing span list for quick inspection & 1-click removal */}
      {spans.length > 0 && (
        <ErrorSpanChipsStrip
          spans={spans}
          onDeleteErrorSpan={onDeleteErrorSpan}
        />
      )}
    </div>
  );
}

/**
 * Compact color-blind accessible strip of saved Error Spans rendered below a
 * segment (both in LQA annotation mode and during normal translation editing
 * so translators can see and resolve reviewer notes).
 */
export function ErrorSpanChipsStrip({
  spans,
  onDeleteErrorSpan,
}: {
  spans: ErrorSpanAnnotation[];
  onDeleteErrorSpan?: (spanId: string) => void;
}) {
  if (spans.length === 0) return null;

  return (
    <div
      className="mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5"
      onClick={(e) => e.stopPropagation()}
    >
      {spans.map((span) => {
        const meta = SPAN_SEVERITY_META[span.severity];
        return (
          <span
            key={span.id}
            title={
              span.note
                ? `${meta.label}: ${span.selectedText} — ${span.note}`
                : `${meta.label}: ${span.selectedText}`
            }
            className={`inline-flex max-w-full items-center gap-1 rounded-badge border px-2 py-0.5 text-[11px] font-medium ${SPAN_BADGE_CLASSES[span.severity]}`}
          >
            {span.severity === 'critical' ? (
              <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : span.severity === 'major' ? (
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span className="font-semibold">{meta.shortLabel}</span>
            <span className="max-w-[140px] truncate underline decoration-dotted underline-offset-2">
              {span.selectedText}
            </span>
            {span.note && (
              <span className="max-w-[160px] truncate opacity-85">
                — {span.note}
              </span>
            )}
            {onDeleteErrorSpan && (
              <button
                type="button"
                onClick={() => onDeleteErrorSpan(span.id)}
                aria-label={`"${span.selectedText}" işaretini sil`}
                title="İşareti sil"
                className="ml-0.5 rounded-xs p-0.5 opacity-75 transition hover:bg-surface/60 hover:opacity-100"
              >
                <Trash2 className="h-2.5 w-2.5" />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}
