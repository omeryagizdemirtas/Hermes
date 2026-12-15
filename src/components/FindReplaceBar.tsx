import {
  ChevronDown,
  ChevronUp,
  Replace,
  ReplaceAll,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

export type FindScope = 'both' | 'source' | 'target';

interface FindReplaceBarProps {
  isOpen: boolean;
  showReplace: boolean;
  onToggleReplace: () => void;
  onClose: () => void;
  findQuery: string;
  onFindQueryChange: (val: string) => void;
  replaceText: string;
  onReplaceTextChange: (val: string) => void;
  scope: FindScope;
  onScopeChange: (scope: FindScope) => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  totalMatches: number;
  currentMatchIndex: number; // 0-based
  targetMatchCount: number;
  onNextMatch: () => void;
  onPrevMatch: () => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  findInputRef: React.RefObject<HTMLInputElement | null>;
}

export function FindReplaceBar({
  isOpen,
  showReplace,
  onToggleReplace,
  onClose,
  findQuery,
  onFindQueryChange,
  replaceText,
  onReplaceTextChange,
  scope,
  onScopeChange,
  caseSensitive,
  onToggleCaseSensitive,
  totalMatches,
  currentMatchIndex,
  targetMatchCount,
  onNextMatch,
  onPrevMatch,
  onReplaceCurrent,
  onReplaceAll,
  findInputRef,
}: FindReplaceBarProps) {
  if (!isOpen) return null;

  return (
    <div
      className="border-b border-line-subtle bg-subtle px-4 py-3"
      role="region"
      aria-label="Bul ve Değiştir"
    >
      {/* Find Row */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleReplace}
          aria-expanded={showReplace}
          aria-label={
            showReplace ? 'Değiştir satırını gizle' : 'Değiştir satırını göster'
          }
          title="Bul & Değiştir (Ctrl+H)"
          className={`inline-flex h-8 w-8 items-center justify-center rounded-control border transition ${
            showReplace
              ? 'border-accent-border bg-accent-soft text-accent-fg'
              : 'border-line bg-surface text-fg-secondary hover:bg-subtle-hover'
          }`}
        >
          <Replace className="h-3.5 w-3.5" />
        </button>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            ref={findInputRef}
            id="editor-find-input"
            type="text"
            aria-label="Projede bul"
            value={findQuery}
            onChange={(e) => onFindQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) onPrevMatch();
                else onNextMatch();
              }
            }}
            placeholder="Kaynak veya hedef metinde ara..."
            className="w-full rounded-control border border-line bg-input py-1.5 pl-8 pr-24 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
          />
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs tabular-nums text-fg-muted">
            {findQuery
              ? totalMatches > 0
                ? `${currentMatchIndex + 1} / ${totalMatches}`
                : '0 eşleşme'
              : ''}
          </span>
        </div>

        {/* Scope Selector */}
        <div
          className="inline-flex rounded-control border border-line-subtle bg-surface p-0.5 text-xs"
          role="group"
          aria-label="Arama kapsamı"
        >
          {(
            [
              { id: 'both', label: 'Her İkisi' },
              { id: 'source', label: 'Kaynak' },
              { id: 'target', label: 'Hedef' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onScopeChange(item.id)}
              className={`rounded-badge px-2 py-1 font-medium transition ${
                scope === item.id
                  ? 'bg-accent-soft text-accent-fg'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Case Sensitive Toggle */}
        <button
          type="button"
          onClick={onToggleCaseSensitive}
          aria-pressed={caseSensitive}
          title="Büyük/küçük harf duyarlı"
          className={`rounded-control border px-2 py-1.5 text-xs font-bold transition ${
            caseSensitive
              ? 'border-accent-border bg-accent-soft text-accent-fg'
              : 'border-line bg-surface text-fg-muted hover:text-fg'
          }`}
        >
          Aa
        </button>

        {/* Prev / Next */}
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={totalMatches === 0}
            onClick={onPrevMatch}
            aria-label="Önceki eşleşme"
            title="Önceki eşleşme (Shift+Enter)"
            className="rounded-control border border-line bg-surface p-1.5 text-fg-secondary transition hover:bg-subtle-hover disabled:opacity-40"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={totalMatches === 0}
            onClick={onNextMatch}
            aria-label="Sonraki eşleşme"
            title="Sonraki eşleşme (Enter)"
            className="rounded-control border border-line bg-surface p-1.5 text-fg-secondary transition hover:bg-subtle-hover disabled:opacity-40"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Arama çubuğunu kapat"
          title="Kapat (Esc)"
          className="rounded-control p-1.5 text-fg-muted transition hover:bg-subtle-hover hover:text-fg"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Replace Row (Ctrl+H) */}
      {showReplace && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-10">
          <input
            id="editor-replace-input"
            type="text"
            aria-label="Hedef metinde değiştir"
            value={replaceText}
            onChange={(e) => onReplaceTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                onReplaceCurrent();
              }
            }}
            placeholder="Hedef segmentlerde bununla değiştir..."
            className="min-w-[200px] flex-1 rounded-control border border-line bg-input px-3 py-1.5 text-[13px] text-fg placeholder:text-fg-subtle focus:border-success-solid focus:outline-none focus:ring-2 focus:ring-success-ring"
          />

          <button
            type="button"
            disabled={!findQuery || targetMatchCount === 0}
            onClick={onReplaceCurrent}
            className="inline-flex items-center gap-1.5 rounded-control border border-success-border bg-success-soft px-3 py-1.5 text-xs font-semibold text-success-fg transition hover:bg-success-soft-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Replace className="h-3.5 w-3.5" />
            Değiştir
          </button>

          <button
            type="button"
            disabled={!findQuery || targetMatchCount === 0}
            onClick={onReplaceAll}
            className="inline-flex items-center gap-1.5 rounded-control bg-success-solid px-3 py-1.5 text-xs font-semibold text-success-on-solid transition hover:bg-success-solid-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ReplaceAll className="h-3.5 w-3.5" />
            Tümünü Değiştir ({targetMatchCount})
          </button>

          <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-cyan-icon" />
            Etiketler korunur
          </span>
        </div>
      )}
    </div>
  );
}
