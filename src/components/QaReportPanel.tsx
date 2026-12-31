import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookPlus,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileType2,
  Info,
  Loader2,
  Printer,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  SEVERITY_LABELS,
  type AiProvider,
  type ErrorSpanAnnotation,
  type LanguageCode,
  type MqmProfileId,
  type ProjectMqmConfig,
  type QaIssue,
  type Segment,
  type Severity,
} from '../types/qa';
import { isSpellCheckSupported } from '../spell/spellChecker';
import { SPAN_SEVERITY_META } from '../utils/errorSpans';
import {
  calculateMqmScore,
  createMqmConfigForProfile,
  MQM_DIMENSIONS,
  MQM_LQA_PROFILE_LIST,
  resolveProjectMqmConfig,
} from '../utils/mqmUtils';

export type DictionaryScope = 'project' | 'personal';

type ReportScopeFilter = 'all' | 'deterministic' | 'inconsistency' | 'ai' | 'spans';

interface QaReportPanelProps {
  segments: Segment[];
  issues: QaIssue[];
  mqmConfig?: ProjectMqmConfig;
  onUpdateMqmConfig?: (next: ProjectMqmConfig) => void;
  errorSpans?: ErrorSpanAnnotation[];
  onDeleteErrorSpan?: (spanId: string) => void;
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
  onToggleIgnoreIssue?: (fingerprint: string) => void;
  targetLang: LanguageCode;
  isSpellingEnabled: boolean;
  onToggleSpelling: () => void;
  onAddToDictionary: (word: string, scope: DictionaryScope) => void;
  onExportMqmHtml: (filteredIssues?: QaIssue[]) => void;
  onExportCsv?: (filteredIssues?: QaIssue[]) => void;
  onExportXml?: (filteredIssues?: QaIssue[]) => void;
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

const SEVERITY_META: Record<
  Severity,
  { text: string; icon: typeof AlertCircle }
> = {
  critical: { text: 'text-danger-fg', icon: AlertCircle },
  warning: { text: 'text-warning-fg', icon: AlertTriangle },
  suggestion: { text: 'text-info-fg', icon: Info },
};

export function QaReportPanel({
  segments,
  issues,
  mqmConfig,
  onUpdateMqmConfig,
  errorSpans = [],
  onDeleteErrorSpan,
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
  onToggleIgnoreIssue,
  targetLang,
  isSpellingEnabled,
  onToggleSpelling,
  onAddToDictionary,
  onExportMqmHtml,
  onExportCsv,
  onExportXml,
  onOpenSettings,
  onEnableAi,
  embedded = false,
}: QaReportPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');
  const [scopeFilter, setScopeFilter] = useState<ReportScopeFilter>('all');
  const [showIgnored, setShowIgnored] = useState(false);
  const [showCalibration, setShowCalibration] = useState(false);
  const [showDiagnosticChart, setShowDiagnosticChart] = useState(false);

  const resolvedMqmConfig = useMemo(
    () => resolveProjectMqmConfig(mqmConfig),
    [mqmConfig]
  );

  const mqm = useMemo(
    () =>
      calculateMqmScore(segments, issues, {
        config: mqmConfig,
        errorSpans,
      }),
    [segments, issues, mqmConfig, errorSpans]
  );

  const canCheckSpelling = isSpellCheckSupported(targetLang);

  const showMqmCard = hasRunQa || errorSpans.length > 0;

  const segmentIndexById = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of segments) map.set(s.id, s.index);
    return map;
  }, [segments]);

  const counts = useMemo(() => {
    const result = {
      total: 0,
      critical: 0,
      warning: 0,
      suggestion: 0,
      inconsistency: 0,
      applied: 0,
      ignored: 0,
    };
    for (const issue of issues) {
      if (issue.ignored) {
        result.ignored++;
      } else if (issue.applied) {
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
        if (issue.ignored && !showIgnored) {
          return false;
        }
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
        if (Boolean(a.ignored) !== Boolean(b.ignored)) {
          return a.ignored ? 1 : -1;
        }
        if (Boolean(a.applied) !== Boolean(b.applied)) {
          return a.applied ? 1 : -1;
        }
        if (severityOrder[a.severity] !== severityOrder[b.severity]) {
          return severityOrder[a.severity] - severityOrder[b.severity];
        }
        return a.segmentIndex - b.segmentIndex;
      });
  }, [issues, severityFilter, scopeFilter, showIgnored]);

  return (
    <div
      className={
        embedded
          ? 'flex min-h-0 flex-1 flex-col'
          : 'flex flex-col overflow-hidden border-l border-line-subtle bg-surface lg:sticky lg:top-[var(--hm-header-height)] lg:h-[calc(100vh-var(--hm-shell-offset))]'
      }
    >
      {/* Pinned severity filters: one quiet line above the feed */}
      <div className="shrink-0">
        {!embedded && (
          <div className="flex items-center justify-between gap-2 border-b border-line-subtle px-4 py-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-accent-icon" />
              <h2 className="text-body font-semibold text-fg">
                Hata Raporu
              </h2>
            </div>
            {hasRunQa && (
              <span className="text-meta font-medium tabular-nums text-fg-muted">
                {counts.total} açık bulgu
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-1 px-2 pt-2">
          <button
            type="button"
            aria-pressed={severityFilter === 'critical'}
            onClick={() =>
              setSeverityFilter((prev) => (prev === 'critical' ? 'all' : 'critical'))
            }
            className="ui-transition flex items-center gap-1.5 rounded-control px-2 py-1 text-left text-ui text-fg-secondary hover:bg-subtle-hover aria-pressed:bg-muted aria-pressed:text-fg"
          >
            <AlertCircle
              className={`h-3.5 w-3.5 shrink-0 ${
                counts.critical > 0 ? 'text-danger-icon' : 'text-fg-subtle'
              }`}
              aria-hidden="true"
            />
            <span>Kritik</span>
            <span className="font-semibold tabular-nums text-fg">
              {counts.critical}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={severityFilter === 'warning'}
            onClick={() =>
              setSeverityFilter((prev) => (prev === 'warning' ? 'all' : 'warning'))
            }
            className="ui-transition flex items-center gap-1.5 rounded-control px-2 py-1 text-left text-ui text-fg-secondary hover:bg-subtle-hover aria-pressed:bg-muted aria-pressed:text-fg"
          >
            <AlertTriangle
              className={`h-3.5 w-3.5 shrink-0 ${
                counts.warning > 0 ? 'text-warning-icon' : 'text-fg-subtle'
              }`}
              aria-hidden="true"
            />
            <span>Uyarı</span>
            <span className="font-semibold tabular-nums text-fg">
              {counts.warning}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={severityFilter === 'suggestion'}
            onClick={() =>
              setSeverityFilter((prev) => (prev === 'suggestion' ? 'all' : 'suggestion'))
            }
            className="ui-transition flex items-center gap-1.5 rounded-control px-2 py-1 text-left text-ui text-fg-secondary hover:bg-subtle-hover aria-pressed:bg-muted aria-pressed:text-fg"
          >
            <Info
              className={`h-3.5 w-3.5 shrink-0 ${
                counts.suggestion > 0 ? 'text-info-icon' : 'text-fg-subtle'
              }`}
              aria-hidden="true"
            />
            <span>Öneri</span>
            <span className="font-semibold tabular-nums text-fg">
              {counts.suggestion}
            </span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-1.5">
          <span className="min-w-0 text-ui text-fg-secondary">
            Yazım Denetimi{' '}
            <span className="text-meta text-fg-subtle">
              {canCheckSpelling
                ? `· ${targetLang}, çevrimdışı`
                : '· yalnızca TR ve EN hedef diller'}
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={canCheckSpelling && isSpellingEnabled}
            aria-label="Yazım Denetimi"
            disabled={!canCheckSpelling}
            onClick={onToggleSpelling}
            className="hm-switch"
          >
            <span />
          </button>
        </div>
      </div>

      {/* Scrollable Body — MQM Summary, Scope Filters & Hairline-Separated Issue Feed */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* ISO 5060 / MQM 2.0 Calibrated Quality Summary Band */}
        {showMqmCard && (
          <div
            className="px-4 pb-3 pt-2"
          >
            <div className="flex items-end justify-between gap-2">
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span className="text-[28px] font-semibold leading-9 tracking-tight text-fg">
                  {mqm.cqs.toFixed(1)}
                </span>
                <span className="text-meta text-fg-muted">CQS / 100</span>
              </div>

              <div className="pb-1 text-right">
                <div
                  className={`inline-flex items-center gap-1 text-ui font-semibold ${
                    mqm.verdict === 'pass'
                      ? 'text-success-fg'
                      : mqm.verdict === 'revision'
                        ? 'text-warning-fg'
                        : 'text-danger-fg'
                  }`}
                >
                  {mqm.verdict === 'pass' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : mqm.verdict === 'revision' ? (
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {mqm.verdictLabel}
                </div>
                <div className="text-micro tabular-nums text-fg-subtle">
                  ISO 5060 / MQM 2.0 · geçme ≥ {mqm.passingThreshold.toFixed(0)}
                </div>
              </div>
            </div>

            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted-hover">
              <div
                className={`ui-bar-transition h-full ${
                  mqm.verdict === 'pass'
                    ? 'bg-success-bar'
                    : mqm.verdict === 'revision'
                      ? 'bg-warning-bar'
                      : 'bg-danger-bar'
                }`}
                style={{ width: `${mqm.cqs}%` }}
              />
            </div>

            <div className="mt-2.5 grid grid-cols-4 gap-2 tabular-nums">
              <div>
                <div className="text-micro text-fg-subtle">RQS</div>
                <div className="text-ui font-medium text-fg">{mqm.rqs.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-micro text-fg-subtle">NPT/1K</div>
                <div className="text-ui font-medium text-fg">{mqm.npt.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-micro text-fg-subtle">APT</div>
                <div className="text-ui font-medium text-fg">{mqm.apt.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-micro text-fg-subtle">EWC</div>
                <div className="text-ui font-medium text-fg">{mqm.ewc}</div>
              </div>
            </div>

            {/* LQA Domain Profile & Calibration Controls */}
            {onUpdateMqmConfig && (
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="LQA alan profili"
                    value={resolvedMqmConfig.profileId}
                    onChange={(e) =>
                      onUpdateMqmConfig(
                        createMqmConfigForProfile(e.target.value as MqmProfileId)
                      )
                    }
                    className="hm-field hm-field-sm min-w-0 flex-1"
                  >
                    {MQM_LQA_PROFILE_LIST.map((p) => (
                      <option key={p.id} value={p.id}>
                        Profil: {p.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowCalibration((v) => !v)}
                    aria-expanded={showCalibration}
                    title="ISO 5060 kalibrasyon ayarları (APP, DPI, Tek Kritik = FAIL, Tekrar Tekilleştirme)"
                    aria-label="ISO 5060 kalibrasyon ayarları"
                    className="hm-btn hm-btn-icon"
                  >
                    <SlidersHorizontal aria-hidden="true" />
                  </button>
                </div>

                {showCalibration && (
                  <div className="space-y-2 pb-1 text-meta">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-meta font-medium text-fg-muted">
                          APP (Ceza/1K)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={resolvedMqmConfig.app}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v > 0) {
                              onUpdateMqmConfig({
                                ...resolvedMqmConfig,
                                app: v,
                              });
                            }
                          }}
                          className="hm-field hm-field-sm mt-1 w-full tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-meta font-medium text-fg-muted">
                          DPI (Aralık)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={resolvedMqmConfig.dpi}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v > 0 && v <= 100) {
                              onUpdateMqmConfig({
                                ...resolvedMqmConfig,
                                dpi: v,
                              });
                            }
                          }}
                          className="hm-field hm-field-sm mt-1 w-full tabular-nums"
                        />
                      </label>
                    </div>
                    <div className="text-meta tabular-nums text-fg-subtle">
                      SF = DPI / APP = {mqm.dpi} / {mqm.app} ={' '}
                      <strong className="text-fg">{mqm.sf.toFixed(2)}</strong>
                    </div>

                    <label className="flex cursor-pointer items-center gap-2 text-meta text-fg-secondary">
                      <input
                        type="checkbox"
                        checked={resolvedMqmConfig.failOnCritical}
                        onChange={(e) =>
                          onUpdateMqmConfig({
                            ...resolvedMqmConfig,
                            failOnCritical: e.target.checked,
                          })
                        }
                        className="hm-check"
                      />
                      <span>Tek Critical hata = Otomatik FAIL</span>
                    </label>

                    <label className="flex cursor-pointer items-center gap-2 text-meta text-fg-secondary">
                      <input
                        type="checkbox"
                        checked={resolvedMqmConfig.deduplicateRepeatedErrors}
                        onChange={(e) =>
                          onUpdateMqmConfig({
                            ...resolvedMqmConfig,
                            deduplicateRepeatedErrors: e.target.checked,
                          })
                        }
                        className="hm-check"
                      />
                      <span>Tekrarlanan hataları Nötr (0) say</span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* Diagnostic 7-Dimension Root-Cause Bar Chart (progressive disclosure) */}
            <div className="mt-2">
              <button
                type="button"
                onClick={() => setShowDiagnosticChart((v) => !v)}
                className="flex w-full items-center justify-between rounded-xs py-1 text-meta text-fg-secondary hover:text-fg"
              >
                <span>Kök neden dağılımı (7 MQM boyutu)</span>
                <span className="text-accent-fg">
                  {showDiagnosticChart ? 'Gizle' : 'Göster'}
                </span>
              </button>

              {showDiagnosticChart && (
                <div className="mt-2 space-y-1.5 pt-1">
                  {mqm.dimensionBreakdown.map((dim) => (
                    <div key={dim.dimension} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-meta">
                        <span className="truncate font-medium text-fg-secondary">
                          {dim.shortTr}
                          {dim.weight !== 1 && (
                            <span className="ml-1 tabular-nums text-fg-subtle">
                              ({dim.weight.toFixed(1)}×)
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 tabular-nums text-fg-muted">
                          {dim.totalCount} · {dim.etpt.toFixed(1)}p
                          {dim.sharePercent > 0
                            ? ` (%${Math.round(dim.sharePercent)})`
                            : ''}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-muted-hover">
                        <div
                          className={`ui-bar-transition h-full ${
                            dim.counts.critical > 0
                              ? 'bg-danger-bar'
                              : dim.counts.major > 0
                                ? 'bg-warning-bar'
                                : dim.etpt > 0
                                  ? 'bg-accent-icon'
                                  : 'bg-transparent'
                          }`}
                          style={{
                            width: `${dim.sharePercent > 0 ? Math.max(4, dim.sharePercent) : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                  {mqm.deduplicatedCount > 0 && (
                    <div className="pt-1 text-meta text-fg-subtle">
                      {mqm.deduplicatedCount} tekrarlanan bulgu Nötr (×0) olarak
                      tekilleştirildi.
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-meta text-fg-muted">
              <span className="tabular-nums">
                Crit {mqm.severityCounts.critical} · Maj {mqm.severityCounts.major} · Min{' '}
                {mqm.severityCounts.minor}
                {mqm.errorSpanCount > 0 ? ` · Span ${mqm.errorSpanCount}` : ''}
              </span>
              <div className="-mr-2 inline-flex items-center">
                <button
                  type="button"
                  onClick={() => onExportMqmHtml(filteredIssues)}
                  title="Filtrelenebilir ISO 5060 / MQM 2.0 HTML / PDF kalite raporu indir"
                  className="hm-btn hm-btn-sm"
                >
                  <Printer aria-hidden="true" />
                  HTML
                </button>
                {onExportCsv && (
                  <button
                    type="button"
                    onClick={() => onExportCsv(filteredIssues)}
                    title="Excel uyumlu UTF-8 BOM CSV QA raporu indir"
                    className="hm-btn hm-btn-sm"
                  >
                    <FileSpreadsheet aria-hidden="true" />
                    CSV
                  </button>
                )}
                {onExportXml && (
                  <button
                    type="button"
                    onClick={() => onExportXml(filteredIssues)}
                    title="Yapılandırılmış XML QA raporu indir"
                    className="hm-btn hm-btn-sm"
                  >
                    <FileType2 aria-hidden="true" />
                    XML
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Scope Filter Bar */}
        {showMqmCard && (
          <div className="flex flex-wrap items-center justify-between gap-2 sticky top-0 z-[2] border-y border-line-subtle bg-subtle px-2 py-1 text-meta">
            <div className="flex flex-wrap items-center">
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
                  ...(errorSpans.length > 0
                    ? [
                        {
                          id: 'spans' as const,
                          label: `İşaretler (${errorSpans.length})`,
                        },
                      ]
                    : []),
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScopeFilter(tab.id)}
                  aria-pressed={scopeFilter === tab.id}
                  className="hm-btn hm-btn-sm tabular-nums"
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {counts.ignored > 0 && (
                <button
                  type="button"
                  aria-pressed={showIgnored}
                  onClick={() => setShowIgnored((v) => !v)}
                  className="hm-btn hm-btn-sm tabular-nums"
                >
                  {showIgnored ? (
                    <Eye aria-hidden="true" />
                  ) : (
                    <EyeOff aria-hidden="true" />
                  )}
                  <span>Yoksayılanlar ({counts.ignored})</span>
                </button>
              )}

              {(severityFilter !== 'all' || scopeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSeverityFilter('all');
                    setScopeFilter('all');
                  }}
                  className="hm-btn hm-btn-sm"
                >
                  Filtreyi sıfırla
                </button>
              )}
            </div>
          </div>
        )}
        {/* AI Loading Banner */}
        {isAiLoading && (
          <div className="flex items-center gap-2.5 border-b border-line-subtle bg-accent-soft px-4 py-2.5 text-ui text-accent-fg">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-icon" />
            <span>Semantik kalite denetimi yapılıyor...</span>
          </div>
        )}

        {/* AI Error Banner */}
        {aiError && (
          <div className="border-b border-line-subtle bg-danger-soft px-4 py-2.5 text-ui text-danger-fg">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-icon" />
              <div className="space-y-1.5">
                <p className="font-semibold text-danger-fg">
                  Yapay Zekâ Denetimi Hatası
                </p>
                <p className="leading-relaxed ">{aiError}</p>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 font-semibold text-danger-fg underline underline-offset-2 hover:decoration-2"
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
          <div className="flex items-start justify-between gap-2 border-b border-line-subtle bg-warning-soft px-4 py-2.5 text-ui text-warning-fg">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-warning-icon" />
              <p className="leading-relaxed">
                Bu proje NDA / Yalnızca Yerel Modda kilitli olduğu için bulut
                AI denetimi atlandı. Çevrimdışı semantik denetim için{' '}
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="font-semibold underline underline-offset-2 hover:decoration-2"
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
            <div className="flex items-start justify-between gap-2 border-b border-line-subtle bg-warning-soft px-4 py-2.5 text-ui text-warning-fg">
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
                      className="font-semibold underline underline-offset-2 hover:decoration-2"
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
            <div className="flex items-start justify-between gap-2 border-b border-line-subtle px-4 py-2.5 text-meta text-fg-muted">
              <div className="flex items-start gap-2">
                <p className="leading-relaxed text-fg-muted">
                  Kural tabanlı denetim tamamlandı. Anlam kayması, üslup ve çeviri
                  kokusu analizi için{' '}
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="hm-link"
                  >
                    Gemini veya Yerel LLM yapılandırın
                  </button>
                  .
                </p>
              </div>
            </div>
          )}

        {/* Error Span Annotations Section */}
        {(scopeFilter === 'all' || scopeFilter === 'spans') &&
          errorSpans.length > 0 && (
            <div className="border-b border-line-subtle">
              <div className="flex items-center justify-between px-4 pb-1 pt-3 text-meta font-medium text-fg-muted">
                <span className="inline-flex items-center gap-1.5">
                  LQA Error Span işaretleri ({errorSpans.length})
                </span>
              </div>
              <div className="divide-y divide-line-subtle">
                {errorSpans.map((span) => {
                  const meta = SPAN_SEVERITY_META[span.severity];
                  const dimMeta =
                    MQM_DIMENSIONS.find(
                      (d) => d.id === (span.dimension ?? 'accuracy')
                    ) ?? MQM_DIMENSIONS[1];
                  const segIdx = segmentIndexById.get(span.segmentId) ?? 0;
                  const badgeClass =
                    span.severity === 'critical'
                      ? 'text-danger-fg'
                      : span.severity === 'major'
                        ? 'text-warning-fg'
                        : 'text-info-fg';

                  return (
                    <div
                      key={span.id}
                      onClick={() => onFocusSegment(span.segmentId)}
                      className="ui-transition cursor-pointer px-4 py-2.5 hover:bg-subtle-hover"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 text-meta font-semibold ${badgeClass}`}
                          >
                            <span>{meta.symbol}</span>
                            {meta.shortLabel} (×{meta.multiplier})
                          </span>
                          <span className="text-meta font-medium text-fg-muted">
                            {dimMeta.shortTr}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onFocusSegment(span.segmentId);
                            }}
                            aria-label={`Segment #${segIdx} konumuna git`}
                            className="hm-btn hm-btn-accent hm-btn-sm px-1.5 tabular-nums"
                          >
                            #{segIdx}
                          </button>
                          {onDeleteErrorSpan && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteErrorSpan(span.id);
                              }}
                              aria-label="Error span işaretini sil"
                              className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 text-ui font-medium text-fg underline decoration-dotted underline-offset-4">
                        &ldquo;{span.selectedText}&rdquo;
                      </p>
                      {span.note && (
                        <p className="mt-1 text-meta text-fg-muted">{span.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        {/* Empty Initial State */}
        {!hasRunQa && !isAiLoading && errorSpans.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-16 text-center">
            <p className="text-body font-semibold text-fg">
              Denetime hazır
            </p>
            <p className="max-w-xs text-ui leading-relaxed text-fg-muted">
              Kaynak ve hedef metinleri girdikten sonra sağ üstteki{' '}
              <strong className="font-semibold text-fg">Denetle</strong> butonuna
              basarak kalite kontrol raporunu oluşturun.
            </p>
          </div>
        )}

        {/* Zero Issues State */}
        {scopeFilter !== 'spans' &&
          hasRunQa &&
          !isAiLoading &&
          issues.length === 0 &&
          errorSpans.length === 0 &&
          !aiError && (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
              <CheckCircle2 className="h-6 w-6 text-success-icon" />
              <p className="text-body font-semibold text-fg">
                Hiçbir hata bulunamadı!
              </p>
              <p className="text-ui text-fg-secondary">
                Tüm segmentler aktif denetim kurallarından başarıyla geçti.
              </p>
            </div>
          )}

        {/* Filtered Empty State */}
        {scopeFilter !== 'spans' &&
          hasRunQa &&
          issues.length > 0 &&
          filteredIssues.length === 0 && (
            <div className="px-4 py-10 text-center text-ui text-fg-muted">
              Seçili filtre kriterine uyan bulgu yok.
            </div>
          )}

        {/* Hairline-Divided Issue Rows */}
        {scopeFilter !== 'spans' && filteredIssues.length > 0 && (
          <div className="divide-y divide-line-subtle">
            {filteredIssues.map((issue) => {
              const { icon: SeverityIcon, text: severityText } =
                SEVERITY_META[issue.severity];
              const isSelected = highlightedSegmentId === issue.segmentId;

              return (
                <div
                  key={issue.id}
                  onClick={() => onSelectIssue(issue)}
                  className={`ui-transition cursor-pointer px-4 py-3 ${
                    isSelected && !issue.ignored && !issue.applied
                      ? 'bg-accent-soft'
                      : 'hover:bg-subtle-hover'
                  }`}
                >
                  {/* Row Top Meta */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 text-meta font-semibold ${
                          issue.ignored
                            ? 'text-fg-muted'
                            : issue.applied
                              ? 'text-success-fg'
                              : severityText
                        }`}
                      >
                        {issue.ignored ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : issue.applied ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <SeverityIcon className="h-3.5 w-3.5" />
                        )}
                        {issue.ignored
                          ? 'Yoksayıldı'
                          : issue.applied
                            ? 'Uygulandı'
                            : SEVERITY_LABELS[issue.severity]}
                      </span>

                      <span className="text-meta text-fg-muted">
                        {issue.categoryLabel}
                        {issue.engine === 'ai' ? ' · AI' : ''}
                      </span>
                    </div>

                    <div className="-mr-1.5 flex items-center">
                      {onToggleIgnoreIssue && issue.fingerprint && !issue.applied && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleIgnoreIssue(issue.fingerprint!);
                          }}
                          title={
                            issue.ignored
                              ? 'Yoksaymayı kaldır ve bulguyu tekrar göster'
                              : 'Yanlış pozitif olarak yoksay (sonraki denetimlerde gizlenir)'
                          }
                          className="hm-btn hm-btn-sm"
                        >
                          {issue.ignored ? (
                            <>
                              <Eye className="h-3 w-3" />
                              <span>Geri Al</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3 w-3" />
                              <span>Yoksay</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectIssue(issue);
                        }}
                        aria-label={`Segment #${issue.segmentIndex} bulgusuna git: ${issue.title}`}
                        className="hm-btn hm-btn-accent hm-btn-sm px-1.5 tabular-nums"
                      >
                        #{issue.segmentIndex}
                      </button>
                    </div>
                  </div>

                  {/* Title & Description */}
                  <h3 className="mt-0.5 text-ui font-semibold text-fg">
                    {issue.title}
                  </h3>
                  <p className="mt-0.5 text-ui leading-relaxed text-fg-muted">
                    {issue.description}
                  </p>

                  {/* Spelling: corrections and dictionaries */}
                  {issue.spelling && !issue.applied && !issue.ignored && (
                    <div
                      className="mt-2 flex flex-wrap items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {issue.spelling.suggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => onApplyFix(issue, suggestion)}
                          aria-label={`"${issue.spelling!.word}" yerine "${suggestion}" yaz`}
                          className="hm-btn hm-btn-tonal hm-btn-sm"
                        >
                          <Wand2 aria-hidden="true" />
                          {suggestion}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          onAddToDictionary(issue.spelling!.word, 'project')
                        }
                        title="Bu projede doğru kabul et"
                        className="hm-btn hm-btn-sm"
                      >
                        <BookPlus aria-hidden="true" />
                        Projeye ekle
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onAddToDictionary(issue.spelling!.word, 'personal')
                        }
                        title="Tüm projelerde doğru kabul et"
                        className="hm-btn hm-btn-sm"
                      >
                        <BookPlus aria-hidden="true" />
                        Kişisel sözlüğe ekle
                      </button>
                    </div>
                  )}

                  {/* Conflicting Segments Preview */}
                  {issue.conflictingSegments && issue.conflictingSegments.length > 0 && (
                    <div className="mt-2.5 space-y-2">
                      {issue.conflictingSegments.map((peer) => {
                        const isSourceToTarget =
                          issue.category === 'source_to_target_inconsistency';
                        return (
                          <div
                            key={peer.segmentId}
                            className="rounded-control bg-muted px-3 py-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-meta font-medium tabular-nums text-fg-secondary">
                                Segment #{peer.segmentIndex}{' '}
                                {isSourceToTarget ? 'çevirisi' : 'karşılaştırması'}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onFocusSegment(peer.segmentId);
                                }}
                                className="hm-link text-meta tabular-nums"
                              >
                                #{peer.segmentIndex}&apos;e git
                              </button>
                            </div>

                            {!isSourceToTarget && (
                              <p className="mt-1 text-meta leading-relaxed text-fg-muted">
                                <span className="font-semibold text-fg-secondary">
                                  Kaynak:{' '}
                                </span>
                                <bdi>{peer.source}</bdi>
                              </p>
                            )}

                            <p className="mt-1 text-ui leading-relaxed text-fg">
                              {!isSourceToTarget && (
                                <span className="font-semibold text-fg-secondary">
                                  Hedef:{' '}
                                </span>
                              )}
                              <bdi>{peer.target}</bdi>
                            </p>

                            {isSourceToTarget && (
                              <div className="mt-2 flex justify-end">
                                <button
                                  type="button"
                                  disabled={issue.applied}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onApplyFix(issue, peer.target);
                                  }}
                                  className="hm-btn hm-btn-tonal hm-btn-sm bg-muted-hover"
                                >
                                  {issue.applied ? (
                                    <>
                                      <Check aria-hidden="true" />
                                      Uygulandı
                                    </>
                                  ) : (
                                    <>
                                      <Wand2 aria-hidden="true" />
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

                  {/* Standard Suggested Fix Preview */}
                  {issue.suggestedFix &&
                    (!issue.conflictingSegments ||
                      issue.conflictingSegments.length === 0) && (
                      <div className="mt-2 rounded-control bg-muted px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-meta font-medium text-fg-secondary">
                            Düzeltme önerisi
                          </span>
                          <button
                            type="button"
                            disabled={issue.applied}
                            onClick={(e) => {
                              e.stopPropagation();
                              onApplyFix(issue);
                            }}
                            className="hm-btn hm-btn-tonal hm-btn-sm bg-muted-hover"
                          >
                            {issue.applied ? (
                              <>
                                <Check aria-hidden="true" />
                                Uygulandı
                              </>
                            ) : (
                              <>
                                <Wand2 aria-hidden="true" />
                                {issue.applyButtonLabel ?? 'Uygula'}
                              </>
                            )}
                          </button>
                        </div>
                        <p className="mt-1 text-body text-fg">
                          {issue.suggestedFix}
                        </p>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
