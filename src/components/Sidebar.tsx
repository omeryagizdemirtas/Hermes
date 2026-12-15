import {
  ArrowDownUp,
  BarChart3,
  BookOpen,
  BookOpenText,
  Columns2,
  Database,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from 'lucide-react';

export type NavSection =
  | 'editor'
  | 'import-export'
  | 'glossary'
  | 'tm'
  | 'analysis'
  | 'guide'
  | 'settings';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  glossaryCount: number;
  tmCount: number;
  segmentCount: number;
}

interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: typeof Columns2;
  badge?: number;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  isExpanded,
  onToggleExpand,
  glossaryCount,
  tmCount,
  segmentCount,
}: SidebarProps) {
  const mainItems: NavItemConfig[] = [
    {
      id: 'editor',
      label: 'Editör',
      icon: Columns2,
      badge: segmentCount > 0 ? segmentCount : undefined,
    },
    {
      id: 'import-export',
      label: 'İçe / Dışa Aktar',
      icon: ArrowDownUp,
    },
    {
      id: 'glossary',
      label: 'Terimce',
      icon: BookOpen,
      badge: glossaryCount > 0 ? glossaryCount : undefined,
    },
    {
      id: 'tm',
      label: 'Çeviri Belleği (TM)',
      icon: Database,
      badge: tmCount > 0 ? tmCount : undefined,
    },
    {
      id: 'analysis',
      label: 'Analiz & Bütçe',
      icon: BarChart3,
    },
    {
      id: 'guide',
      label: 'Rehber & İpuçları',
      icon: BookOpenText,
    },
  ];

  const renderNavButton = (item: NavItemConfig) => {
    const Icon = item.icon;
    const isActive = activeSection === item.id;

    return (
      <div key={item.id} className="group/nav relative">
        <button
          type="button"
          onClick={() => onSelectSection(item.id)}
          aria-current={isActive ? 'page' : undefined}
          aria-label={item.label}
          title={!isExpanded ? item.label : undefined}
          className={`relative flex w-full items-center gap-3 rounded-control px-2.5 py-2.5 text-[13px] font-medium transition ${
            isExpanded ? 'justify-start' : 'justify-center'
          } ${
            isActive
              ? 'bg-accent-soft text-accent-fg ring-1 ring-inset ring-accent-border'
              : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
          }`}
        >
          {isActive && (
            <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-xs bg-accent" />
          )}

          <Icon
            className={`h-[18px] w-[18px] shrink-0 ${
              isActive
                ? 'text-accent-icon'
                : 'text-fg-muted group-hover/nav:text-fg'
            }`}
          />

          {isExpanded && (
            <span className="flex flex-1 items-center justify-between gap-2 overflow-hidden whitespace-nowrap">
              <span className="truncate">{item.label}</span>
              {item.badge !== undefined && (
                <span
                  className={`rounded-badge px-1.5 py-0.5 text-xs font-medium tabular-nums ${
                    isActive
                      ? 'bg-accent-soft-hover text-accent-fg'
                      : 'bg-muted text-fg-muted'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </span>
          )}
        </button>

        {/* Tooltip when collapsed */}
        {!isExpanded && (
          <div className="pointer-events-none invisible absolute left-full top-1/2 z-50 ml-2.5 -translate-y-1/2 whitespace-nowrap rounded-control border border-line bg-elevated px-2.5 py-1.5 text-[13px] font-medium text-fg shadow-popover opacity-0 transition group-hover/nav:visible group-hover/nav:opacity-100">
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="ml-1.5 rounded-xs bg-subtle px-1.5 py-0.5 text-xs font-medium tabular-nums text-accent-fg">
                {item.badge}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="Ana gezinme çubuğu"
      style={{ width: isExpanded ? 236 : 60 }}
      className="sticky top-[62px] z-20 flex h-[calc(100vh-62px)] shrink-0 flex-col justify-between border-r border-line-subtle bg-subtle px-2.5 py-3.5 transition-[width] duration-200 ease-out"
    >
      {/* Top Expand/Collapse Toggle + Main Navigation */}
      <div className="flex flex-col gap-2">
        <div
          className={`mb-1 flex items-center ${
            isExpanded ? 'justify-between px-1' : 'justify-center'
          }`}
        >
          {isExpanded && (
            <span className="truncate text-xs font-semibold uppercase tracking-wide text-fg-subtle">
              Çalışma Alanı
            </span>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? 'Menüyü daralt' : 'Menüyü genişlet'}
            title={
              isExpanded
                ? 'Menüyü daralt (Ctrl+B)'
                : 'Menüyü genişlet (Ctrl+B)'
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-line-subtle bg-surface text-fg-muted transition hover:border-line hover:bg-subtle-hover hover:text-fg"
          >
            {isExpanded ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex flex-col gap-1" aria-label="Bölümler">
          {mainItems.map(renderNavButton)}
        </nav>
      </div>

      {/* Bottom-Pinned Settings Item */}
      <div className="border-t border-line-subtle pt-2.5">
        {renderNavButton({
          id: 'settings',
          label: 'Ayarlar',
          icon: Settings,
        })}
        {isExpanded && (
          <div className="mt-2.5 px-2 text-center text-xs text-fg-subtle">
            Menü:{' '}
            <kbd className="rounded-xs border border-line bg-surface px-1.5 py-0.5 font-mono text-xs text-fg-muted">
              Ctrl+B
            </kbd>
          </div>
        )}
      </div>
    </aside>
  );
}
