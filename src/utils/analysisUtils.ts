import { buildHermesMarkSvg } from '../components/HermesLogo';
import { batchBestTmScores, listTmEntries } from '../services/tmService';
import { fileIdOf, neighbourInFile } from './projectFiles';
import {
  matchesTmLangPair,
  type CurrencyCode,
  type LanguageCode,
  type Segment,
  type TmEntry,
} from '../types/qa';
import {
  saveExportedFile,
  slugifyFileName,
  type SaveFileResult,
} from './downloadUtils';
import {
  containsTurkishSpecificChars,
  normalizeForSearch,
} from './textNorm';

/**
 * Professional 9-band CAT Grid match categories:
 * - key_match      (%103 Key/ID match for JSON / XLIFF)
 * - context_match  (%101–102 ICE / Context match via prev/next neighbors)
 * - repetition     (Intra-document repetitions)
 * - exact          (%100 Exact TM match)
 * - fuzzy_95_99    (%95–99 High fuzzy)
 * - fuzzy_85_94    (%85–94 Medium-high fuzzy)
 * - fuzzy_75_84    (%75–84 Medium fuzzy)
 * - fuzzy_50_74    (%50–74 Low fuzzy)
 * - no_match       (New words / < %50)
 */
export type MatchBucketKey =
  | 'key_match'
  | 'context_match'
  | 'repetition'
  | 'exact'
  | 'fuzzy_95_99'
  | 'fuzzy_85_94'
  | 'fuzzy_75_84'
  | 'fuzzy_50_74'
  | 'no_match';

export interface MatchBucketStats {
  key: MatchBucketKey;
  label: string;
  shortLabel: string;
  segments: number;
  words: number;
  wordPercent: number;
}

export interface ProjectAnalysisResult {
  buckets: MatchBucketStats[];
  totalSegments: number;
  totalWords: number;
  contextBreakdown: {
    keyMatch103: number;
    fullContext102: number;
    partialContext101: number;
  };
  /** Each file of a multi-file project; they add up to the numbers above. */
  files?: Array<{ label: string; result: ProjectAnalysisResult }>;
}

export type MatchRatesMap = Record<MatchBucketKey, number>;

/**
 * Industry-standard CAT weighting grid (default profile).
 */
export const DEFAULT_MATCH_RATES: MatchRatesMap = {
  key_match: 10,
  context_match: 10,
  repetition: 25,
  exact: 30,
  fuzzy_95_99: 50,
  fuzzy_85_94: 60,
  fuzzy_75_84: 80,
  fuzzy_50_74: 100,
  no_match: 100,
};

export interface CatRatePreset {
  id: string;
  name: string;
  rates: MatchRatesMap;
  currency?: CurrencyCode;
  unitPrice?: number;
  isBuiltIn?: boolean;
}

export const BUILT_IN_CAT_PRESET: CatRatePreset = {
  id: 'default-industry',
  name: 'Sektör Varsayılanı (Standart CAT)',
  rates: { ...DEFAULT_MATCH_RATES },
  isBuiltIn: true,
};

const CAT_PRESETS_STORAGE_KEY = 'hermes_cat_grid_presets_v1';

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  TRY: '₺',
  USD: '$',
  EUR: '€',
};

const BUCKET_META: Array<{
  key: MatchBucketKey;
  label: string;
  shortLabel: string;
}> = [
  {
    key: 'key_match',
    label: '%103 Anahtar / ID Eşleşmesi (JSON / XLIFF)',
    shortLabel: '%103 Anahtar/ID',
  },
  {
    key: 'context_match',
    label: '%101–102 Bağlam Eşleşmesi (ICE / Context)',
    shortLabel: '%101–102 Bağlam',
  },
  {
    key: 'repetition',
    label: 'Tekrarlar (Repetitions)',
    shortLabel: 'Tekrarlar',
  },
  {
    key: 'exact',
    label: '%100 Tam Eşleşme (Exact Match)',
    shortLabel: '%100 Tam',
  },
  {
    key: 'fuzzy_95_99',
    label: '%95–99 Bulanık Eşleşme',
    shortLabel: '%95–99',
  },
  {
    key: 'fuzzy_85_94',
    label: '%85–94 Bulanık Eşleşme',
    shortLabel: '%85–94',
  },
  {
    key: 'fuzzy_75_84',
    label: '%75–84 Bulanık Eşleşme',
    shortLabel: '%75–84',
  },
  {
    key: 'fuzzy_50_74',
    label: '%50–74 Bulanık Eşleşme',
    shortLabel: '%50–74',
  },
  {
    key: 'no_match',
    label: 'Yeni Kelimeler (< %50 / No Match)',
    shortLabel: 'Yeni Kelimeler',
  },
];

