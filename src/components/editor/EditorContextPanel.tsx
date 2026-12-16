import type { RefObject } from 'react';
import { Bot, Check, Database, PanelRightClose, ShieldAlert, X } from 'lucide-react';
import type {
  AiProvider,
  ErrorSpanAnnotation,
  LanguageCode,
  PendingAiSuggestion,
  ProjectMqmConfig,
  QaIssue,
  Segment,
  TmEntry,
  TmMatch,
} from '../../types/qa';
import { QaReportPanel } from '../QaReportPanel';
import { TmPanel } from '../TmPanel';
import type { ShortcutBindings } from '../../utils/shortcutProfiles';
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
  // Pending AGT ghost suggestion for active segment (optional side-panel view)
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
 * Sticky right-hand contextual sidebar hosting the QA Report (`QaReportPanel`)
 * and Translation Memory / Concordance (`TmPanel`) tabs with a collapse toggle.
 */
export function EditorContextPanel({
  activeTab,
  onTabChange,
  onCollapse,
  segments,
  qaIssues,
  mqmConfig,
  onUpdateMqmConfig,
  errorSpans,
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
  return (
    <div className="min-w-0">
      <aside className="flex flex-col overflow-hidden rounded-card border border-line-subtle bg-surface shadow-card lg:sticky lg:top-[78px] lg:max-h-[calc(100vh-96px)]">
        <div className="flex items-center gap-1 border-b border-line-subtle bg-subtle p-1.5">
          <div
            className="grid flex-1 grid-cols-2 gap-1"
            role="tablist"
            aria-label="Sağ panel sekmeleri"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'qa'}
              onClick={() => onTabChange('qa')}
              className={`flex items-center justify-center gap-1.5 rounded-control px-2 py-2 text-[13px] font-semibold transition ${
                activeTab === 'qa'
                  ? 'bg-surface text-fg shadow-xs ring-1 ring-line'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-accent-icon" />
              <span className="truncate">Hata Raporu</span>
              {hasRunQa && (
                <span className="rounded-badge bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
                  {openQaCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tm'}
              onClick={() => onTabChange('tm')}
              className={`flex items-center justify-center gap-1.5 rounded-control px-2 py-2 text-[13px] font-semibold transition ${
                activeTab === 'tm'
                  ? 'bg-surface text-fg shadow-xs ring-1 ring-line'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              <Database className="h-3.5 w-3.5 shrink-0 text-success-icon" />
              <span className="truncate">TM</span>
              {fuzzyMatches.length > 0 ? (
                <span className="rounded-badge bg-success-soft px-1.5 py-0.5 text-xs font-semibold tabular-nums text-success-fg">
                  {fuzzyMatches.length}
                </span>
              ) : (
                <span className="rounded-badge bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-fg-muted">
                  {tmCount}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onCollapse}
            title="Yan paneli daralt — editörü tam genişliğe yay"
            aria-label="Hata Raporu / TM panelini daralt"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-transparent text-fg-muted transition hover:border-line hover:bg-surface hover:text-fg"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        </div>

        {/* Optional Side-Panel AGT Suggestion Card (anti-MT-speak ghost mode) */}
        {activePendingSuggestion && activeSegment && (
          <div className="border-b border-ai-border bg-ai-soft/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ai-fg">
                <Bot className="h-3.5 w-3.5 text-ai-icon" />
                AGT Önerisi (#{activeSegment.index})
              </span>
              <div className="flex items-center gap-1">
                {onAcceptPendingSuggestion && (
                  <button
                    type="button"
                    onClick={() => onAcceptPendingSuggestion(activeSegment.id)}
                    className="inline-flex items-center gap-1 rounded-xs bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                  >
                    <Check className="h-3 w-3" />
                    Uygula
                  </button>
                )}
                {onDismissPendingSuggestion && (
                  <button
                    type="button"
                    onClick={() => onDismissPendingSuggestion(activeSegment.id)}
                    aria-label="Öneriyi kapat"
                    className="rounded-xs p-0.5 text-fg-muted hover:bg-surface hover:text-fg"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1.5 rounded-control border border-ai-border/70 bg-surface p-2 text-[13px] leading-relaxed text-fg">
              {activePendingSuggestion.translation}
            </p>
            <p className="mt-1 text-[11px] text-fg-muted">
              {activePendingSuggestion.tmMatchCount} TM •{' '}
              {activePendingSuggestion.glossaryTermCount} sözlükçe terimi ile
              üretildi
            </p>
          </div>
        )}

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
          <TmPanel
            tmCount={tmCount}
            activeSegment={activeSegment}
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
        )}
      </aside>
    </div>
  );
}
