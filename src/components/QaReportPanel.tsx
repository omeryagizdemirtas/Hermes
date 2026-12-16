import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Award,
  Check,
  CheckCircle2,
  Cpu,
  Info,
  Loader2,
  Printer,
  Settings,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  SEVERITY_LABELS,
  type AiProvider,
  type QaIssue,
  type Segment,
  type Severity,
} from '../types/qa';
import { calculateMqmScore } from '../utils/mqmUtils';

type ReportScopeFilter = 'all' | 'deterministic' | 'inconsistency' | 'ai';

interface QaReportPanelProps {
  segments: Segment[];
  issues: QaIssue[];
  hasRunQa: boolean;
  isAiLoading: boolean;
  aiError: string | null;
  aiProvider?: AiProvider;
  localOnlyPolicy?: boolean;
  hasApiKey: boolean;
  isAiEnabled?: boolean;
  highlightedSegmentId: string | null;
  onSelectIssue: (issue: QaIssue) => void;
  onFocusSegment: (segmentId: string) => void;
  onApplyFix: (issue: QaIssue, customFix?: string) => void;
  onExportMqmHtml: () => void;
  onOpenSettings: () => void;
  onEnableAi?: () => void;
  embedded?: boolean;
}

function isInconsistencyIssue(issue: QaIssue): boolean {
  return (
    issue.category === 'source_to_target_inconsistency' ||
    issue.category === 'target_to_source_inconsistency'
  );
}

const SEVERITY_STYLES: Record<
  Severity,
  {
    badge: string;
    border: string;
    icon: typeof AlertCircle;
  }
> = {
  critical: {
    badge: 'border-danger-border bg-danger-soft text-danger-fg',
    border: 'border-l-danger-bar',
    icon: AlertCircle,
  },
  warning: {
    badge: 'border-warning-border bg-warning-soft text-warning-fg',
    border: 'border-l-warning-bar',
    icon: AlertTriangle,
  },
  suggestion: {
    badge: 'border-info-border bg-info-soft text-info-fg',
    border: 'border-l-info-bar',
    icon: Info,
  },
};

