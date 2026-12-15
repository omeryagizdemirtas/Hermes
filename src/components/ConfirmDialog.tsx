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
      className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="w-full max-w-md overflow-hidden rounded-modal border border-line bg-elevated shadow-modal"
      >
        <div className="flex items-start gap-3 px-5 pt-5">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-card ${
              isDanger
                ? 'bg-danger-soft text-danger-icon'
                : 'bg-warning-soft text-warning-icon'
            }`}
          >
            <AlertTriangle className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3
              id="confirm-dialog-title"
              className="font-heading text-[15px] font-semibold text-fg"
            >
              {title}
            </h3>
            <div className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">
              {description}
            </div>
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

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-line-subtle bg-subtle px-5 py-3.5">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            className="rounded-control border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-fg-secondary transition hover:bg-subtle-hover focus:outline-none focus:ring-2 focus:ring-accent-ring"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-control px-3.5 py-1.5 text-[13px] font-semibold shadow-xs transition focus:outline-none focus:ring-2 ${
              isDanger
                ? 'bg-danger-solid text-danger-on-solid hover:bg-danger-solid-hover focus:ring-danger-ring'
                : 'bg-warning-solid text-warning-on-solid hover:bg-warning-solid-hover focus:ring-warning-ring'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
