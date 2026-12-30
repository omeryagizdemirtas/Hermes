import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { TmMemory } from '../types/qa';

interface FormDialogProps {
  title: string;
  submitLabel: string;
  canSubmit: boolean;
  /** Resolves to false when it failed and the dialog should stay open. */
  onSubmit: () => Promise<boolean>;
  onClose: () => void;
  children: ReactNode;
}

function FormDialog({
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
      aria-labelledby="tm-memory-dialog-title"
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
          <h3 id="tm-memory-dialog-title" className="hm-dialog-title min-w-0 flex-1">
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

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor="tm-memory-name" className="hm-label">
        Bellek adı
      </label>
      <input
        id="tm-memory-name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={80}
        autoComplete="off"
        placeholder="Müşteri veya alan adı"
        className="hm-field w-full"
      />
    </div>
  );
}

/** Creates a memory, or renames the given one. */
export function MemoryNameDialog({
  memory,
  onSave,
  onClose,
}: {
  memory?: TmMemory;
  onSave: (name: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(memory?.name ?? '');
  return (
    <FormDialog
      title={memory ? 'Belleği yeniden adlandır' : 'Yeni bellek'}
      submitLabel={memory ? 'Kaydet' : 'Oluştur'}
      canSubmit={name.trim().length > 0}
      onSubmit={() => onSave(name)}
      onClose={onClose}
    >
      <NameField value={name} onChange={setName} />
    </FormDialog>
  );
}

const NEW_MEMORY = 'new';

/** Picks the projects whose entries move, and the memory they move to. */
export function MoveEntriesDialog({
  from,
  memories,
  projectCounts,
  onCreate,
  onMove,
  onClose,
}: {
  from: TmMemory;
  memories: TmMemory[];
  projectCounts: { name: string; count: number }[];
  onCreate: (name: string) => Promise<TmMemory | null>;
  onMove: (to: number, projectNames: string[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const others = memories.filter((m) => m.id !== from.id);
  const [target, setTarget] = useState(others[0] ? String(others[0].id) : NEW_MEMORY);
  const [newName, setNewName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const total = projectCounts
    .filter((p) => picked.includes(p.name))
    .reduce((sum, p) => sum + p.count, 0);

  const handleMove = async () => {
    if (target !== NEW_MEMORY) return onMove(Number(target), picked);
    const created = await onCreate(newName);
    if (!created) return false;
    // A second try after a failed move must not create the memory again
    setTarget(String(created.id));
    return onMove(created.id, picked);
  };

  return (
    <FormDialog
      title={`“${from.name}” belleğinden kayıt taşı`}
      submitLabel={total > 0 ? `${total} kaydı taşı` : 'Taşı'}
      canSubmit={total > 0 && (target !== NEW_MEMORY || newName.trim().length > 0)}
      onSubmit={handleMove}
      onClose={onClose}
    >
      <fieldset>
        <legend className="hm-label">Hangi projelerden gelenler?</legend>
        <div className="max-h-56 overflow-y-auto">
          {projectCounts.map(({ name, count }) => (
            <label
              key={name}
              className="hm-menu-item cursor-pointer"
            >
              <input
                type="checkbox"
                checked={picked.includes(name)}
                onChange={(e) =>
                  setPicked((prev) =>
                    e.target.checked ? [...prev, name] : prev.filter((n) => n !== name)
                  )
                }
                className="hm-check"
              />
              <span className="min-w-0 flex-1 truncate" title={name}>
                {name || 'Projesi belirtilmemiş'}
              </span>
              <span className="text-meta tabular-nums text-fg-muted">{count} kayıt</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="tm-move-target" className="hm-label">
          Hedef bellek
        </label>
        <select
          id="tm-move-target"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="hm-field w-full"
        >
          {others.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          <option value={NEW_MEMORY}>Yeni bellek…</option>
        </select>
      </div>
      {target === NEW_MEMORY && <NameField value={newName} onChange={setNewName} />}

      <p className="text-meta text-fg-muted">
        Hedefte aynı cümle varsa en yeni çeviri kalır. Projelerin bağlı olduğu
        bellek değişmez; onu editördeki Bağlam panelinden seçin.
      </p>
    </FormDialog>
  );
}
