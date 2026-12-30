import { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  FileCode2,
  FileSpreadsheet,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { CurrencyCode, LanguageCode, Segment } from '../types/qa';
import {
  BUILT_IN_CAT_PRESET,
  CURRENCY_SYMBOLS,
  DEFAULT_MATCH_RATES,
  analyzeProjectSegments,
  calculateWeightedAnalysis,
  deleteCatRatePreset,
  exportAnalysisAsCsv,
  exportAnalysisAsHtml,
  exportAnalysisAsMarkdown,
  loadCatRatePresets,
  saveCatRatePreset,
  type CatRatePreset,
  type MatchBucketKey,
  type MatchRatesMap,
  type ProjectAnalysisResult,
  type TmContextRecord,
} from '../utils/analysisUtils';

interface AnalysisViewProps {
  /** Memories linked to the project. Must keep its identity while they do not change. */
  memoryIds: readonly number[];
  projectName: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  segments: Segment[];
  tmVersion: number;
  siblingContextRecords?: TmContextRecord[];
  /** Names of the files of a multi-file project. Must keep its identity like the memories. */
  fileLabels?: Record<string, string>;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const BUCKET_COLORS: Record<MatchBucketKey, string> = {
  key_match: 'bg-band-key',
  context_match: 'bg-band-context',
  repetition: 'bg-band-repetition',
  exact: 'bg-band-exact',
  fuzzy_95_99: 'bg-band-fuzzy-95',
  fuzzy_85_94: 'bg-band-fuzzy-85',
  fuzzy_75_84: 'bg-band-fuzzy-75',
  fuzzy_50_74: 'bg-band-fuzzy-50',
  no_match: 'bg-band-none',
};

const DEFAULT_UNIT_PRICES: Record<CurrencyCode, number> = {
  TRY: 2.5,
  USD: 0.1,
  EUR: 0.09,
};

export function AnalysisView({
  memoryIds,
  projectName,
  sourceLang,
  targetLang,
  segments,
  tmVersion,
  siblingContextRecords,
  fileLabels,
  onNotify,
}: AnalysisViewProps) {
  const [result, setResult] = useState<ProjectAnalysisResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [presets, setPresets] = useState<CatRatePreset[]>(() =>
    loadCatRatePresets()
  );
  const [activePresetId, setActivePresetId] = useState<string>(
    BUILT_IN_CAT_PRESET.id
  );
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState('');

  const [currency, setCurrency] = useState<CurrencyCode>('TRY');
  const [unitPrice, setUnitPrice] = useState<number>(DEFAULT_UNIT_PRICES.TRY);
  const [rates, setRates] = useState<MatchRatesMap>(() => ({
    ...DEFAULT_MATCH_RATES,
  }));

  const runAnalysis = async () => {
    setIsLoading(true);
    try {
      const summary = await analyzeProjectSegments(segments, sourceLang, {
        targetLang,
        memoryIds,
        tmContextRecords: siblingContextRecords,
        fileLabels,
      });
      setResult(summary);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, memoryIds, tmVersion, sourceLang, targetLang, siblingContextRecords, fileLabels]);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) ?? BUILT_IN_CAT_PRESET,
    [presets, activePresetId]
  );

  const handleSelectPreset = (id: string) => {
    setActivePresetId(id);
    const chosen = presets.find((p) => p.id === id);
    if (!chosen) return;
    setRates({ ...chosen.rates });
    if (chosen.currency) setCurrency(chosen.currency);
    if (typeof chosen.unitPrice === 'number' && chosen.unitPrice >= 0) {
      setUnitPrice(chosen.unitPrice);
    }
  };

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = presetNameDraft.trim();
    if (!cleanName) {
      onNotify('Şablon için bir müşteri veya profil adı girin.', 'error');
      return;
    }
    const updated = saveCatRatePreset(cleanName, rates, currency, unitPrice);
    setPresets(updated);
    const saved = updated.find(
      (p) =>
        !p.isBuiltIn &&
        p.name.toLocaleLowerCase('tr-TR') === cleanName.toLocaleLowerCase('tr-TR')
    );
    if (saved) setActivePresetId(saved.id);
    setPresetNameDraft('');
    setIsSavingPreset(false);
    onNotify(`"${cleanName}" ağırlık şablonu kaydedildi.`);
  };

  const handleDeleteActivePreset = () => {
    if (activePreset.isBuiltIn) return;
    const deletedName = activePreset.name;
    const updated = deleteCatRatePreset(activePreset.id);
    setPresets(updated);
    setActivePresetId(BUILT_IN_CAT_PRESET.id);
    setRates({ ...DEFAULT_MATCH_RATES });
    onNotify(`"${deletedName}" şablonu silindi.`, 'info');
  };

  const handleResetDefaultRates = () => {
    setActivePresetId(BUILT_IN_CAT_PRESET.id);
    setRates({ ...DEFAULT_MATCH_RATES });
    onNotify('Sektör varsayılanı ağırlık oranları geri yüklendi.', 'info');
  };

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    setUnitPrice(DEFAULT_UNIT_PRICES[nextCurrency]);
  };

  const handleRateChange = (key: MatchBucketKey, rawVal: string) => {
    const parsed = Number(rawVal);
    const safe = Number.isFinite(parsed)
      ? Math.max(0, Math.min(200, parsed))
      : 0;
    setRates((prev) => ({ ...prev, [key]: safe }));
  };

  const totals = useMemo(() => {
    if (!result) {
      return {
        rows: [],
        rawWords: 0,
        weightedWords: 0,
        rawCost: 0,
        weightedCost: 0,
        savingsWords: 0,
        savingsAmount: 0,
        savingsPercent: 0,
      };
    }
    return calculateWeightedAnalysis(result, rates, unitPrice);
  }, [result, rates, unitPrice]);

  const sym = CURRENCY_SYMBOLS[currency];
  const langPairLabel = `${sourceLang} → ${targetLang}`;

  const totalIceSegments = result
    ? result.contextBreakdown.keyMatch103 +
      result.contextBreakdown.fullContext102 +
      result.contextBreakdown.partialContext101
    : 0;

  return (
    <div className="hm-page space-y-6">
      {/* Editorial Page Header + Connected Export Control Group */}
      <div className="hm-page-head">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="hm-page-title">
              Analiz ve bütçe
            </h2>
            <span className="text-ui text-fg-muted">
              {langPairLabel}
            </span>
          </div>
          <p className="hm-page-desc">
            {projectName} · TM, bağlam ve tekrar eşleşmelerine göre ağırlıklı kelime
            ve ücret
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAnalysis()}
            disabled={isLoading}
            className="hm-btn"
          >
            <RefreshCw
              className={isLoading ? 'animate-spin' : undefined}
              aria-hidden="true"
            />
            Yenile
          </button>

          {/* Connected Export Segmented Group (no button wall) */}
          <div className="inline-flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={!result || result.totalSegments === 0}
              onClick={() => {
                if (!result) return;
                void exportAnalysisAsHtml(
                  projectName,
                  langPairLabel,
                  result,
                  rates,
                  unitPrice,
                  currency,
                  activePreset.name
                )
                  .then((res) => {
                    if (res.saved) {
                      onNotify(
                        'Yazdırılabilir CAT analiz özeti (.html) kaydedildi — açıp PDF olarak yazdırabilirsiniz.'
                      );
                    }
                  })
                  .catch((err) => {
                    onNotify(
                      err instanceof Error
                        ? err.message
                        : 'HTML / PDF analiz özeti dışa aktarılamadı.',
                      'error'
                    );
                  });
              }}
              className="hm-btn"
            >
              <Printer aria-hidden="true" />
              HTML / PDF
            </button>

            <button
              type="button"
              disabled={!result || result.totalSegments === 0}
              onClick={() => {
                if (!result) return;
                void exportAnalysisAsCsv(
                  projectName,
                  result,
                  rates,
                  unitPrice,
                  currency
                )
                  .then((res) => {
                    if (res.saved) {
                      onNotify('CAT analiz tablosu (.csv) kaydedildi.');
                    }
                  })
                  .catch((err) => {
                    onNotify(
                      err instanceof Error
                        ? err.message
                        : 'Analiz raporu (.csv) dışa aktarılamadı.',
                      'error'
                    );
                  });
              }}
              className="hm-btn"
            >
              <FileSpreadsheet aria-hidden="true" />
              CSV
            </button>

            <button
              type="button"
              disabled={!result || result.totalSegments === 0}
              onClick={() => {
                if (!result) return;
                void exportAnalysisAsMarkdown(
                  projectName,
                  langPairLabel,
                  result,
                  rates,
                  unitPrice,
                  currency
                )
                  .then((res) => {
                    if (res.saved) {
                      onNotify('Analiz raporu (.md) kaydedildi.');
                    }
                  })
                  .catch((err) => {
                    onNotify(
                      err instanceof Error
                        ? err.message
                        : 'Analiz raporu (.md) dışa aktarılamadı.',
                      'error'
                    );
                  });
              }}
              className="hm-btn"
            >
              <FileCode2 aria-hidden="true" />
              .md
            </button>
          </div>
        </div>
      </div>

      {/* Unified Editorial KPI Metric Strip (Hairline Divided — Zero Stat Cards) */}
      <div className="grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-4">
        <div>
          <div className="text-meta font-medium text-fg-muted">Ham kelime</div>
          <div className="mt-1 text-[24px] font-semibold leading-8 tracking-tight tabular-nums text-fg">
            {totals.rawWords}
          </div>
          <div className="mt-0.5 text-meta tabular-nums text-fg-subtle">
            {result?.totalSegments ?? 0} segment
            {totalIceSegments > 0 ? ` · ${totalIceSegments} ICE` : ''}
          </div>
        </div>

        <div>
          <div className="text-meta font-medium text-fg-muted">
            Ağırlıklı kelime
          </div>
          <div className="mt-1 text-[24px] font-semibold leading-8 tracking-tight tabular-nums text-fg">
            {totals.weightedWords.toFixed(1)}
          </div>
          <div className="mt-0.5 text-meta tabular-nums text-fg-subtle">
            %{totals.savingsPercent.toFixed(1)} indirim (-
            {totals.savingsWords.toFixed(1)} klm)
          </div>
        </div>

        <div>
          <div className="text-meta font-medium text-fg-muted">Ham tutar</div>
          <div className="mt-1 text-[24px] font-semibold leading-8 tracking-tight tabular-nums text-fg">
            {sym}
            {totals.rawCost.toFixed(2)}
          </div>
          <div className="mt-0.5 text-meta text-fg-subtle">
            İndirimsiz ({currency})
          </div>
        </div>

        <div>
          <div className="text-meta font-medium text-fg-muted">
            Ağırlıklı tutar
          </div>
          <div className="mt-1 text-[24px] font-semibold leading-8 tracking-tight tabular-nums text-fg">
            {sym}
            {totals.weightedCost.toFixed(2)}
          </div>
          <div className="mt-0.5 text-meta tabular-nums text-fg-subtle">
            {sym}
            {totals.savingsAmount.toFixed(2)} tasarruf
          </div>
        </div>
      </div>

      {/* Flat Configuration Bar: Preset + Currency Segmented Toggle + Unit Price */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-[260px] flex-1 max-w-md">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="cat-preset-select"
              className="text-meta font-medium text-fg-muted"
            >
              Müşteri ağırlık şablonu
            </label>
            <div className="-my-1 -mr-2 flex items-center">
              <button
                type="button"
                onClick={() => setIsSavingPreset((v) => !v)}
                className="hm-btn hm-btn-sm"
              >
                <BookmarkPlus aria-hidden="true" />
                Şablon kaydet
              </button>
              <button
                type="button"
                onClick={handleResetDefaultRates}
                title="Sektör varsayılanı ağırlıklarına sıfırla"
                className="hm-btn hm-btn-sm"
              >
                <RotateCcw aria-hidden="true" />
                Sıfırla
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              id="cat-preset-select"
              value={activePresetId}
              onChange={(e) => handleSelectPreset(e.target.value)}
              className="hm-field min-w-0 flex-1"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {!activePreset.isBuiltIn && (
              <button
                type="button"
                onClick={handleDeleteActivePreset}
                title="Seçili müşteri şablonunu sil"
                aria-label="Şablonu sil"
                className="hm-btn hm-btn-danger hm-btn-icon"
              >
                <Trash2 aria-hidden="true" />
              </button>
            )}
          </div>

          {isSavingPreset && (
            <form
              onSubmit={handleSavePreset}
              className="mt-2 flex items-center gap-1.5"
            >
              <input
                type="text"
                autoFocus
                value={presetNameDraft}
                onChange={(e) => setPresetNameDraft(e.target.value)}
                placeholder="Örn. Acme Müşteri Grid'i"
                className="hm-field min-w-0 flex-1"
              />
              <button
                type="submit"
                className="hm-btn hm-btn-tonal"
              >
                Kaydet
              </button>
            </form>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <span className="hm-label">
              Para birimi
            </span>
            <div
              role="group"
              aria-label="Para birimi"
              className="hm-seg"
            >
              {(
                [
                  { code: 'TRY', label: 'TRY ₺' },
                  { code: 'EUR', label: 'EUR €' },
                  { code: 'USD', label: 'USD $' },
                ] as const
              ).map((c) => (
                <button
                  key={c.code}
                  type="button"
                  aria-pressed={currency === c.code}
                  onClick={() => handleCurrencyChange(c.code)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="w-40">
            <label
              htmlFor="analysis-unit-price"
              className="hm-label"
            >
              Birim kelime ücreti ({sym})
            </label>
            <input
              id="analysis-unit-price"
              type="number"
              min={0}
              step="0.01"
              value={unitPrice}
              onChange={(e) => {
                const v = Number(e.target.value);
                setUnitPrice(Number.isFinite(v) && v >= 0 ? v : 0);
              }}
              className="hm-field w-full tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Full 9-Band CAT Grid Table — Clean Hairline Data Table */}
      {isLoading || !result ? (
        <div className="flex items-center justify-center gap-2 py-16 text-ui text-fg-muted">
          <Loader2 className="h-4 w-4 animate-spin text-accent-icon" />
          Segmentler Çeviri Belleği (TM), anahtar ve bağlam kayıtlarıyla
          karşılaştırılıyor...
        </div>
      ) : result.totalSegments === 0 ? (
        <div className="py-14 text-center text-ui text-fg-muted">
          Analiz edilecek segment bulunamadı. Önce aktif projeye bir dosya veya
          metin yükleyin.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="hm-table">
            <thead>
              <tr>
                <th>Eşleşme bandı</th>
                <th className="text-right">Segment</th>
                <th className="text-right">Kelime</th>
                <th className="text-right">Dağılım</th>
                <th className="text-right">
                  Ağırlık (%)
                </th>
                <th className="text-right">
                  Ağırlıklı kelime
                </th>
                <th className="text-right">Ham tutar</th>
                <th className="text-right">
                  Ağırlıklı tutar
                </th>
              </tr>
            </thead>
            <tbody>
              {totals.rows.map((row) => {
                const { bucket, rate, weightedWords, rawCost, weightedCost } =
                  row;

                return (
                  <tr
                    key={bucket.key}
                    className={bucket.segments === 0 ? 'text-fg-muted' : undefined}
                  >
                    <td>
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-[2px] ${BUCKET_COLORS[bucket.key]}`}
                        />
                        <div>
                          <span className="font-medium">
                            {bucket.label}
                          </span>
                          {bucket.key === 'context_match' &&
                            bucket.segments > 0 && (
                              <span className="ml-2 text-meta tabular-nums text-fg-muted">
                                %102:{result.contextBreakdown.fullContext102} ·
                                %101:{result.contextBreakdown.partialContext101}
                              </span>
                            )}
                        </div>
                      </div>
                    </td>
                    <td className="text-right tabular-nums">
                      {bucket.segments}
                    </td>
                    <td className="text-right font-medium tabular-nums">
                      {bucket.words}
                    </td>
                    <td className="text-right tabular-nums">
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-muted sm:block">
                          <div
                            className={`h-full ${BUCKET_COLORS[bucket.key]}`}
                            style={{ width: `${bucket.wordPercent}%` }}
                          />
                        </div>
                        <span>%{bucket.wordPercent.toFixed(1)}</span>
                      </div>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          step={5}
                          aria-label={`${bucket.label} ağırlık oranı`}
                          value={rate}
                          onChange={(e) =>
                            handleRateChange(bucket.key, e.target.value)
                          }
                          className="hm-field hm-field-sm w-16 tabular-nums"
                        />
                        <span className="text-fg-subtle">%</span>
                      </div>
                    </td>
                    <td className="text-right tabular-nums">
                      {weightedWords.toFixed(1)}
                    </td>
                    <td className="text-right tabular-nums text-fg-muted">
                      {sym}
                      {rawCost.toFixed(2)}
                    </td>
                    <td className="text-right font-semibold tabular-nums">
                      {sym}
                      {weightedCost.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold text-fg">
                <td>Genel toplam</td>
                <td className="text-right tabular-nums">
                  {result.totalSegments}
                </td>
                <td className="text-right tabular-nums">
                  {result.totalWords}
                </td>
                <td className="text-right tabular-nums">%100.0</td>
                <td className="text-right text-fg-subtle">—</td>
                <td className="text-right tabular-nums">
                  {totals.weightedWords.toFixed(1)}
                </td>
                <td className="text-right tabular-nums text-fg-muted">
                  {sym}
                  {totals.rawCost.toFixed(2)}
                </td>
                <td className="text-right tabular-nums">
                  {sym}
                  {totals.weightedCost.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {result?.files && (
        <section aria-labelledby="analysis-files-title">
          <h3 id="analysis-files-title" className="hm-section-title">
            Dosyalar
          </h3>
          <p className="hm-help mb-2">
            Dosyalar arasında tekrarlanan metin yalnızca ilk geçtiği dosyada tam sayılır.
          </p>
          <div className="overflow-x-auto">
            <table className="hm-table">
              <thead>
                <tr>
                  <th>Dosya</th>
                  <th className="text-right">Segment</th>
                  <th className="text-right">Kelime</th>
                  <th className="text-right">Tekrar</th>
                  <th className="text-right">Ağırlıklı kelime</th>
                  <th className="text-right">Ağırlıklı tutar</th>
                </tr>
              </thead>
              <tbody>
                {result.files.map((file, i) => {
                  const own = calculateWeightedAnalysis(file.result, rates, unitPrice);
                  const repeated = file.result.buckets.find((b) => b.key === 'repetition');
                  return (
                    <tr key={i}>
                      <td className="max-w-[320px] truncate" title={file.label}>
                        {file.label}
                      </td>
                      <td className="text-right tabular-nums">{file.result.totalSegments}</td>
                      <td className="text-right tabular-nums">{file.result.totalWords}</td>
                      <td className="text-right tabular-nums">{repeated?.words ?? 0}</td>
                      <td className="text-right tabular-nums">{own.weightedWords.toFixed(1)}</td>
                      <td className="text-right tabular-nums">
                        {sym}
                        {own.weightedCost.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