export function QaReportPanel({
  segments,
  issues,
  hasRunQa,
  isAiLoading,
  aiError,
  aiProvider = 'gemini',
  localOnlyPolicy = false,
  hasApiKey,
  isAiEnabled = true,
  highlightedSegmentId,
  onSelectIssue,
  onFocusSegment,
  onApplyFix,
  onExportMqmHtml,
  onOpenSettings,
  onEnableAi,
  embedded = false,
}: QaReportPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');
  const [scopeFilter, setScopeFilter] = useState<ReportScopeFilter>('all');

  const mqm = useMemo(
    () => calculateMqmScore(segments, issues),
    [segments, issues]
  );

  const counts = useMemo(() => {
    const result = {
      total: 0,
      critical: 0,
      warning: 0,
      suggestion: 0,
      inconsistency: 0,
      applied: 0,
    };
    for (const issue of issues) {
      if (issue.applied) {
        result.applied++;
      } else {
        result.total++;
        result[issue.severity]++;
        if (isInconsistencyIssue(issue)) {
          result.inconsistency++;
        }
      }
    }
    return result;
  }, [issues]);

  const filteredIssues = useMemo(() => {
    const severityOrder: Record<Severity, number> = {
      critical: 0,
      warning: 1,
      suggestion: 2,
    };

    return issues
      .filter((issue) => {
        if (severityFilter !== 'all' && issue.severity !== severityFilter) {
          return false;
        }
        if (scopeFilter === 'inconsistency' && !isInconsistencyIssue(issue)) {
          return false;
        }
        if (scopeFilter === 'deterministic' && issue.engine !== 'deterministic') {
          return false;
        }
        if (scopeFilter === 'ai' && issue.engine !== 'ai') {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.applied) !== Boolean(b.applied)) {
          return a.applied ? 1 : -1;
        }
        if (severityOrder[a.severity] !== severityOrder[b.severity]) {
          return severityOrder[a.severity] - severityOrder[b.severity];
        }
        return a.segmentIndex - b.segmentIndex;
      });
  }, [issues, severityFilter, scopeFilter]);

  return (
    <div
      className={
        embedded
          ? 'flex min-h-0 flex-1 flex-col'
          : 'flex flex-col overflow-hidden rounded-card border border-line-subtle bg-surface shadow-card lg:sticky lg:top-[78px] lg:max-h-[calc(100vh-96px)]'
      }
    >
      {/* Panel Header */}
      <div className="border-b border-line-subtle p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-accent-icon" />
            <h2 className="font-heading text-[15px] font-semibold text-fg">
              Hata Raporu
            </h2>
          </div>
          {hasRunQa && (
            <span className="rounded-badge border border-line-subtle bg-subtle px-2.5 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
              {counts.total} açık bulgu
            </span>
          )}
        </div>

        {/* MQM Quality Score Card */}
        {hasRunQa && (
          <div
            className={`mt-3 rounded-card border p-3.5 ${
              mqm.verdict === 'pass'
                ? 'border-success-border bg-success-soft'
                : mqm.verdict === 'revision'
                  ? 'border-warning-border bg-warning-soft'
                  : 'border-danger-border bg-danger-soft'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-secondary">
                  <Award className="h-3.5 w-3.5 text-accent-icon" />
                  MQM Kalite Puanı
                </div>
                <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
                  <span className="font-heading text-2xl font-bold text-fg">
                    {mqm.score.toFixed(1)}
                  </span>
                  <span className="text-[13px] text-fg-muted">/ 100</span>
                </div>
              </div>

              <span
                className={`rounded-badge px-2.5 py-1 text-xs font-bold ${
                  mqm.verdict === 'pass'
                    ? 'bg-success-solid text-success-on-solid'
                    : mqm.verdict === 'revision'
                      ? 'bg-warning-solid text-warning-on-solid'
                      : 'bg-danger-solid text-danger-on-solid'
                }`}
              >
                {mqm.verdictLabel}
              </span>
            </div>

            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-xs bg-muted">
              <div
                className={`h-full rounded-xs transition-all duration-300 ${
                  mqm.verdict === 'pass'
                    ? 'bg-success-bar'
                    : mqm.verdict === 'revision'
                      ? 'bg-warning-bar'
                      : 'bg-danger-bar'
                }`}
                style={{ width: `${mqm.score}%` }}
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-secondary">
              <span className="tabular-nums">
                Ceza: {mqm.totalPenalty}p • Baz: {mqm.wordFloor} kelime
              </span>
              <button
                type="button"
                onClick={onExportMqmHtml}
                className="inline-flex items-center gap-1 rounded-badge border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-fg transition hover:border-accent-border hover:bg-subtle"
              >
                <Printer className="h-3.5 w-3.5 text-accent-icon" />
                QA Raporunu Dışa Aktar (HTML / PDF)
              </button>
            </div>
          </div>
        )}

        {/* Summary Severity Stats */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() =>
              setSeverityFilter((prev) => (prev === 'critical' ? 'all' : 'critical'))
            }
            className={`rounded-control border p-2.5 text-left transition ${
              severityFilter === 'critical'
                ? 'border-danger-border bg-danger-soft'
                : 'border-line-subtle bg-subtle hover:border-danger-border'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-danger-fg">Kritik</span>
              <AlertCircle className="h-3.5 w-3.5 text-danger-icon" />
            </div>
            <p className="mt-1 font-heading text-xl font-bold tabular-nums text-fg">
              {counts.critical}
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setSeverityFilter((prev) => (prev === 'warning' ? 'all' : 'warning'))
            }
            className={`rounded-control border p-2.5 text-left transition ${
              severityFilter === 'warning'
                ? 'border-warning-border bg-warning-soft'
                : 'border-line-subtle bg-subtle hover:border-warning-border'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-warning-fg">Uyarı</span>
              <AlertTriangle className="h-3.5 w-3.5 text-warning-icon" />
            </div>
            <p className="mt-1 font-heading text-xl font-bold tabular-nums text-fg">
              {counts.warning}
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setSeverityFilter((prev) =>
                prev === 'suggestion' ? 'all' : 'suggestion'
              )
            }
            className={`rounded-control border p-2.5 text-left transition ${
              severityFilter === 'suggestion'
                ? 'border-info-border bg-info-soft'
                : 'border-line-subtle bg-subtle hover:border-info-border'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-info-fg">Öneri</span>
              <Info className="h-3.5 w-3.5 text-info-icon" />
            </div>
            <p className="mt-1 font-heading text-xl font-bold tabular-nums text-fg">
              {counts.suggestion}
            </p>
          </button>
        </div>

        {/* Filter Bar */}
        {hasRunQa && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'Tümü' },
                  { id: 'deterministic', label: 'Kural' },
                  {
                    id: 'inconsistency',
                    label:
                      counts.inconsistency > 0
                        ? `Tutarsızlık (${counts.inconsistency})`
                        : 'Tutarsızlık',
                  },
                  { id: 'ai', label: 'Yapay Zekâ' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScopeFilter(tab.id)}
                  className={`inline-flex items-center gap-1 rounded-badge px-2 py-1 font-medium transition ${
                    scopeFilter === tab.id
                      ? tab.id === 'inconsistency'
                        ? 'bg-warning-soft text-warning-fg'
                        : 'bg-accent-soft text-accent-fg'
                      : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
                  }`}
                >
                  {tab.id === 'inconsistency' && (
                    <ArrowLeftRight className="h-3 w-3" />
                  )}
                  {tab.label}
                </button>
              ))}
            </div>

            {(severityFilter !== 'all' || scopeFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSeverityFilter('all');
                  setScopeFilter('all');
                }}
                className="font-medium text-accent-fg hover:text-accent"
              >
                Filtreyi sıfırla
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {/* AI Loading Banner */}
        {isAiLoading && (
          <div className="flex items-center gap-2.5 rounded-control border border-accent-border bg-accent-soft p-3 text-[13px] text-accent-fg">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-icon" />
            <span>Gemini semantik kalite denetimi yapılıyor...</span>
          </div>
        )}

        {/* AI Error Banner */}
        {aiError && (
          <div className="rounded-control border border-danger-border bg-danger-soft p-3 text-[13px] text-danger-fg">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-icon" />
              <div className="space-y-1.5">
                <p className="font-semibold text-danger-fg">
                  Yapay Zekâ Denetimi Hatası
                </p>
                <p className="leading-relaxed text-danger-fg/90">{aiError}</p>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 font-semibold text-danger-fg underline underline-offset-2 hover:opacity-80"
                >
                  <Settings className="h-3.5 w-3.5" />
                  API Ayarlarını Kontrol Et
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Hint when QA ran under NDA Local-Only policy while Cloud Gemini is selected */}
        {hasRunQa && localOnlyPolicy && aiProvider === 'gemini' && !isAiLoading && (
          <div className="flex items-start justify-between gap-2 rounded-control border border-warning-border bg-warning-soft p-3 text-[13px] text-warning-fg">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-warning-icon" />
              <p className="leading-relaxed">
                Bu proje NDA / Yalnızca Yerel Modda kilitli olduğu için bulut
                AI denetimi atlandı. Çevrimdışı semantik denetim için{' '}
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  Yerel LLM (Ollama / LM Studio)
                </button>{' '}
                sağlayıcısına geçebilirsiniz.
              </p>
            </div>
          </div>
        )}

        {/* Hint when QA ran with AI paused */}
        {hasRunQa &&
          !(localOnlyPolicy && aiProvider === 'gemini') &&
          hasApiKey &&
          !isAiEnabled &&
          !isAiLoading && (
            <div className="flex items-start justify-between gap-2 rounded-control border border-warning-border bg-warning-soft p-3 text-[13px] text-warning-fg">
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-warning-icon" />
                <p className="leading-relaxed">
                  {aiProvider === 'local'
                    ? 'Yerel LLM semantik denetimi geçici olarak kapalı.'
                    : 'Gemini AI denetimi geçici olarak kapalı.'}{' '}
                  Semantik analiz için{' '}
                  {onEnableAi ? (
                    <button
                      type="button"
                      onClick={onEnableAi}
                      className="font-semibold underline underline-offset-2 hover:opacity-80"
                    >
                      {aiProvider === 'local'
                        ? "Yerel LLM'i açın"
                        : "Gemini AI'ı açın"}
                    </button>
                  ) : (
                    'üst çubuktan AI butonunu açın'
                  )}
                  .
                </p>
              </div>
            </div>
          )}

        {/* Hint when QA ran without AI configuration */}
        {hasRunQa &&
          !(localOnlyPolicy && aiProvider === 'gemini') &&
          !hasApiKey &&
          !isAiLoading && (
            <div className="flex items-start justify-between gap-2 rounded-control border border-line-subtle bg-subtle p-3 text-[13px] text-fg-secondary">
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-ai-icon" />
                <p className="leading-relaxed text-fg-muted">
                  Kural tabanlı denetim tamamlandı. Anlam kayması, üslup ve çeviri
                  kokusu analizi için{' '}
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="font-medium text-accent-fg underline underline-offset-2 hover:text-accent"
                  >
                    Gemini veya Yerel LLM yapılandırın
                  </button>
                  .
                </p>
              </div>
            </div>
          )}

        {/* Empty Initial State */}
        {!hasRunQa && !isAiLoading && (
          <div className="flex flex-col items-center justify-center gap-2.5 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-card border border-line-subtle bg-subtle text-accent-icon">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <p className="font-heading text-[15px] font-semibold text-fg">
              Denetime hazır
            </p>
            <p className="max-w-xs text-[13px] leading-relaxed text-fg-muted">
              Kaynak ve hedef metinleri girdikten sonra sağ üstteki{' '}
              <strong className="font-semibold text-fg">Denetle</strong> butonuna
              basarak kalite kontrol raporunu oluşturun.
            </p>
          </div>
        )}

        {/* Zero Issues State */}
        {hasRunQa && !isAiLoading && issues.length === 0 && !aiError && (
          <div className="flex flex-col items-center justify-center gap-2 rounded-card border border-success-border bg-success-soft px-4 py-10 text-center">
            <CheckCircle2 className="h-8 w-8 text-success-icon" />
            <p className="font-heading text-[15px] font-semibold text-success-fg">
              Hiçbir hata bulunamadı!
            </p>
            <p className="text-[13px] text-fg-secondary">
              Tüm segmentler aktif denetim kurallarından başarıyla geçti.
            </p>
          </div>
        )}

        {/* Filtered Empty State */}
        {hasRunQa && issues.length > 0 && filteredIssues.length === 0 && (
          <div className="rounded-control border border-line-subtle bg-subtle p-6 text-center text-[13px] text-fg-muted">
            Seçili filtre kriterine uyan bulgu yok.
          </div>
        )}

        {/* Issue Cards */}
        {filteredIssues.map((issue) => {
          const style = SEVERITY_STYLES[issue.severity];
          const SeverityIcon = style.icon;
          const isSelected = highlightedSegmentId === issue.segmentId;

          return (
            <div
              key={issue.id}
              onClick={() => onSelectIssue(issue)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectIssue(issue);
                }
              }}
              className={`group cursor-pointer rounded-card border border-l-4 p-4 transition ${
                issue.applied
                  ? 'border-success-border border-l-success-bar bg-success-row opacity-85'
                  : isSelected
                    ? `border-accent-border-strong ${style.border} bg-accent-row`
                    : `border-line-subtle ${style.border} bg-subtle hover:border-line hover:bg-subtle-hover`
              }`}
            >
              {/* Card Top Meta Row */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-badge border px-2 py-0.5 text-xs font-semibold ${
                      issue.applied
                        ? 'border-success-border bg-success-soft text-success-fg'
                        : style.badge
                    }`}
                  >
                    {issue.applied ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <SeverityIcon className="h-3 w-3" />
                    )}
                    {issue.applied ? 'Uygulandı' : SEVERITY_LABELS[issue.severity]}
                  </span>

                  <span className="rounded-badge border border-line-subtle bg-surface px-2 py-0.5 text-xs font-medium text-fg-secondary">
                    {issue.categoryLabel}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-xs font-medium ${
                      issue.engine === 'ai'
                        ? 'bg-ai-soft text-ai-fg'
                        : 'bg-muted text-fg-muted'
                    }`}
                  >
                    {issue.engine === 'ai' ? (
                      <Sparkles className="h-3 w-3" />
                    ) : (
                      <Cpu className="h-3 w-3" />
                    )}
                    {issue.engine === 'ai' ? 'AI' : 'Kural'}
                  </span>
                  <span className="rounded-xs bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent-fg">
                    #{issue.segmentIndex}
                  </span>
                </div>
              </div>

              {/* Title & Description */}
              <h3 className="mt-2.5 font-heading text-sm font-semibold text-fg">
                {issue.title}
              </h3>
              <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">
                {issue.description}
              </p>

              {/* Conflicting Segments Preview (Inconsistency Checks) */}
              {issue.conflictingSegments && issue.conflictingSegments.length > 0 && (
                <div className="mt-3 space-y-2">
                  {issue.conflictingSegments.map((peer) => {
                    const isSourceToTarget =
                      issue.category === 'source_to_target_inconsistency';
                    return (
                      <div
                        key={peer.segmentId}
                        className={`rounded-control border p-2.5 ${
                          isSourceToTarget
                            ? 'border-warning-border bg-warning-soft'
                            : 'border-line-subtle bg-surface'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-warning-fg">
                            <ArrowLeftRight className="h-3 w-3" />
                            Segment #{peer.segmentIndex}{' '}
                            {isSourceToTarget ? 'Çevirisi' : 'Karşılaştırması'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onFocusSegment(peer.segmentId);
                            }}
                            className="rounded-xs border border-line bg-surface px-2 py-0.5 text-xs font-medium tabular-nums text-accent-fg transition hover:border-accent-border hover:bg-accent-soft"
                          >
                            #{peer.segmentIndex}&apos;e git
                          </button>
                        </div>

                        {!isSourceToTarget && (
                          <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
                            <span className="font-semibold text-fg-secondary">
                              Kaynak:{' '}
                            </span>
                            {peer.source}
                          </p>
                        )}

                        <p className="mt-1 text-[13px] leading-relaxed text-fg">
                          {!isSourceToTarget && (
                            <span className="font-semibold text-warning-fg">
                              Hedef:{' '}
                            </span>
                          )}
                          {peer.target}
                        </p>

                        {isSourceToTarget && (
                          <div className="mt-2.5 flex justify-end">
                            <button
                              type="button"
                              disabled={issue.applied}
                              onClick={(e) => {
                                e.stopPropagation();
                                onApplyFix(issue, peer.target);
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-badge px-2.5 py-1.5 text-xs font-semibold transition ${
                                issue.applied
                                  ? 'cursor-default bg-success-soft text-success-fg'
                                  : 'bg-success-solid text-success-on-solid shadow-xs hover:bg-success-solid-hover'
                              }`}
                            >
                              {issue.applied ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  Uygulandı
                                </>
                              ) : (
                                <>
                                  <Wand2 className="h-3.5 w-3.5" />
                                  Diğer segmentteki çeviriyi buraya uygula
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Standard Suggested Fix Preview + Apply Button (non-inconsistency) */}
              {issue.suggestedFix &&
                (!issue.conflictingSegments ||
                  issue.conflictingSegments.length === 0) && (
                  <div className="mt-3 rounded-control border border-success-border bg-success-soft p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-success-fg">
                        Düzeltme Önerisi
                      </span>
                      <button
                        type="button"
                        disabled={issue.applied}
                        onClick={(e) => {
                          e.stopPropagation();
                          onApplyFix(issue);
                        }}
                        className={`inline-flex items-center gap-1 rounded-badge px-2.5 py-1 text-xs font-semibold transition ${
                          issue.applied
                            ? 'cursor-default bg-success-soft-hover text-success-fg'
                            : 'bg-success-solid text-success-on-solid shadow-xs hover:bg-success-solid-hover'
                        }`}
                      >
                        {issue.applied ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Uygulandı
                          </>
                        ) : (
                          <>
                            <Wand2 className="h-3.5 w-3.5" />
                            {issue.applyButtonLabel ?? 'Uygula'}
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-fg">
                      {issue.suggestedFix}
                    </p>
                  </div>
                )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
