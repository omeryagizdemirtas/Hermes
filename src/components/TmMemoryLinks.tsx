import { useState } from 'react';
import { AlertTriangle, ArrowUp, ChevronDown } from 'lucide-react';
import type { TmMemory } from '../types/qa';
import { moveUp } from '../utils/tmMemories';

export interface TmMemoryLinksProps {
  memories: TmMemory[];
  /** The project's own memory first, then its references in order. */
  linkedIds: readonly number[];
  onLink: (main: number, references: readonly number[]) => void;
}

/** The memory a project saves to and the ones it only reads. */
export function TmMemoryLinks({ memories, linkedIds, onLink }: TmMemoryLinksProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [main] = linkedIds;
  const isKnown = (id: number) => memories.some((m) => m.id === id);
  const references = linkedIds.slice(1).filter(isKnown);
  const isMissing = memories.length > 0 && !isKnown(main);
  const rows = [
    ...references.map((id) => memories.find((m) => m.id === id)!),
    ...memories.filter((m) => m.id !== main && !references.includes(m.id)),
  ];

  return (
    <div className="mt-1.5">
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Projenin ana belleği"
          title="Onaylanan çeviriler bu belleğe kaydedilir"
          value={isMissing ? '' : main}
          onChange={(e) => onLink(Number(e.target.value), references)}
          className="hm-field hm-field-sm min-w-0 flex-1"
        >
          {isMissing && <option value="">Bellek seçin</option>}
          {memories.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        {rows.length > 0 && (
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setIsOpen((v) => !v)}
            title="Yalnızca okunan bellekler"
            className="hm-btn hm-btn-sm tabular-nums"
          >
            {references.length > 0 ? `${references.length} referans` : 'Referans ekle'}
            <ChevronDown
              aria-hidden="true"
              className={isOpen ? 'rotate-180' : undefined}
            />
          </button>
        )}
      </div>

      {isMissing && (
        <p role="alert" className="hm-note hm-note-warning mt-1.5">
          <AlertTriangle aria-hidden="true" />
          Bu projenin belleği bulunamadı. Onaylanan çevirilerin kaydedilmesi için
          bir bellek seçin.
        </p>
      )}

      {isOpen && rows.length > 0 && (
        <ul aria-label="Referans bellekler" className="mt-1 max-h-40 overflow-y-auto">
          {rows.map((m) => {
            const position = references.indexOf(m.id);
            return (
              <li key={m.id} className="flex items-center">
                <label className="hm-menu-item min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={position >= 0}
                    onChange={(e) =>
                      onLink(
                        main,
                        e.target.checked
                          ? [...references, m.id]
                          : references.filter((id) => id !== m.id)
                      )
                    }
                    className="hm-check"
                  />
                  <span className="min-w-0 flex-1 truncate" title={m.name}>
                    {m.name}
                  </span>
                  <span className="text-meta tabular-nums text-fg-subtle">
                    {m.entry_count}
                  </span>
                </label>
                {position > 0 && (
                  <button
                    type="button"
                    onClick={() => onLink(main, moveUp(references, m.id))}
                    aria-label={`${m.name} belleğini yukarı taşı`}
                    title="Eşit skorda üstteki bellek önce gelir"
                    className="hm-btn hm-btn-icon hm-btn-sm"
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
