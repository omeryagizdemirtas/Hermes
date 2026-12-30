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
      className="border-b border-line-subtle bg-surface px-2 py-1.5"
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
          className="hm-btn hm-btn-icon"
        >
          <Replace aria-hidden="true" />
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
            className="hm-field h-7 w-full pl-8 pr-24"
          />
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-meta tabular-nums text-fg-muted">
            {findQuery
              ? totalMatches > 0
                ? `${currentMatchIndex + 1} / ${totalMatches}`
                : '0 eşleşme'
              : ''}
          </span>
        </div>

        {/* Scope Selector */}
        <div
          className="hm-seg"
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
              aria-pressed={scope === item.id}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Connected Case + Prev / Next Controls */}
        <div className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleCaseSensitive}
            aria-pressed={caseSensitive}
            title="Büyük/küçük harf duyarlı"
            className="hm-btn hm-btn-icon"
          >
            Aa
          </button>
          <button
            type="button"
            disabled={totalMatches === 0}
            onClick={onPrevMatch}
            aria-label="Önceki eşleşme"
            title="Önceki eşleşme (Shift+Enter)"
            className="hm-btn hm-btn-icon"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={totalMatches === 0}
            onClick={onNextMatch}
            aria-label="Sonraki eşleşme"
            title="Sonraki eşleşme (Enter)"
            className="hm-btn hm-btn-icon"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Arama çubuğunu kapat"
          title="Kapat (Esc)"
          className="hm-btn hm-btn-icon"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Replace Row (Ctrl+H) */}
      {showReplace && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-9">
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
            className="hm-field h-7 min-w-[200px] flex-1"
          />

          <button
            type="button"
            disabled={!findQuery || targetMatchCount === 0}
            onClick={onReplaceCurrent}
            className="hm-btn hm-btn-tonal"
          >
            <Replace className="h-3.5 w-3.5" />
            Değiştir
          </button>

          <button
            type="button"
            disabled={!findQuery || targetMatchCount === 0}
            onClick={onReplaceAll}
            className="hm-btn hm-btn-tonal tabular-nums"
          >
            <ReplaceAll className="h-3.5 w-3.5" />
            Tümünü Değiştir ({targetMatchCount})
          </button>

          <span className="inline-flex items-center gap-1 text-meta text-fg-muted">
            <ShieldCheck className="h-3.5 w-3.5" />
            Etiketler korunur
          </span>
        </div>
      )}
    </div>
  );
}
