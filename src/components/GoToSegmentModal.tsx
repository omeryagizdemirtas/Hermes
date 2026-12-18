import { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Hash, X } from 'lucide-react';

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
      className="fixed inset-0 z-50 flex items-start justify-center bg-backdrop p-4 pt-24 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="goto-segment-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-sm overflow-hidden rounded-modal border border-line bg-elevated shadow-popover">
        <div className="flex items-center justify-between gap-2 border-b border-line-subtle bg-subtle px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Hash className="h-4 w-4 text-accent-icon" />
            <h3
              id="goto-segment-title"
              className="font-heading text-sm font-semibold text-fg"
            >
              Segmente Git
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="rounded-control p-1 text-fg-muted transition hover:bg-subtle-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          <div className="space-y-1.5">
            <label
              htmlFor="goto-segment-input"
              className="flex items-center justify-between text-xs font-medium text-fg-secondary"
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
              onChange={(e) => {
                setValue(e.target.value);
                if (error) setError(null);
              }}
              placeholder={`1 – ${totalSegments}`}
              className="w-full rounded-control border border-line bg-input px-3 py-2 text-sm tabular-nums text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
            />
            {error && <p className="text-xs text-danger-fg">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-control border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary transition hover:bg-subtle-hover"
            >
              İptal
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent shadow-xs transition hover:bg-accent-hover"
            >
              <CornerDownLeft className="h-3.5 w-3.5" />
              Git
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
