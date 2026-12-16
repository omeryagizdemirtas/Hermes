import { useEffect, useRef, useState } from 'react';
import { Ban, BookPlus, X } from 'lucide-react';
import {
  TERM_DOMAINS,
  type GlossaryTerm,
  type LanguageCode,
  type TermDomain,
} from '../types/qa';

interface QuickAddTermModalProps {
  isOpen: boolean;
  initialSource: string;
  initialTarget: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  onConfirm: (term: Omit<GlossaryTerm, 'id'>) => void;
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
  onConfirm,
  onCancel,
}: QuickAddTermModalProps) {
  const [source, setSource] = useState(initialSource);
  const [target, setTarget] = useState(initialTarget);
  const [domain, setDomain] = useState<TermDomain>('Genel');
  const [forbidden, setForbidden] = useState(false);

  const sourceInputRef = useRef<HTMLInputElement | null>(null);
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSource(initialSource);
    setTarget(initialTarget);
    setDomain('Genel');
    setForbidden(false);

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
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-add-term-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-modal border border-line bg-elevated shadow-popover">
        <div className="flex items-center justify-between gap-2 border-b border-line-subtle bg-subtle px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-control border border-accent-border bg-accent-soft text-accent-icon">
              <BookPlus className="h-3.5 w-3.5" />
            </span>
            <div>
              <h3
                id="quick-add-term-title"
                className="font-heading text-sm font-semibold text-fg"
              >
                Hızlı Terim Ekle
              </h3>
              <p className="text-xs text-fg-muted">
                {sourceLang} → {targetLang} • Enter ile kaydet, Esc ile kapat
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="rounded-control p-1 text-fg-muted transition hover:bg-subtle-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-4">
          <div className="space-y-1.5">
            <label
              htmlFor="quick-term-source"
              className="block text-xs font-medium text-fg-secondary"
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
              className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13.5px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="quick-term-target"
              className="block text-xs font-medium text-fg-secondary"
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
              className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13.5px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <label
                htmlFor="quick-term-domain"
                className="text-xs font-medium text-fg-muted"
              >
                Alan:
              </label>
              <select
                id="quick-term-domain"
                value={domain}
                onChange={(e) => setDomain(e.target.value as TermDomain)}
                className="rounded-control border border-line bg-input px-2 py-1 text-xs font-medium text-fg focus:border-accent focus:outline-none"
              >
                {TERM_DOMAINS.map((d) => (
                  <option key={d} value={d} className="bg-elevated text-fg">
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-fg-secondary">
              <input
                type="checkbox"
                checked={forbidden}
                onChange={(e) => setForbidden(e.target.checked)}
                className="h-3.5 w-3.5 rounded-xs border-line accent-danger-solid"
              />
              <Ban className="h-3.5 w-3.5 text-danger-icon" />
              <span>Yasaklı terim</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-line-subtle pt-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-control border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg-secondary transition hover:bg-subtle-hover"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent shadow-xs transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <BookPlus className="h-3.5 w-3.5" />
              Sözlükçeye Ekle
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