export interface TmContextRecord {
  source: string;
  prevSource?: string;
  nextSource?: string;
  keyId?: string;
}

export interface ProjectAnalysisOptions {
  /** Shown names of the files, by file ID. */
  fileLabels?: Record<string, string>;
  /**
   * Optional explicit context/key TM records (e.g. from workspace sibling
   * projects or unit tests) used for %103 Key/ID and %101–102 ICE matching.
   */
  tmContextRecords?: TmContextRecord[];
  /**
   * Optional scorer override for deterministic testing without Tauri/localStorage.
   */
  scoreLookup?: (
    queries: string[],
    minScore: number
  ) => Promise<number[]> | number[];
  /** Skip reading persisted TM entries to derive sequential context (for pure tests). */
  skipStoredTmContext?: boolean;
  /** Memories linked to the project; without them no stored entry counts. */
  memoryIds?: readonly number[];
    /** Only TM entries of this target language count as matches. */
    targetLang?: LanguageCode;
}

export interface WeightedBucketRow {
  bucket: MatchBucketStats;
  rate: number;
  weightedWords: number;
  rawCost: number;
  weightedCost: number;
}

export interface WeightedAnalysisTotals {
  rows: WeightedBucketRow[];
  rawWords: number;
  weightedWords: number;
  rawCost: number;
  weightedCost: number;
  savingsWords: number;
  savingsAmount: number;
  savingsPercent: number;
}

function normalizeForMatch(text: string, sourceLang?: LanguageCode): string {
  const effLang =
    sourceLang ?? (containsTurkishSpecificChars(text) ? 'TR' : 'EN');
  return normalizeForSearch(text, effLang);
}

export function countSourceWords(text: string): number {
  const cleaned = text.replace(/\[\/?\d+\]|<\/?[a-zA-Z][^<>]*>/g, ' ').trim();
  if (!cleaned) return 0;
  // Support CJK languages (e.g. Japanese) that don't use spaces between words
  const cjkChars = cleaned.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g);
  if (cjkChars && cjkChars.length > cleaned.length * 0.4) {
    return cjkChars.length;
  }
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Derives sequential (prev, current, next) context records from persisted TM
 * entries grouped by `project_name` and ordered by insertion `id`.
 */
export function buildContextRecordsFromTmEntries(
  entries: readonly TmEntry[]
): TmContextRecord[] {
  const byProject = new Map<string, TmEntry[]>();
  for (const e of entries) {
    const key = e.project_name || '__default__';
    const arr = byProject.get(key);
    if (arr) arr.push(e);
    else byProject.set(key, [e]);
  }

  const records: TmContextRecord[] = [];
  for (const group of byProject.values()) {
    group.sort((a, b) => a.id - b.id);
    for (let i = 0; i < group.length; i++) {
      records.push({
        source: group[i].source_text,
        prevSource: i > 0 ? group[i - 1].source_text : undefined,
        nextSource: i + 1 < group.length ? group[i + 1].source_text : undefined,
      });
    }
  }
  return records;
}

/**
 * Builds context/key reference records from already-translated segments in
 * sibling workspace projects (enables %103 JSON/XLIFF key match and %101–102
 * ICE context match across project revisions).
 */
export function buildContextRecordsFromSegments(
  segments: readonly Segment[]
): TmContextRecord[] {
  const records: TmContextRecord[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg.source.trim() || !seg.target.trim()) continue;
    records.push({
      source: seg.source,
      prevSource: neighbourInFile(segments, i, -1)?.source,
      nextSource: neighbourInFile(segments, i, 1)?.source,
      keyId:
        seg.meta?.keyPath ||
        seg.meta?.unitId ||
        (seg.meta?.poContext
          ? `${seg.meta.poContext}::${seg.meta.poMsgId ?? ''}`
          : seg.meta?.poMsgId),
    });
  }
  return records;
}

