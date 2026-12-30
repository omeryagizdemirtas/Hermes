import { buildHermesMarkSvg } from '../components/HermesLogo';
import {
  LANGUAGE_OPTIONS,
  SEVERITY_LABELS,
  type ErrorSpanAnnotation,
  type IssueCategory,
  type LanguageCode,
  type MqmDimension,
  type MqmProfileId,
  type MqmSeverity,
  type Project,
  type ProjectMqmConfig,
  type QaIssue,
  type Segment,
  type Severity,
} from '../types/qa';
import { countSourceWords } from './analysisUtils';
import {
  saveExportedFile,
  slugifyFileName,
  type SaveFileResult,
} from './downloadUtils';
import { SPAN_SEVERITY_META } from './errorSpans';

export type MqmVerdict = 'pass' | 'revision' | 'fail';

/**
 * ISO 5060 / MQM Core 2.0 standard severity multipliers.
 */
export const MQM2_SEVERITY_MULTIPLIERS: Record<MqmSeverity, number> = {
  neutral: 0,
  minor: 1,
  major: 5,
  critical: 25,
};

export const MQM2_SEVERITY_LABELS: Record<MqmSeverity, string> = {
  neutral: 'Nötr (×0)',
  minor: 'Küçük / Minor (×1)',
  major: 'Büyük / Major (×5)',
  critical: 'Kritik / Critical (×25)',
};

export interface MqmDimensionMeta {
  id: MqmDimension;
  labelEn: string;
  labelTr: string;
  shortTr: string;
}

/**
 * Official 7 top-level MQM Core 2.0 / ISO 5060 error dimensions.
 */
export const MQM_DIMENSIONS: MqmDimensionMeta[] = [
  {
    id: 'terminology',
    labelEn: 'Terminology',
    labelTr: 'Terminoloji',
    shortTr: 'Terminoloji',
  },
  {
    id: 'accuracy',
    labelEn: 'Accuracy',
    labelTr: 'Doğruluk',
    shortTr: 'Doğruluk',
  },
  {
    id: 'linguistic_conventions',
    labelEn: 'Linguistic conventions',
    labelTr: 'Dilbilgisi ve Yazım',
    shortTr: 'Dilbilgisi',
  },
  {
    id: 'style',
    labelEn: 'Style',
    labelTr: 'Üslup',
    shortTr: 'Üslup',
  },
  {
    id: 'locale_conventions',
    labelEn: 'Locale conventions',
    labelTr: 'Yerel Kurallar',
    shortTr: 'Yerel',
  },
  {
    id: 'audience_appropriateness',
    labelEn: 'Audience appropriateness',
    labelTr: 'Hedef Kitle Uyumu',
    shortTr: 'Hedef Kitle',
  },
  {
    id: 'design_and_markup',
    labelEn: 'Design and markup',
    labelTr: 'Tasarım ve Biçimlendirme',
    shortTr: 'Etiket / UI',
  },
];

export interface MqmLqaProfile {
  id: MqmProfileId;
  label: string;
  description: string;
  app: number;
  dpi: number;
  failOnCritical: boolean;
  deduplicateRepeatedErrors: boolean;
  weights: Record<MqmDimension, number>;
}

export const MQM_LQA_PROFILES: Record<MqmProfileId, MqmLqaProfile> = {
  general: {
    id: 'general',
    label: 'Genel (Dengeli)',
    description: 'Tüm 7 MQM boyutuna eşit (1.0×) ağırlık veren standart ISO 5060 profili.',
    app: 20,
    dpi: 15,
    failOnCritical: false,
    deduplicateRepeatedErrors: true,
    weights: {
      terminology: 1.0,
      accuracy: 1.0,
      linguistic_conventions: 1.0,
      style: 1.0,
      locale_conventions: 1.0,
      audience_appropriateness: 1.0,
      design_and_markup: 1.0,
    },
  },
  legal_medical: {
    id: 'legal_medical',
    label: 'Hukuk / Tıp',
    description:
      'Doğruluk (2.0×) ve Terminoloji (1.8×) ağırlıklı; tek Kritik hata otomatik FAIL sayılır.',
    app: 15,
    dpi: 15,
    failOnCritical: true,
    deduplicateRepeatedErrors: true,
    weights: {
      terminology: 1.8,
      accuracy: 2.0,
      linguistic_conventions: 1.0,
      style: 0.8,
      locale_conventions: 1.2,
      audience_appropriateness: 1.0,
      design_and_markup: 1.0,
    },
  },
  marketing_creative: {
    id: 'marketing_creative',
    label: 'Pazarlama / Kreatif',
    description:
      'Üslup (1.8×) ve Hedef Kitle Uyumu (1.8×) odaklı yaratıcı metin değerlendirme profili.',
    app: 20,
    dpi: 15,
    failOnCritical: false,
    deduplicateRepeatedErrors: true,
    weights: {
      terminology: 1.0,
      accuracy: 1.2,
      linguistic_conventions: 1.2,
      style: 1.8,
      locale_conventions: 1.0,
      audience_appropriateness: 1.8,
      design_and_markup: 0.8,
    },
  },
  software_ui: {
    id: 'software_ui',
    label: 'Yazılım / UI',
    description:
      'Tasarım & Etiket (2.0×) ve Terminoloji (1.8×) ağırlıklı; tek Kritik hata otomatik FAIL sayılır.',
    app: 20,
    dpi: 15,
    failOnCritical: true,
    deduplicateRepeatedErrors: true,
    weights: {
      terminology: 1.8,
      accuracy: 1.2,
      linguistic_conventions: 1.0,
      style: 0.8,
      locale_conventions: 1.2,
      audience_appropriateness: 0.8,
      design_and_markup: 2.0,
    },
  },
};

