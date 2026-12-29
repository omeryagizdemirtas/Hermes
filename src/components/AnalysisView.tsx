import { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Calculator,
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
  projectName: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  segments: Segment[];
  tmVersion: number;
  siblingContextRecords?: TmContextRecord[];
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const BUCKET_COLORS: Record<MatchBucketKey, string> = {
  key_match: 'bg-cyan-solid',
  context_match: 'bg-accent',
  repetition: 'bg-info-bar',
  exact: 'bg-success-bar',
  fuzzy_95_99: 'bg-success-solid',
  fuzzy_85_94: 'bg-orange-bar',
  fuzzy_75_84: 'bg-yellow-bar',
  fuzzy_50_74: 'bg-warning-bar',
  no_match: 'bg-fg-muted',
};

const DEFAULT_UNIT_PRICES: Record<CurrencyCode, number> = {
  TRY: 2.5,
  USD: 0.1,
  EUR: 0.09,
};

export function AnalysisView({
  projectName,
  sourceLang,
  targetLang,
  segments,
  tmVersion,
  siblingContextRecords,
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
        tmContextRecords: siblingContextRecords,
      });
      setResult(summary);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, tmVersion, sourceLang, targetLang, siblingContextRecords]);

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
    <div className="space-y-6">
      {/* Editorial Page Header + Connected Export Control Group */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-subtle pb-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="font-heading text-xl font-bold text-fg">
              CAT Grid — Ağırlıklı Kelime Analizi ve Bütçe
            </h2>
            <span className="text-[13px] font-medium text-accent-fg">
              {langPairLabel}
            </span>
          </div>
          <p className="mt-1 text-[13px] text-fg-muted">
            {projectName} · %103 Anahtar/ID, %101–102 Bağlam (ICE), TM bulanık
            bantları ve ağırlıklı fatura matrisi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAnalysis()}
            disabled={isLoading}
            className="ui-transition inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-fg-secondary hover:bg-subtle hover:text-fg disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
            />
            Yenile
          </button>

          {/* Connected Export Segmented Group (no button wall) */}
          <div className="inline-flex overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle">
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
              className="ui-transition inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold text-accent-fg hover:bg-accent-soft disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5 text-accent-icon" />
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
              className="ui-transition inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-fg-secondary hover:bg-subtle hover:text-fg disabled:opacity-40"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-fg-muted" />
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
              className="ui-transition inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-fg-secondary hover:bg-subtle hover:text-fg disabled:opacity-40"
            >
              <FileCode2 className="h-3.5 w-3.5 text-fg-muted" />
              .md
            </button>
          </div>
        </div>
      </div>

      {/* Unified Editorial KPI Metric Strip (Hairline Divided — Zero Stat Cards) */}
      <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-line-subtle border-y border-line-subtle bg-surface sm:grid-cols-4">
        <div className="px-4 py-4">
          <div className="text-xs font-medium text-fg-muted">Ham kelime</div>
          <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg">
            {totals.rawWords}
          </div>
          <div className="mt-0.5 text-xs tabular-nums text-fg-subtle">
            {result?.totalSegments ?? 0} segment
            {totalIceSegments > 0 ? ` · ${totalIceSegments} ICE` : ''}
          </div>
        </div>

        <div className="px-4 py-4">
          <div className="text-xs font-medium text-accent-fg">
            Ağırlıklı kelime
          </div>
          <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg">
            {totals.weightedWords.toFixed(1)}
          </div>
          <div className="mt-0.5 text-xs font-medium tabular-nums text-accent-fg">
            %{totals.savingsPercent.toFixed(1)} indirim (-
            {totals.savingsWords.toFixed(1)} klm)
          </div>
        </div>

        <div className="px-4 py-4">
          <div className="text-xs font-medium text-fg-muted">Ham tutar</div>
          <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg-secondary">
            {sym}
            {totals.rawCost.toFixed(2)}
          </div>
          <div className="mt-0.5 text-xs text-fg-subtle">
            İndirimsiz ({currency})
          </div>
        </div>

        <div className="bg-success-soft/45 px-4 py-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-success-fg">
            <Calculator className="h-3.5 w-3.5" />
            Ağırlıklı tutar
          </div>
          <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-success-fg">
            {sym}
            {totals.weightedCost.toFixed(2)}
          </div>
          <div className="mt-0.5 text-xs font-medium tabular-nums text-success-fg">
            {sym}
            {totals.savingsAmount.toFixed(2)} tasarruf
          </div>
        </div>
      </div>

      {/* Flat Configuration Bar: Preset + Currency Segmented Toggle + Unit Price */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-subtle pb-5">
        <div className="min-w-[260px] flex-1 max-w-md">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="cat-preset-select"
              className="text-xs font-medium text-fg-muted"
            >
              Müşteri ağırlık şablonu
            </label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsSavingPreset((v) => !v)}
                className="ui-transition inline-flex items-center gap-1 text-xs font-semibold text-accent-fg hover:underline"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Şablon kaydet
              </button>
              <button
                type="button"
                onClick={handleResetDefaultRates}
                title="Sektör varsayılanı ağırlıklarına sıfırla"
                className="ui-transition inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg"
              >
                <RotateCcw className="h-3 w-3" />
                Sıfırla
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              id="cat-preset-select"
              value={activePresetId}
              onChange={(e) => handleSelectPreset(e.target.value)}
              className="min-w-0 flex-1 rounded-control border border-line bg-input px-3 py-2 text-[13px] font-medium text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id} className="bg-elevated text-fg">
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
                className="ui-transition inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-danger-border bg-danger-soft text-danger-fg hover:bg-danger-soft-hover"
              >
                <Trash2 className="h-4 w-4" />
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
                className="min-w-0 flex-1 rounded-control border border-line bg-input px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                className="ui-transition rounded-control bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                Kaydet
              </button>
            </form>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <span className="mb-1.5 block text-xs font-medium text-fg-muted">
              Para birimi
            </span>
            <div
              role="group"
              aria-label="Para birimi"
              className="inline-flex overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle"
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
                  className={`ui-transition px-3 py-2 text-[13px] font-medium ${
                    currency === c.code
                      ? 'bg-accent-soft font-semibold text-accent-fg'
                      : 'text-fg-secondary hover:bg-subtle hover:text-fg'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="w-40">
            <label
              htmlFor="analysis-unit-price"
              className="mb-1.5 block text-xs font-medium text-fg-muted"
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
              className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
            />
          </div>
        </div>
      </div>

      {/* Full 9-Band CAT Grid Table — Clean Hairline Data Table */}
      {isLoading || !result ? (
        <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-fg-muted">
          <Loader2 className="h-4 w-4 animate-spin text-accent-icon" />
          Segmentler Çeviri Belleği (TM), anahtar ve bağlam kayıtlarıyla
          karşılaştırılıyor...
        </div>
      ) : result.totalSegments === 0 ? (
        <div className="border-b border-line-subtle py-14 text-center text-[13px] text-fg-muted">
          Analiz edilecek segment bulunamadı. Önce aktif projeye bir dosya veya
          metin yükleyin.
        </div>
      ) : (
        <div className="overflow-x-auto border-b border-line-subtle bg-surface">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-line bg-subtle/60 text-xs font-semibold text-fg-muted">
                <th className="px-4 py-3 font-semibold">Eşleşme bandı</th>
                <th className="px-3 py-3 text-right font-semibold">Segment</th>
                <th className="px-3 py-3 text-right font-semibold">Kelime</th>
                <th className="px-3 py-3 text-right font-semibold">Dağılım</th>
                <th className="px-3 py-3 text-right font-semibold">
                  Ağırlık (%)
                </th>
                <th className="px-3 py-3 text-right font-semibold">
                  Ağırlıklı kelime
                </th>
                <th className="px-3 py-3 text-right font-semibold">Ham tutar</th>
                <th className="px-4 py-3 text-right font-semibold">
                  Ağırlıklı tutar
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {totals.rows.map((row) => {
                const { bucket, rate, weightedWords, rawCost, weightedCost } =
                  row;

                return (
                  <tr
                    key={bucket.key}
                    className={`ui-transition hover:bg-subtle/60 ${
                      bucket.segments === 0 ? 'opacity-65' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${BUCKET_COLORS[bucket.key]}`}
                        />
                        <div>
                          <span className="font-medium text-fg">
                            {bucket.label}
                          </span>
                          {bucket.key === 'context_match' &&
                            bucket.segments > 0 && (
                              <span className="ml-2 text-xs tabular-nums text-accent-fg">
                                %102:{result.contextBreakdown.fullContext102} ·
                                %101:{result.contextBreakdown.partialContext101}
                              </span>
                            )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-fg-secondary">
                      {bucket.segments}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-fg">
                      {bucket.words}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-fg-secondary">
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1.5 w-16 overflow-hidden rounded-xs bg-muted sm:block">
                          <div
                            className={`h-full rounded-xs ${BUCKET_COLORS[bucket.key]}`}
                            style={{ width: `${bucket.wordPercent}%` }}
                          />
                        </div>
                        <span>%{bucket.wordPercent.toFixed(1)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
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
                          className="w-16 rounded-control border border-line bg-input px-2 py-1 text-right text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                        />
                        <span className="text-fg-subtle">%</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums text-accent-fg">
                      {weightedWords.toFixed(1)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-fg-muted">
                      {sym}
                      {rawCost.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-success-fg">
                      {sym}
                      {weightedCost.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-line-strong bg-subtle/70 font-semibold text-fg">
                <td className="px-4 py-3.5">Genel toplam</td>
                <td className="px-3 py-3.5 text-right tabular-nums">
                  {result.totalSegments}
                </td>
                <td className="px-3 py-3.5 text-right tabular-nums">
                  {result.totalWords}
                </td>
                <td className="px-3 py-3.5 text-right tabular-nums">%100.0</td>
                <td className="px-3 py-3.5 text-right text-fg-subtle">—</td>
                <td className="px-3 py-3.5 text-right tabular-nums text-accent-fg">
                  {totals.weightedWords.toFixed(1)}
                </td>
                <td className="px-3 py-3.5 text-right tabular-nums text-fg-muted">
                  {sym}
                  {totals.rawCost.toFixed(2)}
                </td>
                <td className="px-4 py-3.5 text-right font-heading text-base font-bold tabular-nums text-success-fg">
                  {sym}
                  {totals.weightedCost.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
