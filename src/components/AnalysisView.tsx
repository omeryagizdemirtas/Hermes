import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  FileCode2,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { CurrencyCode, LanguageCode, Segment } from '../types/qa';
import {
  CURRENCY_SYMBOLS,
  DEFAULT_MATCH_RATES,
  analyzeProjectSegments,
  exportAnalysisAsCsv,
  exportAnalysisAsMarkdown,
  type MatchBucketKey,
  type MatchRatesMap,
  type ProjectAnalysisResult,
} from '../utils/analysisUtils';

interface AnalysisViewProps {
  projectName: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  segments: Segment[];
  tmVersion: number;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const BUCKET_COLORS: Record<MatchBucketKey, string> = {
  repetition: 'bg-info-bar',
  exact: 'bg-success-bar',
  high_fuzzy: 'bg-orange-bar',
  low_fuzzy: 'bg-yellow-bar',
  no_match: 'bg-accent',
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
  onNotify,
}: AnalysisViewProps) {
  const [result, setResult] = useState<ProjectAnalysisResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [currency, setCurrency] = useState<CurrencyCode>('TRY');
  const [unitPrice, setUnitPrice] = useState<number>(DEFAULT_UNIT_PRICES.TRY);
  const [rates, setRates] = useState<MatchRatesMap>(DEFAULT_MATCH_RATES);

  const runAnalysis = async () => {
    setIsLoading(true);
    try {
      const summary = await analyzeProjectSegments(segments, sourceLang);
      setResult(summary);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, tmVersion, sourceLang]);

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    setUnitPrice(DEFAULT_UNIT_PRICES[nextCurrency]);
  };

  const handleRateChange = (key: MatchBucketKey, rawVal: string) => {
    const parsed = Number(rawVal);
    const safe = Number.isFinite(parsed) ? Math.max(0, Math.min(200, parsed)) : 0;
    setRates((prev) => ({ ...prev, [key]: safe }));
  };

  const totals = useMemo(() => {
    if (!result) {
      return { weightedWords: 0, totalCost: 0, savingsPercent: 0 };
    }
    let weightedWords = 0;
    for (const b of result.buckets) {
      weightedWords += (b.words * rates[b.key]) / 100;
    }
    const totalCost = weightedWords * unitPrice;
    const fullPriceWords = result.totalWords;
    const savingsPercent =
      fullPriceWords > 0
        ? Math.max(
            0,
            Math.round(((fullPriceWords - weightedWords) / fullPriceWords) * 100)
          )
        : 0;
    return { weightedWords, totalCost, savingsPercent };
  }, [result, rates, unitPrice]);

  const sym = CURRENCY_SYMBOLS[currency];
  const langPairLabel = `${sourceLang} → ${targetLang}`;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-card bg-ai-soft text-ai-icon">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-heading text-lg font-bold text-fg">
                Proje Analiz &amp; Fiyat Matrisi
              </h2>
              <span className="rounded-badge border border-accent-border bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-fg">
                {langPairLabel}
              </span>
            </div>
            <p className="text-[13px] text-fg-muted">
              {projectName} — SQLite Çeviri Belleği (TM) ve proje içi tekrar
              karşılaştırması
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
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Yenile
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
            Analizi İndir (.md)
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
                    onNotify('Analiz raporu (.csv) kaydedildi.');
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
            Analizi İndir (.csv)
          </button>
        </div>
      </div>

      {/* Pricing Controls & KPI Summary */}
      <div className="grid gap-4 md:grid-cols-12">
        <div className="flex flex-wrap items-end gap-3.5 rounded-card border border-line-subtle bg-surface p-4 shadow-xs md:col-span-5">
          <div className="min-w-[110px] flex-1">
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
              <option value="TRY" className="bg-elevated text-fg">TRY (₺)</option>
              <option value="USD" className="bg-elevated text-fg">USD ($)</option>
              <option value="EUR" className="bg-elevated text-fg">EUR (€)</option>
            </select>
          </div>

          <div className="min-w-[140px] flex-1">
            <label
              htmlFor="analysis-unit-price"
              className="mb-1 block text-xs font-medium text-fg-muted"
            >
              Birim Kelime Fiyatı ({sym})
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

        <div className="grid grid-cols-3 gap-3.5 md:col-span-7">
          <div className="rounded-card border border-line-subtle bg-surface p-4 shadow-xs">
            <div className="text-xs font-medium text-fg-muted">
              Toplam Kelime
            </div>
            <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg">
              {result?.totalWords ?? 0}
            </div>
            <div className="text-xs tabular-nums text-fg-subtle">
              {result?.totalSegments ?? 0} segment
            </div>
          </div>

          <div className="rounded-card border border-accent-border bg-accent-soft p-4 shadow-xs">
            <div className="text-xs font-medium text-accent-fg">
              Ağırlıklı Kelime
            </div>
            <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-fg">
              {totals.weightedWords.toFixed(1)}
            </div>
            <div className="text-xs tabular-nums text-accent-fg">
              %{totals.savingsPercent} TM/tekrar tasarrufu
            </div>
          </div>

          <div className="rounded-card border border-success-border bg-success-soft p-4 shadow-xs">
            <div className="flex items-center gap-1 text-xs font-medium text-success-fg">
              <Calculator className="h-3.5 w-3.5" />
              Toplam Tutar
            </div>
            <div className="mt-1 font-heading text-2xl font-bold tabular-nums text-success-fg">
              {sym}
              {totals.totalCost.toFixed(2)}
            </div>
            <div className="text-xs text-fg-muted">
              {currency} tahmini bütçe
            </div>
          </div>
        </div>
      </div>

      {/* Full-Page Match Matrix Table */}
      {isLoading || !result ? (
        <div className="flex items-center justify-center gap-2 rounded-card border border-line-subtle bg-surface py-16 text-[13px] text-fg-muted shadow-card">
          <Loader2 className="h-4 w-4 animate-spin text-accent-icon" />
          Segmentler Çeviri Belleği (TM) ile karşılaştırılıyor...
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
                <th className="px-4 py-3.5 font-semibold">Eşleşme Kategorisi</th>
                <th className="px-3.5 py-3.5 text-right font-semibold">Segment</th>
                <th className="px-3.5 py-3.5 text-right font-semibold">Kelime</th>
                <th className="px-3.5 py-3.5 text-right font-semibold">Dağılım</th>
                <th className="px-3.5 py-3.5 text-right font-semibold">
                  Ücret Çarpanı (%)
                </th>
                <th className="px-3.5 py-3.5 text-right font-semibold">
                  Ağırlıklı Kelime
                </th>
                <th className="px-4 py-3.5 text-right font-semibold">Tutar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {result.buckets.map((bucket) => {
                const rate = rates[bucket.key];
                const weighted = (bucket.words * rate) / 100;
                const cost = weighted * unitPrice;

                return (
                  <tr
                    key={bucket.key}
                    className="transition hover:bg-subtle"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${BUCKET_COLORS[bucket.key]}`}
                        />
                        <span className="font-medium text-fg">
                          {bucket.label}
                        </span>
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 text-right tabular-nums text-fg-secondary">
                      {bucket.segments}
                    </td>
                    <td className="px-3.5 py-3.5 text-right font-semibold tabular-nums text-fg">
                      {bucket.words}
                    </td>
                    <td className="px-3.5 py-3.5 text-right tabular-nums text-fg-secondary">
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1.5 w-20 overflow-hidden rounded-xs bg-muted sm:block">
                          <div
                            className={`h-full rounded-xs ${BUCKET_COLORS[bucket.key]}`}
                            style={{ width: `${bucket.wordPercent}%` }}
                          />
                        </div>
                        <span>%{bucket.wordPercent.toFixed(1)}</span>
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          step={5}
                          aria-label={`${bucket.label} ücret çarpanı`}
                          value={rate}
                          onChange={(e) =>
                            handleRateChange(bucket.key, e.target.value)
                          }
                          className="w-16 rounded-badge border border-line bg-input px-2 py-1 text-right text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                        />
                        <span className="text-fg-subtle">%</span>
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 text-right tabular-nums text-accent-fg">
                      {weighted.toFixed(1)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-success-fg">
                      {sym}
                      {cost.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-line-strong bg-subtle font-semibold text-fg">
                <td className="px-4 py-3.5">Genel Toplam</td>
                <td className="px-3.5 py-3.5 text-right tabular-nums">
                  {result.totalSegments}
                </td>
                <td className="px-3.5 py-3.5 text-right tabular-nums">
                  {result.totalWords}
                </td>
                <td className="px-3.5 py-3.5 text-right tabular-nums">%100.0</td>
                <td className="px-3.5 py-3.5 text-right text-fg-subtle">
                  —
                </td>
                <td className="px-3.5 py-3.5 text-right tabular-nums text-accent-fg">
                  {totals.weightedWords.toFixed(1)}
                </td>
                <td className="px-4 py-3.5 text-right font-heading text-base font-bold tabular-nums text-success-fg">
                  {sym}
                  {totals.totalCost.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
