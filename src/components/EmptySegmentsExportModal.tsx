import { useEffect, useRef } from 'react';
import { AlertTriangle, FileDown, FileOutput, X } from 'lucide-react';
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
      className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="empty-export-modal-title"
        className="w-full max-w-lg overflow-hidden rounded-modal border border-line bg-elevated shadow-modal"
      >
        <div className="flex items-start gap-3 px-5 pt-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card bg-warning-soft text-warning-icon">
            <AlertTriangle className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="empty-export-modal-title"
                className="font-heading text-[15px] font-semibold text-fg"
              >
                Çevrilmemiş segmentler var
              </h3>
              <span className="rounded-badge border border-line bg-subtle px-2 py-0.5 font-mono text-xs text-fg-secondary">
                {formatLabel}
              </span>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-fg-secondary">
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
            className="rounded-badge p-1 text-fg-subtle transition hover:bg-subtle-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5 px-5">
          <button
            ref={keepEmptyBtnRef}
            type="button"
            onClick={() => onChoose('keep-empty')}
            className="flex w-full items-start gap-3 rounded-card border border-accent-border bg-accent-soft px-3.5 py-3 text-left transition hover:bg-accent-soft-hover focus:outline-none focus:ring-2 focus:ring-accent-ring"
          >
            <FileOutput className="mt-0.5 h-4 w-4 shrink-0 text-accent-icon" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-accent-fg">
                Boş bırak
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-secondary">
                {isXliff
                  ? 'XLIFF içinde çevrilmemiş <target> öğeleri boş (state="new") kalır; kaynak metin çevrilmiş gibi yazılmaz.'
                  : 'Çevrilmemiş segmentler boş bırakılır; orijinal kaynak metin hedefe kopyalanmaz.'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChoose('fallback-source')}
            className="flex w-full items-start gap-3 rounded-card border border-line bg-surface px-3.5 py-3 text-left transition hover:border-line hover:bg-subtle focus:outline-none focus:ring-2 focus:ring-accent-ring"
          >
            <FileDown className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-fg">
                Kaynak metinle doldur
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                Çevrilmemiş segmentler dışa aktarılan dosyada geçici olarak
                orijinal kaynak metinle doldurulur.
              </p>
            </div>
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end border-t border-line-subtle bg-subtle px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-control border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-fg-secondary transition hover:bg-subtle-hover focus:outline-none focus:ring-2 focus:ring-accent-ring"
          >
            İptal
          </button>
        </div>
      </div>
    </div>
  );
}