/**
 * Pure CAT Grid weighted word & billing calculator:
 * `Ağırlıklı Kelime = Σ (Kelime_i × Ağırlık_i / 100)`
 */
export function calculateWeightedAnalysis(
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number
): WeightedAnalysisTotals {
  const safeUnitPrice =
    Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;

  let weightedWords = 0;
  const rows: WeightedBucketRow[] = result.buckets.map((bucket) => {
    const rate = rates[bucket.key] ?? 100;
    const wWords = (bucket.words * rate) / 100;
    weightedWords += wWords;
    return {
      bucket,
      rate,
      weightedWords: wWords,
      rawCost: bucket.words * safeUnitPrice,
      weightedCost: wWords * safeUnitPrice,
    };
  });

  const rawWords = result.totalWords;
  const rawCost = rawWords * safeUnitPrice;
  const weightedCost = weightedWords * safeUnitPrice;
  const savingsWords = Math.max(0, rawWords - weightedWords);
  const savingsAmount = Math.max(0, rawCost - weightedCost);
  const savingsPercent =
    rawWords > 0
      ? Number(
          Math.max(0, ((rawWords - weightedWords) / rawWords) * 100).toFixed(1)
        )
      : 0;

  return {
    rows,
    rawWords,
    weightedWords,
    rawCost,
    weightedCost,
    savingsWords,
    savingsAmount,
    savingsPercent,
  };
}

type ContextBreakdown = ProjectAnalysisResult['contextBreakdown'];

interface Tally {
  counts: Record<MatchBucketKey, { segments: number; words: number }>;
  contextBreakdown: ContextBreakdown;
}

function emptyTally(): Tally {
  return {
    counts: Object.fromEntries(
      BUCKET_META.map(({ key }) => [key, { segments: 0, words: 0 }])
    ) as Tally['counts'],
    contextBreakdown: { keyMatch103: 0, fullContext102: 0, partialContext101: 0 },
  };
}

