import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Eraser,
  Filter,
  Highlighter,
  Loader2,
  Lock,
  MessageSquare,
  MoreHorizontal,
  PanelRightOpen,
  RotateCcw,
  Ruler,
  Search,
  Sparkles,
  StopCircle,
} from 'lucide-react';
import {
  AI_TONE_PROFILES,
  type AiToneProfile,
} from '../../types/qa';
import { FindReplaceBar, type FindScope } from '../FindReplaceBar';
import type { BatchProgress, ClearAction, FilterCounts, SegmentFilter } from './types';

interface EditorToolbarProps {
  hasSegments: boolean;
  activeFilter: SegmentFilter;
  onSelectFilter: (filter: SegmentFilter) => void;
  filterCounts: FilterCounts;
  batchProgress: BatchProgress | null;
  onPreTranslateEmptySegments: () => void;
  onCancelBatchPreTranslate: () => void;
  onRequestClear: (action: ClearAction) => void;
  showInvisibles: boolean;
  onToggleShowInvisibles: () => void;
  compactTags: boolean;
  onToggleCompactTags: () => void;
  annotationMode?: boolean;
  onToggleAnnotationMode?: () => void;
  errorSpanCount?: number;
  defaultMaxChars?: number;
  onSetProjectDefaultMaxChars: (maxChars: number | undefined) => void;
  toneProfile: AiToneProfile;
  onToneProfileChange: (tone: AiToneProfile) => void;
  isRightPanelCollapsed: boolean;
  onToggleRightPanel?: () => void;
  rightPanelBadgeCount?: number;
  findShortcut?: string;
  findReplaceShortcut?: string;
  // Find & Replace props
  findOpen: boolean;
  onToggleFindOpen: () => void;
  onCloseFind: () => void;
  showReplace: boolean;
  onToggleReplace: () => void;
  findQuery: string;
  onFindQueryChange: (q: string) => void;
  replaceText: string;
  onReplaceTextChange: (t: string) => void;
  findScope: FindScope;
  onFindScopeChange: (s: FindScope) => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  totalMatches: number;
  currentMatchIndex: number;
  targetMatchCount: number;
  onNextMatch: () => void;
  onPrevMatch: () => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  findInputRef: React.RefObject<HTMLInputElement | null>;
}

/**
 * Single-row 36px compact editor cockpit toolbar. Keeps segment filters in a
 * unified compact dropdown (plus 1-click error pill when issues exist) and
 * folds secondary tools (Tone, Character Limit, Clear/Reset) into a clean `···`
 * overflow menu so the bar never wraps onto a second line.
 */