export const MQM_LQA_PROFILE_LIST: MqmLqaProfile[] = [
  MQM_LQA_PROFILES.general,
  MQM_LQA_PROFILES.legal_medical,
  MQM_LQA_PROFILES.marketing_creative,
  MQM_LQA_PROFILES.software_ui,
];

export const DEFAULT_PROJECT_MQM_CONFIG: ProjectMqmConfig = {
  profileId: 'general',
  app: 20,
  dpi: 15,
  failOnCritical: false,
  deduplicateRepeatedErrors: true,
};

export function createMqmConfigForProfile(
  profileId: MqmProfileId
): ProjectMqmConfig {
  const preset = MQM_LQA_PROFILES[profileId] ?? MQM_LQA_PROFILES.general;
  return {
    profileId: preset.id,
    app: preset.app,
    dpi: preset.dpi,
    failOnCritical: preset.failOnCritical,
    deduplicateRepeatedErrors: preset.deduplicateRepeatedErrors,
  };
}

export function resolveProjectMqmConfig(
  config?: Partial<ProjectMqmConfig>
): ProjectMqmConfig & { weights: Record<MqmDimension, number> } {
  const preset =
    MQM_LQA_PROFILES[config?.profileId ?? 'general'] ??
    MQM_LQA_PROFILES.general;
  const app =
    typeof config?.app === 'number' && Number.isFinite(config.app) && config.app > 0
      ? config.app
      : preset.app;
  const dpi =
    typeof config?.dpi === 'number' &&
    Number.isFinite(config.dpi) &&
    config.dpi > 0 &&
    config.dpi <= 100
      ? config.dpi
      : preset.dpi;

  const weights: Record<MqmDimension, number> = {
    ...preset.weights,
    ...(config?.dimensionWeights ?? {}),
  };

  return {
    profileId: preset.id,
    app,
    dpi,
    failOnCritical:
      typeof config?.failOnCritical === 'boolean'
        ? config.failOnCritical
        : preset.failOnCritical,
    deduplicateRepeatedErrors:
      typeof config?.deduplicateRepeatedErrors === 'boolean'
        ? config.deduplicateRepeatedErrors
        : preset.deduplicateRepeatedErrors,
    dimensionWeights: config?.dimensionWeights,
    weights,
  };
}

const CATEGORY_TO_MQM: Record<
  IssueCategory,
  { dimension: MqmDimension; subType: string }
> = {
  missing_translation: { dimension: 'accuracy', subType: 'Omission' },
  identical_source_target: { dimension: 'accuracy', subType: 'Untranslated' },
  mistranslation: { dimension: 'accuracy', subType: 'Mistranslation' },
  length_anomaly: { dimension: 'accuracy', subType: 'Addition / Omission' },
  alphanumeric_mismatch: { dimension: 'accuracy', subType: 'Code / Identifier' },
  glossary_violation: {
    dimension: 'terminology',
    subType: 'Inconsistent with terminology resource',
  },
  forbidden_term: { dimension: 'terminology', subType: 'Forbidden term' },
  source_to_target_inconsistency: {
    dimension: 'terminology',
    subType: 'Inconsistent use of terminology',
  },
  target_to_source_inconsistency: {
    dimension: 'terminology',
    subType: 'Inconsistent use of terminology',
  },
  unmatched_camelcase: {
    dimension: 'terminology',
    subType: 'Technical identifier',
  },
  unmatched_allcaps: {
    dimension: 'terminology',
    subType: 'Acronym / Constant',
  },
  repeated_words: {
    dimension: 'linguistic_conventions',
    subType: 'Duplication',
  },
  unpaired_brackets: {
    dimension: 'linguistic_conventions',
    subType: 'Punctuation',
  },
  unpaired_quotes: {
    dimension: 'linguistic_conventions',
    subType: 'Punctuation',
  },
  spelling: {
    dimension: 'linguistic_conventions',
    subType: 'Spelling',
  },
  whitespace_unicode: {
    dimension: 'linguistic_conventions',
    subType: 'Whitespace / Typography',
  },
  unnatural_phrasing: { dimension: 'style', subType: 'Awkward / Unnatural' },
  checklist_violation: { dimension: 'style', subType: 'Company style rule' },
  number_date_mismatch: {
    dimension: 'locale_conventions',
    subType: 'Date / Number format',
  },
  url_email_mismatch: {
    dimension: 'locale_conventions',
    subType: 'URI / Email format',
  },
  register_inconsistency: {
    dimension: 'audience_appropriateness',
    subType: 'Register / Tone',
  },
  tag_mismatch: {
    dimension: 'design_and_markup',
    subType: 'Markup / Inline tag',
  },
  subtitle_limit: {
    dimension: 'design_and_markup',
    subType: 'Subtitle CPS / Line length',
  },
  char_limit_exceeded: {
    dimension: 'design_and_markup',
    subType: 'Character limit / Truncation',
  },
};

