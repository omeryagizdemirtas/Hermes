import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ExternalLink, ShieldAlert, X } from 'lucide-react';
import {
  NDA_WEB_LOOKUP_MESSAGE,
  cleanLookupQuery,
  unsupportedReason,
  usableSources,
  type LangPair,
  type WebLookupSettings,
  type WebSource,
} from '../utils/webLookup';

interface WebLookupDialogProps {
  initialQuery: string;
  settings: WebLookupSettings;
  pair: LangPair;
  localOnly: boolean;
  onOpen: (sources: WebSource[], query: string) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

/** Quick picker: Enter opens every source, Alt+1–9 opens one. */
export function WebLookupDialog({
  initialQuery,
  settings,
  pair,
  localOnly,
  onOpen,
  onOpenSettings,
  onClose,
}: WebLookupDialogProps) {
  const [query, setQuery] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const enabled = settings.sources.filter((s) => s.enabled);
  const usable = usableSources(settings, pair);
  const isEmpty = !cleanLookupQuery(query);

  // Return to the segment that was being edited
  useEffect(() => {
    const previous = document.activeElement;
    (inputRef.current ?? closeRef.current)?.focus();
    inputRef.current?.select();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
      if (!e.altKey || e.ctrlKey || e.metaKey || !digit) return;
      e.preventDefault();
      const source = enabled[Number(digit) - 1];
      if (source && !localOnly && !isEmpty) onOpen([source], query);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isEmpty && usable.length > 0) onOpen(usable, query);
  };

  return (
    <div
      className="hm-scrim z-[60] !items-start !pt-24"
      role="dialog"
      aria-modal="true"
      aria-labelledby="web-lookup-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hm-dialog max-w-md">
        <div className="hm-dialog-head">
          <h3 id="web-lookup-title" className="hm-dialog-title">
            Web sözlüklerinde ara
          </h3>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="hm-btn hm-btn-icon"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        {localOnly ? (
          <div className="px-5 pb-5 pt-2">
            <div role="alert" className="hm-note hm-note-warning">
              <ShieldAlert aria-hidden="true" />
              <span>{NDA_WEB_LOOKUP_MESSAGE}</span>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-5 pb-5 pt-2">
            <label htmlFor="web-lookup-query" className="hm-label">
              Aranacak metin
            </label>
            <input
              id="web-lookup-query"
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              placeholder="Kelime veya öbek"
              className="hm-field w-full"
            />

            <ul className="mt-3" aria-label="Sözlük kaynakları">
              {enabled.map((source, i) => {
                const reason = unsupportedReason(source, pair);
                return (
                  <li key={source.id}>
                    <button
                      type="button"
                      disabled={isEmpty}
                      onClick={() => onOpen([source], query)}
                      className="hm-menu-item justify-between"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <ExternalLink
                          className="h-3.5 w-3.5 shrink-0 text-fg-muted"
                          aria-hidden="true"
                        />
                        <span className="truncate">{source.name}</span>
                        {reason && (
                          <span className="shrink-0 text-meta text-fg-muted">
                            {reason}
                          </span>
                        )}
                      </span>
                      {i < 9 && <kbd className="hm-kbd">Alt+{i + 1}</kbd>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {enabled.length === 0 && (
              <p className="text-ui text-fg-muted">Açık sözlük kaynağı yok.</p>
            )}

            <div className="flex items-center justify-between gap-2 pt-4">
              <button type="button" onClick={onOpenSettings} className="hm-link text-ui">
                Kaynakları düzenle
              </button>
              <button
                type="submit"
                disabled={isEmpty || usable.length === 0}
                className="hm-btn hm-btn-lg hm-btn-primary"
              >
                <ExternalLink aria-hidden="true" />
                Hepsini aç ({usable.length})
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
