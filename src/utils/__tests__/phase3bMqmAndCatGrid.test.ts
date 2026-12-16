// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ErrorSpanAnnotation, QaIssue, Segment } from '../../types/qa';
import {
  analyzeProjectSegments,
  buildAnalysisCsv,
  buildAnalysisHtmlReport,
  calculateWeightedAnalysis,
  DEFAULT_MATCH_RATES,
  deleteCatRatePreset,
  loadCatRatePresets,
  saveCatRatePreset,
  type TmContextRecord,
} from '../analysisUtils';
import { buildAnnotatedTextRuns, createErrorSpan } from '../errorSpans';
import {
  calculateMqmScore,
  createMqmConfigForProfile,
  MQM_DIMENSIONS,
  MQM2_SEVERITY_MULTIPLIERS,
} from '../mqmUtils';

function makeSegment(
  index: number,
  source: string,
  target: string,
  meta?: Segment['meta']
): Segment {
  return {
    id: `seg-${index}`,
    index,
    lineGroup: index - 1,
    source,
    target,
    meta,
  };
}

function makeWords(count: number): string {
  return Array.from({ length: count }, (_, i) => `word${i + 1}`).join(' ');
}

function makeIssue(overrides: Partial<QaIssue>): QaIssue {
  return {
    id: `iss-${Math.random().toString(36).slice(2, 7)}`,
    segmentId: 'seg-1',
    segmentIndex: 1,
    engine: 'deterministic',
    category: 'glossary_violation',
    categoryLabel: 'Terimce İhlali',
    severity: 'warning',
    title: 'Terimce İhlali: "contract"',
    description: 'Sözlükçe terimi eksik.',
    ...overrides,
  };
}

