import { useEffect, useRef } from 'react';
import { FileDown, FileOutput, X } from 'lucide-react';
import type { EmptySegmentPolicy } from '../utils/fileFormats';

interface EmptySegmentsExportModalProps {
  isOpen: boolean;
  emptyCount: number;
  totalCount: number;
  formatLabel: string;
  isXliff?: boolean;
  onChoose: (policy: EmptySegmentPolicy) => void;
  onCancel: () => void;
}

/**
 * Confirmation modal shown before exporting when a project still contains
 * untranslated (empty) target segments. Prevents silent source-text fallback.
 */
export function EmptySegmentsExportModal({
  isOpen,
  emptyCount,
  totalCount,
  formatLabel,
  isXliff = false,
  onChoose,
  onCancel,
}: EmptySegmentsExportModalProps) {
  const keepEmptyBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    requestAnimationFrame(() => keepEmptyBtnRef.current?.focus());
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="hm-scrim z-[60]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="empty-export-modal-title"
        className="hm-dialog max-w-lg"
      >
        <div className="hm-dialog-head">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <h3
                id="empty-export-modal-title"
                className="hm-dialog-title"
              >
                Çevrilmemiş segmentler var
              </h3>
              <span className="text-meta text-fg-muted">
                {formatLabel}
              </span>
            </div>
            <p className="hm-dialog-desc">
              <strong className="font-semibold text-fg">
                {emptyCount} segment henüz çevrilmedi
              </strong>{' '}
              (toplam {totalCount} segment). Dışa aktarmada boş segmentler nasıl
              işlensin?
            </p>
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

        <div className="hm-dialog-body space-y-1.5">
          <button
            ref={keepEmptyBtnRef}
            type="button"
            onClick={() => onChoose('keep-empty')}
            className="hm-choice w-full"
          >
            <FileOutput className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div className="min-w-0 flex-1">
              <div className="text-ui font-semibold text-fg">
                Boş bırak
              </div>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                {isXliff
                  ? 'XLIFF içinde çevrilmemiş <target> öğeleri boş (state="new") kalır; kaynak metin çevrilmiş gibi yazılmaz.'
                  : 'Çevrilmemiş segmentler boş bırakılır; orijinal kaynak metin hedefe kopyalanmaz.'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChoose('fallback-source')}
            className="hm-choice w-full"
          >
            <FileDown className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div className="min-w-0 flex-1">
              <div className="text-ui font-semibold text-fg">
                Kaynak metinle doldur
              </div>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Çevrilmemiş segmentler dışa aktarılan dosyada geçici olarak
                orijinal kaynak metinle doldurulur.
              </p>
            </div>
          </button>
        </div>

        <div className="hm-dialog-foot">
          <button
            type="button"
            onClick={onCancel}
            className="hm-btn hm-btn-lg"
          >
            İptal
          </button>
        </div>
      </div>
    </div>
  );
}
