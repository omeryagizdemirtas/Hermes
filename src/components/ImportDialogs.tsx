import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { FileProblem, ImportMode } from '../hooks/useFileImport';

export function SameForAll({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-meta text-fg-secondary">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="hm-check"
      />
      <span>{label}</span>
    </label>
  );
}

/** Esc closes, and the first choice has the focus. */
function useDialogKeys(onClose: () => void) {
  const firstRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    firstRef.current?.focus();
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
  return firstRef;
}

/** Several files at once: one project, or one each? */
export function ImportChoiceDialog({
  files,
  onChoose,
}: {
  files: File[];
  onChoose: (mode: ImportMode | null) => void;
}) {
  const cancel = () => onChoose(null);
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  const closeRef = useRef(() => cancelRef.current());
  const firstRef = useDialogKeys(closeRef.current);
  const shown = files.slice(0, 5).map((f) => f.name);

  return (
    <div
      className="hm-scrim z-[60]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-choice-title"
        className="hm-dialog max-w-lg"
      >
        <div className="hm-dialog-head">
          <div className="min-w-0 flex-1">
            <h3 id="import-choice-title" className="hm-dialog-title">
              {files.length} dosya nasıl açılsın?
            </h3>
            <p className="hm-dialog-desc break-words">
              {shown.join(', ')}
              {files.length > shown.length && ` ve ${files.length - shown.length} dosya daha`}
            </p>
          </div>
          <button type="button" onClick={cancel} aria-label="Kapat" className="hm-btn hm-btn-icon">
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="hm-dialog-body !pb-5">
          <div className="hm-choices">
            <button
              ref={firstRef}
              type="button"
              onClick={() => onChoose('together')}
              className="hm-choice w-full flex-col !gap-0"
            >
              <span className="text-ui font-semibold text-fg">Tek projede topla</span>
              <span className="mt-0.5 text-meta text-fg-muted">
                Tekrarlar, arama ve QA bütün dosyalarda birlikte çalışır.
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChoose('separate')}
              className="hm-choice w-full flex-col !gap-0"
            >
              <span className="text-ui font-semibold text-fg">Ayrı projeler aç</span>
              <span className="mt-0.5 text-meta text-fg-muted">
                Her dosya kendi sekmesinde açılır.
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** What went wrong with which file; the other files are fine. */
export function FileProblemsDialog({
  title,
  problems,
  onClose,
}: {
  title: string;
  problems: FileProblem[];
  onClose: () => void;
}) {
  const closeRef = useDialogKeys(onClose);
  return (
    <div className="hm-scrim z-[60]">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="file-problems-title"
        className="hm-dialog max-w-lg"
      >
        <div className="hm-dialog-head">
          <h3 id="file-problems-title" className="hm-dialog-title min-w-0 flex-1">
            {title}
          </h3>
        </div>
        <ul className="hm-dialog-body max-h-[50vh] divide-y divide-line-subtle overflow-y-auto">
          {problems.map((p, i) => (
            <li key={i} className="py-2 first:pt-0">
              <p className="break-words text-ui font-medium text-fg">{p.fileName}</p>
              <p className="mt-0.5 break-words text-meta text-fg-secondary">{p.message}</p>
            </li>
          ))}
        </ul>
        <div className="hm-dialog-foot">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="hm-btn hm-btn-lg hm-btn-primary"
          >
            Tamam
          </button>
        </div>
      </div>
    </div>
  );
}
