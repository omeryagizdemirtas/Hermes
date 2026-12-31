import { useEffect, useRef } from 'react';
import { CopyCheck, Lock, SquareCheck, X } from 'lucide-react';
import type {
  PropagationChoice,
  PropagationRequest,
} from '../utils/propagation';

interface PropagationChoiceModalProps {
  request: PropagationRequest | null;
  /** The repeats are confirmed too (setting). */
  confirmsRepeats: boolean;
  onChoose: (choice: PropagationChoice) => void;
}

/** Asked when a repeated segment gets a different translation than its repeats. */
export function PropagationChoiceModal({
  request,
  confirmsRepeats,
  onChoose,
}: PropagationChoiceModalProps) {
  const singleRef = useRef<HTMLButtonElement | null>(null);
  const allRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!request) return;
    const previous = document.activeElement;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onChoose('cancel');
      else if (e.key === '1') onChoose('single');
      else if (e.key === '2') onChoose('all');
      else if (e.key === 'ArrowDown') allRef.current?.focus();
      else if (e.key === 'ArrowUp') singleRef.current?.focus();
      // A held Ctrl+Enter, which opened the dialog, must not answer it
      else if (!(e.key === 'Enter' && (e.repeat || e.ctrlKey || e.metaKey))) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    singleRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      // Back to the editor, unless confirming moved on to another segment
      requestAnimationFrame(() => {
        if (
          document.activeElement === document.body &&
          previous instanceof HTMLElement &&
          previous.isConnected
        ) {
          previous.focus({ preventScroll: true });
        }
      });
    };
  }, [request, onChoose]);

  if (!request) return null;

  return (
    <div
      className="hm-scrim z-[60]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onChoose('cancel');
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="propagation-modal-title"
        aria-describedby="propagation-modal-desc"
        className="hm-dialog max-w-lg"
      >
        <div className="hm-dialog-head">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <h3 id="propagation-modal-title" className="hm-dialog-title">
                Bu segmentin tekrarları var
              </h3>
              <span className="text-meta tabular-nums text-fg-muted">
                Segment #{request.segmentIndex}
              </span>
            </div>
            <p id="propagation-modal-desc" className="hm-dialog-desc">
              Yeni çeviri tekrarlardaki çeviriden farklı. Nereye uygulansın?
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChoose('cancel')}
            aria-label="Kapat"
            className="hm-btn hm-btn-icon"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <div className="hm-dialog-body space-y-1.5">
          <div className="mb-3 rounded-control bg-muted px-3 py-2">
            <p dir="auto" className="line-clamp-2 text-meta text-fg-muted">
              {request.source}
            </p>
            <p dir="auto" className="mt-0.5 line-clamp-3 text-ui font-medium text-fg">
              {request.translation}
            </p>
          </div>

          <button
            ref={singleRef}
            type="button"
            onClick={() => onChoose('single')}
            className="hm-choice w-full"
          >
            <SquareCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="text-ui font-semibold text-fg">
                Yalnızca bu segmente uygula
              </div>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Diğer tekrarların çevirisi olduğu gibi kalır.
              </p>
            </div>
            <kbd className="hm-kbd" aria-hidden="true">
              1
            </kbd>
          </button>

          <button
            ref={allRef}
            type="button"
            onClick={() => onChoose('all')}
            className="hm-choice w-full"
          >
            <CopyCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="text-ui font-semibold text-fg">
                Tüm tekrarlara uygula ({request.repeatCount} segment)
              </div>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Onaylı olanlar dahil, kilitsiz tekrarların çevirisi değişir ve{' '}
                {confirmsRepeats ? 'onaylanır' : 'taslak olarak işaretlenir'}.
              </p>
            </div>
            <kbd className="hm-kbd" aria-hidden="true">
              2
            </kbd>
          </button>

          {request.lockedCount > 0 && (
            <p className="flex items-center gap-1.5 px-1 pt-1.5 text-meta text-fg-muted">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {request.lockedCount} kilitli tekrar değiştirilmez.
            </p>
          )}
        </div>

        <div className="hm-dialog-foot">
          <button
            type="button"
            onClick={() => onChoose('cancel')}
            className="hm-btn hm-btn-lg"
          >
            İptal
          </button>
        </div>
      </div>
    </div>
  );
}