export async function analyzeProjectSegments(
  segments: Segment[],
  sourceLang?: LanguageCode,
  options?: ProjectAnalysisOptions
): Promise<ProjectAnalysisResult> {
  // A text repeated in a later file is new only in the first one, so the files
  // add up to the project
  const total = emptyTally();
  const byFile = new Map<string, Tally>();
  const tallies = (segment: Segment) => {
    const id = fileIdOf(segment);
    let own = byFile.get(id);
    if (!own) byFile.set(id, (own = emptyTally()));
    return [total, own];
  };
  segments.forEach(tallies); // In the order of the files
  const count = (segment: Segment, bucket: MatchBucketKey, words: number) => {
    for (const { counts } of tallies(segment)) {
      counts[bucket].segments += 1;
      counts[bucket].words += words;
    }
  };
  const countContext = (segment: Segment, kind: keyof ContextBreakdown) => {
    for (const { contextBreakdown } of tallies(segment)) contextBreakdown[kind] += 1;
  };

  // Assemble context/key index from optional records + persisted TM
  const allContextRecords: TmContextRecord[] = [
    ...(options?.tmContextRecords ?? []),
  ];
  if (!options?.skipStoredTmContext && !options?.scoreLookup) {
    try {
      const storedEntries = (await listTmEntries(options?.memoryIds ?? [])).filter((e) =>
        matchesTmLangPair(e, sourceLang, options?.targetLang)
      );
      if (storedEntries.length > 0) {
        allContextRecords.push(
          ...buildContextRecordsFromTmEntries(storedEntries)
        );
      }
    } catch {
      // Ignore TM read errors in non-Tauri/restricted environments
    }
  }

  // Index context records by normalized source for O(1) %103 & %101–102 lookup
  const keyMatchSet = new Set<string>(); // `${keyId}\u0000${normSource}`
  const contextNeighborsBySource = new Map<
    string,
    Array<{ prevNorm: string; nextNorm: string }>
  >();

  for (const rec of allContextRecords) {
    const srcNorm = normalizeForMatch(rec.source, sourceLang);
    if (!srcNorm) continue;

    if (rec.keyId && rec.keyId.trim()) {
      keyMatchSet.add(`${rec.keyId.trim()}\u0000${srcNorm}`);
    }

    const prevNorm = rec.prevSource
      ? normalizeForMatch(rec.prevSource, sourceLang)
      : '';
    const nextNorm = rec.nextSource
      ? normalizeForMatch(rec.nextSource, sourceLang)
      : '';
    if (prevNorm || nextNorm) {
      const arr = contextNeighborsBySource.get(srcNorm);
      if (arr) arr.push({ prevNorm, nextNorm });
      else contextNeighborsBySource.set(srcNorm, [{ prevNorm, nextNorm }]);
    }
  }

  const seenNormalizedSources = new Set<string>();
  const remainingUniqueEntries: Array<{ seg: Segment; rawSrc: string; words: number }> = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const rawSrc = seg.source.trim();
    if (!rawSrc) continue;

    const words = countSourceWords(rawSrc);
    const norm = normalizeForMatch(rawSrc, sourceLang);
    const segKeyId = (
      seg.meta?.keyPath ||
      seg.meta?.unitId ||
      (seg.meta?.poContext
        ? `${seg.meta.poContext}::${seg.meta.poMsgId ?? ''}`
        : seg.meta?.poMsgId) ||
      ''
    ).trim();

    // 1. %103 Key / ID match (JSON keyPath / XLIFF unitId + exact normalized source)
    if (segKeyId && keyMatchSet.has(`${segKeyId}\u0000${norm}`)) {
      count(seg, 'key_match', words);
      countContext(seg, 'keyMatch103');
      seenNormalizedSources.add(norm);
      continue;
    }

    // 2. %101–102 Context / ICE match (exact normalized source + matching prev/next neighbor)
    const candidateContexts = contextNeighborsBySource.get(norm);
    if (candidateContexts && candidateContexts.length > 0) {
      const near = (offset: number) =>
        normalizeForMatch(neighbourInFile(segments, i, offset)?.source ?? '', sourceLang);
      const prevNorm = near(-1);
      const nextNorm = near(1);

      let matchedFull102 = false;
      let matchedPartial101 = false;
      for (const ctx of candidateContexts) {
        const prevMatches = Boolean(prevNorm && ctx.prevNorm && prevNorm === ctx.prevNorm);
        const nextMatches = Boolean(nextNorm && ctx.nextNorm && nextNorm === ctx.nextNorm);
        if (prevMatches && nextMatches) {
          matchedFull102 = true;
          break;
        }
        if (prevMatches || nextMatches) {
          matchedPartial101 = true;
        }
      }

      if (matchedFull102 || matchedPartial101) {
        count(seg, 'context_match', words);
        countContext(seg, matchedFull102 ? 'fullContext102' : 'partialContext101');
        seenNormalizedSources.add(norm);
        continue;
      }
    }

    // 3. Intra-document Repetitions
    if (seenNormalizedSources.has(norm)) {
      count(seg, 'repetition', words);
      continue;
    }

    seenNormalizedSources.add(norm);
    remainingUniqueEntries.push({ seg, rawSrc, words });
  }

  // 4. Evaluate remaining unique segments against TM (%50–100 bands)
  if (remainingUniqueEntries.length > 0) {
    const queries = remainingUniqueEntries.map((u) => u.rawSrc);
    const topScores = options?.scoreLookup
      ? await options.scoreLookup(queries, 50)
      : await batchBestTmScores(
          options?.memoryIds ?? [],
          queries,
          50,
          sourceLang,
          options?.targetLang
        );

    for (let i = 0; i < remainingUniqueEntries.length; i++) {
      const topScore = topScores[i] ?? 0;
      const { seg, words } = remainingUniqueEntries[i];
      let bucket: MatchBucketKey = 'no_match';

      if (topScore >= 100) {
        bucket = 'exact';
      } else if (topScore >= 95) {
        bucket = 'fuzzy_95_99';
      } else if (topScore >= 85) {
        bucket = 'fuzzy_85_94';
      } else if (topScore >= 75) {
        bucket = 'fuzzy_75_84';
      } else if (topScore >= 50) {
        bucket = 'fuzzy_50_74';
      }

      count(seg, bucket, words);
    }
  }

  return {
    ...toAnalysisResult(total),
    ...(byFile.size > 1
      ? {
          files: [...byFile].map(([fileId, tally]) => ({
            label: options?.fileLabels?.[fileId] ?? fileId,
            result: toAnalysisResult(tally),
          })),
        }
      : {}),
  };
}

