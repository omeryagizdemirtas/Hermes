import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Eraser,
  Eye,
  Filter,
  Highlighter,
  Loader2,
  Lock,
  MessageSquare,
  MoreHorizontal,
  PanelRightOpen,
  PencilLine,
  PictureInPicture2,
  RotateCcw,
  Search,
  Sparkles,
  StopCircle,
  Undo2,
  X,
} from 'lucide-react';
import {
  AI_TONE_PROFILES,
  type AiToneProfile,
  type WorkMode,
} from '../../types/qa';
import { WORK_MODES } from '../../utils/revision';
import { FindReplaceBar, type FindScope } from '../FindReplaceBar';
import type { BatchProgress, ClearAction, FilterCounts, SegmentFilter } from './types';

interface EditorToolbarProps {
  isPreviewOpen: boolean;
  onTogglePreview: () => void;
  workMode: WorkMode;
  onWorkModeChange: (mode: WorkMode) => void;
  /** Accept or reject every tracked change; asks before it acts. */
  onRequestBulkDecision: (decision: 'accept' | 'reject') => void;
  showSource: boolean;
  onToggleShowSource: () => void;
  peekSourceShortcut?: string;
  /** Shown between the work mode and the filter when there are several files. */
  fileSelector?: ReactNode;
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
 * Single-row 36px editor toolbar: the second (and last) strip above the
 * segment grid. Keeps segment filters in a
 * unified compact dropdown (plus 1-click error pill when issues exist) and
 * folds secondary tools (Tone, Character Limit, Clear/Reset) into a clean `···`
 * overflow menu so the bar never wraps onto a second line.
 */
export function EditorToolbar({
  isPreviewOpen,
  onTogglePreview,
  workMode,
  onWorkModeChange,
  onRequestBulkDecision,
  showSource,
  onToggleShowSource,
  peekSourceShortcut,
  fileSelector,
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
  const isRevision = workMode === 'revision';
  const isProofreading = workMode === 'proofreading';
  const [changesMenuOpen, setChangesMenuOpen] = useState(false);
  const changesMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!filterMenuOpen && !overflowMenuOpen && !changesMenuOpen) return;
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
      if (!changesMenuRef.current?.contains(e.target as Node)) {
        setChangesMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFilterMenuOpen(false);
        setOverflowMenuOpen(false);
        setChangesMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [filterMenuOpen, overflowMenuOpen, changesMenuOpen]);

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
    ...(isRevision
      ? ([
          { id: 'changed', label: 'Değişen', count: filterCounts.changed },
          {
            id: 'unreviewed',
            label: 'Revizyon bekleyen',
            count: filterCounts.unreviewed,
          },
        ] as const)
      : []),
  ];

  const activeFilterItem =
    filterItems.find((item) => item.id === activeFilter) ?? filterItems[0];