describe('Phase 3B — ISO 5060 / MQM 2.0 Calibrated Scoring Engine', () => {
  it('computes exact ETPT, APT, RQS, NPT, SF (DPI/APP = 0.75) and CQS across 7 dimensions', () => {
    // 1,000 evaluated source words across 2 segments
    const segments: Segment[] = [
      makeSegment(1, makeWords(500), 'Çeviri 1'),
      makeSegment(2, makeWords(500), 'Çeviri 2'),
    ];

    const issues: QaIssue[] = [
      // Terminology: 1 Major (5) + 1 Minor (1) => base 6
      makeIssue({
        id: 'i1',
        segmentId: 'seg-1',
        category: 'glossary_violation',
        severity: 'warning',
        mqmSeverity: 'major',
        title: 'Terimce A',
      }),
      makeIssue({
        id: 'i2',
        segmentId: 'seg-1',
        category: 'glossary_violation',
        severity: 'suggestion',
        mqmSeverity: 'minor',
        title: 'Terimce B',
      }),
      // Design and markup: 1 Major (5) => base 5
      makeIssue({
        id: 'i3',
        segmentId: 'seg-2',
        segmentIndex: 2,
        category: 'tag_mismatch',
        severity: 'warning',
        mqmSeverity: 'major',
        title: 'Etiket eksik: <g id="1">',
      }),
      // Neutral issue => 0 penalty
      makeIssue({
        id: 'i4',
        segmentId: 'seg-2',
        segmentIndex: 2,
        category: 'unnatural_phrasing',
        severity: 'suggestion',
        mqmSeverity: 'neutral',
        title: 'Tercih notu',
      }),
    ];

    expect(MQM_DIMENSIONS).toHaveLength(7);
    expect(MQM2_SEVERITY_MULTIPLIERS).toEqual({
      neutral: 0,
      minor: 1,
      major: 5,
      critical: 25,
    });

    // General profile: all dimension weights = 1.0, APP = 20, DPI = 15 => SF = 0.75
    const generalSummary = calculateMqmScore(segments, issues, {
      config: {
        profileId: 'general',
        app: 20,
        dpi: 15,
        failOnCritical: false,
        deduplicateRepeatedErrors: false,
      },
    });

    expect(generalSummary.ewc).toBe(1000);
    expect(generalSummary.sf).toBe(0.75);
    // ETPT(terminology) = (1*5 + 1*1)*1.0 = 6; ETPT(design_and_markup) = 5*1.0 = 5 => APT = 11
    expect(generalSummary.apt).toBe(11);
    // RQS = 100 - (11 / 1000 * 100) = 98.9
    expect(generalSummary.rqs).toBe(98.9);
    // NPT = (11 * 1000) / 1000 = 11
    expect(generalSummary.npt).toBe(11);
    // CQS = 100 - (11 * 0.75) = 91.75
    expect(generalSummary.cqs).toBe(91.75);
    expect(generalSummary.passed).toBe(true);
    expect(generalSummary.verdict).toBe('pass');

    const termDim = generalSummary.dimensionBreakdown.find(
      (d) => d.dimension === 'terminology'
    );
    const designDim = generalSummary.dimensionBreakdown.find(
      (d) => d.dimension === 'design_and_markup'
    );
    expect(termDim?.etpt).toBe(6);
    expect(designDim?.etpt).toBe(5);

    // Software / UI profile: design_and_markup weight = 2.0, terminology weight = 1.8
    // ETPT(terminology) = 6 * 1.8 = 10.8; ETPT(design_and_markup) = 5 * 2.0 = 10.0 => APT = 20.8
    const softwareSummary = calculateMqmScore(segments, issues, {
      config: createMqmConfigForProfile('software_ui'),
    });
    expect(softwareSummary.apt).toBe(20.8);
    expect(softwareSummary.npt).toBe(20.8);
    // CQS = 100 - (20.8 * 0.75) = 84.4 < 85 => FAIL
    expect(softwareSummary.cqs).toBe(84.4);
    expect(softwareSummary.passed).toBe(false);
    expect(softwareSummary.verdict).toBe('fail');
  });

  it('forces FAIL when failOnCritical is enabled even if numerical CQS is very high', () => {
    // 5,000 source words + 1 Critical error (25 APT) => NPT = 5, CQS = 96.25 (well above 85)
    const segments: Segment[] = [
      makeSegment(1, makeWords(5000), 'Büyük hukuki belge metni'),
    ];
    const issues: QaIssue[] = [
      makeIssue({
        id: 'crit-1',
        segmentId: 'seg-1',
        category: 'mistranslation',
        severity: 'critical',
        mqmSeverity: 'critical',
        title: 'Kritik anlam tersine çevrilmesi',
      }),
    ];

    const withoutFailOnCritical = calculateMqmScore(segments, issues, {
      config: {
        profileId: 'general',
        app: 20,
        dpi: 15,
        failOnCritical: false,
        deduplicateRepeatedErrors: true,
      },
    });
    expect(withoutFailOnCritical.cqs).toBe(96.25);
    expect(withoutFailOnCritical.failedByCritical).toBe(false);
    expect(withoutFailOnCritical.passed).toBe(true);
    expect(withoutFailOnCritical.verdict).toBe('pass');

    const withFailOnCritical = calculateMqmScore(segments, issues, {
      config: {
        profileId: 'general',
        app: 20,
        dpi: 15,
        failOnCritical: true,
        deduplicateRepeatedErrors: true,
      },
    });
    expect(withFailOnCritical.cqs).toBe(96.25);
    expect(withFailOnCritical.failedByCritical).toBe(true);
    expect(withFailOnCritical.passed).toBe(false);
    expect(withFailOnCritical.verdict).toBe('fail');

    // Legal/Medical preset enables failOnCritical automatically
    const legalSummary = calculateMqmScore(segments, issues, {
      config: createMqmConfigForProfile('legal_medical'),
    });
    expect(legalSummary.failedByCritical).toBe(true);
    expect(legalSummary.verdict).toBe('fail');
  });

  it('downgrades cross-segment repeated errors to Neutral (0) when deduplicateRepeatedErrors is enabled', () => {
    const segments: Segment[] = [
      makeSegment(1, makeWords(400), 'Kontrat imzalandı.'),
      makeSegment(2, makeWords(300), 'Kontrat güncellendi.'),
      makeSegment(3, makeWords(300), 'Kontrat onaylandı.'),
    ];

    // Same terminology error repeated across 3 distinct segments
    const issues: QaIssue[] = [
      makeIssue({
        id: 'rep-1',
        segmentId: 'seg-1',
        segmentIndex: 1,
        category: 'glossary_violation',
        severity: 'warning',
        mqmSeverity: 'major',
        title: 'Terimce İhlali: "contract" → "sözleşme"',
      }),
      makeIssue({
        id: 'rep-2',
        segmentId: 'seg-2',
        segmentIndex: 2,
        category: 'glossary_violation',
        severity: 'warning',
        mqmSeverity: 'major',
        title: 'Terimce İhlali: "contract" → "sözleşme"',
      }),
      makeIssue({
        id: 'rep-3',
        segmentId: 'seg-3',
        segmentIndex: 3,
        category: 'glossary_violation',
        severity: 'warning',
        mqmSeverity: 'major',
        title: 'Terimce İhlali: "contract" → "sözleşme"',
      }),
    ];

    const dedupOff = calculateMqmScore(segments, issues, {
      config: {
        profileId: 'general',
        app: 20,
        dpi: 15,
        failOnCritical: false,
        deduplicateRepeatedErrors: false,
      },
    });
    expect(dedupOff.apt).toBe(15); // 3 * 5
    expect(dedupOff.severityCounts.major).toBe(3);
    expect(dedupOff.severityCounts.neutral).toBe(0);
    expect(dedupOff.deduplicatedCount).toBe(0);

    const dedupOn = calculateMqmScore(segments, issues, {
      config: {
        profileId: 'general',
        app: 20,
        dpi: 15,
        failOnCritical: false,
        deduplicateRepeatedErrors: true,
      },
    });
    expect(dedupOn.apt).toBe(5); // 1st occurrence = 5, 2nd & 3rd = 0 (Neutral)
    expect(dedupOn.severityCounts.major).toBe(1);
    expect(dedupOn.severityCounts.neutral).toBe(2);
    expect(dedupOn.deduplicatedCount).toBe(2);
    expect(dedupOn.cqs).toBe(96.25); // 100 - 5 * 0.75
  });

  it('creates Error Span Annotations, slices non-overlapping runs, and feeds spans directly into MQM 2.0 score', () => {
    const targetText = 'Müşteri kontrat metnini derhal onayladı.';
    const span1 = createErrorSpan({
      segmentId: 'seg-1',
      targetText,
      start: 8,
      end: 15,
      severity: 'major',
      dimension: 'terminology',
      note: 'kontrat yerine sözleşme',
    });
    const span2 = createErrorSpan({
      segmentId: 'seg-1',
      targetText,
      start: 24,
      end: 30,
      severity: 'minor',
      dimension: 'style',
      note: 'daha doğal ifade seçilebilir',
    });

    expect(span1).not.toBeNull();
    expect(span2).not.toBeNull();
    expect(span1?.selectedText).toBe('kontrat');
    expect(span2?.selectedText).toBe('derhal');

    const spans = [span1!, span2!] as ErrorSpanAnnotation[];
    const runs = buildAnnotatedTextRuns(targetText, spans);
    expect(runs.map((r) => r.text).join('')).toBe(targetText);
    expect(runs.filter((r) => Boolean(r.span))).toHaveLength(2);

    const segments = [makeSegment(1, makeWords(500), targetText)];
    const summary = calculateMqmScore(segments, [], {
      config: {
        profileId: 'general',
        app: 20,
        dpi: 15,
        failOnCritical: false,
        deduplicateRepeatedErrors: true,
      },
      errorSpans: spans,
    });

    // Major (5) + Minor (1) = 6 APT over 500 EWC => NPT = 12, CQS = 100 - 12 * 0.75 = 91.0
    expect(summary.errorSpanCount).toBe(2);
    expect(summary.apt).toBe(6);
    expect(summary.npt).toBe(12);
    expect(summary.cqs).toBe(91);
    expect(summary.passed).toBe(true);
  });
});

