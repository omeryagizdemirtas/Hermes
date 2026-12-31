import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Files, Plus } from 'lucide-react';
import type { FileSummary } from '../../utils/projectFiles';

interface FileSelectorProps {
  files: FileSummary[];
  activeFileId: string | null;
  onSelect: (fileId: string | null) => void;
  onAddFiles: () => void;
}

/** Shows all files of the project in the editor, or one of them. */
export function FileSelector({
  files,
  activeFileId,
  onSelect,
  onAddFiles,
}: FileSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setIsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen]);

  const choose = (fileId: string | null) => {
    setIsOpen(false);
    onSelect(fileId);
  };
  const active = files.find((f) => f.id === activeFileId);
  const total = files.reduce((sum, f) => sum + f.segmentCount, 0);
  const confirmed = files.reduce((sum, f) => sum + f.confirmedCount, 0);
  const options = [
    {
      id: null,
      label: 'Tüm dosyalar',
      percent: total > 0 ? Math.floor((confirmed / total) * 100) : 0,
    },
    ...files,
  ];

  return (
    <div className="relative min-w-0 max-w-[200px]" ref={rootRef}>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="Gösterilen dosya"
        title={active?.label ?? `Tüm dosyalar (${files.length})`}
        className={`hm-btn max-w-full ${
          active ? 'bg-accent-soft text-accent-fg hover:text-accent-fg' : ''
        }`}
      >
        <Files aria-hidden="true" />
        {/* The toolbar is full at 1280; the count alone says that all are shown */}
        <span className={active ? 'min-w-0 truncate' : 'hidden 2xl:inline'}>
          {active?.label ?? 'Tüm dosyalar'}
        </span>
        <span
          className={`tabular-nums text-fg-muted ${active ? 'hidden 2xl:inline' : ''}`}
        >
          {active ? `%${active.percent}` : files.length}
        </span>
        <ChevronDown
          className={`ui-transition h-3 w-3 shrink-0 ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Proje dosyaları"
          className="hm-menu absolute left-0 top-full z-40 mt-1 max-h-[60vh] w-80 overflow-y-auto"
        >
          {options.map((o) => {
            const isSelected = o.id === activeFileId;
            return (
              <button
                key={o.id ?? 'all'}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                title={o.label}
                onClick={() => choose(o.id)}
                className={`hm-menu-item justify-between ${isSelected ? 'font-semibold' : ''}`}
              >
                <span className="min-w-0 truncate">{o.label}</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-meta tabular-nums text-fg-muted">
                  <span>%{o.percent} onaylı</span>
                  {isSelected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
          <div className="hm-menu-sep" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setIsOpen(false);
              onAddFiles();
            }}
            className="hm-menu-item"
          >
            <Plus aria-hidden="true" />
            <span>Dosya ekle</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Marks where a file starts in the list of all files. */
export function FileHeading({ file }: { file: FileSummary }) {
  return (
    <h3
      data-testid="file-heading"
      className="flex items-baseline justify-between gap-3 border-b border-line-subtle bg-subtle px-4 py-2"
    >
      <span className="min-w-0 truncate text-ui font-semibold text-fg" title={file.label}>
        {file.label}
      </span>
      <span className="shrink-0 text-meta tabular-nums text-fg-muted">
        {file.confirmedCount} / {file.segmentCount} onaylı
      </span>
    </h3>
  );
}
