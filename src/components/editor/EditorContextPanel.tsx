import { useMemo, type RefObject } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Info,
  Loader2,
  MessageSquare,
  PanelRightClose,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiProvider,
  ErrorSpanAnnotation,
  GlossaryTerm,
  LanguageCode,
  PendingAiSuggestion,
  ProjectMqmConfig,
  QaIssue,
  Segment,
  TmEntry,
  TmMatch,
} from '../../types/qa';
import type { LiveDocMatch } from '../../services/liveDocsService';
import type { ShortcutBindings } from '../../utils/shortcutProfiles';
import { normalizeForSearch } from '../../utils/textNorm';
import { QaReportPanel, type DictionaryScope } from '../QaReportPanel';
import type { TmMemoryLinksProps } from '../TmMemoryLinks';
import { TmPanel } from '../TmPanel';
import {
  SegmentImagesSection,
  type SegmentImagesProps,
} from './SegmentImagesSection';
import type { RightPanelTab } from './types';

export interface EditorContextPanelProps {
  activeTab: RightPanelTab;
  onTabChange: (tab: RightPanelTab) => void;
  onCollapse: () => void;
  // QA props
  segments: Segment[];
  qaIssues: QaIssue[];
  mqmConfig?: ProjectMqmConfig;
  onUpdateMqmConfig?: (next: ProjectMqmConfig) => void;
  errorSpans?: ErrorSpanAnnotation[];
  onDeleteErrorSpan?: (spanId: string) => void;
  hasRunQa: boolean;
  openQaCount: number;
  isAiLoading: boolean;
  aiError: string | null;
  aiProvider: AiProvider;
  localOnlyPolicy: boolean;
  isAiReady: boolean;
  preTranslate: { isReady: boolean; isBlockedByNda: boolean; usesDeepl: boolean };
  isAiEnabled: boolean;
  highlightedSegmentId: string | null;
  onSelectIssue: (issue: QaIssue) => void;
  onFocusSegment: (segmentId: string) => void;
  onApplyFix: (issue: QaIssue, customFix?: string) => void;
  onToggleIgnoreIssue?: (fingerprint: string) => void;
  isSpellingEnabled: boolean;
  onToggleSpelling: () => void;
  onAddToDictionary: (word: string, scope: DictionaryScope) => void;
  onExportMqmHtml: (filteredIssues?: QaIssue[]) => void;
  onExportCsv?: (filteredIssues?: QaIssue[]) => void;
  onExportXml?: (filteredIssues?: QaIssue[]) => void;
  onOpenAiSettings: () => void;
  onEnableAi: () => void;
  // Active segment AGT & Glossary props
  glossaryTerms?: GlossaryTerm[];
  translatingSegmentId?: string | null;
  onPreTranslateSegment?: (segmentId: string) => void;
  activePendingSuggestion?: PendingAiSuggestion | null;
  onAcceptPendingSuggestion?: (segmentId: string) => void;
  onDismissPendingSuggestion?: (segmentId: string) => void;
  // TM & Concordance props
  tmCount: number;
  tmMemories: TmMemoryLinksProps;
  activeSegment: Segment | null;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  shortcutBindings?: ShortcutBindings;
  fuzzyMatches: TmMatch[];
  isSearchingFuzzy: boolean;
  concordanceQuery: string;
  onConcordanceQueryChange: (q: string) => void;
  concordanceResults: TmEntry[];
  isSearchingConcordance: boolean;
  onApplyTmTarget: (targetText: string, label?: string) => void;
  onDeleteTmEntry: (id: number) => void;
  onImportTmxFile: (file: File) => void;
  onExportTmx: () => void;
  /** Screenshots of the active segment. */
  segmentImages?: Omit<SegmentImagesProps, 'segment' | 'segmentCount'>;
  liveDocs?: { matches: LiveDocMatch[]; concordance: LiveDocMatch[] };
  tmSearchInputRef: RefObject<HTMLInputElement | null>;
}