export function mapIssueCategoryToMqm(category: IssueCategory): {
  dimension: MqmDimension;
  subType: string;
} {
  return (
    CATEGORY_TO_MQM[category] ?? {
      dimension: 'accuracy',
      subType: 'General',
    }
  );
}

/**
 * Maps Hermes 3-tier UI issue severity to ISO 5060 / MQM 2.0 severity levels:
 * - suggestion -> minor (1)
 * - warning    -> major (5)
 * - critical   -> critical (25)
 */
export function mapQaSeverityToMqm(severity: Severity): Exclude<MqmSeverity, 'neutral'> {
  if (severity === 'critical') return 'critical';
  if (severity === 'warning') return 'major';
  return 'minor';
}

export interface MqmDimensionStats {
  dimension: MqmDimension;
  labelEn: string;
  labelTr: string;
  shortTr: string;
  weight: number;
  counts: Record<MqmSeverity, number>;
  /** Total open items (including deduplicated Neutral items) in this dimension. */
  totalCount: number;
  /** ETPT_i = (Σ EC_{i,j} × Multiplier_j) × Weight_i */
  etpt: number;
  /** Share of APT (0–100%). */
  sharePercent: number;
}

export interface MqmSummary {
  /** Headline calibrated score (= cqs, clamped 0–100) */
  score: number;
  verdict: MqmVerdict;
  verdictLabel: string;
  passed: boolean;
  failedByCritical: boolean;
  profileId: MqmProfileId;
  profileLabel: string;
  /** Evaluated Word Count (EWC) */
  ewc: number;
  totalSourceWords: number;
  /** Alias for ewc (backward compatibility) */
  wordFloor: number;
  /** Absolute Penalty Total (APT = Σ ETPT_i) */
  apt: number;
  /** Alias for apt (backward compatibility) */
  totalPenalty: number;
  /** Raw Quality Score: 100 - (APT / EWC × 100), clamped 0–100 */
  rqs: number;
  /** Normalized Penalty Total per 1,000 words: (APT × 1000) / EWC */
  npt: number;
  /** Calibrated Quality Score: 100 - (NPT × SF), clamped 0–100 */
  cqs: number;
  /** Scaling Factor: SF = DPI / APP (e.g. 15 / 20 = 0.75) */
  sf: number;
  app: number;
  dpi: number;
  /** Passing score boundary (= 100 - DPI, default 85) */
  passingThreshold: number;
  /** Post-deduplication MQM 2.0 counts by severity */
  severityCounts: Record<MqmSeverity, number>;
  /** Count of repeated cross-segment items downgraded to Neutral (0) */
  deduplicatedCount: number;
  /** Number of Error Span Annotations included in this evaluation */
  errorSpanCount: number;
  /** 7-dimension diagnostic breakdown */
  dimensionBreakdown: MqmDimensionStats[];
  /** Legacy count fields (open non-ignored QA issues + error spans) */
  criticalCount: number;
  warningCount: number;
  suggestionCount: number;
}

export interface CalculateMqmOptions {
  config?: Partial<ProjectMqmConfig>;
  errorSpans?: readonly ErrorSpanAnnotation[];
  /** Optional explicit EWC override for sampled evaluations or exact formula tests. */
  evaluatedWordCount?: number;
}

