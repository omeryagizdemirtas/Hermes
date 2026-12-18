import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  AlertCircle,
  ChevronDown,
  Eraser,
  Highlighter,
  Loader2,
  Lock,
  MessageSquare,
  PanelRightOpen,
  RotateCcw,
  Ruler,
  Search,
  Sparkles,
  StopCircle,
  X,
} from 'lucide-react';
import {
  AI_TONE_PROFILES,
  type AiToneProfile,
} from '../../types/qa';
import { FindReplaceBar, type FindScope } from '../FindReplaceBar';
import type {
  BatchProgress,
  ClearAction,
  FilterCounts,
  SegmentFilter,
} from './types';

export interface EditorToolbarProps {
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
  onFindQueryChange: (val: string) => void;
  replaceText: string;
  onReplaceTextChange: (val: string) => void;
  findScope: FindScope;
  onFindScopeChange: (scope: FindScope) => void;
  caseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  totalMatches: number;
  currentMatchIndex: number;
  targetMatchCount: number;
  onNextMatch: () => void;
  onPrevMatch: () => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  findInputRef: RefObject<HTMLInputElement | null>;
}

/**
 * Unified editor toolbar housing segment filters, batch AI pre-translation,
 * Find & Replace bar, clear/reset menu, and right context-panel toggle.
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
  const [clearMenuOpen, setClearMenuOpen] = useState(false);
  const [limitMenuOpen, setLimitMenuOpen] = useState(false);
  const [limitDraft, setLimitDraft] = useState('');
  const clearMenuRef = useRef<HTMLDivElement | null>(null);
  const limitMenuRef = useRef<HTMLDivElement | null>(null);
  const isBatchRunning = Boolean(batchProgress);

  useEffect(() => {
    if (!clearMenuOpen && !limitMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        clearMenuOpen &&
        clearMenuRef.current &&
        !clearMenuRef.current.contains(e.target as Node)
      ) {
        setClearMenuOpen(false);
      }
      if (
        limitMenuOpen &&
        limitMenuRef.current &&
        !limitMenuRef.current.contains(e.target as Node)
      ) {
        setLimitMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setClearMenuOpen(false);
        setLimitMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [clearMenuOpen, limitMenuOpen]);

  return (
    <>
      {(hasSegments || (isRightPanelCollapsed && onToggleRightPanel)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-surface px-4 py-2">
          {/* Left: Unified Segmented Filter Strip (plain tabular counts, no nested pills) */}
          {hasSegments ? (
            <div
              className="inline-flex flex-wrap items-center rounded-control border border-line-subtle bg-subtle p-0.5"
              role="group"
              aria-label="Segment filtreleri"
            >
              {(
                [
                  { id: 'all', label: 'Tümü', count: filterCounts.all },
                  {
                    id: 'unconfirmed',
                    label: 'Onaylanmamış',
                    count: filterCounts.unconfirmed,
                  },
                  { id: 'empty', label: 'Boş', count: filterCounts.empty },
                  {
                    id: 'qa_errors',
                    label: 'Hatalı',
                    count: filterCounts.qa_errors,
                  },
                  {
                    id: 'ai_translated',
                    label: 'AI',
                    count: filterCounts.ai_translated,
                  },
                  { id: 'locked', label: 'Kilitli', count: filterCounts.locked },
                  {
                    id: 'commented',
                    label: 'Yorumlu',
                    count: filterCounts.commented,
                  },
                ] as const
              ).map((f) => {
                const isSelected = activeFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectFilter(f.id)}
                    className={`ui-transition inline-flex items-center gap-1.5 rounded-badge px-2.5 py-1 text-[13px] font-medium ${
                      isSelected
                        ? f.id === 'qa_errors'
                          ? 'bg-danger-soft font-semibold text-danger-fg'
                          : f.id === 'locked'
                            ? 'bg-warning-soft font-semibold text-warning-fg'
                            : 'bg-surface font-semibold text-fg shadow-xs'
                        : 'text-fg-muted hover:text-fg'
                    }`}
                  >
                    {f.id === 'qa_errors' && (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    {f.id === 'locked' && (
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    {f.id === 'commented' && (
                      <MessageSquare className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{f.label}</span>
                    <span
                      className={`text-xs tabular-nums ${
                        isSelected
                          ? f.id === 'qa_errors'
                            ? 'text-danger-fg'
                            : f.id === 'locked'
                              ? 'text-warning-fg'
                              : 'text-accent-fg'
                          : 'text-fg-subtle'
                      }`}
                    >
                      {f.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          {/* Right: Compact Connected Control Groups */}
          <div className="flex flex-wrap items-center gap-2">
            {hasSegments && (
              <>
                {/* Group 1: AI Tone + Pre-Translate Connected Bar */}
                <div className="inline-flex items-stretch overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle">
                  <select
                    aria-label="AI Ton ve Resmiyet Profili"
                    value={toneProfile}
                    onChange={(e) =>
                      onToneProfileChange(e.target.value as AiToneProfile)
                    }
                    title="AGT AI ön-çeviri ton ve resmiyet profili"
                    className="cursor-pointer bg-transparent px-2.5 py-1.5 text-[13px] font-medium text-fg-secondary focus:bg-subtle focus:outline-none"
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
                    className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] font-semibold text-accent-fg hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {batchProgress ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-icon" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-accent-icon" />
                    )}
                    <span className="tabular-nums">
                      Boşları Ön Çevir
                      {filterCounts.emptyUnlocked > 0
                        ? ` (${filterCounts.emptyUnlocked})`
                        : ''}
                    </span>
                  </button>
                </div>

                {/* Group 2: Connected View & Annotation Mode Segmented Toggles */}
                <div
                  className="inline-flex items-stretch overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle"
                  role="group"
                  aria-label="Görünüm ve işaretleme seçenekleri"
                >
                  <button
                    type="button"
                    onClick={onToggleShowInvisibles}
                    aria-pressed={showInvisibles}
                    aria-label="Görünmez karakterleri göster veya gizle"
                    title="Görünmez karakterleri göster (boşluk ·, NBSP °, sekme →, satır sonu ↵, gizli Unicode)"
                    className={`ui-transition inline-flex items-center justify-center px-2.5 py-1.5 font-mono text-[13px] font-semibold leading-none ${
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
                    className={`ui-transition inline-flex items-center gap-1 px-2.5 py-1.5 text-[13px] font-medium ${
                      compactTags
                        ? 'bg-accent-soft font-semibold text-accent-fg'
                        : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                    }`}
                  >
                    <span className="font-mono text-xs leading-none">
                      &lt;1&gt;
                    </span>
                    <span className="hidden xl:inline">Kısa etiket</span>
                  </button>

                  {onToggleAnnotationMode && (
                    <button
                      type="button"
                      onClick={onToggleAnnotationMode}
                      aria-pressed={annotationMode}
                      aria-label="Hızlı LQA hata işaretleme (Error Span) modunu aç veya kapat"
                      title="Hızlı Error Span Annotation modu — hedef metinde hatalı kelime/öbeği seçip tek tıkla Minor / Major / Critical işaretleyin"
                      className={`ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] font-medium ${
                        annotationMode
                          ? 'bg-warning-soft font-semibold text-warning-fg'
                          : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                      }`}
                    >
                      <Highlighter className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">LQA İşaretle</span>
                      {errorSpanCount > 0 && (
                        <span className="text-xs font-semibold tabular-nums">
                          {errorSpanCount}
                        </span>
                      )}
                    </button>
                  )}
                </div>

                {/* Group 3: Connected Utility Tools (Limit | Find | Clear) */}
                <div className="inline-flex items-stretch rounded-control border border-line bg-surface divide-x divide-line-subtle">
                  {/* Project-wide Character Limit Popover */}
                  <div className="relative flex" ref={limitMenuRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setLimitDraft(
                          defaultMaxChars ? String(defaultMaxChars) : ''
                        );
                        setLimitMenuOpen((v) => !v);
                      }}
                      aria-haspopup="dialog"
                      aria-expanded={limitMenuOpen}
                      title={
                        defaultMaxChars
                          ? `Proje geneli karakter limiti: ${defaultMaxChars} (değiştirmek için tıklayın)`
                          : 'Proje geneli karakter limiti belirle (UI / altyazı vb.)'
                      }
                      className={`ui-transition inline-flex items-center gap-1.5 rounded-l-control px-2.5 py-1.5 text-[13px] font-medium tabular-nums ${
                        defaultMaxChars || limitMenuOpen
                          ? 'bg-accent-soft font-semibold text-accent-fg'
                          : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                      }`}
                    >
                      <Ruler className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">
                        {defaultMaxChars ? `Max ${defaultMaxChars}` : 'Limit'}
                      </span>
                    </button>

                    {limitMenuOpen && (
                      <div
                        role="dialog"
                        aria-label="Proje karakter limiti"
                        className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-card border border-line bg-elevated p-3 shadow-popover"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-fg">
                            Proje karakter limiti
                          </span>
                          <button
                            type="button"
                            onClick={() => setLimitMenuOpen(false)}
                            aria-label="Kapat"
                            className="rounded-xs p-0.5 text-fg-muted hover:bg-subtle-hover hover:text-fg"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <p className="mt-1 text-xs leading-snug text-fg-muted">
                          Etiketsiz hedef uzunluğunu tüm segmentlerde izler.
                          XLIFF veya satır bazlı özel limitler korunur.
                        </p>

                        <div className="mt-2.5 flex flex-wrap gap-1">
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
                                setLimitMenuOpen(false);
                              }}
                              className={`ui-transition rounded-xs border px-2 py-0.5 text-xs font-medium tabular-nums ${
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
                            const parsed = Number.parseInt(limitDraft.trim(), 10);
                            if (Number.isFinite(parsed) && parsed > 0) {
                              onSetProjectDefaultMaxChars(parsed);
                              setLimitMenuOpen(false);
                            }
                          }}
                          className="mt-2.5 flex items-center gap-1.5"
                        >
                          <input
                            type="number"
                            min={1}
                            max={100000}
                            value={limitDraft}
                            onChange={(e) => setLimitDraft(e.target.value)}
                            placeholder="Örn. 80"
                            aria-label="Özel karakter limiti"
                            className="w-full rounded-control border border-line bg-input px-2.5 py-1 text-[13px] tabular-nums text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="ui-transition shrink-0 rounded-control bg-accent px-2.5 py-1 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                          >
                            Uygula
                          </button>
                        </form>

                        {defaultMaxChars && (
                          <button
                            type="button"
                            onClick={() => {
                              onSetProjectDefaultMaxChars(undefined);
                              setLimitMenuOpen(false);
                            }}
                            className="ui-transition mt-2 w-full rounded-control border border-line bg-surface py-1 text-xs font-medium text-danger-fg hover:border-danger-border hover:bg-danger-soft"
                          >
                            Proje limitini kaldır
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onToggleFindOpen}
                    aria-expanded={findOpen}
                    title={`Bul & Değiştir${
                      findShortcut || findReplaceShortcut
                        ? ` (${[findShortcut, findReplaceShortcut].filter(Boolean).join(' / ')})`
                        : ''
                    }`}
                    className={`ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] font-medium ${
                      findOpen
                        ? 'bg-accent-soft font-semibold text-accent-fg'
                        : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                    }`}
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Bul / Değiştir</span>
                  </button>

                  {/* "Temizle" dropdown: Hedefleri Temizle / Projeyi Sıfırla */}
                  <div className="relative flex" ref={clearMenuRef}>
                    <button
                      type="button"
                      disabled={isBatchRunning}
                      onClick={() => setClearMenuOpen((v) => !v)}
                      aria-haspopup="menu"
                      aria-expanded={clearMenuOpen}
                      title="Hedefleri temizle veya projeyi sıfırla"
                      className={`ui-transition inline-flex items-center gap-1 rounded-r-control px-2.5 py-1.5 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
                        clearMenuOpen
                          ? 'bg-danger-soft text-danger-fg'
                          : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                      }`}
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Temizle</span>
                      <ChevronDown
                        className={`ui-transition h-3 w-3 ${
                          clearMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {clearMenuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 top-full z-30 mt-1.5 w-72 overflow-hidden rounded-card border border-line bg-elevated p-1.5 shadow-popover"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setClearMenuOpen(false);
                            onRequestClear('targets');
                          }}
                          className="ui-transition flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left hover:bg-subtle"
                        >
                          <Eraser className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-icon" />
                          <span>
                            <span className="block text-[13px] font-semibold text-fg">
                              Hedefleri Temizle
                            </span>
                            <span className="mt-0.5 block text-xs leading-snug text-fg-muted">
                              Kilitli olmayan hedefleri ve onay durumlarını siler;
                              kaynak metinler korunur.
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setClearMenuOpen(false);
                            onRequestClear('reset');
                          }}
                          className="ui-transition flex w-full items-start gap-2.5 rounded-control px-2.5 py-2 text-left hover:bg-danger-soft"
                        >
                          <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-icon" />
                          <span>
                            <span className="block text-[13px] font-semibold text-danger-fg">
                              Projeyi Sıfırla
                            </span>
                            <span className="mt-0.5 block text-xs leading-snug text-fg-muted">
                              Aktif sekmedeki tüm segmentleri (kaynak + hedef)
                              tamamen temizler.
                            </span>
                          </span>
                        </button>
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
                title="Hata Raporu / Çeviri Belleği (TM) panelini aç"
                aria-label="Sağ paneli aç"
                className="ui-transition inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-2.5 py-1.5 text-[13px] font-semibold text-accent-fg hover:bg-accent-soft-hover"
              >
                <PanelRightOpen className="h-3.5 w-3.5 text-accent-icon" />
                <span>QA / TM Paneli</span>
                {rightPanelBadgeCount !== undefined &&
                  rightPanelBadgeCount > 0 && (
                    <span className="text-xs font-semibold tabular-nums">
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-accent-border bg-accent-soft px-4 py-2.5 text-[13px]">
          <div className="flex flex-1 items-center gap-3">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-icon" />
            <div className="flex-1">
              <div className="flex items-center justify-between text-accent-fg">
                <span className="font-semibold">
                  Bağlamlı AI Ön Çeviri çalışıyor:{' '}
                  <span className="tabular-nums">
                    {batchProgress.current} / {batchProgress.total}
                  </span>{' '}
                  segment çevriliyor...
                </span>
                <span className="text-xs font-semibold tabular-nums text-accent-fg">
                  %
                  {Math.round(
                    (batchProgress.current / Math.max(1, batchProgress.total)) *
                      100
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-xs bg-muted">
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
            className="ui-transition inline-flex items-center gap-1 rounded-control border border-danger-border bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger-fg hover:bg-danger-soft-hover"
          >
            <StopCircle className="h-3.5 w-3.5" />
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
