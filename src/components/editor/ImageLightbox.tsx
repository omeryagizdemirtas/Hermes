import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Trash2, X } from 'lucide-react';
import { useImageUrl } from '../../hooks/useImageUrl';
import type { SegmentImage } from '../../types/qa';
import { formatSegmentRange, parseSegmentRange } from '../../utils/segmentImages';

interface ImageLightboxProps {
  image: SegmentImage;
  position: number;
  total: number;
  segmentNumbers: number[];
  segmentCount: number;
  onStep: (step: -1 | 1) => void;
  onSetSegments: (segmentNumbers: number[]) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Full-size view of a screenshot; also where it is shared with other segments. */
export function ImageLightbox({
  image,
  position,
  total,
  segmentNumbers,
  segmentCount,
  onStep,
  onSetSegments,
  onRemove,
  onClose,
}: ImageLightboxProps) {
  const state = useImageUrl(image);
  const [isActualSize, setIsActualSize] = useState(false);
  const linked = formatSegmentRange(segmentNumbers);
  const [range, setRange] = useState(linked);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (total < 2 || e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowLeft') onStep(-1);
      if (e.key === 'ArrowRight') onStep(1);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const numbers = parseSegmentRange(range, segmentCount);
    if (!numbers) {
      setError(`1 ile ${segmentCount} arasında numaralar girin. Örnek: 3, 5-8`);
      return;
    }
    setError(null);
    setRange(formatSegmentRange(numbers));
    onSetSegments(numbers);
  };

  return createPortal(
    <div
      className="hm-scrim z-[60]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lightbox-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hm-dialog !max-w-[min(1400px,100%)]">
        <div className="hm-dialog-head">
          <h3 id="lightbox-title" className="hm-dialog-title min-w-0 flex-1 truncate">
            {image.name}
          </h3>
          {total > 1 && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onStep(-1)}
                aria-label="Önceki görsel"
                className="hm-btn hm-btn-icon"
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <span className="text-meta tabular-nums text-fg-muted">
                {position} / {total}
              </span>
              <button
                type="button"
                onClick={() => onStep(1)}
                aria-label="Sonraki görsel"
                className="hm-btn hm-btn-icon"
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setIsActualSize((v) => !v)}
            aria-pressed={isActualSize}
            className="hm-btn"
          >
            {isActualSize ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
            {isActualSize ? 'Ekrana sığdır' : 'Gerçek boyut'}
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="hm-btn hm-btn-icon"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-40 flex-1 overflow-auto bg-muted p-3">
          {typeof state === 'object' ? (
            <img
              src={state.url}
              alt={image.name}
              className={
                isActualSize
                  ? 'max-w-none'
                  : 'mx-auto max-h-[calc(100vh-230px)] max-w-full object-contain'
              }
            />
          ) : (
            <p className="py-10 text-center text-ui text-fg-muted">
              {state === 'loading' ? 'Yükleniyor…' : 'Görsel bulunamadı'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
          <form onSubmit={handleSubmit} className="min-w-0">
            <div className="flex items-center gap-2">
              <label htmlFor="lightbox-segments" className="text-ui text-fg-secondary">
                Gösterildiği segmentler
              </label>
              <input
                id="lightbox-segments"
                value={range}
                onChange={(e) => {
                  setRange(e.target.value);
                  setError(null);
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby="lightbox-segments-hint"
                autoComplete="off"
                className="hm-field w-44 tabular-nums"
              />
              <button
                type="submit"
                disabled={range.trim() === linked}
                className="hm-btn hm-btn-tonal hm-btn-lg"
              >
                Uygula
              </button>
            </div>
            <p
              id="lightbox-segments-hint"
              role={error ? 'alert' : undefined}
              className={`mt-1 text-meta ${error ? 'text-danger-fg' : 'text-fg-muted'}`}
            >
              {error ?? 'Aynı ekranda görünen dizeleri ekleyin. Örnek: 3, 5-8'}
            </p>
          </form>
          <button type="button" onClick={onRemove} className="hm-btn hm-btn-danger hm-btn-lg">
            <Trash2 aria-hidden="true" />
            Bu segmentten kaldır
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
