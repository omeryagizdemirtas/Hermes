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
      <aside className="flex flex-col overflow-hidden border-t border-line-subtle bg-surface lg:sticky lg:top-[var(--lg-shell-offset)] lg:h-[calc(100vh-var(--lg-shell-offset))] lg:border-l lg:border-t-0">
        <div className="flex h-[45px] shrink-0 items-stretch border-b border-line-subtle bg-surface px-2">
          <div
            className="flex flex-1 items-stretch gap-1"
            role="tablist"
            aria-label="Sağ panel sekmeleri"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'qa'}
              onClick={() => onTabChange('qa')}
              className={`ui-transition relative flex flex-1 items-center justify-center gap-1.5 px-2 text-[13px] ${
                activeTab === 'qa'
                  ? 'font-semibold text-fg'
                  : 'font-medium text-fg-muted hover:text-fg'
              }`}
            >
              <ShieldAlert
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeTab === 'qa' ? 'text-accent-icon' : 'text-fg-subtle'
                }`}
              />
              <span className="truncate">Hata Raporu</span>
              {hasRunQa && (
                <span className="text-xs font-semibold tabular-nums text-fg-muted">
                  {openQaCount}
                </span>
              )}
              {activeTab === 'qa' && (
                <span className="absolute inset-x-2 bottom-0 h-[2px] bg-accent" />
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tm'}
              onClick={() => onTabChange('tm')}
              className={`ui-transition relative flex flex-1 items-center justify-center gap-1.5 px-2 text-[13px] ${
                activeTab === 'tm'
                  ? 'font-semibold text-fg'
                  : 'font-medium text-fg-muted hover:text-fg'
              }`}
            >
              <Database
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeTab === 'tm' ? 'text-accent-icon' : 'text-fg-subtle'
                }`}
              />
              <span className="truncate">TM</span>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  fuzzyMatches.length > 0 ? 'text-success-fg' : 'text-fg-muted'
                }`}
              >
                {fuzzyMatches.length > 0 ? fuzzyMatches.length : tmCount}
              </span>
              {activeTab === 'tm' && (
                <span className="absolute inset-x-2 bottom-0 h-[2px] bg-accent" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onCollapse}
            title="Yan paneli daralt — editörü tam genişliğe yay"
            aria-label="Hata Raporu / TM panelini daralt"
            className="ui-transition my-auto ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-subtle hover:text-fg"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        </div>

        {/* Optional Side-Panel AGT Suggestion Strip */}
        {activePendingSuggestion && activeSegment && (
          <div className="border-b border-accent-border bg-accent-soft/60 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-accent-fg">
                <Bot className="h-3.5 w-3.5 text-accent-icon" />
                AGT önerisi (#{activeSegment.index})
              </span>
              <div className="flex items-center gap-1">
                {onAcceptPendingSuggestion && (
                  <button
                    type="button"
                    onClick={() => onAcceptPendingSuggestion(activeSegment.id)}
                    className="ui-transition inline-flex items-center gap-1 rounded-xs bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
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
                    className="ui-transition rounded-xs p-0.5 text-fg-muted hover:bg-surface hover:text-fg"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1.5 border-l-2 border-accent pl-2.5 text-[13px] leading-relaxed text-fg">
              {activePendingSuggestion.translation}
            </p>
            <p className="mt-1 text-xs tabular-nums text-fg-muted">
              {activePendingSuggestion.tmMatchCount} TM ·{' '}
              {activePendingSuggestion.glossaryTermCount} terim ile üretildi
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