function toAnalysisResult({ counts, contextBreakdown }: Tally): ProjectAnalysisResult {
  const totalSegments = Object.values(counts).reduce(
    (sum, c) => sum + c.segments,
    0
  );
  const totalWords = Object.values(counts).reduce((sum, c) => sum + c.words, 0);

  const buckets: MatchBucketStats[] = BUCKET_META.map(
    ({ key, label, shortLabel }) => ({
      key,
      label,
      shortLabel,
      segments: counts[key].segments,
      words: counts[key].words,
      wordPercent:
        totalWords > 0
          ? Number(((counts[key].words / totalWords) * 100).toFixed(1))
          : 0,
    })
  );

  return {
    buckets,
    totalSegments,
    totalWords,
    contextBreakdown,
  };
}

// ============================================================================
// Customer Rate Preset Persistence (localStorage)
// ============================================================================

export function loadCatRatePresets(): CatRatePreset[] {
  try {
    const raw = localStorage.getItem(CAT_PRESETS_STORAGE_KEY);
    if (!raw) return [BUILT_IN_CAT_PRESET];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [BUILT_IN_CAT_PRESET];
    const valid: CatRatePreset[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as CatRatePreset).id === 'string' &&
        typeof (item as CatRatePreset).name === 'string' &&
        (item as CatRatePreset).rates &&
        typeof (item as CatRatePreset).rates === 'object'
      ) {
        const rawRates = (item as CatRatePreset).rates;
        const mergedRates: MatchRatesMap = { ...DEFAULT_MATCH_RATES };
        for (const key of Object.keys(DEFAULT_MATCH_RATES) as MatchBucketKey[]) {
          const val = Number(rawRates[key]);
          if (Number.isFinite(val) && val >= 0 && val <= 200) {
            mergedRates[key] = val;
          }
        }
        valid.push({
          id: (item as CatRatePreset).id,
          name: (item as CatRatePreset).name.trim() || 'Özel Şablon',
          rates: mergedRates,
          currency: (item as CatRatePreset).currency,
          unitPrice: (item as CatRatePreset).unitPrice,
        });
      }
    }
    return [BUILT_IN_CAT_PRESET, ...valid];
  } catch {
    return [BUILT_IN_CAT_PRESET];
  }
}

