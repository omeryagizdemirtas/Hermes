import { useState } from 'react';
import type { TmMemory } from '../types/qa';
import { FormDialog, NameDialog, NameField } from './FormDialog';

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
  return (
    <NameDialog
      title={memory ? 'Belleği yeniden adlandır' : 'Yeni bellek'}
      submitLabel={memory ? 'Kaydet' : 'Oluştur'}
      label="Bellek adı"
      placeholder="Müşteri veya alan adı"
      initialName={memory?.name}
      onSave={onSave}
      onClose={onClose}
    />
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
      {target === NEW_MEMORY && (
        <NameField
          label="Bellek adı"
          placeholder="Müşteri veya alan adı"
          value={newName}
          onChange={setNewName}
        />
      )}

      <p className="text-meta text-fg-muted">
        Hedefte aynı cümle varsa en yeni çeviri kalır. Projelerin bağlı olduğu
        bellek değişmez; onu editördeki Bağlam panelinden seçin.
      </p>
    </FormDialog>
  );
}
