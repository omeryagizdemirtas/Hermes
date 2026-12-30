import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface FormDialogProps {
  title: string;
  submitLabel: string;
  canSubmit: boolean;
  /** Resolves to false when it failed and the dialog should stay open. */
  onSubmit: () => Promise<boolean>;
  onClose: () => void;
  children: ReactNode;
}

export function FormDialog({
  title,
  submitLabel,
  canSubmit,
  onSubmit,
  onClose,
  children,
}: FormDialogProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    const previous = document.activeElement;
    formRef.current?.querySelector<HTMLElement>('input, select')?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit || isBusy) return;
    setIsBusy(true);
    const ok = await onSubmit();
    setIsBusy(false);
    if (ok) onClose();
  };

  return (
    <div
      className="hm-scrim z-[60]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="form-dialog-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        ref={formRef}
        onSubmit={(e) => void handleSubmit(e)}
        className="hm-dialog max-w-md"
      >
        <div className="hm-dialog-head">
          <h3 id="form-dialog-title" className="hm-dialog-title min-w-0 flex-1">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="hm-btn hm-btn-icon"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="hm-dialog-body space-y-4">{children}</div>
        <div className="hm-dialog-foot">
          <button type="button" onClick={onClose} className="hm-btn hm-btn-lg hm-btn-tonal">
            Vazgeç
          </button>
          <button
            type="submit"
            disabled={!canSubmit || isBusy}
            className="hm-btn hm-btn-lg hm-btn-primary"
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export function NameField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label htmlFor="form-dialog-name" className="hm-label">
        {label}
      </label>
      <input
        id="form-dialog-name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={80}
        autoComplete="off"
        placeholder={placeholder}
        className="hm-field w-full"
      />
    </div>
  );
}

/** Asks for one name, to create something or rename it. */
export function NameDialog({
  title,
  submitLabel,
  label,
  placeholder,
  initialName = '',
  hint,
  onSave,
  onClose,
}: {
  title: string;
  submitLabel: string;
  label: string;
  placeholder: string;
  initialName?: string;
  hint?: string;
  onSave: (name: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  return (
    <FormDialog
      title={title}
      submitLabel={submitLabel}
      canSubmit={name.trim().length > 0}
      onSubmit={() => onSave(name)}
      onClose={onClose}
    >
      <NameField label={label} placeholder={placeholder} value={name} onChange={setName} />
      {hint && <p className="text-meta text-fg-muted">{hint}</p>}
    </FormDialog>
  );
}