export function saveCatRatePreset(
  name: string,
  rates: MatchRatesMap,
  currency?: CurrencyCode,
  unitPrice?: number
): CatRatePreset[] {
  const existing = loadCatRatePresets().filter((p) => !p.isBuiltIn);
  const cleanName = name.trim() || 'Özel Müşteri Şablonu';
  const existingIdx = existing.findIndex(
    (p) => p.name.toLocaleLowerCase('tr-TR') === cleanName.toLocaleLowerCase('tr-TR')
  );
  const nextPreset: CatRatePreset = {
    id:
      existingIdx !== -1
        ? existing[existingIdx].id
        : `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    rates: { ...rates },
    currency,
    unitPrice,
  };

  if (existingIdx !== -1) {
    existing[existingIdx] = nextPreset;
  } else {
    existing.push(nextPreset);
  }

  try {
    localStorage.setItem(CAT_PRESETS_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
  return [BUILT_IN_CAT_PRESET, ...existing];
}

export function deleteCatRatePreset(id: string): CatRatePreset[] {
  const remaining = loadCatRatePresets().filter(
    (p) => !p.isBuiltIn && p.id !== id
  );
  try {
    localStorage.setItem(CAT_PRESETS_STORAGE_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore storage quota errors
  }
  return [BUILT_IN_CAT_PRESET, ...remaining];
}

// ============================================================================
// Exports: Markdown, CSV (UTF-8 BOM), Printable HTML / PDF Summary
// ============================================================================

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function exportAnalysisAsMarkdown(
  projectName: string,
  langPairLabel: string,
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number,
  currency: CurrencyCode
): Promise<SaveFileResult> {
  const sym = CURRENCY_SYMBOLS[currency];
  const calc = calculateWeightedAnalysis(result, rates, unitPrice);

  const lines: string[] = [
    `# Hermes CAT Grid — Ağırlıklı Kelime & Maliyet Analizi (${projectName})`,
    '',
    `- **Tarih:** ${new Date().toLocaleString('tr-TR')}`,
    `- **Dil Çifti:** ${langPairLabel}`,
    `- **Birim Kelime Ücreti:** ${unitPrice.toFixed(2)} ${currency} (${sym})`,
    `- **Ham Tutar:** ${sym}${calc.rawCost.toFixed(2)} (${calc.rawWords} kelime)`,
    `- **Ağırlıklı Tutar:** ${sym}${calc.weightedCost.toFixed(2)} (${calc.weightedWords.toFixed(1)} kelime • %${calc.savingsPercent.toFixed(1)} tasarruf)`,
    '',
    '| Eşleşme Bandı | Segment | Kelime | Dağılım (%) | Ağırlık (%) | Ağırlıklı Kelime | Tutar |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  for (const row of calc.rows) {
    lines.push(
      `| ${row.bucket.label} | ${row.bucket.segments} | ${row.bucket.words} | %${row.bucket.wordPercent.toFixed(
        1
      )} | %${row.rate} | ${row.weightedWords.toFixed(1)} | ${sym}${row.weightedCost.toFixed(2)} |`
    );
  }

  lines.push(
    `| **Genel Toplam** | **${result.totalSegments}** | **${result.totalWords}** | **%100.0** | — | **${calc.weightedWords.toFixed(
      1
    )}** | **${sym}${calc.weightedCost.toFixed(2)}** |`
  );

  if (result.files) {
    lines.push(
      '',
      '## Dosyalar',
      '',
      '| Dosya | Segment | Kelime | Ağırlıklı Kelime | Tutar |',
      '| :--- | ---: | ---: | ---: | ---: |'
    );
    for (const file of result.files) {
      const own = calculateWeightedAnalysis(file.result, rates, unitPrice);
      lines.push(
        `| ${file.label.replace(/\|/g, '\\|')} | ${file.result.totalSegments} | ${file.result.totalWords} | ${own.weightedWords.toFixed(1)} | ${sym}${own.weightedCost.toFixed(2)} |`
      );
    }
  }

  return saveExportedFile(
    `${slugifyFileName(projectName)}-cat-analiz.md`,
    lines.join('\n') + '\n',
    'text/markdown;charset=utf-8'
  );
}

export function buildAnalysisCsv(
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number,
  currency: CurrencyCode
): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const calc = calculateWeightedAnalysis(result, rates, unitPrice);

  const headers = [
    'Eşleşme Bandı',
    'Segment',
    'Kelime',
    'Dağılım (%)',
    'Ağırlık (%)',
    'Ağırlıklı Kelime',
    `Ham Tutar (${currency})`,
    `Ağırlıklı Tutar (${currency})`,
  ];

  const rows = calc.rows.map((row) =>
    [
      row.bucket.label,
      row.bucket.segments,
      row.bucket.words,
      row.bucket.wordPercent.toFixed(1),
      row.rate,
      row.weightedWords.toFixed(1),
      row.rawCost.toFixed(2),
      row.weightedCost.toFixed(2),
    ]
      .map(esc)
      .join(',')
  );

  rows.push(
    [
      'Genel Toplam',
      result.totalSegments,
      result.totalWords,
      '100.0',
      '',
      calc.weightedWords.toFixed(1),
      calc.rawCost.toFixed(2),
      calc.weightedCost.toFixed(2),
    ]
      .map(esc)
      .join(',')
  );

  rows.push(
    [
      'TM / Tekrar Tasarrufu',
      '',
      calc.savingsWords.toFixed(1),
      calc.savingsPercent.toFixed(1),
      '',
      '',
      '',
      calc.savingsAmount.toFixed(2),
    ]
      .map(esc)
      .join(',')
  );

  if (result.files) {
    rows.push(
      '',
      ['Dosya', 'Segment', 'Kelime', '', '', 'Ağırlıklı Kelime', headers[6], headers[7]]
        .map(esc)
        .join(',')
    );
    for (const file of result.files) {
      const own = calculateWeightedAnalysis(file.result, rates, unitPrice);
      rows.push(
        [
          file.label,
          file.result.totalSegments,
          file.result.totalWords,
          '',
          '',
          own.weightedWords.toFixed(1),
          own.rawCost.toFixed(2),
          own.weightedCost.toFixed(2),
        ]
          .map(esc)
          .join(',')
      );
    }
  }

  return '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
}