  return (
    <>
      {(hasSegments || (isRightPanelCollapsed && onToggleRightPanel)) && (
        <div
          data-testid="editor-toolbar"
          className="flex h-[var(--hm-toolbar-height)] shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-line-subtle bg-surface px-2"
        >
          {/* Left: Compact Single Filter Dropdown + Optional Quick Error Toggle */}
          {hasSegments ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <div className="hm-seg shrink-0" role="group" aria-label="Çalışma modu">
                {WORK_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={workMode === mode.id}
                    title={mode.hint}
                    onClick={() => onWorkModeChange(mode.id)}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {fileSelector}

              {!isProofreading && (
              <div className="relative min-w-0" ref={filterMenuRef}>
                <button
                  type="button"
                  onClick={() => setFilterMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={filterMenuOpen}
                  aria-label="Segment filtresi"
                  className={`hm-btn max-w-full ${
                    activeFilter !== 'all'
                      ? 'bg-accent-soft text-accent-fg hover:text-accent-fg'
                      : ''
                  }`}
                >
                  <Filter aria-hidden="true" />
                  <span className="min-w-0 truncate">{activeFilterItem.label}</span>
                  <span className="tabular-nums text-fg-muted">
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
                    className="hm-menu absolute left-0 top-full z-40 mt-1 w-52"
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
                          className={`hm-menu-item justify-between ${
                            isSelected ? 'font-semibold' : ''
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
                                className="h-3 w-3 shrink-0 text-fg-muted"
                                aria-hidden="true"
                              />
                            )}
                            <span>{f.label}</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-meta tabular-nums text-fg-muted">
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
              )}

              {filterCounts.qa_errors > 0 && !isProofreading && activeFilter !== 'qa_errors' && (
                <button
                  type="button"
                  onClick={() => onSelectFilter('qa_errors')}
                  title="Yalnızca QA hatalı segmentleri filtrele"
                  className="hm-btn hm-btn-danger hm-btn-sm hidden tabular-nums xl:inline-flex"
                >
                  <AlertCircle aria-hidden="true" />
                  <span>Hatalı {filterCounts.qa_errors}</span>
                </button>
              )}

              {activeFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => onSelectFilter('all')}
                  aria-label="Filtreyi temizle"
                  title="Filtreyi temizle"
                  className="hm-btn hm-btn-icon hidden sm:inline-flex"
                >
                  <X aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          {/* Right: Single-Row Compact Tools + `···` Overflow Menu */}
          <div className="flex shrink-0 flex-nowrap items-center gap-0.5">
            {hasSegments && (
              <>
                {isProofreading && (
                  <button
                    type="button"
                    onClick={onToggleShowSource}
                    aria-pressed={showSource}
                    title={`Düzenlenen cümlenin kaynağını altında göster${
                      peekSourceShortcut ? ` (${peekSourceShortcut})` : ''
                    }`}
                    className="hm-btn mr-2"
                  >
                    <Eye aria-hidden="true" />
                    <span className="hidden md:inline">Kaynağı göster</span>
                  </button>
                )}

                {isRevision && (
                  <div className="relative mr-2" ref={changesMenuRef}>
                    <button
                      type="button"
                      disabled={filterCounts.changed === 0}
                      onClick={() => setChangesMenuOpen((v) => !v)}
                      aria-haspopup="menu"
                      aria-expanded={changesMenuOpen}
                      className="hm-btn"
                    >
                      <PencilLine aria-hidden="true" />
                      <span className="tabular-nums">
                        {filterCounts.changed} değişiklik
                      </span>
                      <ChevronDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                    {changesMenuOpen && (
                      <div
                        role="menu"
                        aria-label="İzlenen değişiklikler"
                        className="hm-menu absolute right-0 top-full z-40 mt-1 w-56"
                      >
                        {(
                          [
                            ['Yalnızca değişenleri göster', Filter, () => onSelectFilter('changed')],
                            ['Tümünü kabul et', Check, () => onRequestBulkDecision('accept')],
                            ['Tümünü reddet', Undo2, () => onRequestBulkDecision('reject')],
                          ] as const
                        ).map(([label, Icon, run]) => (
                          <button
                            key={label}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setChangesMenuOpen(false);
                              run();
                            }}
                            className="hm-menu-item"
                          >
                            <Icon aria-hidden="true" />
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Compact AI Tone (2xl+) + Batch Pre-Translate */}
                {workMode === 'translation' && (
                <div className="mr-2 inline-flex items-center gap-0.5">
                  <select
                    aria-label="AI Ton ve Resmiyet Profili"
                    value={toneProfile}
                    onChange={(e) =>
                      onToneProfileChange(e.target.value as AiToneProfile)
                    }
                    title="AGT AI ön-çeviri ton ve resmiyet profili"
                    className="ui-transition hidden h-7 cursor-pointer rounded-control bg-transparent px-1.5 text-ui text-fg-secondary hover:bg-subtle-hover 2xl:inline-block"
                  >
                    {AI_TONE_PROFILES.map((opt) => (
                      <option
                        key={opt.id}
                        value={opt.id}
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
                    className="hm-btn hm-btn-accent"
                  >
                    {batchProgress ? (
                      <Loader2
                        className="animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Sparkles
                        className=""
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
                )}

                {/* Compact View & LQA Toggles */}
                <div
                  className="mr-2 inline-flex items-center gap-0.5"
                  role="group"
                  aria-label="Görünüm ve işaretleme seçenekleri"
                >
                  <button
                    type="button"
                    onClick={onToggleShowInvisibles}
                    aria-pressed={showInvisibles}
                    aria-label="Görünmez karakterleri göster veya gizle"
                    title="Görünmez karakterleri göster (boşluk ·, NBSP °, sekme →, satır sonu ↵, gizli Unicode)"
                    className="hm-btn hm-btn-icon"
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
                    className="hm-btn px-1.5 font-mono text-meta"
                  >
                    &lt;1&gt;
                  </button>

                  {onToggleAnnotationMode && !isProofreading && (
                    <button
                      type="button"
                      onClick={onToggleAnnotationMode}
                      aria-pressed={annotationMode}
                      aria-label="Hızlı LQA hata işaretleme (Error Span) modunu aç veya kapat"
                      title="Hızlı Error Span Annotation modu — hedef metinde hatalı kelime/öbeği seçip tek tıkla Minor / Major / Critical işaretleyin"
                      className="hm-btn"
                    >
                      <Highlighter aria-hidden="true" />
                      <span className="hidden md:inline">LQA</span>
                      {errorSpanCount > 0 && (
                        <span className="tabular-nums">
                          {errorSpanCount}
                        </span>
                      )}
                    </button>
                  )}
                </div>

                {/* Find / Replace + Secondary Overflow (`···`) */}
                <div className="inline-flex items-center gap-0.5">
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
                    className={`hm-btn ${
                      findOpen ? 'bg-accent-soft text-accent-fg' : ''
                    }`}
                  >
                    <Search aria-hidden="true" />
                    <span className="hidden lg:inline">Bul</span>
                  </button>

                  <button
                    type="button"
                    onClick={onTogglePreview}
                    aria-pressed={isPreviewOpen}
                    aria-label="Canlı önizleme penceresi"
                    title={
                      isPreviewOpen
                        ? 'Canlı önizleme penceresini kapat'
                        : 'Canlı önizlemeyi ayrı pencerede aç (ikinci monitör varsa orada açılır)'
                    }
                    className="hm-btn hm-btn-icon"
                  >
                    <PictureInPicture2 aria-hidden="true" />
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
                      className={`hm-btn ${
                        defaultMaxChars
                          ? 'bg-accent-soft text-accent-fg'
                          : 'hm-btn-icon'
                      }`}
                    >
                      {defaultMaxChars ? (
                        <span className="text-meta tabular-nums">
                          Max {defaultMaxChars}
                        </span>
                      ) : (
                        <MoreHorizontal
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {overflowMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Diğer editör araçları"
                        className="hm-menu absolute right-0 top-full z-40 mt-1 w-72 p-1.5"
                      >
                        {/* Tone selector for viewports < xl */}
                        <div className="px-1.5 pb-3 pt-1 2xl:hidden">
                          <label className="block text-meta text-fg-muted">
                            AI Ton ve Resmiyet Profili
                            <select
                              value={toneProfile}
                              onChange={(e) =>
                                onToneProfileChange(
                                  e.target.value as AiToneProfile
                                )
                              }
                              className="hm-field hm-field-sm mt-1 w-full"
                            >
                              {AI_TONE_PROFILES.map((opt) => (
                                <option
                                  key={opt.id}
                                  value={opt.id}
                                >
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        {/* Project Character Limit Section */}
                        <div className="px-1.5 pb-2 pt-1">
                          <div className="text-meta text-fg-muted">
                            Proje karakter limiti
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
                                aria-pressed={defaultMaxChars === preset.val}
                                className="hm-btn hm-btn-tonal hm-btn-sm tabular-nums"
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
                              className="hm-field hm-field-sm mt-1 w-full"
                            />
                            <button
                              type="submit"
                              className="hm-btn hm-btn-tonal shrink-0"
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
                              className="hm-btn hm-btn-danger hm-btn-sm mt-1.5 w-full justify-start"
                            >
                              Proje limitini kaldır
                            </button>
                          )}
                        </div>

                        {/* Clear / Reset Actions */}
                        <div className="mt-1 border-t border-line-subtle pt-1">
                          <button
                            type="button"
                            role="menuitem"
                            disabled={isBatchRunning}
                            onClick={() => {
                              setOverflowMenuOpen(false);
                              onRequestClear('targets');
                            }}
                            className="hm-menu-item items-start"
                          >
                            <Eraser
                              className="mt-0.5 h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              <span className="block text-ui">
                                Hedefleri Temizle
                              </span>
                              <span className="block text-meta text-fg-muted">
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
                            className="hm-menu-item items-start"
                          >
                            <RotateCcw
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-icon"
                              aria-hidden="true"
                            />
                            <span>
                              <span className="block text-ui text-danger-fg">
                                Projeyi Sıfırla
                              </span>
                              <span className="block text-meta text-fg-muted">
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
                className="hm-btn"
              >
                <PanelRightOpen
                  aria-hidden="true"
                />
                <span>Bağlam / QA</span>
                {rightPanelBadgeCount !== undefined &&
                  rightPanelBadgeCount > 0 && (
                    <span className="tabular-nums text-fg-muted">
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle bg-accent-soft px-3 py-1.5 text-meta">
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
                <span className="font-semibold tabular-nums">
                  %
                  {Math.round(
                    (batchProgress.current / Math.max(1, batchProgress.total)) *
                      100
                  )}
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted-hover">
                <div
                  className="ui-bar-transition h-full bg-accent-icon"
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
            className="hm-btn hm-btn-danger hm-btn-sm"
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
