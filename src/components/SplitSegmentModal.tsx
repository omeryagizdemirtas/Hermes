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
        if (document.activeElement instanceof HTMLButtonElement) {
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
      className="hm-scrim z-[60]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-segment-modal-title"
        className="hm-dialog max-w-2xl"
      >
        {/* Modal Header */}
        <div className="hm-dialog-head">
          <div className="flex items-start gap-3">
            <div>
              <h3
                id="split-segment-modal-title"
                className="hm-dialog-title"
              >
                Segment #{segment.index} böl
              </h3>
              <p className="hm-dialog-desc">
                Kaynak metin kutusuna tıklayarak veya yön tuşlarıyla bölme
                noktasını seçin. Onaylamak için{' '}
                <kbd className="hm-kbd">
                  Enter
                </kbd>
                , iptal için{' '}
                <kbd className="hm-kbd">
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
            className="hm-btn hm-btn-icon"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="hm-dialog-body space-y-5">
          {/* Source Split Selector */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="split-source-textarea"
                className="text-meta font-medium text-fg-secondary"
              >
                Kaynak metin
              </label>
              <div className="flex items-center gap-2">
                <span className="text-meta tabular-nums text-fg-muted">
                  İmleç: {sourceSplitPos} / {segment.source.length}
                </span>
                {sourceSplitPos !== smartSourcePos && (
                  <button
                    type="button"
                    onClick={handleResetSmartPos}
                    className="hm-btn hm-btn-sm"
                  >
                    <RotateCcw aria-hidden="true" />
                    Akıllı Nokta
                  </button>
                )}
              </div>
            </div>
            <textarea
              id="split-source-textarea"
              dir="auto"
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
              className="hm-field w-full cursor-text resize-y caret-accent text-body selection:bg-selection-bg"
            />
          </div>

          {/* Optional Target Handling when target text is non-empty */}
          {hasNonEmptyTarget && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-meta font-medium text-fg-secondary">
                  Hedef metin
                </span>
                <div
                  className="hm-seg"
                  role="group"
                  aria-label="Hedef metin bölme seçeneği"
                >
                  <button
                    type="button"
                    aria-pressed={!splitTargetToo}
                    onClick={() => handleEnableTargetSplit(false)}
                  >
                    Hedefi 1. parçada tut
                  </button>
                  <button
                    type="button"
                    disabled={!canSplitTargetText}
                    aria-pressed={splitTargetToo}
                    onClick={() => handleEnableTargetSplit(true)}
                  >
                    Hedef metni de böl
                  </button>
                </div>
              </div>

              {splitTargetToo && (
                <div className="mt-2.5">
                  <div className="mb-1 flex items-center justify-between text-meta text-fg-muted">
                    <label htmlFor="split-target-textarea">
                      Hedef metin içinde bölme imlecini konumlandırın:
                    </label>
                    <span className="tabular-nums">
                      İmleç: {targetSplitPos} / {segment.target.length}
                    </span>
                  </div>
                  <textarea
                    id="split-target-textarea"
                    dir="auto"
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
                    className="hm-field w-full cursor-text resize-y caret-accent text-body selection:bg-selection-bg"
                  />
                </div>
              )}
            </div>
          )}

          {/* Validation Warning if cursor is at the start/end */}
          {!preview.valid && preview.reason && (
            <div
              role="alert"
              className="hm-note hm-note-warning"
            >
              <AlertTriangle aria-hidden="true" />
              <span>{preview.reason}</span>
            </div>
          )}

          {/* Live Part 1 / Part 2 Preview */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-meta font-medium text-fg-secondary">
                Canlı bölme önizlemesi
              </span>
              <span className="text-meta text-fg-subtle">
                Her iki parça da Taslak durumuna alınır
              </span>
            </div>

            <div className="grid overflow-hidden rounded-card bg-muted sm:grid-cols-2 sm:divide-x sm:divide-line-subtle">
              {/* Part 1 */}
              <div className="flex flex-col gap-2 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-meta font-medium tabular-nums text-fg-secondary">
                    Parça 1 · #{segment.index}
                  </span>
                  <span className="text-meta tabular-nums text-fg-subtle">
                    {preview.sourcePart1.length} krk
                  </span>
                </div>
                <p className="min-h-[2.25rem] whitespace-pre-wrap break-words text-body text-fg">
                  {preview.sourcePart1 || (
                    <span className="italic text-danger-fg">
                      (Boş parça — geçersiz)
                    </span>
                  )}
                </p>
                {hasNonEmptyTarget && (
                  <div className="border-t border-line-subtle pt-2">
                    <span className="block text-meta font-medium text-fg-muted">
                      Hedef 1
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-body text-fg-secondary">
                      {preview.targetPart1 || (
                        <span className="italic text-fg-subtle">(Boş)</span>
                      )}
                    </p>
                  </div>
                )}
              </div>

              {/* Part 2 */}
              <div className="flex flex-col gap-2 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-meta font-medium tabular-nums text-fg-secondary">
                    Parça 2 · #{segment.index + 1} (Yeni)
                  </span>
                  <span className="text-meta tabular-nums text-fg-subtle">
                    {preview.sourcePart2.length} krk
                  </span>
                </div>
                <p className="min-h-[2.25rem] whitespace-pre-wrap break-words text-body text-fg">
                  {preview.sourcePart2 || (
                    <span className="italic text-danger-fg">
                      (Boş parça — geçersiz)
                    </span>
                  )}
                </p>
                {hasNonEmptyTarget && (
                  <div className="border-t border-line-subtle pt-2">
                    <span className="block text-meta font-medium text-fg-muted">
                      Hedef 2
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-body text-fg-secondary">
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
        <div className="hm-dialog-foot">
          <button
            type="button"
            data-modal-role="cancel"
            onClick={onCancel}
            className="hm-btn hm-btn-lg hm-btn-tonal"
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
            className="hm-btn hm-btn-lg hm-btn-primary"
          >
            <Scissors aria-hidden="true" />
            <span>Segmenti Böl (Enter)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