function normalizeDedupSignature(text: string): string {
  return text
    .replace(/#\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('tr-TR');
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function clampScore(n: number): number {
  return round2(Math.max(0, Math.min(100, n)));
}

/**
 * Computes ISO 5060 / MQM Core 2.0 calibrated quality metrics across all 7
 * dimensions, incorporating open deterministic/AI QA findings AND reviewer
 * Error Span Annotations, with optional `failOnCritical` and cross-segment
 * `deduplicateRepeatedErrors` policies.
 */
export function calculateMqmScore(
  segments: Segment[],
  issues: QaIssue[],
  options?: CalculateMqmOptions
): MqmSummary {
  const resolvedConfig = resolveProjectMqmConfig(options?.config);
  const preset = MQM_LQA_PROFILES[resolvedConfig.profileId];
  const errorSpans = options?.errorSpans ?? [];

  const totalSourceWords = segments.reduce(
    (sum, seg) => sum + countSourceWords(seg.source),
    0
  );
  const ewc =
    typeof options?.evaluatedWordCount === 'number' &&
    Number.isFinite(options.evaluatedWordCount) &&
    options.evaluatedWordCount >= 0
      ? options.evaluatedWordCount
      : totalSourceWords;

  const sourceBySegId = new Map<string, string>();
  for (const seg of segments) {
    sourceBySegId.set(seg.id, seg.source);
  }

  // Initialize 7-dimension accumulators
  const dimCounts = new Map<MqmDimension, Record<MqmSeverity, number>>();
  for (const meta of MQM_DIMENSIONS) {
    dimCounts.set(meta.id, { neutral: 0, minor: 0, major: 0, critical: 0 });
  }

  const severityCounts: Record<MqmSeverity, number> = {
    neutral: 0,
    minor: 0,
    major: 0,
    critical: 0,
  };

  // Tracks first segment where each dedup key occurred so cross-segment repeats
  // become Neutral (0) when `deduplicateRepeatedErrors` is enabled.
  const firstSegmentByDedupKey = new Map<string, string>();
  let deduplicatedCount = 0;

  const recordEvaluationItem = (item: {
    segmentId: string;
    dimension: MqmDimension;
    severity: MqmSeverity;
    dedupKey: string;
  }) => {
    let effectiveSeverity = item.severity;

    if (
      resolvedConfig.deduplicateRepeatedErrors &&
      effectiveSeverity !== 'neutral'
    ) {
      const firstSeg = firstSegmentByDedupKey.get(item.dedupKey);
      if (firstSeg === undefined) {
        firstSegmentByDedupKey.set(item.dedupKey, item.segmentId);
      } else if (firstSeg !== item.segmentId) {
        effectiveSeverity = 'neutral';
        deduplicatedCount++;
      }
    }

    const bucket = dimCounts.get(item.dimension) ?? dimCounts.get('accuracy')!;
    bucket[effectiveSeverity]++;
    severityCounts[effectiveSeverity]++;
  };

  // 1. Evaluate open (not applied, not ignored) QA issues
  const openIssues = issues.filter((i) => !i.applied && !i.ignored);
  let legacyCritical = 0;
  let legacyWarning = 0;
  let legacySuggestion = 0;

  for (const issue of openIssues) {
    if (issue.severity === 'critical') legacyCritical++;
    else if (issue.severity === 'warning') legacyWarning++;
    else legacySuggestion++;

    const mapped = mapIssueCategoryToMqm(issue.category);
    const dimension = issue.mqmDimension ?? mapped.dimension;
    const mqmSev: MqmSeverity =
      issue.mqmSeverity ?? mapQaSeverityToMqm(issue.severity);

    // Distinct untranslated sentences stay distinct; identical repeated source
    // sentences or repeated terminology/style/tag issues deduplicate cleanly.
    const dedupDetail =
      issue.category === 'missing_translation' ||
      issue.category === 'identical_source_target'
        ? normalizeDedupSignature(
            sourceBySegId.get(issue.segmentId) || issue.title
          )
        : normalizeDedupSignature(issue.title);
    const dedupKey = `issue::${issue.category}::${dimension}::${dedupDetail}`;

    recordEvaluationItem({
      segmentId: issue.segmentId,
      dimension,
      severity: mqmSev,
      dedupKey,
    });
  }

  // 2. Evaluate reviewer Error Span Annotations
  const validSpans = errorSpans.filter(
    (span) => span.selectedText.trim().length > 0
  );
  for (const span of validSpans) {
    if (span.severity === 'critical') legacyCritical++;
    else if (span.severity === 'major') legacyWarning++;
    else legacySuggestion++;

    const dimension: MqmDimension = span.dimension ?? 'accuracy';
    const dedupKey = `span::${dimension}::${normalizeDedupSignature(
      span.selectedText
    )}`;

    recordEvaluationItem({
      segmentId: span.segmentId,
      dimension,
      severity: span.severity,
      dedupKey,
    });
  }

  // 3. Compute ETPT_i per dimension and APT = Σ ETPT_i
  let aptRaw = 0;
  const rawBreakdown = MQM_DIMENSIONS.map((meta) => {
    const counts = dimCounts.get(meta.id)!;
    const weight = resolvedConfig.weights[meta.id] ?? 1.0;
    const weightedErrorSum =
      counts.neutral * MQM2_SEVERITY_MULTIPLIERS.neutral +
      counts.minor * MQM2_SEVERITY_MULTIPLIERS.minor +
      counts.major * MQM2_SEVERITY_MULTIPLIERS.major +
      counts.critical * MQM2_SEVERITY_MULTIPLIERS.critical;
    const etpt = round2(weightedErrorSum * weight);
    aptRaw += etpt;
    const totalCount =
      counts.neutral + counts.minor + counts.major + counts.critical;

    return {
      dimension: meta.id,
      labelEn: meta.labelEn,
      labelTr: meta.labelTr,
      shortTr: meta.shortTr,
      weight,
      counts,
      totalCount,
      etpt,
      sharePercent: 0,
    };
  });

  const apt = round2(aptRaw);
  const dimensionBreakdown: MqmDimensionStats[] = rawBreakdown.map((item) => ({
    ...item,
    sharePercent: apt > 0 ? round2((item.etpt / apt) * 100) : 0,
  }));

  // 4. Compute RQS, NPT, SF = DPI / APP, CQS
  const sf = round2(resolvedConfig.dpi / resolvedConfig.app);
  const passingThreshold = round2(100 - resolvedConfig.dpi);

  let rqs: number;
  let npt: number;
  let cqs: number;

  if (ewc <= 0) {
    rqs = apt === 0 ? 100 : 0;
    npt = 0;
    cqs = apt === 0 ? 100 : 0;
  } else {
    rqs = clampScore(100 - (apt / ewc) * 100);
    npt = round2((apt * 1000) / ewc);
    cqs = clampScore(100 - npt * sf);
  }

  // 5. Verdict (ISO 5060 passing threshold + failOnCritical override)
  const failedByCritical =
    resolvedConfig.failOnCritical && severityCounts.critical > 0;
  const passed = !failedByCritical && cqs >= passingThreshold;

  let verdict: MqmVerdict = 'pass';
  let verdictLabel = 'Geçti (Pass)';

  if (failedByCritical) {
    verdict = 'fail';
    verdictLabel = 'Kaldı (Kritik Hata)';
  } else if (!passed) {
    verdict = 'fail';
    verdictLabel = 'Kaldı (Fail)';
  }

  return {
    score: cqs,
    verdict,
    verdictLabel,
    passed,
    failedByCritical,
    profileId: resolvedConfig.profileId,
    profileLabel: preset.label,
    ewc,
    totalSourceWords,
    wordFloor: ewc,
    apt,
    totalPenalty: apt,
    rqs,
    npt,
    cqs,
    sf,
    app: resolvedConfig.app,
    dpi: resolvedConfig.dpi,
    passingThreshold,
    severityCounts,
    deduplicatedCount,
    errorSpanCount: validSpans.length,
    dimensionBreakdown,
    criticalCount: legacyCritical,
    warningCount: legacyWarning,
    suggestionCount: legacySuggestion,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildMqmHtmlReport(
  project: Project,
  segments: Segment[],
  issues: QaIssue[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): string {
  const errorSpans = project.errorSpans ?? [];
  const mqm = calculateMqmScore(segments, issues, {
    config: project.mqmConfig,
    errorSpans,
  });
  const now = new Date().toLocaleString('tr-TR');
  const confirmedCount = segments.filter((s) =>
    Boolean(project.confirmedSegmentIds[s.id])
  ).length;
  const completionPct =
    segments.length > 0
      ? Math.round((confirmedCount / segments.length) * 100)
      : 0;

  const srcLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === sourceLang)?.label ?? sourceLang;
  const tgtLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === targetLang)?.label ?? targetLang;

  const verdictBadgeColor =
    mqm.verdict === 'pass'
      ? { bg: '#ecfdf5', text: '#047857', border: '#6ee7b7' }
      : mqm.verdict === 'revision'
        ? { bg: '#fffbeb', text: '#b45309', border: '#fcd34d' }
        : { bg: '#fff1f2', text: '#be123c', border: '#fda4af' };

  const segIndexById = new Map<string, number>();
  for (const s of segments) segIndexById.set(s.id, s.index);

  const distinctCategories = Array.from(
    new Set(issues.map((i) => i.categoryLabel))
  ).sort((a, b) => a.localeCompare(b, 'tr'));

  const dimensionRowsHtml = mqm.dimensionBreakdown
    .map(
      (dim) => `
      <tr>
        <td><strong>${escapeHtml(dim.labelTr)}</strong> <span style="color:#64748b;font-size:11px;">(${escapeHtml(dim.labelEn)})</span></td>
        <td style="text-align:right;font-family:monospace;">${dim.weight.toFixed(1)}×</td>
        <td style="text-align:right;font-family:monospace;">${dim.counts.critical} / ${dim.counts.major} / ${dim.counts.minor} / ${dim.counts.neutral}</td>
        <td style="text-align:right;font-weight:700;font-family:monospace;">${dim.etpt.toFixed(1)}</td>
        <td style="width:180px;">
          <div style="display:flex;align-items:center;gap:8px;">
            <div style="flex:1;height:8px;background:#e2e8f0;border-radius:4px;overflow:hidden;">
              <div style="height:100%;width:${Math.min(100, dim.sharePercent)}%;background:#1849C6;"></div>
            </div>
            <span style="font-family:monospace;font-size:11px;min-width:42px;text-align:right;">%${dim.sharePercent.toFixed(1)}</span>
          </div>
        </td>
      </tr>`
    )
    .join('');

  const spanRowsHtml =
    errorSpans.length === 0
      ? ''
      : `
      <h2>Error Span İşaretleri (${errorSpans.length})</h2>
      <table style="margin-bottom:20px;">
        <thead>
          <tr>
            <th>Seg</th>
            <th>Şiddet</th>
            <th>Boyut</th>
            <th>İşaretlenen Metin</th>
            <th>Not</th>
          </tr>
        </thead>
        <tbody>
          ${errorSpans
            .map((span) => {
              const meta = SPAN_SEVERITY_META[span.severity];
              const dimMeta =
                MQM_DIMENSIONS.find((d) => d.id === (span.dimension ?? 'accuracy')) ??
                MQM_DIMENSIONS[1];
              const segIdx = segIndexById.get(span.segmentId) ?? 0;
              return `
              <tr>
                <td style="font-family:monospace;font-weight:700;">#${segIdx}</td>
                <td><strong>${escapeHtml(meta.symbol)} ${escapeHtml(meta.label)}</strong></td>
                <td>${escapeHtml(dimMeta.labelTr)}</td>
                <td><mark style="background:#fef3c7;padding:1px 4px;border-radius:3px;">${escapeHtml(span.selectedText)}</mark></td>
                <td>${span.note ? escapeHtml(span.note) : '—'}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>`;

  const issueRowsHtml =
    issues.length === 0
      ? `<tr><td colspan="6" style="text-align:center;color:#047857;padding:24px;font-weight:600;">Otomatik QA motorunda açık bulgu bulunmuyor.</td></tr>`
      : issues
          .map((issue) => {
            const sevStyle = issue.ignored
              ? 'background:#f1f5f9;color:#64748b;border:1px solid #cbd5e1;'
              : issue.applied
                ? 'background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;'
                : issue.severity === 'critical'
                  ? 'background:#fff1f2;color:#be123c;border:1px solid #fecdd3;'
                  : issue.severity === 'warning'
                    ? 'background:#fffbeb;color:#b45309;border:1px solid #fde68a;'
                    : 'background:#f0f9ff;color:#0369a1;border:1px solid #bae6fd;';
            const statusText = issue.ignored
              ? 'Yoksayıldı'
              : issue.applied
                ? 'Uygulandı'
                : SEVERITY_LABELS[issue.severity];
            return `
            <tr class="qa-row" data-sev="${escapeHtml(issue.severity)}" data-cat="${escapeHtml(issue.categoryLabel)}" data-ignored="${issue.ignored ? '1' : '0'}" style="${issue.applied || issue.ignored ? 'opacity:0.65;' : ''}">
              <td style="font-family:monospace;font-weight:700;white-space:nowrap;">#${issue.segmentIndex}</td>
              <td style="white-space:nowrap;"><span class="pill" style="${sevStyle}">${escapeHtml(statusText)}</span></td>
              <td style="white-space:nowrap;">${escapeHtml(issue.categoryLabel)}</td>
              <td><strong>${escapeHtml(issue.title)}</strong><div style="margin-top:3px;color:#475569;">${escapeHtml(issue.description)}</div></td>
              <td dir="auto" style="font-size:12px;color:#0f766e;">${issue.suggestedFix ? escapeHtml(issue.suggestedFix) : '—'}</td>
              <td style="white-space:nowrap;font-size:11px;color:#64748b;">${issue.engine === 'ai' ? 'AI' : 'Kural'}</td>
            </tr>`;
          })
          .join('');

  const hermesMarkSvg = buildHermesMarkSvg({
    size: 26,
    monochrome: true,
    className: 'brand-mark',
  });

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Hermes ISO 5060 / MQM 2.0 Sertifikası — ${escapeHtml(project.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px;
      background: #f1f5f9;
      color: #0f172a;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.5;
    }
    .sheet {
      max-width: 1040px;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
      overflow: hidden;
    }
    .topbar {
      background: #ffffff;
      color: #111827;
      border-bottom: 1px solid #e2e8f0;
      padding: 26px 32px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
    .brand-mark { display: block; flex-shrink: 0; }
    .brand-wordmark { font-size: 18px; font-weight: 600; letter-spacing: -0.02em; line-height: 1; color: #111827; }
    .brand-meta { font-size: 12px; font-weight: 500; color: #475569; padding-left: 10px; border-left: 1px solid #cbd5e1; }
    h1 { margin: 4px 0 6px; font-size: 24px; font-weight: 700; color: #111827; }
    .meta { font-size: 13px; color: #475569; }
    .print-btn {
      background: #1849C6;
      color: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .print-btn:hover { background: #143da8; }
    .content { padding: 28px 32px; }
    .hero-grid { display: grid; grid-template-columns: 1.25fr 2fr; gap: 20px; margin-bottom: 24px; }
    .score-card {
      border-radius: 14px;
      border: 1px solid ${verdictBadgeColor.border};
      background: ${verdictBadgeColor.bg};
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .score-label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: ${verdictBadgeColor.text}; }
    .score-value { font-size: 42px; font-weight: 800; line-height: 1.1; margin: 6px 0; color: #0f172a; font-variant-numeric: tabular-nums; }
    .verdict-pill {
      display: inline-block;
      align-self: flex-start;
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      background: ${verdictBadgeColor.text};
      color: #ffffff;
    }
    .stats-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .stat-box { border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; background: #f8fafc; }
    .stat-title { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 600; }
    .stat-num { font-size: 19px; font-weight: 700; margin-top: 4px; color: #0f172a; font-variant-numeric: tabular-nums; }
    .stat-sub { font-size: 11px; color: #64748b; margin-top: 2px; }
    h2 { font-size: 15px; margin: 24px 0 10px; color: #1e293b; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th {
      text-align: left;
      background: #f8fafc;
      color: #475569;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 10px 12px;
      border-bottom: 1px solid #cbd5e1;
    }
    td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; }
    .footer {
      padding: 16px 32px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      font-size: 11px;
      color: #64748b;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
    }
    @media (max-width: 760px) {
      .hero-grid { grid-template-columns: 1fr; }
      .stats-grid { grid-template-columns: repeat(2, 1fr); }
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { box-shadow: none; border: none; border-radius: 0; }
      .print-btn, .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="topbar">
      <div>
        <div class="brand-row">
          ${hermesMarkSvg}
          <span class="brand-wordmark">Hermes</span>
          <span class="brand-meta">v${__APP_VERSION__} • ISO 5060 / MQM 2.0 Kalite Sertifikası</span>
        </div>
        <h1>${escapeHtml(project.name)}</h1>
        <div class="meta">
          Dil Çifti: <strong>${escapeHtml(srcLangLabel)} → ${escapeHtml(tgtLangLabel)}</strong>
          &nbsp;|&nbsp; LQA Profili: <strong>${escapeHtml(mqm.profileLabel)}</strong>
          &nbsp;|&nbsp; Tarih: <strong>${escapeHtml(now)}</strong>
        </div>
      </div>
      <button class="print-btn" onclick="window.print()">PDF Olarak Yazdır / Kaydet</button>
    </div>

    <div class="content">
      <div class="hero-grid">
        <div class="score-card">
          <div class="score-label">Kalibre Kalite Skoru (CQS)</div>
          <div class="score-value">${mqm.cqs.toFixed(1)}<span style="font-size:20px;color:#64748b;font-weight:600;"> / 100</span></div>
          <span class="verdict-pill">${escapeHtml(mqm.verdictLabel)}</span>
          <div style="margin-top:10px;font-size:11px;color:#475569;">
            RQS: <strong>${mqm.rqs.toFixed(1)}</strong> • NPT: <strong>${mqm.npt.toFixed(1)}</strong> /1K • Geçme: <strong>≥${mqm.passingThreshold.toFixed(0)}</strong>
          </div>
        </div>

        <div class="stats-grid">
          <div class="stat-box">
            <div class="stat-title">EWC (Değerlendirilen)</div>
            <div class="stat-num">${mqm.ewc} kelime</div>
            <div class="stat-sub">${segments.length} seg (${confirmedCount} onaylı, %${completionPct})</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">APT (Toplam Ceza)</div>
            <div class="stat-num">${mqm.apt.toFixed(1)}</div>
            <div class="stat-sub">SF = ${mqm.dpi}/${mqm.app} = ${mqm.sf.toFixed(2)}</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Critical (×25)</div>
            <div class="stat-num" style="color:#be123c;">${mqm.severityCounts.critical}</div>
            <div class="stat-sub">${mqm.failedByCritical ? 'Tek Kritik = FAIL tetiklendi' : `${mqm.severityCounts.critical * 25} baz ceza`}</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Major (×5)</div>
            <div class="stat-num" style="color:#b45309;">${mqm.severityCounts.major}</div>
            <div class="stat-sub">${mqm.severityCounts.major * 5} baz ceza</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Minor (×1)</div>
            <div class="stat-num" style="color:#0369a1;">${mqm.severityCounts.minor}</div>
            <div class="stat-sub">${mqm.severityCounts.minor} baz ceza</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Nötr / Tekrar (×0)</div>
            <div class="stat-num">${mqm.severityCounts.neutral}</div>
            <div class="stat-sub">${mqm.deduplicatedCount} tekilleştirildi • ${mqm.errorSpanCount} span</div>
          </div>
        </div>
      </div>

      <h2>Tanısal Kök Neden Dağılımı (7 MQM 2.0 Boyutu)</h2>
      <table style="margin-bottom:20px;">
        <thead>
          <tr>
            <th>MQM 2.0 Boyutu</th>
            <th style="text-align:right;">Ağırlık</th>
            <th style="text-align:right;">Crit / Maj / Min / Nötr</th>
            <th style="text-align:right;">ETPT</th>
            <th>Ceza Payı</th>
          </tr>
        </thead>
        <tbody>${dimensionRowsHtml}</tbody>
      </table>

      ${spanRowsHtml}

      <h2>Detaylı QA Hata Listesi</h2>
      <div class="no-print" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
        <select id="qaSevFilter" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;background:#fff;">
          <option value="all">Tüm Önem Düzeyleri</option>
          <option value="critical">Kritik</option>
          <option value="warning">Uyarı</option>
          <option value="suggestion">Öneri</option>
        </select>
        <select id="qaCatFilter" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;background:#fff;">
          <option value="all">Tüm Kategoriler</option>
          ${distinctCategories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
        </select>
        <input id="qaSearch" type="search" placeholder="Bulgularda ara..." style="flex:1;min-width:160px;padding:5px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" />
        <span id="qaCountLabel" style="font-size:12px;color:#475569;font-weight:600;">${issues.length} bulgu</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Seg</th>
            <th>Önem / Durum</th>
            <th>Kategori</th>
            <th>Açıklama</th>
            <th>Düzeltme Önerisi</th>
            <th>Motor</th>
          </tr>
        </thead>
        <tbody id="qaRowsBody">${issueRowsHtml}</tbody>
      </table>
    </div>

    <div class="footer">
      <span>Hermes — CAT &amp; QA Studio v${__APP_VERSION__} ile oluşturuldu</span>
      <span>ISO 5060 / MQM 2.0: Neutral=0, Minor=1, Major=5, Critical=25 • CQS = 100 - (NPT × ${mqm.sf.toFixed(2)})</span>
    </div>
  </div>
  <script>
    (function(){
      var sev = document.getElementById('qaSevFilter');
      var cat = document.getElementById('qaCatFilter');
      var q = document.getElementById('qaSearch');
      var lbl = document.getElementById('qaCountLabel');
      var rows = Array.prototype.slice.call(document.querySelectorAll('tr.qa-row'));
      function apply(){
        var sv = sev ? sev.value : 'all';
        var cv = cat ? cat.value : 'all';
        var qv = q ? q.value.toLowerCase().trim() : '';
        var shown = 0;
        rows.forEach(function(r){
          var okSev = sv === 'all' || r.getAttribute('data-sev') === sv;
          var okCat = cv === 'all' || r.getAttribute('data-cat') === cv;
          var okQ = !qv || (r.textContent || '').toLowerCase().indexOf(qv) !== -1;
          var vis = okSev && okCat && okQ;
          r.style.display = vis ? '' : 'none';
          if (vis) shown++;
        });
        if (lbl) lbl.textContent = shown + ' bulgu';
      }
      if (sev) sev.addEventListener('change', apply);
      if (cat) cat.addEventListener('change', apply);
      if (q) q.addEventListener('input', apply);
    })();
  </script>
</body>
</html>`;
}

export async function downloadMqmHtmlReport(
  project: Project,
  segments: Segment[],
  issues: QaIssue[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<SaveFileResult> {
  const html = buildMqmHtmlReport(
    project,
    segments,
    issues,
    sourceLang,
    targetLang
  );
  return saveExportedFile(
    `${slugifyFileName(project.name)}-qa-sertifikasi.html`,
    html,
    'text/html;charset=utf-8'
  );
}