describe('Phase 3B — CAT Grid Context-Aware Matching & Weighted Word Analysis', () => {
  it('classifies %103 key matches, %101–102 ICE context matches, repetitions, and all fuzzy bands accurately', async () => {
    const segments: Segment[] = [
      // Seg 1: %103 Key/ID match (2 words)
      makeSegment(1, 'Save changes', '', { keyPath: 'buttons.save' }),
      // Seg 2: %101–102 Context Match (prev = 'Save changes', next = 'Export report' -> full 102%, 3 words)
      makeSegment(2, 'Open user settings', ''),
      // Seg 3: %100 exact TM match (no matching neighbor in context records, 2 words)
      makeSegment(3, 'Export report', ''),
      // Seg 4: Intra-document repetition of Seg 3 (2 words)
      makeSegment(4, 'Export report', ''),
      // Seg 5: %95–99 fuzzy (4 words)
      makeSegment(5, 'Click confirm to continue', ''),
      // Seg 6: %85–94 fuzzy (4 words)
      makeSegment(6, 'Upload your document now', ''),
      // Seg 7: %75–84 fuzzy (4 words)
      makeSegment(7, 'Review all pending items', ''),
      // Seg 8: %50–74 fuzzy (4 words)
      makeSegment(8, 'Check local security policy', ''),
      // Seg 9: New words < 50% (5 words)
      makeSegment(9, 'Completely new original sentence here', ''),
    ];

    const tmContextRecords: TmContextRecord[] = [
      {
        source: 'Save changes',
        keyId: 'buttons.save',
        nextSource: 'Open user settings',
      },
      {
        source: 'Open user settings',
        prevSource: 'Save changes',
        nextSource: 'Export report',
      },
    ];

    const scoreMap: Record<string, number> = {
      'Export report': 100,
      'Click confirm to continue': 97,
      'Upload your document now': 88,
      'Review all pending items': 79,
      'Check local security policy': 62,
      'Completely new original sentence here': 20,
    };

    const result = await analyzeProjectSegments(segments, 'EN', {
      tmContextRecords,
      skipStoredTmContext: true,
      scoreLookup: (queries) => queries.map((q) => scoreMap[q] ?? 0),
    });

    const byKey = new Map(result.buckets.map((b) => [b.key, b]));
    expect(result.totalSegments).toBe(9);
    expect(result.totalWords).toBe(30);

    expect(byKey.get('key_match')?.words).toBe(2);
    expect(byKey.get('context_match')?.words).toBe(3);
    expect(result.contextBreakdown.keyMatch103).toBe(1);
    expect(result.contextBreakdown.fullContext102).toBe(1);
    expect(byKey.get('repetition')?.words).toBe(2);
    expect(byKey.get('exact')?.words).toBe(2);
    expect(byKey.get('fuzzy_95_99')?.words).toBe(4);
    expect(byKey.get('fuzzy_85_94')?.words).toBe(4);
    expect(byKey.get('fuzzy_75_84')?.words).toBe(4);
    expect(byKey.get('fuzzy_50_74')?.words).toBe(4);
    expect(byKey.get('no_match')?.words).toBe(5);

    // Weighted word calculation with industry defaults:
    // 2*0.10 + 3*0.10 + 2*0.25 + 2*0.30 + 4*0.50 + 4*0.60 + 4*0.80 + 4*1.0 + 5*1.0
    // = 0.2 + 0.3 + 0.5 + 0.6 + 2.0 + 2.4 + 3.2 + 4.0 + 5.0 = 18.2 weighted words!
    const calc = calculateWeightedAnalysis(result, DEFAULT_MATCH_RATES, 2.0);
    expect(Number(calc.weightedWords.toFixed(2))).toBe(18.2);
    expect(Number(calc.rawCost.toFixed(2))).toBe(60.0);
    expect(Number(calc.weightedCost.toFixed(2))).toBe(36.4);
    expect(Number(calc.savingsAmount.toFixed(2))).toBe(23.6);
    expect(calc.savingsPercent).toBe(39.3);

    // Exports: UTF-8 BOM CSV & printable HTML summary
    const csv = buildAnalysisCsv(result, DEFAULT_MATCH_RATES, 2.0, 'TRY');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('%103 Anahtar / ID');
    expect(csv).toContain('%101–102 Bağlam');
    expect(csv).toContain('TM / Tekrar Tasarrufu');

    const html = buildAnalysisHtmlReport(
      'Demo CAT',
      'EN → TR',
      result,
      DEFAULT_MATCH_RATES,
      2.0,
      'TRY',
      'Sektör Varsayılanı'
    );
    expect(html).toContain('CAT Grid Kelime Analizi');
    expect(html).toContain('18.2');
    expect(html).toContain('PDF Olarak Yazdır');
  });

  it('persists and deletes custom client CAT rate presets in localStorage', () => {
    localStorage.clear();
    const initial = loadCatRatePresets();
    expect(initial).toHaveLength(1);
    expect(initial[0].isBuiltIn).toBe(true);

    const customRates = { ...DEFAULT_MATCH_RATES, exact: 20, repetition: 15 };
    const afterSave = saveCatRatePreset('Acme Müşteri', customRates, 'EUR', 0.12);
    expect(afterSave).toHaveLength(2);
    const saved = afterSave.find((p) => p.name === 'Acme Müşteri');
    expect(saved?.rates.exact).toBe(20);
    expect(saved?.rates.repetition).toBe(15);
    expect(saved?.currency).toBe('EUR');

    const reloaded = loadCatRatePresets();
    expect(reloaded).toHaveLength(2);

    const afterDelete = deleteCatRatePreset(saved!.id);
    expect(afterDelete).toHaveLength(1);
  });
});
