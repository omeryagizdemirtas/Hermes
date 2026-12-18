import { useEffect, useState } from 'react';
import { AlignLeft, Check, FileText, ListTree, X } from 'lucide-react';
import type { TxtSegmentationMode } from '../types/qa';

interface TxtImportModalProps {
  fileName: string;
  paragraphCount: number;
  sentenceCount: number;
  initialMode: TxtSegmentationMode;
  onConfirm: (mode: TxtSegmentationMode) => void;
  onCancel: () => void;
}

export function TxtImportModal({
  fileName,
  paragraphCount,
  sentenceCount,
  initialMode,
  onConfirm,
  onCancel,
}: TxtImportModalProps) {
  const [selectedMode, setSelectedMode] =
    useState<TxtSegmentationMode>(initialMode);

  useEffect(() => {
    setSelectedMode(initialMode);
  }, [initialMode, fileName]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        if (document.activeElement instanceof HTMLButtonElement) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        onConfirm(selectedMode);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel, onConfirm, selectedMode]);

  const options: Array<{
    id: TxtSegmentationMode;
    title: string;
    badge?: string;
    description: string;
    count: number;
    icon: typeof AlignLeft;
  }> = [
    {
      id: 'paragraph',
      title: 'Paragraf bazlı',
      badge: 'Varsayılan',
      description:
        'Boş satırlara ve satır sonlarına göre böler. Edebi metinler, makaleler ve belgeler için paragraf bütünlüğünü korur.',
      count: paragraphCount,
      icon: AlignLeft,
    },
    {
      id: 'sentence',
      title: 'Cümle bazlı',
      description:
        'Kısaltma duyarlı (Dr., Prof., vb., Mr. vb.) cümle sınırlarına göre böler; dışa aktarımda paragraf düzenini korur.',
      count: sentenceCount,
      icon: ListTree,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="txt-import-modal-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-modal border border-line bg-elevated shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line-subtle px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-card border border-accent-border bg-accent-soft text-accent-icon">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="txt-import-modal-title"
                className="font-heading text-[15px] font-bold text-fg"
              >
                Düz Metin (.txt) İçe Aktarma Modu
              </h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                {fileName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="rounded-control p-1.5 text-fg-muted transition hover:bg-subtle hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Selection */}
        <div className="space-y-3 p-5">
          <p className="text-[13px] leading-relaxed text-fg-secondary">
            Metnin segmentlere nasıl ayrılacağını seçin. Orijinal boş satırlar ve
            paragraf aralıkları dışa aktarımda otomatik korunur.
          </p>

          <div
            role="radiogroup"
            aria-label="TXT segmentasyon modu"
            className="space-y-2.5"
          >
            {options.map((opt) => {
              const Icon = opt.icon;
              const isSelected = selectedMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setSelectedMode(opt.id)}
                  className={`flex w-full items-start justify-between gap-3 rounded-card border p-3.5 text-left transition ${
                    isSelected
                      ? 'border-accent bg-accent-soft ring-1 ring-accent-border'
                      : 'border-line-subtle bg-surface hover:border-line hover:bg-subtle'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control border ${
                        isSelected
                          ? 'border-accent-border bg-surface text-accent-icon'
                          : 'border-line-subtle bg-subtle text-fg-muted'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13.5px] font-semibold text-fg">
                          {opt.title}
                        </span>
                        {opt.badge && (
                          <span className="rounded-badge border border-accent-border bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-accent-fg">
                            {opt.badge}
                          </span>
                        )}
                        <span className="rounded-badge bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
                          {opt.count} segment
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                        {opt.description}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-xs border ${
                      isSelected
                        ? 'border-accent bg-accent text-on-accent'
                        : 'border-line bg-input'
                    }`}
                  >
                    {isSelected && <Check className="h-3 w-3" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-line-subtle bg-subtle px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-control border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-fg-secondary transition hover:bg-subtle-hover"
          >
            İptal
          </button>
          <button
            type="button"
            onClick={() => onConfirm(selectedMode)}
            className="inline-flex items-center gap-1.5 rounded-control bg-accent px-4 py-2 text-[13px] font-semibold text-on-accent shadow-xs transition hover:bg-accent-hover"
          >
            <FileText className="h-3.5 w-3.5" />
            İçe Aktar ({selectedMode === 'paragraph' ? paragraphCount : sentenceCount} segment)
          </button>
        </div>
      </div>
    </div>
  );
}
