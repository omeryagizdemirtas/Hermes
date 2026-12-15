import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RotateCcw, Scissors, X } from 'lucide-react';
import type { Segment } from '../types/qa';
import {
  findSmartSplitPosition,
  previewSplitSegment,
} from '../utils/segmentSplitMerge';

interface SplitSegmentModalProps {
  segment: Segment | null;
  onConfirmSplit: (
    segmentId: string,
    sourceSplitPos: number,
    targetSplitPos?: number
  ) => void;
  onCancel: () => void;
}

/**
 * Dark-themed modal for splitting a segment at a precise cursor offset.
 * Positions the caret automatically at the first sentence/line break (or central word boundary)
 * and renders a live Part 1 / Part 2 preview before committing.
 */
export function SplitSegmentModal({
  segment,
  onConfirmSplit,
  onCancel,
}: SplitSegmentModalProps) {
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const targetTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const smartSourcePos = useMemo(
    () => (segment ? findSmartSplitPosition(segment.source) : 0),
    [segment]
  );
  const smartTargetPos = useMemo(
    () => (segment ? findSmartSplitPosition(segment.target) : 0),
    [segment]
  );

  const [sourceSplitPos, setSourceSplitPos] = useState(0);
  const [splitTargetToo, setSplitTargetToo] = useState(false);
  const [targetSplitPos, setTargetSplitPos] = useState(0);

  const hasNonEmptyTarget = Boolean(segment && segment.target.trim().length > 0);
  const canSplitTargetText = Boolean(
    segment && Array.from(segment.target.trim()).length >= 2
  );

  // Initialize caret at smart split boundary whenever a segment opens
  useEffect(() => {
    if (!segment) return;
    setSourceSplitPos(smartSourcePos);
    setSplitTargetToo(false);
    setTargetSplitPos(smartTargetPos);

    requestAnimationFrame(() => {
      const el = sourceTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(smartSourcePos, smartSourcePos);
      }
    });
  }, [segment, smartSourcePos, smartTargetPos]);

  const preview = useMemo(() => {
    if (!segment) return null;
    return previewSplitSegment(
      segment,
      sourceSplitPos,
      hasNonEmptyTarget && splitTargetToo ? targetSplitPos : undefined
    );
  }, [
    segment,
    sourceSplitPos,
    hasNonEmptyTarget,
    splitTargetToo,
    targetSplitPos,
  ]);

  useEffect(() => {
    if (!segment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        const active = document.activeElement;
        if (
          active instanceof HTMLButtonElement &&
          active.dataset.modalRole === 'cancel'
        ) {
          return;
        }
        if (preview?.valid) {
          e.preventDefault();
          e.stopPropagation();
          onConfirmSplit(
            segment.id,
            sourceSplitPos,
            hasNonEmptyTarget && splitTargetToo ? targetSplitPos : undefined
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    segment,
    preview,
    sourceSplitPos,
    hasNonEmptyTarget,
    splitTargetToo,
    targetSplitPos,
    onConfirmSplit,
    onCancel,
  ]);

  if (!segment || !preview) return null;

  const syncSourceCaret = (el: HTMLTextAreaElement) => {
    setSourceSplitPos(el.selectionStart ?? 0);
  };

  const syncTargetCaret = (el: HTMLTextAreaElement) => {
    setTargetSplitPos(el.selectionStart ?? 0);
  };

  const handleResetSmartPos = () => {
    setSourceSplitPos(smartSourcePos);
    requestAnimationFrame(() => {
      const el = sourceTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(smartSourcePos, smartSourcePos);
      }
    });
  };

  const handleEnableTargetSplit = (enable: boolean) => {
    setSplitTargetToo(enable);
    if (enable) {
      setTargetSplitPos(smartTargetPos);
      requestAnimationFrame(() => {
        const el = targetTextareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(smartTargetPos, smartTargetPos);
        }
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-segment-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-modal border border-line bg-elevated shadow-modal"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line-subtle px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card bg-accent-soft text-accent-icon">
              <Scissors className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3
                id="split-segment-modal-title"
                className="font-heading text-[15px] font-semibold text-fg"
              >
                Segment #{segment.index} Böl (Split)
              </h3>
              <p className="mt-0.5 text-[13px] text-fg-muted">
                Kaynak metin kutusuna tıklayarak veya yön tuşlarıyla bölme
                noktasını seçin. Onaylamak için{' '}
                <kbd className="rounded-xs border border-line bg-subtle px-1.5 py-0.5 font-mono text-xs text-fg-secondary">
                  Enter
                </kbd>
                , iptal için{' '}
                <kbd className="rounded-xs border border-line bg-subtle px-1.5 py-0.5 font-mono text-xs text-fg-secondary">
                  Esc
                </kbd>
                .
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="rounded-badge p-1 text-fg-subtle transition hover:bg-subtle-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {/* Source Split Selector */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="split-source-textarea"
                className="text-[13px] font-semibold text-fg"
              >
                Kaynak Metin (Bölme Noktası Seçimi)
              </label>
              <div className="flex items-center gap-2">
                <span className="text-xs tabular-nums text-fg-muted">
                  İmleç: {sourceSplitPos} / {segment.source.length}
                </span>
                {sourceSplitPos !== smartSourcePos && (
                  <button
                    type="button"
                    onClick={handleResetSmartPos}
                    className="inline-flex items-center gap-1 rounded-badge border border-line bg-surface px-2 py-0.5 text-xs font-medium text-accent-fg transition hover:bg-subtle"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Akıllı Nokta
                  </button>
                )}
              </div>
            </div>
            <textarea
              id="split-source-textarea"
              ref={sourceTextareaRef}
              readOnly
              value={segment.source}
              onClick={(e) => syncSourceCaret(e.currentTarget)}
              onKeyUp={(e) => syncSourceCaret(e.currentTarget)}
              onSelect={(e) => syncSourceCaret(e.currentTarget)}
              rows={Math.min(
                6,
                Math.max(
                  3,
                  segment.source.split('\n').length,
                  Math.ceil(segment.source.length / 72)
                )
              )}
              className="w-full cursor-text resize-y rounded-control border border-accent-border bg-input px-3.5 py-2.5 text-[15px] font-normal leading-[1.6] text-fg caret-accent selection:bg-selection-bg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
            />
          </div>

          {/* Optional Target Handling when target text is non-empty */}
          {hasNonEmptyTarget && (
            <div className="rounded-card border border-line-subtle bg-subtle p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-fg">
                  Mevcut Hedef Çeviri Seçeneği
                </span>
                <div
                  className="inline-flex rounded-control border border-line-subtle bg-surface p-0.5 text-xs"
                  role="group"
                  aria-label="Hedef metin bölme seçeneği"
                >
                  <button
                    type="button"
                    aria-pressed={!splitTargetToo}
                    onClick={() => handleEnableTargetSplit(false)}
                    className={`rounded-badge px-2.5 py-1 font-medium transition ${
                      !splitTargetToo
                        ? 'bg-accent-soft text-accent-fg ring-1 ring-accent-border'
                        : 'text-fg-muted hover:text-fg'
                    }`}
                  >
                    Hedefi 1. parçada tut
                  </button>
                  <button
                    type="button"
                    disabled={!canSplitTargetText}
                    aria-pressed={splitTargetToo}
                    onClick={() => handleEnableTargetSplit(true)}
                    className={`rounded-badge px-2.5 py-1 font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      splitTargetToo
                        ? 'bg-success-soft text-success-fg ring-1 ring-success-border'
                        : 'text-fg-muted hover:text-fg'
                    }`}
                  >
                    Hedef metni de böl
                  </button>
                </div>
              </div>

              {splitTargetToo && (
                <div className="mt-2.5">
                  <div className="mb-1 flex items-center justify-between text-xs text-fg-muted">
                    <label htmlFor="split-target-textarea">
                      Hedef metin içinde bölme imlecini konumlandırın:
                    </label>
                    <span className="tabular-nums">
                      İmleç: {targetSplitPos} / {segment.target.length}
                    </span>
                  </div>
                  <textarea
                    id="split-target-textarea"
                    ref={targetTextareaRef}
                    readOnly
                    value={segment.target}
                    onClick={(e) => syncTargetCaret(e.currentTarget)}
                    onKeyUp={(e) => syncTargetCaret(e.currentTarget)}
                    onSelect={(e) => syncTargetCaret(e.currentTarget)}
                    rows={Math.min(
                      5,
                      Math.max(
                        2,
                        segment.target.split('\n').length,
                        Math.ceil(segment.target.length / 72)
                      )
                    )}
                    className="w-full cursor-text resize-y rounded-control border border-success-border bg-input px-3.5 py-2.5 text-[15px] font-normal leading-[1.6] text-fg caret-success-solid selection:bg-success-soft focus:border-success-solid focus:outline-none focus:ring-2 focus:ring-success-ring"
                  />
                </div>
              )}
            </div>
          )}

          {/* Validation Warning if cursor is at the start/end */}
          {!preview.valid && preview.reason && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-control border border-warning-border bg-warning-soft px-3 py-2 text-[13px] text-warning-fg"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning-icon" />
              <span>{preview.reason}</span>
            </div>
          )}

          {/* Live Part 1 / Part 2 Preview */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                Canlı Bölme Önizlemesi
              </span>
              <span className="text-xs text-fg-subtle">
                Her iki parça da Taslak durumuna alınır
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {/* Part 1 */}
              <div className="flex flex-col gap-2 rounded-card border border-line-subtle bg-subtle p-3.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-badge border border-accent-border bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-fg">
                    Parça 1 • #{segment.index}
                  </span>
                  <span className="text-xs tabular-nums text-fg-subtle">
                    {preview.sourcePart1.length} krk
                  </span>
                </div>
                <p className="min-h-[2.25rem] whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">
                  {preview.sourcePart1 || (
                    <span className="italic text-danger-fg">
                      (Boş parça — geçersiz)
                    </span>
                  )}
                </p>
                {hasNonEmptyTarget && (
                  <div className="border-t border-line-subtle pt-2">
                    <span className="block text-xs font-semibold uppercase tracking-wide text-success-fg">
                      Hedef 1
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-secondary">
                      {preview.targetPart1 || (
                        <span className="italic text-fg-subtle">(Boş)</span>
                      )}
                    </p>
                  </div>
                )}
              </div>

              {/* Part 2 */}
              <div className="flex flex-col gap-2 rounded-card border border-line-subtle bg-subtle p-3.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-badge border border-cyan-border bg-cyan-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-cyan-fg">
                    Parça 2 • #{segment.index + 1} (Yeni)
                  </span>
                  <span className="text-xs tabular-nums text-fg-subtle">
                    {preview.sourcePart2.length} krk
                  </span>
                </div>
                <p className="min-h-[2.25rem] whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">
                  {preview.sourcePart2 || (
                    <span className="italic text-danger-fg">
                      (Boş parça — geçersiz)
                    </span>
                  )}
                </p>
                {hasNonEmptyTarget && (
                  <div className="border-t border-line-subtle pt-2">
                    <span className="block text-xs font-semibold uppercase tracking-wide text-success-fg">
                      Hedef 2
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-secondary">
                      {preview.targetPart2 || (
                        <span className="italic text-fg-subtle">(Boş)</span>
                      )}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-line-subtle bg-subtle px-5 py-3.5">
          <button
            type="button"
            data-modal-role="cancel"
            onClick={onCancel}
            className="rounded-control border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-fg-secondary transition hover:bg-subtle-hover focus:outline-none focus:ring-2 focus:ring-accent-ring"
          >
            Vazgeç (Esc)
          </button>
          <button
            type="button"
            disabled={!preview.valid}
            onClick={() =>
              onConfirmSplit(
                segment.id,
                sourceSplitPos,
                hasNonEmptyTarget && splitTargetToo ? targetSplitPos : undefined
              )
            }
            className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-on-accent shadow-xs transition hover:bg-accent-hover focus:outline-none focus:ring-2 focus:ring-accent-ring disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>Segmenti Böl (Enter)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
