import { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning';
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Theme-aware confirmation modal (replaces window.confirm for destructive actions).
 * Esc / backdrop click cancels; initial focus lands on the safe "Vazgeç" button.
 */
export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Vazgeç',
  variant = 'danger',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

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
    requestAnimationFrame(() => cancelBtnRef.current?.focus());
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const isDanger = variant === 'danger';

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
        aria-labelledby="confirm-dialog-title"
        className="hm-dialog max-w-md"
      >
        <div className="hm-dialog-head">
          <AlertTriangle
            className={`mt-1.5 h-4 w-4 shrink-0 ${
              isDanger ? 'text-danger-icon' : 'text-warning-icon'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <h3
              id="confirm-dialog-title"
              className="hm-dialog-title"
            >
              {title}
            </h3>
            <div className="hm-dialog-desc">
              {description}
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

        <div className="hm-dialog-foot">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            className="hm-btn hm-btn-lg hm-btn-tonal"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`hm-btn hm-btn-lg ${
              isDanger ? 'hm-btn-danger-solid' : 'hm-btn-warning-solid'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