export function EditorToolbar({
  hasSegments,
  activeFilter,
  onSelectFilter,
  filterCounts,
  batchProgress,
  onPreTranslateEmptySegments,
  onCancelBatchPreTranslate,
  onRequestClear,
  showInvisibles,
  onToggleShowInvisibles,
  compactTags,
  onToggleCompactTags,
  annotationMode = false,
  onToggleAnnotationMode,
  errorSpanCount = 0,
  defaultMaxChars,
  onSetProjectDefaultMaxChars,
  toneProfile,
  onToneProfileChange,
  isRightPanelCollapsed,
  onToggleRightPanel,
  rightPanelBadgeCount,
  findShortcut,
  findReplaceShortcut,
  findOpen,
  onToggleFindOpen,
  onCloseFind,
  showReplace,
  onToggleReplace,
  findQuery,
  onFindQueryChange,
  replaceText,
  onReplaceTextChange,
  findScope,
  onFindScopeChange,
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
}: EditorToolbarProps) {
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [limitDraft, setLimitDraft] = useState('');
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const overflowMenuRef = useRef<HTMLDivElement | null>(null);
  const isBatchRunning = Boolean(batchProgress);

  useEffect(() => {
    if (!filterMenuOpen && !overflowMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        filterMenuOpen &&
        filterMenuRef.current &&
        !filterMenuRef.current.contains(e.target as Node)
      ) {
        setFilterMenuOpen(false);
      }
      if (
        overflowMenuOpen &&
        overflowMenuRef.current &&
        !overflowMenuRef.current.contains(e.target as Node)
      ) {
        setOverflowMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFilterMenuOpen(false);
        setOverflowMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [filterMenuOpen, overflowMenuOpen]);

  const filterItems: ReadonlyArray<{
    id: SegmentFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Tümü', count: filterCounts.all },
    { id: 'unconfirmed', label: 'Onaysız', count: filterCounts.unconfirmed },
    { id: 'empty', label: 'Boş', count: filterCounts.empty },
    { id: 'qa_errors', label: 'Hatalı', count: filterCounts.qa_errors },
    { id: 'ai_translated', label: 'AI', count: filterCounts.ai_translated },
    { id: 'locked', label: 'Kilitli', count: filterCounts.locked },
    { id: 'commented', label: 'Yorumlu', count: filterCounts.commented },
  ];

  const activeFilterItem =
    filterItems.find((item) => item.id === activeFilter) ?? filterItems[0];

  return (
    <>
      {(hasSegments || (isRightPanelCollapsed && onToggleRightPanel)) && (
        <div
          data-testid="editor-toolbar"
          className="flex h-9 shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-line-subtle bg-surface px-3"
        >
          {/* Left: Compact Single Filter Dropdown + Optional Quick Error Toggle */}
          {hasSegments ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <div className="relative" ref={filterMenuRef}>
                <button
                  type="button"
                  onClick={() => setFilterMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={filterMenuOpen}
                  aria-label="Segment filtresi"
                  className={`ui-transition inline-flex h-7 items-center gap-1.5 rounded-control border px-2 text-meta font-medium whitespace-nowrap ${
                    activeFilter !== 'all'
                      ? activeFilter === 'qa_errors'
                        ? 'border-danger-border bg-danger-soft font-semibold text-danger-fg'
                        : activeFilter === 'locked'
                          ? 'border-warning-border bg-warning-soft font-semibold text-warning-fg'
                          : 'border-accent-border bg-accent-soft font-semibold text-accent-fg'
                      : 'border-line bg-surface text-fg-secondary hover:bg-subtle hover:text-fg'
                  }`}
                >
                  <Filter className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{activeFilterItem.label}</span>
                  <span className="tabular-nums opacity-80">
                    {activeFilterItem.count}
                  </span>
                  <ChevronDown
                    className={`ui-transition h-3 w-3 shrink-0 ${
                      filterMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {filterMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Segment filtreleri"
                    className="absolute left-0 top-full z-40 mt-1 w-48 overflow-hidden rounded-card border border-line bg-elevated p-1 shadow-popover"
                  >
                    {filterItems.map((f) => {
                      const isSelected = activeFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isSelected}
                          onClick={() => {
                            onSelectFilter(f.id);
                            setFilterMenuOpen(false);
                          }}
                          className={`ui-transition flex h-7 w-full items-center justify-between gap-2 rounded-control px-2 text-left text-meta ${
                            isSelected
                              ? 'bg-accent-soft font-semibold text-accent-fg'
                              : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            {f.id === 'qa_errors' && (
                              <AlertCircle
                                className="h-3 w-3 shrink-0 text-danger-icon"
                                aria-hidden="true"
                              />
                            )}
                            {f.id === 'locked' && (
                              <Lock
                                className="h-3 w-3 shrink-0 text-warning-icon"
                                aria-hidden="true"
                              />
                            )}
                            {f.id === 'commented' && (
                              <MessageSquare
                                className="h-3 w-3 shrink-0 text-accent-icon"
                                aria-hidden="true"
                              />
                            )}
                            <span>{f.label}</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 tabular-nums text-micro">
                            <span>{f.count}</span>
                            {isSelected && (
                              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {filterCounts.qa_errors > 0 && activeFilter !== 'qa_errors' && (
                <button
                  type="button"
                  onClick={() => onSelectFilter('qa_errors')}
                  title="Yalnızca QA hatalı segmentleri filtrele"
                  className="ui-transition hidden h-7 items-center gap-1 rounded-control border border-danger-border bg-danger-soft px-2 text-micro font-semibold whitespace-nowrap tabular-nums text-danger-fg hover:bg-danger-soft-hover sm:inline-flex"
                >
                  <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Hatalı {filterCounts.qa_errors}</span>
                </button>
              )}

              {activeFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => onSelectFilter('all')}
                  className="ui-transition hidden h-6 items-center rounded-xs px-1.5 text-micro font-medium whitespace-nowrap text-fg-muted hover:bg-subtle hover:text-fg sm:inline-flex"
                >
                  Filtreyi temizle
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          {/* Right: Single-Row Compact Tools + `···` Overflow Menu */}
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            {hasSegments && (
              <>
                {/* Compact AI Tone (xl+) + Batch Pre-Translate */}
                <div className="inline-flex h-7 items-stretch overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle">
                  <select
                    aria-label="AI Ton ve Resmiyet Profili"
                    value={toneProfile}
                    onChange={(e) =>
                      onToneProfileChange(e.target.value as AiToneProfile)
                    }
                    title="AGT AI ön-çeviri ton ve resmiyet profili"
                    className="hidden cursor-pointer bg-transparent px-2 text-meta font-medium text-fg-secondary focus:bg-subtle focus:outline-none xl:inline-block"
                  >
                    {AI_TONE_PROFILES.map((opt) => (
                      <option
                        key={opt.id}
                        value={opt.id}
                        className="bg-elevated text-fg"
                      >
                        Ton: {opt.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={isBatchRunning || filterCounts.emptyUnlocked === 0}
                    onClick={onPreTranslateEmptySegments}
                    title="Boş hedef segmentleri bağlam, terimce ve TM ile toplu ön çevir (kilitli segmentler atlanır)"
                    className="ui-transition inline-flex items-center gap-1 px-2 text-meta font-semibold whitespace-nowrap text-accent-fg hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {batchProgress ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin text-accent-icon"
                        aria-hidden="true"
                      />
                    ) : (
                      <Sparkles
                        className="h-3.5 w-3.5 text-accent-icon"
                        aria-hidden="true"
                      />
                    )}
                    <span className="tabular-nums">
                      Ön Çevir
                      {filterCounts.emptyUnlocked > 0
                        ? ` (${filterCounts.emptyUnlocked})`
                        : ''}
                    </span>
                  </button>
                </div>

                {/* Compact View & LQA Toggles */}
                <div
                  className="inline-flex h-7 items-stretch overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle"
                  role="group"
                  aria-label="Görünüm ve işaretleme seçenekleri"
                >
                  <button
                    type="button"
                    onClick={onToggleShowInvisibles}
                    aria-pressed={showInvisibles}
                    aria-label="Görünmez karakterleri göster veya gizle"
                    title="Görünmez karakterleri göster (boşluk ·, NBSP °, sekme →, satır sonu ↵, gizli Unicode)"
                    className={`ui-transition inline-flex items-center justify-center px-2 font-mono text-meta font-semibold leading-none ${
                      showInvisibles
                        ? 'bg-accent-soft text-accent-fg'
                        : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                    }`}
                  >
                    ¶
                  </button>

                  <button
                    type="button"
                    onClick={onToggleCompactTags}
                    aria-pressed={compactTags}
                    aria-label="Kısa numaralı etiket modunu aç veya kapat"
                    title={
                      compactTags
                        ? 'Kısa Etiketler (<1>) açık — ham etiketleri göstermek için tıklayın'
                        : 'Tam Etiketler açık — uzun etiketleri kompakt <1> çiplerine daraltmak için tıklayın'
                    }
                    className={`ui-transition inline-flex items-center px-2 font-mono text-micro font-semibold leading-none ${
                      compactTags
                        ? 'bg-accent-soft text-accent-fg'
                        : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                    }`}
                  >
                    &lt;1&gt;
                  </button>

                  {onToggleAnnotationMode && (
                    <button
                      type="button"
                      onClick={onToggleAnnotationMode}
                      aria-pressed={annotationMode}
                      aria-label="Hızlı LQA hata işaretleme (Error Span) modunu aç veya kapat"
                      title="Hızlı Error Span Annotation modu — hedef metinde hatalı kelime/öbeği seçip tek tıkla Minor / Major / Critical işaretleyin"
                      className={`ui-transition inline-flex items-center gap-1 px-2 text-meta font-medium whitespace-nowrap ${
                        annotationMode
                          ? 'bg-warning-soft font-semibold text-warning-fg'
                          : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                      }`}
                    >
                      <Highlighter
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="hidden md:inline">LQA</span>
                      {errorSpanCount > 0 && (
                        <span className="text-micro font-semibold tabular-nums">
                          {errorSpanCount}
                        </span>
                      )}
                    </button>
                  )}
                </div>

                {/* Find / Replace + Secondary Overflow (`···`) */}
                <div className="inline-flex h-7 items-stretch rounded-control border border-line bg-surface divide-x divide-line-subtle">
                  <button
                    type="button"
                    onClick={onToggleFindOpen}
                    aria-expanded={findOpen}
                    aria-label="Bul ve Değiştir"
                    title={`Bul & Değiştir${
                      findShortcut || findReplaceShortcut
                        ? ` (${[findShortcut, findReplaceShortcut].filter(Boolean).join(' / ')})`
                        : ''
                    }`}
                    className={`ui-transition inline-flex items-center gap-1 rounded-l-control px-2 text-meta font-medium whitespace-nowrap ${
                      findOpen
                        ? 'bg-accent-soft font-semibold text-accent-fg'
                        : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                    }`}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden lg:inline">Bul</span>
                  </button>

                  <div className="relative flex" ref={overflowMenuRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setLimitDraft(
                          defaultMaxChars ? String(defaultMaxChars) : ''
                        );
                        setOverflowMenuOpen((v) => !v);
                      }}
                      aria-haspopup="menu"
                      aria-expanded={overflowMenuOpen}
                      aria-label="Diğer editör araçları"
                      title={
                        defaultMaxChars
                          ? `Karakter limiti (Max ${defaultMaxChars}), Ton ve Temizle araçları`
                          : 'Karakter limiti, Ton ve Temizle araçları'
                      }
                      className={`ui-transition inline-flex items-center gap-1 rounded-r-control px-2 text-meta font-medium whitespace-nowrap ${
                        overflowMenuOpen || defaultMaxChars
                          ? 'bg-accent-soft font-semibold text-accent-fg'
                          : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                      }`}
                    >
                      {defaultMaxChars ? (
                        <span className="text-micro tabular-nums">
                          Max {defaultMaxChars}
                        </span>
                      ) : (
                        <MoreHorizontal
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {overflowMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Diğer editör araçları"
                        className="absolute right-0 top-full z-40 mt-1 w-72 overflow-hidden rounded-card border border-line bg-elevated p-2 shadow-popover"
                      >
                        {/* Tone selector for viewports < xl */}
                        <div className="mb-2 border-b border-line-subtle pb-2 xl:hidden">
                          <label className="block text-micro font-semibold text-fg-muted">
                            AI Ton ve Resmiyet Profili
                            <select
                              value={toneProfile}
                              onChange={(e) =>
                                onToneProfileChange(
                                  e.target.value as AiToneProfile
                                )
                              }
                              className="mt-1 h-7 w-full rounded-control border border-line bg-input px-2 text-meta font-medium text-fg focus:border-accent focus:outline-none"
                            >
                              {AI_TONE_PROFILES.map((opt) => (
                                <option
                                  key={opt.id}
                                  value={opt.id}
                                  className="bg-elevated text-fg"
                                >
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        {/* Project Character Limit Section */}
                        <div className="border-b border-line-subtle pb-2.5">
                          <div className="flex items-center gap-1.5 text-micro font-semibold text-fg-muted">
                            <Ruler className="h-3 w-3" aria-hidden="true" />
                            <span>Proje karakter limiti</span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {[
                              { val: 42, label: '42 (Altyazı)' },
                              { val: 60, label: '60 (UI)' },
                              { val: 120, label: '120' },
                              { val: 160, label: '160' },
                            ].map((preset) => (
                              <button
                                key={preset.val}
                                type="button"
                                onClick={() => {
                                  onSetProjectDefaultMaxChars(preset.val);
                                  setOverflowMenuOpen(false);
                                }}
                                className={`ui-transition rounded-xs border px-1.5 py-0.5 text-micro font-medium tabular-nums ${
                                  defaultMaxChars === preset.val
                                    ? 'border-accent-border bg-accent-soft text-accent-fg'
                                    : 'border-line bg-subtle text-fg-secondary hover:border-accent-border hover:text-fg'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const parsed = Number.parseInt(
                                limitDraft.trim(),
                                10
                              );
                              if (Number.isFinite(parsed) && parsed > 0) {
                                onSetProjectDefaultMaxChars(parsed);
                                setOverflowMenuOpen(false);
                              }
                            }}
                            className="mt-2 flex items-center gap-1.5"
                          >
                            <input
                              type="number"
                              min={1}
                              max={100000}
                              value={limitDraft}
                              onChange={(e) => setLimitDraft(e.target.value)}
                              placeholder="Özel limit (ör. 80)"
                              aria-label="Özel karakter limiti"
                              className="h-7 w-full rounded-control border border-line bg-input px-2 text-meta tabular-nums text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
                            />
                            <button
                              type="submit"
                              className="ui-transition h-7 shrink-0 rounded-control bg-accent px-2.5 text-micro font-semibold text-on-accent hover:bg-accent-hover"
                            >
                              Uygula
                            </button>
                          </form>
                          {defaultMaxChars && (
                            <button
                              type="button"
                              onClick={() => {
                                onSetProjectDefaultMaxChars(undefined);
                                setOverflowMenuOpen(false);
                              }}
                              className="ui-transition mt-1.5 w-full rounded-control border border-line bg-surface py-1 text-micro font-medium text-danger-fg hover:border-danger-border hover:bg-danger-soft"
                            >
                              Proje limitini kaldır
                            </button>
                          )}
                        </div>

                        {/* Clear / Reset Actions */}
                        <div className="mt-1.5 space-y-0.5">
                          <button
                            type="button"
                            role="menuitem"
                            disabled={isBatchRunning}
                            onClick={() => {
                              setOverflowMenuOpen(false);
                              onRequestClear('targets');
                            }}
                            className="ui-transition flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-left hover:bg-subtle disabled:opacity-40"
                          >
                            <Eraser
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-icon"
                              aria-hidden="true"
                            />
                            <span>
                              <span className="block text-meta font-semibold text-fg">
                                Hedefleri Temizle
                              </span>
                              <span className="block text-micro text-fg-muted">
                                Kilitli olmayan hedefleri ve onayları siler
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={isBatchRunning}
                            onClick={() => {
                              setOverflowMenuOpen(false);
                              onRequestClear('reset');
                            }}
                            className="ui-transition flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-left hover:bg-danger-soft disabled:opacity-40"
                          >
                            <RotateCcw
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-icon"
                              aria-hidden="true"
                            />
                            <span>
                              <span className="block text-meta font-semibold text-danger-fg">
                                Projeyi Sıfırla
                              </span>
                              <span className="block text-micro text-fg-muted">
                                Aktif sekmedeki tüm segmentleri temizler
                              </span>
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {isRightPanelCollapsed && onToggleRightPanel && (
              <button
                type="button"
                onClick={onToggleRightPanel}
                title="Bağlam ve Proje QA / MQM panelini aç"
                aria-label="Sağ paneli aç"
                className="ui-transition inline-flex h-7 items-center gap-1 rounded-control border border-accent-border bg-accent-soft px-2 text-meta font-semibold whitespace-nowrap text-accent-fg hover:bg-accent-soft-hover"
              >
                <PanelRightOpen
                  className="h-3.5 w-3.5 text-accent-icon"
                  aria-hidden="true"
                />
                <span>Bağlam / QA</span>
                {rightPanelBadgeCount !== undefined &&
                  rightPanelBadgeCount > 0 && (
                    <span className="text-micro font-semibold tabular-nums">
                      {rightPanelBadgeCount}
                    </span>
                  )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Batch Pre-Translation Progress Bar */}
      {batchProgress && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-accent-border bg-accent-soft px-3 py-2 text-meta">
          <div className="flex flex-1 items-center gap-2.5">
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-icon"
              aria-hidden="true"
            />
            <div className="flex-1">
              <div className="flex items-center justify-between text-accent-fg">
                <span className="font-semibold">
                  Bağlamlı AI Ön Çeviri:{' '}
                  <span className="tabular-nums">
                    {batchProgress.current} / {batchProgress.total}
                  </span>
                </span>
                <span className="text-micro font-semibold tabular-nums text-accent-fg">
                  %
                  {Math.round(
                    (batchProgress.current / Math.max(1, batchProgress.total)) *
                      100
                  )}
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-xs bg-muted">
                <div
                  className="ui-bar-transition h-full rounded-xs bg-accent"
                  style={{
                    width: `${Math.round(
                      (batchProgress.current /
                        Math.max(1, batchProgress.total)) *
                        100
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelBatchPreTranslate}
            className="ui-transition inline-flex h-6 items-center gap-1 rounded-control border border-danger-border bg-danger-soft px-2 text-micro font-semibold text-danger-fg hover:bg-danger-soft-hover"
          >
            <StopCircle className="h-3 w-3" aria-hidden="true" />
            İptal
          </button>
        </div>
      )}

      {/* Collapsible Find & Replace Bar */}
      <FindReplaceBar
        isOpen={findOpen}
        showReplace={showReplace}
        onToggleReplace={onToggleReplace}
        onClose={onCloseFind}
        findQuery={findQuery}
        onFindQueryChange={onFindQueryChange}
        replaceText={replaceText}
        onReplaceTextChange={onReplaceTextChange}
        scope={findScope}
        onScopeChange={onFindScopeChange}
        caseSensitive={caseSensitive}
        onToggleCaseSensitive={onToggleCaseSensitive}
        totalMatches={totalMatches}
        currentMatchIndex={currentMatchIndex}
        targetMatchCount={targetMatchCount}
        onNextMatch={onNextMatch}
        onPrevMatch={onPrevMatch}
        onReplaceCurrent={onReplaceCurrent}
        onReplaceAll={onReplaceAll}
        findInputRef={findInputRef}
      />
    </>
  );
}
