import { useEffect, useState } from 'react';
import { AlignLeft, Check, ListTree, X } from 'lucide-react';
import { SameForAll } from './ImportDialogs';
import type { TxtSegmentationMode } from '../types/qa';

interface TxtImportModalProps {
  fileName: string;
  paragraphCount: number;
  sentenceCount: number;
  initialMode: TxtSegmentationMode;
  onConfirm: (mode: TxtSegmentationMode, forAll: boolean) => void;
  /** Files of the same type that would ask the same question next. */
  remaining: number;
  onCancel: () => void;
}

export function TxtImportModal({
  fileName,
  paragraphCount,
  sentenceCount,
  initialMode,
  remaining,
  onConfirm,
  onCancel,
}: TxtImportModalProps) {
  const [selectedMode, setSelectedMode] =
    useState<TxtSegmentationMode>(initialMode);
  const [forAll, setForAll] = useState(true);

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
        onConfirm(selectedMode, forAll);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel, onConfirm, selectedMode, forAll]);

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
      className="hm-scrim z-[60]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="txt-import-modal-title"
      onClick={onCancel}
    >
      <div
        className="hm-dialog max-w-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="hm-dialog-head">
          <div className="flex items-center gap-3">
            <div>
              <h2
                id="txt-import-modal-title"
                className="hm-dialog-title"
              >
                Düz metin nasıl bölünsün?
              </h2>
              <p className="hm-help">
                {fileName}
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

        {/* Mode Selection */}
        <div className="hm-dialog-body space-y-3">
          <p className="hm-dialog-desc">
            Boş satırlar ve
            paragraf aralıkları dışa aktarımda otomatik korunur.
          </p>

          <div
            role="radiogroup"
            aria-label="TXT segmentasyon modu"
            className="hm-choices"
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
                  className="hm-choice w-full justify-between"
                >
                  <div className="flex items-start gap-3">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-ui font-semibold text-fg">
                          {opt.title}
                        </span>
                        {opt.badge && (
                          <span className="text-meta text-accent-fg">
                            {opt.badge}
                          </span>
                        )}
                        <span className="text-meta tabular-nums text-fg-muted">
                          {opt.count} segment
                        </span>
                      </div>
                      <p className="mt-1 text-meta leading-relaxed text-fg-muted">
                        {opt.description}
                      </p>
                    </div>
                  </div>
                  {isSelected && (
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-icon" />
                  )}
                </button>
              );
            })}
          </div>
          {remaining > 0 && (
            <SameForAll
              label={`Sıradaki ${remaining} .txt dosyasına da uygula`}
              checked={forAll}
              onChange={setForAll}
            />
          )}
        </div>

        {/* Footer */}
        <div className="hm-dialog-foot">
          <button
            type="button"
            onClick={onCancel}
            className="hm-btn hm-btn-lg hm-btn-tonal"
          >
            İptal
          </button>
          <button
            type="button"
            onClick={() => onConfirm(selectedMode, forAll)}
            className="hm-btn hm-btn-lg hm-btn-primary tabular-nums"
          >
            İçe Aktar ({selectedMode === 'paragraph' ? paragraphCount : sentenceCount} segment)
          </button>
        </div>
      </div>
    </div>
  );
}
