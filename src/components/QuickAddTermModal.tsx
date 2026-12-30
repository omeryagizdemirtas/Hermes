import { useEffect, useRef, useState } from 'react';
import { BookPlus, X } from 'lucide-react';
import {
  TERM_DOMAINS,
  type GlossaryTerm,
  type LanguageCode,
  type TermDomain,
} from '../types/qa';
import { PROJECT_LIST, type TermList } from '../hooks/useGlossary';

interface QuickAddTermModalProps {
  isOpen: boolean;
  initialSource: string;
  initialTarget: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  /** The project's own terms first, then its linked termbases. */
  lists: TermList[];
  onConfirm: (term: Omit<GlossaryTerm, 'id'>, listId: string) => void;
  onCancel: () => void;
}

/**
 * Keyboard-first mini modal for adding a glossary term directly from the editor.
 * Prefills selected text (source or target), saves on Enter, and returns focus
 * straight back to the active segment on close.
 */
export function QuickAddTermModal({
  isOpen,
  initialSource,
  initialTarget,
  sourceLang,
  targetLang,
  lists,
  onConfirm,
  onCancel,
}: QuickAddTermModalProps) {
  const [source, setSource] = useState(initialSource);
  const [target, setTarget] = useState(initialTarget);
  const [domain, setDomain] = useState<TermDomain>('Genel');
  const [forbidden, setForbidden] = useState(false);
  const [listId, setListId] = useState(PROJECT_LIST);

  const sourceInputRef = useRef<HTMLInputElement | null>(null);
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSource(initialSource);
    setTarget(initialTarget);
    setDomain('Genel');
    setForbidden(false);
    setListId(PROJECT_LIST);

    requestAnimationFrame(() => {
      if (initialSource.trim() && !initialTarget.trim()) {
        targetInputRef.current?.focus();
      } else {
        sourceInputRef.current?.focus();
        sourceInputRef.current?.select();
      }
    });
  }, [isOpen, initialSource, initialTarget]);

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

  const canSubmit =
    target.trim().length > 0 && (source.trim().length > 0 || forbidden);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onConfirm({
      source: source.trim(),
      target: target.trim(),
      domain,
      forbidden,
    }, listId);
  };

  return (
    <div
      className="hm-scrim z-[60]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-add-term-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="hm-dialog max-w-md">
        <div className="hm-dialog-head">
          <div className="flex items-center gap-2">
            <div>
              <h3
                id="quick-add-term-title"
                className="hm-dialog-title"
              >
                Hızlı Terim Ekle
              </h3>
              <p className="hm-help">
                {sourceLang} → {targetLang} · <kbd className="hm-kbd">Enter</kbd> kaydeder
              </p>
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

        <form onSubmit={handleSubmit} className="space-y-3.5 px-5 pb-5 pt-3">
          <div className="space-y-1.5">
            <label
              htmlFor="quick-term-source"
              className="block text-meta font-medium text-fg-secondary"
            >
              Kaynak Terim ({sourceLang})
              {forbidden && (
                <span className="ml-1 font-normal text-fg-subtle">
                  (yasaklı terimde opsiyonel)
                </span>
              )}
            </label>
            <input
              id="quick-term-source"
              ref={sourceInputRef}
              type="text"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="Örn. translation memory"
              className="hm-field w-full"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="quick-term-target"
              className="block text-meta font-medium text-fg-secondary"
            >
              {forbidden
                ? `Yasaklı Hedef İfade (${targetLang})`
                : `Hedef Karşılık (${targetLang})`}
            </label>
            <input
              id="quick-term-target"
              ref={targetInputRef}
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={
                forbidden ? 'Örn. kullanılmaması gereken ifade' : 'Örn. çeviri belleği'
              }
              className="hm-field w-full"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <label
                htmlFor="quick-term-domain"
                className="text-meta font-medium text-fg-muted"
              >
                Alan:
              </label>
              <select
                id="quick-term-domain"
                value={domain}
                onChange={(e) => setDomain(e.target.value as TermDomain)}
                className="hm-field hm-field-sm"
              >
                {TERM_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-meta font-medium text-fg-secondary">
              <input
                type="checkbox"
                checked={forbidden}
                onChange={(e) => setForbidden(e.target.checked)}
                className="hm-check accent-danger-solid"
              />
              <span>Yasaklı terim</span>
            </label>
          </div>

          {lists.length > 1 && (
            <div>
              <label htmlFor="quick-term-list" className="hm-label">
                Nereye eklensin?
              </label>
              <select
                id="quick-term-list"
                value={listId}
                onChange={(e) => setListId(e.target.value)}
                className="hm-field w-full"
              >
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="hm-btn hm-btn-lg hm-btn-tonal"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="hm-btn hm-btn-lg hm-btn-primary"
            >
              <BookPlus aria-hidden="true" />
              Sözlükçeye Ekle
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
