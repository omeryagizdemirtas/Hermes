import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getTmBackendLabel,
  isSqliteTmBackend,
  listAllTmEntries,
} from '../services/tmService';
import type { TmEntry } from '../types/qa';
import {
  normalizeForSearch,
  splitTextForHighlight,
} from '../utils/textNorm';

interface TmManagerViewProps {
  tmVersion: number;
  onDeleteTmEntry: (id: number) => void;
  onImportTmxFile: (file: File) => void;
  onExportTmx: () => void;
}

function HighlightMatch({
  text,
  query,
  lang,
}: {
  text: string;
  query: string;
  lang?: string;
}) {
  const chunks = splitTextForHighlight(text, query, lang);
  if (chunks.length === 0) return <>{text}</>;
  return (
    <>
      {chunks.map((chunk, idx) =>
        chunk.matched ? (
          <mark
            key={idx}
            className="rounded-xs bg-mark-bg px-0.5 font-semibold text-warning-fg"
          >
            {chunk.text}
          </mark>
        ) : (
          <span key={idx}>{chunk.text}</span>
        )
      )}
    </>
  );
}

function formatTimestamp(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

const INITIAL_VISIBLE_ROWS = 150;

export function TmManagerView({
  tmVersion,
  onDeleteTmEntry,
  onImportTmxFile,
  onExportTmx,
}: TmManagerViewProps) {
  const [entries, setEntries] = useState<TmEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_ROWS);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backendLabel = getTmBackendLabel();
  const isSqlite = isSqliteTmBackend();

  const loadEntries = async () => {
    setIsLoading(true);
    try {
      const all = await listAllTmEntries();
      setEntries(all);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadEntries();
  }, [tmVersion]);

  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_ROWS);
  }, [query, tmVersion]);

  const filtered = useMemo(() => {
    const qTr = normalizeForSearch(query, 'tr');
    const qEn = normalizeForSearch(query, 'en');
    if (!qTr && !qEn) return entries;
    return entries.filter((e) => {
      const sTr = normalizeForSearch(e.source_text, 'tr');
      const sEn = normalizeForSearch(e.source_text, 'en');
      const tTr = normalizeForSearch(e.target_text, 'tr');
      const tEn = normalizeForSearch(e.target_text, 'en');
      const pTr = normalizeForSearch(e.project_name, 'tr');
      return (
        sTr.includes(qTr) ||
        sEn.includes(qEn) ||
        tTr.includes(qTr) ||
        tEn.includes(qEn) ||
        pTr.includes(qTr)
      );
    });
  }, [entries, query]);

  const visibleEntries = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit]
  );

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".tmx,.xml"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportTmxFile(f);
          e.target.value = '';
        }}
        className="hidden"
        aria-label="TMX dosyası içe aktar"
      />

      {/* Editorial Header + Connected Action Group */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-subtle pb-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="font-heading text-xl font-bold text-fg">
              Çeviri Belleği (TM) Yönetimi
            </h2>
            <span className="text-[13px] font-medium tabular-nums text-fg-muted">
              {entries.length} kayıt ·{' '}
              <span
                className={isSqlite ? 'text-success-fg' : 'text-fg-subtle'}
                title={
                  isSqlite
                    ? 'Yerel SQLite WAL (1W/4R) + FTS5 Trigram motoru aktif (lingoguard_tm.db)'
                    : 'Tarayıcı geliştirme modu (localStorage yedeği)'
                }
              >
                {backendLabel}
              </span>
            </span>
          </div>
          <p className="mt-1 text-[13px] text-fg-muted">
            Onayladığınız tüm segment çiftlerini arayın, yönetin veya standart
            .tmx olarak içe ve dışa aktarın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadEntries()}
            className="ui-transition inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-fg-secondary hover:bg-subtle hover:text-fg"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Yenile
          </button>

          <div className="inline-flex overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="ui-transition inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold text-accent-fg hover:bg-accent-soft"
            >
              <Upload className="h-3.5 w-3.5 text-accent-icon" />
              TMX İçe Aktar
            </button>
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={onExportTmx}
              className="ui-transition inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-fg-secondary hover:bg-subtle hover:text-fg disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-fg-muted" />
              TMX Dışa Aktar
            </button>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
        <input
          type="text"
          aria-label="TM kayıtlarında ara"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kaynak metin, hedef çeviri veya proje adına göre ara..."
          className="w-full rounded-control border border-line bg-input py-2 pl-9 pr-9 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Aramayı temizle"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-xs p-1 text-fg-muted hover:bg-subtle-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Hairline-Divided Data Table (Zero Card Cage) */}
      <div className="overflow-x-auto border-y border-line-subtle bg-surface">
        {isLoading ? (
          <div className="py-14 text-center text-[13px] text-fg-muted">
            Çeviri belleği yükleniyor...
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="font-heading text-[15px] font-semibold text-fg">
              {entries.length === 0
                ? 'Çeviri belleğinde henüz kayıt yok'
                : 'Arama kriterine uyan kayıt bulunamadı'}
            </p>
            <p className="mt-1 text-[13px] text-fg-muted">
              {entries.length === 0
                ? 'Editörde segmentleri Ctrl+Enter ile onayladığınızda otomatik kaydedilir veya üstten .tmx dosyası içe aktarabilirsiniz.'
                : 'Farklı bir kelime deneyebilir veya aramayı temizleyebilirsiniz.'}
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-line bg-subtle/60 text-xs font-semibold text-fg-muted">
                <th className="w-12 px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Kaynak metin</th>
                <th className="px-4 py-3 font-semibold">Hedef çeviri</th>
                <th className="w-36 px-3.5 py-3 font-semibold">Proje</th>
                <th className="w-40 px-3.5 py-3 font-semibold">Güncellenme</th>
                <th className="w-14 px-3.5 py-3 text-center font-semibold">
                  Sil
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {visibleEntries.map((entry, idx) => (
                <tr
                  key={entry.id}
                  className="ui-transition align-top hover:bg-subtle/60"
                >
                  <td className="px-4 py-3 text-xs tabular-nums text-fg-subtle">
                    {idx + 1}
                  </td>
                  <td className="px-4 py-3 text-sm leading-relaxed text-fg">
                    <HighlightMatch text={entry.source_text} query={query} />
                  </td>
                  <td className="px-4 py-3 text-sm leading-relaxed text-success-fg">
                    <HighlightMatch
                      text={entry.target_text}
                      query={query}
                      lang="tr"
                    />
                  </td>
                  <td className="px-3.5 py-3 text-xs text-fg-muted">
                    {entry.project_name || '—'}
                  </td>
                  <td className="px-3.5 py-3 text-xs tabular-nums text-fg-subtle">
                    {formatTimestamp(entry.updated_at)}
                  </td>
                  <td className="px-3.5 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => onDeleteTmEntry(entry.id)}
                      aria-label="TM kaydını sil"
                      title="Kaydı Sil"
                      className="ui-transition rounded-control p-1.5 text-fg-subtle hover:bg-danger-soft hover:text-danger-fg"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {!isLoading && filtered.length > visibleLimit && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle bg-subtle/60 px-4 py-3 text-[13px] text-fg-muted">
            <span className="tabular-nums">
              Toplam <strong className="font-semibold text-fg">{filtered.length}</strong>{' '}
              kayıttan ilk{' '}
              <strong className="font-semibold text-fg">{visibleEntries.length}</strong>{' '}
              tanesi gösteriliyor.
            </span>
            <button
              type="button"
              onClick={() =>
                setVisibleLimit((prev) => prev + INITIAL_VISIBLE_ROWS)
              }
              className="ui-transition rounded-control border border-accent-border bg-accent-soft px-3 py-1.5 text-[13px] font-semibold text-accent-fg hover:bg-accent-soft-hover"
            >
              +{Math.min(INITIAL_VISIBLE_ROWS, filtered.length - visibleLimit)}{' '}
              Kayıt Daha Göster
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
