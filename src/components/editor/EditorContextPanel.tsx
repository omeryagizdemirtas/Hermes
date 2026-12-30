import { useMemo, type RefObject } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Info,
  Layers,
  Loader2,
  MessageSquare,
  PanelRightClose,
  ShieldAlert,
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
import type { ShortcutBindings } from '../../utils/shortcutProfiles';
import { normalizeForSearch } from '../../utils/textNorm';
import { QaReportPanel } from '../QaReportPanel';
import { TmPanel } from '../TmPanel';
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
  isAiEnabled: boolean;
  highlightedSegmentId: string | null;
  onSelectIssue: (issue: QaIssue) => void;
  onFocusSegment: (segmentId: string) => void;
  onApplyFix: (issue: QaIssue, customFix?: string) => void;
  onToggleIgnoreIssue?: (fingerprint: string) => void;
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
  isAiEnabled,
  highlightedSegmentId,
  onSelectIssue,
  onFocusSegment,
  onApplyFix,
  onToggleIgnoreIssue,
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
  tmSearchInputRef,
}: EditorContextPanelProps) {
  const effectiveSegment = activeSegment ?? segments[0] ?? null;

  // Read-only matching glossary terms for the active segment
  const matchedTerms = useMemo(() => {
    if (!effectiveSegment || glossaryTerms.length === 0) return [];
    const srcNorm = normalizeForSearch(effectiveSegment.source, sourceLang);
    const tgtNorm = normalizeForSearch(effectiveSegment.target, targetLang);
    if (!srcNorm && !tgtNorm) return [];

    return glossaryTerms.filter((term) => {
      if (term.forbidden) {
        const forbTarget = normalizeForSearch(term.target, targetLang);
        const forbSource = term.source
          ? normalizeForSearch(term.source, sourceLang)
          : '';
        return (
          (forbTarget.length > 0 && tgtNorm.includes(forbTarget)) ||
          (forbSource.length > 0 && srcNorm.includes(forbSource))
        );
      }
      const termSrc = normalizeForSearch(term.source, sourceLang);
      return termSrc.length > 0 && srcNorm.includes(termSrc);
    });
  }, [effectiveSegment, glossaryTerms, sourceLang, targetLang]);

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

  const isCloudBlockedByNda = localOnlyPolicy && aiProvider === 'gemini';
  const isTranslatingActive = Boolean(
    effectiveSegment && translatingSegmentId === effectiveSegment.id
  );
  const contextBadgeCount = fuzzyMatches.length + matchedTerms.length;

  return (
    <div className="min-w-0">
      <aside className="flex flex-col overflow-hidden border-t border-line-subtle bg-surface lg:sticky lg:top-[var(--hm-header-height)] lg:h-[calc(100vh-var(--hm-shell-offset))] lg:border-l lg:border-t-0">
        {/* Compact 36px Tab Header (aligns flush with 36px EditorToolbar) */}
        <div className="flex h-9 shrink-0 items-stretch border-b border-line-subtle bg-surface px-1.5">
          <div
            className="flex flex-1 items-stretch gap-1"
            role="tablist"
            aria-label="Sağ panel sekmeleri"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'context'}
              onClick={() => onTabChange('context')}
              className={`ui-transition relative flex flex-1 items-center justify-center gap-1.5 px-2 text-meta ${
                activeTab === 'context'
                  ? 'font-semibold text-fg'
                  : 'font-medium text-fg-muted hover:text-fg'
              }`}
            >
              <Layers
                aria-hidden="true"
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeTab === 'context' ? 'text-accent-icon' : 'text-fg-subtle'
                }`}
              />
              <span className="truncate">Bağlam</span>
              {contextBadgeCount > 0 && (
                <span className="text-micro font-semibold tabular-nums text-success-fg">
                  {contextBadgeCount}
                </span>
              )}
              {activeTab === 'context' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-[2px] bg-accent"
                />
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'qa'}
              onClick={() => onTabChange('qa')}
              className={`ui-transition relative flex flex-1 items-center justify-center gap-1.5 px-2 text-meta ${
                activeTab === 'qa'
                  ? 'font-semibold text-fg'
                  : 'font-medium text-fg-muted hover:text-fg'
              }`}
            >
              <ShieldAlert
                aria-hidden="true"
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeTab === 'qa' ? 'text-accent-icon' : 'text-fg-subtle'
                }`}
              />
              <span className="truncate">Proje QA &amp; MQM</span>
              {hasRunQa && (
                <span
                  className={`text-micro font-semibold tabular-nums ${
                    openQaCount > 0 ? 'text-danger-fg' : 'text-success-fg'
                  }`}
                >
                  {openQaCount}
                </span>
              )}
              {activeTab === 'qa' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-[2px] bg-accent"
                />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onCollapse}
            title="Yan paneli daralt — editörü tam genişliğe yay"
            aria-label="Hata Raporu / TM panelini daralt"
            className="ui-transition my-auto ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-subtle hover:text-fg"
          >
            <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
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
            onExportMqmHtml={onExportMqmHtml}
            onExportCsv={onExportCsv}
            onExportXml={onExportXml}
            onOpenSettings={onOpenAiSettings}
            onEnableAi={onEnableAi}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto divide-y divide-line-subtle">
            {/* 1. Active Segment Context: Glossary Terms */}
            {effectiveSegment && matchedTerms.length > 0 && (
              <section aria-label="Eşleşen sözlükçe terimleri" className="px-3 py-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-micro font-semibold tracking-[0.02em] text-fg-muted">
                    <BookOpen className="h-3 w-3 text-accent-icon" aria-hidden="true" />
                    Sözlükçe (#{effectiveSegment.index})
                  </span>
                  <span className="text-micro tabular-nums text-fg-subtle">
                    {matchedTerms.length} terim
                  </span>
                </div>
                <div className="space-y-1">
                  {matchedTerms.map((term) => (
                    <div
                      key={term.id}
                      className={`flex items-center justify-between gap-2 rounded-control border px-2 py-1 text-meta ${
                        term.forbidden
                          ? 'border-danger-border bg-danger-soft/70 text-danger-fg'
                          : 'border-line-subtle bg-subtle/60 text-fg'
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
                            <span className="font-semibold text-accent-fg">
                              {term.target}
                            </span>
                          </>
                        )}
                      </div>
                      {term.domain && (
                        <span className="shrink-0 rounded-xs bg-surface px-1 py-0 text-[10px] font-medium text-fg-subtle">
                          {term.domain}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 2. Contextual AI Suggestion (AGT) */}
            <section aria-label="Bağlamlı AI önerisi" className="px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-micro font-semibold tracking-[0.02em] text-fg-muted">
                  <Bot className="h-3 w-3 text-accent-icon" aria-hidden="true" />
                  Bağlamlı AI (AGT)
                  {effectiveSegment ? ` · #${effectiveSegment.index}` : ''}
                </span>
                {activePendingSuggestion && effectiveSegment ? (
                  <div className="flex items-center gap-1">
                    {onAcceptPendingSuggestion && (
                      <button
                        type="button"
                        onClick={() =>
                          onAcceptPendingSuggestion(effectiveSegment.id)
                        }
                        className="ui-transition inline-flex h-6 items-center gap-1 rounded-xs bg-accent px-2 text-micro font-semibold text-on-accent hover:bg-accent-hover"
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
                        className="ui-transition rounded-xs p-0.5 text-fg-muted hover:bg-subtle hover:text-fg"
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
                      isCloudBlockedByNda ||
                      !isAiReady ||
                      !effectiveSegment.source.trim()
                    }
                    onClick={() => onPreTranslateSegment(effectiveSegment.id)}
                    className="ui-transition inline-flex h-6 items-center gap-1 rounded-control border border-line bg-surface px-2 text-micro font-semibold text-accent-fg hover:border-accent-border hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isTranslatingActive ? (
                      <Loader2
                        className="h-3 w-3 animate-spin text-accent-icon"
                        aria-hidden="true"
                      />
                    ) : (
                      <Sparkles
                        className="h-3 w-3 text-accent-icon"
                        aria-hidden="true"
                      />
                    )}
                    <span>{isTranslatingActive ? 'Üretiliyor...' : 'Öneri Al'}</span>
                  </button>
                ) : null}
              </div>

              {activePendingSuggestion ? (
                <div className="mt-1.5 rounded-control border border-accent-border bg-accent-soft/60 px-2.5 py-2">
                  <p className="text-meta leading-relaxed text-fg">
                    {activePendingSuggestion.translation}
                  </p>
                  <p className="mt-1 text-micro tabular-nums text-fg-muted">
                    {activePendingSuggestion.tmMatchCount} TM ·{' '}
                    {activePendingSuggestion.glossaryTermCount} terim
                  </p>
                </div>
              ) : (
                <p className="mt-1 text-micro text-fg-subtle">
                  {isCloudBlockedByNda ? (
                    'NDA modu aktif — yalnızca yerel LLM kullanılabilir.'
                  ) : !isAiReady ? (
                    <>
                      AGT önerileri için{' '}
                      <button
                        type="button"
                        onClick={onOpenAiSettings}
                        className="font-semibold text-accent-fg hover:underline"
                      >
                        AI &amp; API bağlantısını
                      </button>{' '}
                      yapılandırın.
                    </>
                  ) : effectiveSegment ? (
                    `TM ve sözlükçe bağlamıyla öneri almak için "${shortcutBindings?.ai_translate || 'Alt+Enter'}" kısayolunu kullanın.`
                  ) : (
                    'Bir segment seçildiğinde bağlamlı AGT önerisi burada görünür.'
                  )}
                </p>
              )}
            </section>

            {/* 3. Active Segment QA Alerts & Notes (zero-bloat quiet single-line when clean) */}
            <section aria-label="Aktif segment QA ve notlar" className="px-3 py-2">
              {!effectiveSegment ? (
                <p className="text-micro text-fg-subtle">
                  Aktif segment yok.
                </p>
              ) : activeSegmentIssues.length === 0 &&
                activeSegmentSpans.length === 0 &&
                !effectiveSegment.comment?.trim() &&
                !effectiveSegment.meta?.poDeveloperComment &&
                !effectiveSegment.meta?.resxComment ? (
                <div className="flex items-center justify-between gap-2 text-micro text-fg-muted">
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
                      className="shrink-0 font-semibold text-accent-fg hover:underline"
                    >
                      Proje ({openQaCount})
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-micro font-semibold tracking-[0.02em] text-fg-muted">
                      Segment #{effectiveSegment.index} QA &amp; Notlar
                    </span>
                    {activeSegmentIssues.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onTabChange('qa')}
                        className="text-micro font-semibold text-accent-fg hover:underline"
                      >
                        Tüm rapor
                      </button>
                    )}
                  </div>

                  {effectiveSegment.comment?.trim() && (
                    <div className="flex items-start gap-1.5 rounded-control border border-ai-border bg-ai-soft/50 px-2 py-1.5 text-micro text-fg">
                      <MessageSquare
                        className="mt-0.5 h-3 w-3 shrink-0 text-ai-icon"
                        aria-hidden="true"
                      />
                      <span className="leading-snug">{effectiveSegment.comment}</span>
                    </div>
                  )}

                  {effectiveSegment.meta?.poDeveloperComment && (
                    <div className="rounded-control border border-info-border bg-info-soft/50 px-2 py-1.5 text-micro text-info-fg">
                      <strong className="font-semibold">Geliştirici notu:</strong>{' '}
                      {effectiveSegment.meta.poDeveloperComment}
                    </div>
                  )}

                  {effectiveSegment.meta?.resxComment && (
                    <div className="rounded-control border border-info-border bg-info-soft/50 px-2 py-1.5 text-micro text-info-fg">
                      <strong className="font-semibold">RESX bağlam notu:</strong>{' '}
                      {effectiveSegment.meta.resxComment}
                    </div>
                  )}

                  {activeSegmentIssues.map((issue) => (
                    <div
                      key={issue.id}
                      className={`rounded-control border-l-2 bg-subtle/60 px-2.5 py-1.5 text-micro ${
                        issue.severity === 'critical'
                          ? 'border-l-danger-bar'
                          : issue.severity === 'warning'
                            ? 'border-l-warning-bar'
                            : 'border-l-info-bar'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 font-semibold text-fg">
                          {issue.severity === 'critical' ? (
                            <AlertCircle
                              className="h-3 w-3 shrink-0 text-danger-icon"
                              aria-hidden="true"
                            />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle
                              className="h-3 w-3 shrink-0 text-warning-icon"
                              aria-hidden="true"
                            />
                          ) : (
                            <Info
                              className="h-3 w-3 shrink-0 text-info-icon"
                              aria-hidden="true"
                            />
                          )}
                          <span>{issue.title}</span>
                        </span>
                        {issue.suggestedFix && (
                          <button
                            type="button"
                            onClick={() => onApplyFix(issue)}
                            className="ui-transition inline-flex shrink-0 items-center gap-0.5 rounded-xs bg-success-solid px-1.5 py-0.5 text-[10px] font-semibold text-success-on-solid hover:bg-success-solid-hover"
                          >
                            <Wand2 className="h-2.5 w-2.5" aria-hidden="true" />
                            Uygula
                          </button>
                        )}
                      </div>
                      <p className="mt-0.5 leading-snug text-fg-muted">
                        {issue.description}
                      </p>
                    </div>
                  ))}

                  {activeSegmentSpans.map((span) => (
                    <div
                      key={span.id}
                      className="flex items-center justify-between gap-2 rounded-control border border-warning-border bg-warning-soft/50 px-2 py-1 text-micro text-warning-fg"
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
            <div className="flex min-h-[260px] flex-1 flex-col">
              <TmPanel
                tmCount={tmCount}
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
                searchInputRef={tmSearchInputRef}
              />
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
