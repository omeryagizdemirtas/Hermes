import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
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
  }, [segments, tmVersion, sourceLang, siblingContextRecords]);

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
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-card bg-ai-soft text-ai-icon">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-heading text-lg font-bold text-fg">
                CAT Grid — Ağırlıklı Kelime Analizi &amp; Bütçe
              </h2>
              <span className="rounded-badge border border-accent-border bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-fg">
                {langPairLabel}
              </span>
            </div>
            <p className="text-[13px] text-fg-muted">
              {projectName} — %103 Anahtar/ID, %101–102 Bağlam (ICE), TM bulanık
              bantları ve ağırlıklı fatura matrisi
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAnalysis()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[13px] font-medium text-fg-secondary transition hover:bg-subtle disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
            />
            Yenile
          </button>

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
            className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-3 py-2 text-[13px] font-semibold text-accent-fg transition hover:bg-accent-soft-hover disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5 text-accent-icon" />
            HTML / PDF Özet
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
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[13px] font-medium text-fg-secondary transition hover:border-warning-border hover:bg-subtle disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-warning-icon" />
            CSV (Excel)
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
            className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[13px] font-medium text-fg-secondary transition hover:border-ai-border hover:bg-subtle disabled:opacity-40"
          >
            <FileCode2 className="h-3.5 w-3.5 text-ai-icon" />
            .md
          </button>
        </div>
      </div>

      {/* Customer Weight Preset Bar & Pricing Controls */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-3 rounded-card border border-line-subtle bg-surface p-4 shadow-xs lg:col-span-5">
          {/* Customer Preset Selector */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="cat-preset-select"
                className="text-xs font-medium text-fg-muted"
              >
                Müşteri Ağırlık Şablonu
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsSavingPreset((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent-fg hover:underline"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Şablon Kaydet
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaultRates}
                  title="Sektör varsayılanı ağırlıklarına sıfırla"
                  className="inline-flex items-center gap-0.5 text-xs text-fg-muted hover:text-fg"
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
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-danger-border bg-danger-soft text-danger-fg transition hover:bg-danger-soft-hover"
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
                  className="rounded-control bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                >
                  Kaydet
                </button>
              </form>
            )}
          </div>

          {/* Currency & Unit Price */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label
                htmlFor="analysis-currency"
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                Para Birimi
              </label>
              <select
                id="analysis-currency"
                value={currency}
                onChange={(e) =>
                  handleCurrencyChange(e.target.value as CurrencyCode)
                }
                className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13px] font-medium text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              >
                <option value="TRY" className="bg-elevated text-fg">
                  TRY (₺)
                </option>
                <option value="EUR" className="bg-elevated text-fg">
                  EUR (€)
                </option>
                <option value="USD" className="bg-elevated text-fg">
                  USD ($)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="analysis-unit-price"
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                Birim Kelime Ücreti ({sym})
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

        {/* 4 Live KPI Cards: Raw Words, Weighted Words, Raw Cost, Weighted Net Cost */}
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 lg:col-span-7">
          <div className="rounded-card border border-line-subtle bg-surface p-4 shadow-xs">
            <div className="text-xs font-medium text-fg-muted">
              Ham Kelime
            </div>
            <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg">
              {totals.rawWords}
            </div>
            <div className="mt-0.5 text-xs tabular-nums text-fg-subtle">
              {result?.totalSegments ?? 0} segment
              {totalIceSegments > 0 ? ` • ${totalIceSegments} ICE` : ''}
            </div>
          </div>

          <div className="rounded-card border border-accent-border bg-accent-soft p-4 shadow-xs">
            <div className="text-xs font-medium text-accent-fg">
              Ağırlıklı Kelime
            </div>
            <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg">
              {totals.weightedWords.toFixed(1)}
            </div>
            <div className="mt-0.5 text-xs font-medium tabular-nums text-accent-fg">
              %{totals.savingsPercent.toFixed(1)} indirim (-
              {totals.savingsWords.toFixed(1)} klm)
            </div>
          </div>

          <div className="rounded-card border border-line-subtle bg-surface p-4 shadow-xs">
            <div className="text-xs font-medium text-fg-muted">
              Ham Tutar
            </div>
            <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg-secondary">
              {sym}
              {totals.rawCost.toFixed(2)}
            </div>
            <div className="mt-0.5 text-xs text-fg-subtle">
              İndirimsiz ({currency})
            </div>
          </div>

          <div className="rounded-card border border-success-border bg-success-soft p-4 shadow-xs">
            <div className="flex items-center gap-1 text-xs font-medium text-success-fg">
              <Calculator className="h-3.5 w-3.5" />
              Ağırlıklı Tutar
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
      </div>

      {/* Full 9-Band CAT Grid Table */}
      {isLoading || !result ? (
        <div className="flex items-center justify-center gap-2 rounded-card border border-line-subtle bg-surface py-16 text-[13px] text-fg-muted shadow-card">
          <Loader2 className="h-4 w-4 animate-spin text-accent-icon" />
          Segmentler Çeviri Belleği (TM), anahtar ve bağlam kayıtlarıyla
          karşılaştırılıyor...
        </div>
      ) : result.totalSegments === 0 ? (
        <div className="rounded-card border border-line-subtle bg-surface p-12 text-center text-[13px] text-fg-muted shadow-card">
          Analiz edilecek segment bulunamadı. Önce aktif projeye bir dosya veya
          metin yükleyin.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-card border border-line-subtle bg-surface shadow-card">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-line-subtle bg-subtle text-xs uppercase tracking-wide text-fg-muted">
                <th className="px-4 py-3.5 font-semibold">Eşleşme Bandı</th>
                <th className="px-3 py-3.5 text-right font-semibold">
                  Segment
                </th>
                <th className="px-3 py-3.5 text-right font-semibold">Kelime</th>
                <th className="px-3 py-3.5 text-right font-semibold">
                  Dağılım
                </th>
                <th className="px-3 py-3.5 text-right font-semibold">
                  Ağırlık (%)
                </th>
                <th className="px-3 py-3.5 text-right font-semibold">
                  Ağırlıklı Kelime
                </th>
                <th className="px-3 py-3.5 text-right font-semibold">
                  Ham Tutar
                </th>
                <th className="px-4 py-3.5 text-right font-semibold">
                  Ağırlıklı Tutar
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
                    className={`transition hover:bg-subtle ${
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
                              <span className="ml-2 rounded-xs bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] text-accent-fg">
                                %102:{result.contextBreakdown.fullContext102} •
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
                          className="w-16 rounded-badge border border-line bg-input px-2 py-1 text-right text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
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
              <tr className="border-t-2 border-line-strong bg-subtle font-semibold text-fg">
                <td className="px-4 py-3.5">Genel Toplam</td>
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
