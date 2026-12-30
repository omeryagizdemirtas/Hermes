import type { TmMemory } from '../../types/qa';

const EVERY_PROJECT = 'all';

/** Chooses whose projects see a reference document: those of one memory, or all. */
export function DocMemorySelect({
  id,
  value,
  memories,
  label,
  onChange,
  className = '',
}: {
  id?: string;
  value: number | null;
  memories: TmMemory[];
  /** Accessible name, when there is no visible label. */
  label?: string;
  onChange: (memoryId: number | null) => void;
  className?: string;
}) {
  const isDeleted = value !== null && !memories.some((m) => m.id === value);
  return (
    <select
      id={id}
      value={value ?? EVERY_PROJECT}
      aria-label={label}
      onChange={(e) =>
        onChange(e.target.value === EVERY_PROJECT ? null : Number(e.target.value))
      }
      className={`hm-field ${className}`}
    >
      <option value={EVERY_PROJECT}>Tüm projeler</option>
      {memories.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
      {isDeleted && (
        <option value={value} disabled>
          Silinmiş bellek
        </option>
      )}
    </select>
  );
}