/**
 * Spatial-proximity sticky right cockpit panel with two tabs:
 * 1. `Bağlam` (default): live unified contextual stream for the active segment
 *    (matching Glossary terms + Fuzzy TM / Concordance + AGT AI suggestion +
 *    active-segment QA/notes).
 * 2. `Proje QA & MQM`: full project-wide Xbench 17 QA report & ISO 5060 / MQM 2.0
 *    dashboard (activated automatically when clicking `Denetle`).
 */
export function EditorContextPanel({
  activeTab,
  onTabChange,
  onCollapse,
  segments,
  qaIssues,
  mqmConfig,
  onUpdateMqmConfig,
  errorSpans = [],
  onDeleteErrorSpan,
  hasRunQa,
  openQaCount,
  isAiLoading,
  aiError,
  aiProvider,
  localOnlyPolicy,
  isAiReady,
  preTranslate,
  isAiEnabled,
  highlightedSegmentId,
  onSelectIssue,
  onFocusSegment,
  onApplyFix,
  onToggleIgnoreIssue,
  isSpellingEnabled,
  onToggleSpelling,
  onAddToDictionary,
  onExportMqmHtml,
  onExportCsv,
  onExportXml,
  onOpenAiSettings,
  onEnableAi,
  glossaryTerms = [],
  translatingSegmentId,
  onPreTranslateSegment,
  activePendingSuggestion,
  onAcceptPendingSuggestion,
  onDismissPendingSuggestion,
  tmCount,
  tmMemories,
  activeSegment,
  sourceLang,
  targetLang,
  shortcutBindings,
  fuzzyMatches,
  isSearchingFuzzy,
  concordanceQuery,
  onConcordanceQueryChange,
  concordanceResults,
  isSearchingConcordance,
  onApplyTmTarget,
  onDeleteTmEntry,
  onImportTmxFile,
  onExportTmx,
  segmentImages,
  liveDocs,
  tmSearchInputRef,
}: EditorContextPanelProps) {
  const effectiveSegment = activeSegment ?? segments[0] ?? null;

  // Prepared once per list: a shared termbase is too long to normalize on every key
  const searchableTerms = useMemo(
    () =>
      glossaryTerms.map((term) => ({
        term,
        source: normalizeForSearch(term.source, sourceLang),
        target: normalizeForSearch(term.target, targetLang),
      })),
    [glossaryTerms, sourceLang, targetLang]
  );

  // Read-only matching glossary terms for the active segment
  const matchedTerms = useMemo(() => {
    if (!effectiveSegment || searchableTerms.length === 0) return [];
    const srcNorm = normalizeForSearch(effectiveSegment.source, sourceLang);
    const tgtNorm = normalizeForSearch(effectiveSegment.target, targetLang);
    if (!srcNorm && !tgtNorm) return [];

    return searchableTerms
      .filter(
        ({ term, source, target }) =>
          (source.length > 0 && srcNorm.includes(source)) ||
          (term.forbidden && target.length > 0 && tgtNorm.includes(target))
      )
      .map(({ term }) => term);
  }, [effectiveSegment, searchableTerms, sourceLang, targetLang]);

  const activeSegmentIssues = useMemo(() => {
    if (!effectiveSegment) return [];
    return qaIssues.filter(
      (i) => i.segmentId === effectiveSegment.id && !i.ignored && !i.applied
    );
  }, [effectiveSegment, qaIssues]);

  const activeSegmentSpans = useMemo(() => {
    if (!effectiveSegment) return [];
    return errorSpans.filter((s) => s.segmentId === effectiveSegment.id);
  }, [effectiveSegment, errorSpans]);

  const isTranslatingActive = Boolean(
    effectiveSegment && translatingSegmentId === effectiveSegment.id
  );
  const contextBadgeCount = fuzzyMatches.length + matchedTerms.length;

  return (
    <div className="min-w-0">
      <aside className="flex flex-col overflow-hidden border-t border-line-subtle bg-subtle lg:sticky lg:top-[var(--hm-header-height)] lg:h-[calc(100vh-var(--hm-shell-offset))] lg:border-l lg:border-t-0">
        {/* Compact 36px Tab Header (aligns flush with 36px EditorToolbar) */}
        <div className="flex h-[var(--hm-toolbar-height)] shrink-0 items-stretch justify-between border-b border-line-subtle pl-4 pr-2">
          <div
            className="flex items-stretch gap-5"
            role="tablist"
            aria-label="Sağ panel sekmeleri"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'context'}
              onClick={() => onTabChange('context')}
              className="hm-tab"
            >
              <span>Bağlam</span>
              {contextBadgeCount > 0 && (
                <span className="font-normal tabular-nums text-fg-muted">
                  {contextBadgeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'qa'}
              onClick={() => onTabChange('qa')}
              className="hm-tab"
            >
              <span>Proje QA &amp; MQM</span>
              {hasRunQa && (
                <span
                  className={`tabular-nums ${
                    openQaCount > 0
                      ? 'font-semibold text-danger-fg'
                      : 'font-normal text-fg-muted'
                  }`}
                >
                  {openQaCount}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onCollapse}
            title="Yan paneli daralt — editörü tam genişliğe yay"
            aria-label="Hata Raporu / TM panelini daralt"
            className="hm-btn hm-btn-icon my-auto"
          >
            <PanelRightClose aria-hidden="true" />
          </button>
        </div>

        {activeTab === 'qa' ? (
          <QaReportPanel
            embedded
            segments={segments}
            issues={qaIssues}
            mqmConfig={mqmConfig}
            onUpdateMqmConfig={onUpdateMqmConfig}
            errorSpans={errorSpans}
            onDeleteErrorSpan={onDeleteErrorSpan}
            hasRunQa={hasRunQa}
            isAiLoading={isAiLoading}
            aiError={aiError}
            aiProvider={aiProvider}
            localOnlyPolicy={localOnlyPolicy}
            hasApiKey={isAiReady}
            isAiEnabled={isAiEnabled}
            highlightedSegmentId={highlightedSegmentId}
            onSelectIssue={onSelectIssue}
            onFocusSegment={onFocusSegment}
            onApplyFix={onApplyFix}
            onToggleIgnoreIssue={onToggleIgnoreIssue}
            targetLang={targetLang}
            isSpellingEnabled={isSpellingEnabled}
            onToggleSpelling={onToggleSpelling}
            onAddToDictionary={onAddToDictionary}
            onExportMqmHtml={onExportMqmHtml}
            onExportCsv={onExportCsv}
            onExportXml={onExportXml}
            onOpenSettings={onOpenAiSettings}
            onEnableAi={onEnableAi}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1">
            {/* 1. Active Segment Context: Glossary Terms */}
            {effectiveSegment && matchedTerms.length > 0 && (
              <section aria-label="Eşleşen sözlükçe terimleri" className="px-4 py-2">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-meta font-medium text-fg-muted">
                    Sözlükçe
                  </span>
                  <span className="text-meta tabular-nums text-fg-subtle">
                    {matchedTerms.length} terim
                  </span>
                </div>
                <div className="space-y-0.5">
                  {matchedTerms.map((term) => (
                    <div
                      key={term.id}
                      className={`flex items-baseline justify-between gap-3 py-0.5 text-ui ${
                        term.forbidden ? 'text-danger-fg' : 'text-fg'
                      }`}
                    >
                      <div className="min-w-0 flex-1 truncate">
                        {term.forbidden ? (
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Yasaklı: {term.target}</span>
                          </span>
                        ) : (
                          <>
                            <span className="text-fg-muted">{term.source}</span>
                            <span className="mx-1 text-fg-subtle" aria-hidden="true">
                              →
                            </span>
                            <span className="font-medium text-fg">
                              {term.target}
                            </span>
                          </>
                        )}
                      </div>
                      <span
                        className="max-w-[45%] shrink-0 truncate text-meta text-fg-subtle"
                        title={[term.termbase, term.domain].filter(Boolean).join(' · ')}
                      >
                        {[term.termbase, term.domain].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {effectiveSegment && segmentImages && (
              <SegmentImagesSection
                segment={effectiveSegment}
                segmentCount={segments.length}
                {...segmentImages}
              />
            )}

            {/* 2. Contextual AI Suggestion (AGT) */}
            <section aria-label="Bağlamlı AI önerisi" className="px-4 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-meta font-medium text-fg-muted">
                  Bağlamlı AI
                </span>
                {activePendingSuggestion && effectiveSegment ? (
                  <div className="flex items-center gap-1">
                    {onAcceptPendingSuggestion && (
                      <button
                        type="button"
                        onClick={() =>
                          onAcceptPendingSuggestion(effectiveSegment.id)
                        }
                        className="hm-btn hm-btn-primary hm-btn-sm"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Uygula
                      </button>
                    )}
                    {onDismissPendingSuggestion && (
                      <button
                        type="button"
                        onClick={() =>
                          onDismissPendingSuggestion(effectiveSegment.id)
                        }
                        aria-label="Öneriyi kapat"
                        className="hm-btn hm-btn-icon hm-btn-sm"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ) : effectiveSegment && onPreTranslateSegment ? (
                  <button
                    type="button"
                    disabled={
                      Boolean(effectiveSegment.locked) ||
                      isTranslatingActive ||
                      preTranslate.isBlockedByNda ||
                      !preTranslate.isReady ||
                      !effectiveSegment.source.trim()
                    }
                    onClick={() => onPreTranslateSegment(effectiveSegment.id)}
                    className="hm-btn hm-btn-accent hm-btn-sm"
                  >
                    {isTranslatingActive ? (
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
                    <span>{isTranslatingActive ? 'Üretiliyor...' : 'Öneri Al'}</span>
                  </button>
                ) : null}
              </div>

              {activePendingSuggestion ? (
                <div className="mt-1 rounded-control bg-accent-soft px-2.5 py-2">
                  <p className="text-body text-fg">
                    {activePendingSuggestion.translation}
                  </p>
                  {!preTranslate.usesDeepl && (
                    <p className="mt-1 text-meta tabular-nums text-fg-muted">
                      {activePendingSuggestion.tmMatchCount} TM ·{' '}
                      {activePendingSuggestion.glossaryTermCount} terim
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-0.5 text-meta text-fg-subtle">
                  {preTranslate.isBlockedByNda ? (
                    'NDA modu aktif — yalnızca yerel LLM kullanılabilir.'
                  ) : !preTranslate.isReady ? (
                    <>
                      Öneri almak için{' '}
                      <button
                        type="button"
                        onClick={onOpenAiSettings}
                        className="hm-link"
                      >
                        AI &amp; API bağlantısını
                      </button>{' '}
                      yapılandırın.
                    </>
                  ) : effectiveSegment ? (
                    `${preTranslate.usesDeepl ? 'DeepL’den' : 'TM ve sözlükçe bağlamıyla'} öneri almak için "${shortcutBindings?.ai_translate || 'Alt+Enter'}" kısayolunu kullanın.`
                  ) : (
                    'Bir segment seçildiğinde öneri burada görünür.'
                  )}
                </p>
              )}
            </section>

            {/* 3. Active Segment QA Alerts & Notes (zero-bloat quiet single-line when clean) */}
            <section aria-label="Aktif segment QA ve notlar" className="px-4 py-2">
              {!effectiveSegment ? (
                <p className="text-meta text-fg-subtle">
                  Aktif segment yok.
                </p>
              ) : activeSegmentIssues.length === 0 &&
                activeSegmentSpans.length === 0 &&
                !effectiveSegment.comment?.trim() &&
                !effectiveSegment.meta?.poDeveloperComment &&
                !effectiveSegment.meta?.resxComment ? (
                <div className="flex items-center justify-between gap-2 text-meta text-fg-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2
                      className="h-3.5 w-3.5 shrink-0 text-success-icon"
                      aria-hidden="true"
                    />
                    <span>
                      Segment #{effectiveSegment.index}: açık QA uyarısı yok
                    </span>
                  </span>
                  {hasRunQa && openQaCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onTabChange('qa')}
                      className="hm-link shrink-0"
                    >
                      Proje ({openQaCount})
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-meta font-medium text-fg-muted">
                      Aktif segment QA ve notlar
                    </span>
                    {activeSegmentIssues.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onTabChange('qa')}
                        className="hm-link text-meta"
                      >
                        Tüm rapor
                      </button>
                    )}
                  </div>

                  {effectiveSegment.comment?.trim() && (
                    <div className="flex items-start gap-1.5 text-ui text-fg-secondary">
                      <MessageSquare
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-muted"
                        aria-hidden="true"
                      />
                      <span className="leading-snug">{effectiveSegment.comment}</span>
                    </div>
                  )}

                  {effectiveSegment.meta?.poDeveloperComment && (
                    <div className="text-meta leading-relaxed text-fg-secondary">
                      <strong className="font-semibold">Geliştirici notu:</strong>{' '}
                      {effectiveSegment.meta.poDeveloperComment}
                    </div>
                  )}

                  {effectiveSegment.meta?.resxComment && (
                    <div className="text-meta leading-relaxed text-fg-secondary">
                      <strong className="font-semibold">RESX bağlam notu:</strong>{' '}
                      {effectiveSegment.meta.resxComment}
                    </div>
                  )}

                  {activeSegmentIssues.map((issue) => (
                    <div
                      key={issue.id}
                      className="py-1"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-ui font-medium text-fg">
                          {issue.severity === 'critical' ? (
                            <AlertCircle
                              className="h-3.5 w-3.5 shrink-0 text-danger-icon"
                              aria-hidden="true"
                            />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle
                              className="h-3.5 w-3.5 shrink-0 text-warning-icon"
                              aria-hidden="true"
                            />
                          ) : (
                            <Info
                              className="h-3.5 w-3.5 shrink-0 text-info-icon"
                              aria-hidden="true"
                            />
                          )}
                          <span>{issue.title}</span>
                        </span>
                        {issue.suggestedFix && (
                          <button
                            type="button"
                            onClick={() => onApplyFix(issue)}
                            className="hm-btn hm-btn-tonal hm-btn-sm shrink-0"
                          >
                            <Wand2 className="h-2.5 w-2.5" aria-hidden="true" />
                            Uygula
                          </button>
                        )}
                      </div>
                      <p className="mt-0.5 pl-5 text-meta leading-relaxed text-fg-muted">
                        {issue.description}
                      </p>
                    </div>
                  ))}

                  {activeSegmentSpans.map((span) => (
                    <div
                      key={span.id}
                      className="flex items-center justify-between gap-2 py-0.5 text-meta text-warning-fg"
                    >
                      <span className="min-w-0 truncate">
                        <strong className="font-semibold">
                          LQA ({span.severity}):
                        </strong>{' '}
                        &ldquo;{span.selectedText}&rdquo;
                        {span.note ? ` — ${span.note}` : ''}
                      </span>
                      {onDeleteErrorSpan && (
                        <button
                          type="button"
                          onClick={() => onDeleteErrorSpan(span.id)}
                          aria-label="Error span işaretini sil"
                          className="shrink-0 rounded-xs p-0.5 hover:bg-surface/60"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 4. Translation Memory (Fuzzy Matches + Concordance Search) */}
            <div className="mt-1 flex min-h-[260px] flex-1 flex-col border-t border-line-subtle">
              <TmPanel
                tmCount={tmCount}
                tmMemories={tmMemories}
                activeSegment={effectiveSegment}
                sourceLang={sourceLang}
                targetLang={targetLang}
                shortcutBindings={shortcutBindings}
                fuzzyMatches={fuzzyMatches}
                isSearchingFuzzy={isSearchingFuzzy}
                concordanceQuery={concordanceQuery}
                onConcordanceQueryChange={onConcordanceQueryChange}
                concordanceResults={concordanceResults}
                isSearchingConcordance={isSearchingConcordance}
                onApplyTmTarget={onApplyTmTarget}
                onDeleteTmEntry={onDeleteTmEntry}
                onImportTmxFile={onImportTmxFile}
                onExportTmx={onExportTmx}
                liveDocs={liveDocs}
                searchInputRef={tmSearchInputRef}
              />
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