export async function exportAnalysisAsCsv(
  projectName: string,
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number,
  currency: CurrencyCode
): Promise<SaveFileResult> {
  const csv = buildAnalysisCsv(result, rates, unitPrice, currency);
  return saveExportedFile(
    `${slugifyFileName(projectName)}-cat-analiz.csv`,
    csv,
    'text/csv;charset=utf-8'
  );
}

export function buildAnalysisHtmlReport(
  projectName: string,
  langPairLabel: string,
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number,
  currency: CurrencyCode,
  presetName?: string
): string {
  const sym = CURRENCY_SYMBOLS[currency];
  const calc = calculateWeightedAnalysis(result, rates, unitPrice);
  const now = new Date().toLocaleString('tr-TR');
  const hermesMarkSvg = buildHermesMarkSvg({
    size: 26,
    monochrome: true,
    className: 'brand-mark',
  });

  const rowsHtml = calc.rows
    .map(
      (row) => `
      <tr>
        <td><strong>${escapeHtml(row.bucket.label)}</strong></td>
        <td class="num">${row.bucket.segments}</td>
        <td class="num">${row.bucket.words}</td>
        <td class="num">%${row.bucket.wordPercent.toFixed(1)}</td>
        <td class="num">%${row.rate}</td>
        <td class="num" style="color:#1849C6;font-weight:600;">${row.weightedWords.toFixed(1)}</td>
        <td class="num" style="color:#64748b;">${sym}${row.rawCost.toFixed(2)}</td>
        <td class="num" style="color:#047857;font-weight:700;">${sym}${row.weightedCost.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const filesHtml = result.files
    ? `<table style="margin-top:24px;">
        <thead>
          <tr>
            <th>Dosya</th>
            <th class="num">Segment</th>
            <th class="num">Kelime</th>
            <th class="num">Ağırlıklı Kelime</th>
            <th class="num">Ağırlıklı Tutar</th>
          </tr>
        </thead>
        <tbody>${result.files
          .map((file) => {
            const own = calculateWeightedAnalysis(file.result, rates, unitPrice);
            return `<tr>
              <td>${escapeHtml(file.label)}</td>
              <td class="num">${file.result.totalSegments}</td>
              <td class="num">${file.result.totalWords}</td>
              <td class="num">${own.weightedWords.toFixed(1)}</td>
              <td class="num">${sym}${own.weightedCost.toFixed(2)}</td>
            </tr>`;
          })
          .join('')}</tbody>
      </table>`
    : '';

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Hermes CAT Grid Analiz &amp; Fatura Özeti — ${escapeHtml(projectName)}</title>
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
      max-width: 980px;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
      overflow: hidden;
    }
    .topbar {
      padding: 24px 32px;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand-row { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
    .brand-wordmark { font-size: 18px; font-weight: 600; letter-spacing: -0.02em; color: #111827; }
    .brand-meta { font-size: 12px; color: #475569; padding-left: 10px; border-left: 1px solid #cbd5e1; }
    h1 { margin: 4px 0; font-size: 22px; font-weight: 700; color: #111827; }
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
    .content { padding: 26px 32px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; background: #f8fafc; }
    .kpi-highlight { border-color: #6ee7b7; background: #ecfdf5; }
    .kpi-title { font-size: 11px; text-transform: uppercase; font-weight: 600; color: #64748b; }
    .kpi-val { font-size: 22px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; color: #0f172a; }
    .kpi-sub { font-size: 11px; color: #475569; margin-top: 2px; font-variant-numeric: tabular-nums; }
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
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    tfoot td { background: #f8fafc; font-weight: 700; border-top: 2px solid #cbd5e1; }
    .footer {
      padding: 16px 32px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      font-size: 11px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    @media (max-width: 720px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } }
    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { box-shadow: none; border: none; border-radius: 0; }
      .print-btn { display: none !important; }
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
          <span class="brand-meta">v${__APP_VERSION__} • CAT Grid Kelime Analizi &amp; Fatura Özeti</span>
        </div>
        <h1>${escapeHtml(projectName)}</h1>
        <div class="meta">
          Dil Çifti: <strong>${escapeHtml(langPairLabel)}</strong>
          &nbsp;|&nbsp; Birim Ücret: <strong>${sym}${unitPrice.toFixed(2)} / kelime (${currency})</strong>
          ${presetName ? `&nbsp;|&nbsp; Şablon: <strong>${escapeHtml(presetName)}</strong>` : ''}
          &nbsp;|&nbsp; Tarih: <strong>${escapeHtml(now)}</strong>
        </div>
      </div>
      <button class="print-btn" onclick="window.print()">PDF Olarak Yazdır / Kaydet</button>
    </div>

    <div class="content">
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-title">Toplam Ham Kelime</div>
          <div class="kpi-val">${calc.rawWords}</div>
          <div class="kpi-sub">${result.totalSegments} segment</div>
        </div>
        <div class="kpi">
          <div class="kpi-title">Ağırlıklı Kelime</div>
          <div class="kpi-val" style="color:#1849C6;">${calc.weightedWords.toFixed(1)}</div>
          <div class="kpi-sub">-${calc.savingsWords.toFixed(1)} kelime (%${calc.savingsPercent.toFixed(1)} indirim)</div>
        </div>
        <div class="kpi">
          <div class="kpi-title">Ham Tutar</div>
          <div class="kpi-val" style="color:#475569;">${sym}${calc.rawCost.toFixed(2)}</div>
          <div class="kpi-sub">İndirimsiz liste tutarı</div>
        </div>
        <div class="kpi kpi-highlight">
          <div class="kpi-title" style="color:#047857;">Ağırlıklı Net Tutar</div>
          <div class="kpi-val" style="color:#047857;">${sym}${calc.weightedCost.toFixed(2)}</div>
          <div class="kpi-sub" style="color:#047857;">${sym}${calc.savingsAmount.toFixed(2)} tasarruf</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Eşleşme Bandı</th>
            <th class="num">Segment</th>
            <th class="num">Kelime</th>
            <th class="num">Dağılım</th>
            <th class="num">Ağırlık</th>
            <th class="num">Ağırlıklı Kelime</th>
            <th class="num">Ham Tutar</th>
            <th class="num">Ağırlıklı Tutar</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td>Genel Toplam</td>
            <td class="num">${result.totalSegments}</td>
            <td class="num">${result.totalWords}</td>
            <td class="num">%100.0</td>
            <td class="num">—</td>
            <td class="num" style="color:#1849C6;">${calc.weightedWords.toFixed(1)}</td>
            <td class="num" style="color:#64748b;">${sym}${calc.rawCost.toFixed(2)}</td>
            <td class="num" style="color:#047857;font-size:15px;">${sym}${calc.weightedCost.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
      ${filesHtml}
    </div>

    <div class="footer">
      <span>Hermes — CAT &amp; QA Studio v${__APP_VERSION__} ile oluşturuldu</span>
      <span>Formül: Ağırlıklı Kelime = Σ (Kelime_i × Ağırlık_i / 100)</span>
    </div>
  </div>
</body>
</html>`;
}

export async function exportAnalysisAsHtml(
  projectName: string,
  langPairLabel: string,
  result: ProjectAnalysisResult,
  rates: MatchRatesMap,
  unitPrice: number,
  currency: CurrencyCode,
  presetName?: string
): Promise<SaveFileResult> {
  const html = buildAnalysisHtmlReport(
    projectName,
    langPairLabel,
    result,
    rates,
    unitPrice,
    currency,
    presetName
  );
  return saveExportedFile(
    `${slugifyFileName(projectName)}-cat-analiz.html`,
    html,
    'text/html;charset=utf-8'
  );
}
