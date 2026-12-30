import { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, X } from 'lucide-react';

interface GoToSegmentModalProps {
  isOpen: boolean;
  totalSegments: number;
  currentSegmentIndex: number | null;
  onJump: (segmentIndex: number) => void;
  onCancel: () => void;
}

/**
 * Lightweight Ctrl+G segment jumper dialog. Accepts a 1-based segment index,
 * jumps directly on Enter (clearing active filters if needed), and returns
 * keyboard focus cleanly on cancel.
 */
export function GoToSegmentModal({
  isOpen,
  totalSegments,
  currentSegmentIndex,
  onJump,
  onCancel,
}: GoToSegmentModalProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setValue(currentSegmentIndex ? String(currentSegmentIndex) : '');
    setError(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [isOpen, currentSegmentIndex]);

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
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(value.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > totalSegments) {
      setError(`1 ile ${totalSegments} arasında geçerli bir segment numarası girin.`);
      return;
    }
    onJump(parsed);
  };

  return (
    <div
      className="hm-scrim z-[60] !items-start !pt-24"
      role="dialog"
      aria-modal="true"
      aria-labelledby="goto-segment-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="hm-dialog max-w-sm">
        <div className="hm-dialog-head">
          <div className="flex items-center gap-2">
            <h3
              id="goto-segment-title"
              className="hm-dialog-title"
            >
              Segmente Git
            </h3>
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

        <form onSubmit={handleSubmit} className="px-5 pb-5 pt-2">
          <div className="space-y-1.5">
            <label
              htmlFor="goto-segment-input"
              className="flex items-center justify-between text-meta font-medium text-fg-secondary"
            >
              <span>Segment numarası</span>
              <span className="tabular-nums text-fg-subtle">
                1 – {totalSegments}
              </span>
            </label>
            <input
              id="goto-segment-input"
              ref={inputRef}
              type="number"
              min={1}
              max={totalSegments}
              inputMode="numeric"
              value={value}
              autoFocus
              // The value is set after the field is focused, so select it then
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setValue(e.target.value);
                if (error) setError(null);
              }}
              placeholder={`1 – ${totalSegments}`}
              className="hm-field w-full tabular-nums"
            />
            {error && <p className="text-meta text-danger-fg">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-2 pt-4">
            <button
              type="button"
              onClick={onCancel}
              className="hm-btn hm-btn-lg hm-btn-tonal"
            >
              İptal
            </button>
            <button
              type="submit"
              className="hm-btn hm-btn-lg hm-btn-primary"
            >
              <CornerDownLeft aria-hidden="true" />
              Git
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
