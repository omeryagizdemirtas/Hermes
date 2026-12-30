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
      label: 'Çeviri Belleği',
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
          className={`ui-transition relative flex h-8 w-full items-center gap-2.5 rounded-control px-2 text-ui font-medium ${
            isExpanded ? 'justify-start' : 'justify-center'
          } ${
            isActive
              ? 'bg-accent-soft font-semibold text-accent-fg'
              : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
          }`}
        >
          {isActive && (
            <span
              aria-hidden="true"
              className="absolute bottom-1 left-0 top-1 w-[2.5px] rounded-r-xs bg-accent"
            />
          )}

          <Icon
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 ${
              isActive
                ? 'text-accent-icon'
                : 'text-fg-muted group-hover/nav:text-fg'
            }`}
          />

          {isExpanded && (
            <span className="flex min-w-0 flex-1 items-center justify-between gap-2 overflow-hidden whitespace-nowrap">
              <span className="truncate">{item.label}</span>
              {item.badge !== undefined && (
                <span
                  className={`ml-auto shrink-0 text-meta font-medium tabular-nums ${
                    isActive ? 'text-accent-fg' : 'text-fg-subtle'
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
          <div className="ui-transition pointer-events-none invisible absolute left-full top-1/2 z-40 ml-2 -translate-y-1/2 whitespace-nowrap rounded-control border border-line bg-elevated px-2 py-1 text-meta font-medium text-fg shadow-popover opacity-0 group-hover/nav:visible group-hover/nav:opacity-100">
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="ml-1.5 text-micro font-medium tabular-nums text-fg-muted">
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
      style={{ width: isExpanded ? 200 : 48 }}
      className="sticky top-[var(--hm-header-height)] z-20 flex h-[calc(100vh-var(--hm-shell-offset))] shrink-0 flex-col justify-between border-r border-line-subtle bg-subtle px-1.5 py-2 transition-[width] duration-150 ease-[var(--hm-ease-out)]"
    >
      {/* Top Expand/Collapse Toggle + Main Navigation */}
      <div className="flex flex-col gap-1">
        <div
          className={`mb-0.5 flex items-center ${
            isExpanded ? 'justify-between px-1.5' : 'justify-center'
          }`}
        >
          {isExpanded && (
            <span className="truncate text-micro font-semibold tracking-[0.02em] text-fg-muted">
              Çalışma alanı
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
            className="ui-transition inline-flex h-7 w-7 items-center justify-center rounded-control text-fg-muted hover:bg-subtle-hover hover:text-fg"
          >
            {isExpanded ? (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="flex flex-col gap-0.5" aria-label="Bölümler">
          {mainItems.map(renderNavButton)}
        </nav>
      </div>

      {/* Bottom-Pinned Settings Item */}
      <div className="border-t border-line-subtle pt-2">
        {renderNavButton({
          id: 'settings',
          label: 'Ayarlar',
          icon: Settings,
        })}
        {isExpanded && (
          <div className="mt-1.5 px-1.5 text-center text-micro text-fg-subtle">
            Menü:{' '}
            <kbd className="rounded-xs border border-line bg-surface px-1 py-0.5 font-mono text-micro text-fg-muted">
              Ctrl+B
            </kbd>
          </div>
        )}
      </div>
    </aside>
  );
}
