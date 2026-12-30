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
            className="rounded-xs bg-mark-bg text-fg"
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
    <div className="hm-page space-y-5">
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
      <div className="hm-page-head">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="hm-page-title">
              Çeviri Belleği
            </h2>
            <span className="text-ui font-medium tabular-nums text-fg-muted">
              {entries.length} kayıt ·{' '}
              <span
                className="text-fg-subtle"
                title={
                  isSqlite
                    ? 'Yerel SQLite WAL (1W/4R) + FTS5 Trigram motoru aktif (hermes_tm.db)'
                    : 'Tarayıcı geliştirme modu (localStorage yedeği)'
                }
              >
                {backendLabel}
              </span>
            </span>
          </div>
          <p className="hm-page-desc">
            Onayladığınız segment çiftleri. Arayın, silin veya TMX olarak
            taşıyın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadEntries()}
            className="hm-btn"
          >
            <RefreshCw
              className={isLoading ? 'animate-spin' : undefined}
              aria-hidden="true"
            />
            Yenile
          </button>

          <div className="inline-flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="hm-btn"
            >
              <Upload aria-hidden="true" />
              TMX İçe Aktar
            </button>
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={onExportTmx}
              className="hm-btn"
            >
              <Download aria-hidden="true" />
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
          className="hm-field w-full pl-9 pr-9"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Aramayı temizle"
            className="hm-btn hm-btn-icon hm-btn-sm absolute right-2.5 top-1/2 -translate-y-1/2"
          >
            <X aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Hairline-Divided Data Table (Zero Card Cage) */}
      <div className="overflow-x-auto">
        {isLoading ? (
          <div className="py-14 text-center text-ui text-fg-muted">
            Çeviri belleği yükleniyor...
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-body font-semibold text-fg">
              {entries.length === 0
                ? 'Çeviri belleğinde henüz kayıt yok'
                : 'Arama kriterine uyan kayıt bulunamadı'}
            </p>
            <p className="hm-page-desc">
              {entries.length === 0
                ? 'Editörde segmentleri Ctrl+Enter ile onayladığınızda otomatik kaydedilir veya üstten .tmx dosyası içe aktarabilirsiniz.'
                : 'Farklı bir kelime deneyebilir veya aramayı temizleyebilirsiniz.'}
            </p>
          </div>
        ) : (
          <table className="hm-table">
            <thead>
              <tr>
                <th className="w-12">#</th>
                <th>Kaynak metin</th>
                <th>Hedef çeviri</th>
                <th className="w-36">Proje</th>
                <th className="w-40">Güncellenme</th>
                <th className="w-14 text-center">
                  Sil
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleEntries.map((entry, idx) => (
                <tr
                  key={entry.id}
                  className="align-baseline"
                >
                  <td className="text-meta tabular-nums text-fg-subtle">
                    {idx + 1}
                  </td>
                  <td className="text-body text-fg-secondary">
                    <HighlightMatch text={entry.source_text} query={query} />
                  </td>
                  <td className="text-body text-fg">
                    <HighlightMatch
                      text={entry.target_text}
                      query={query}
                      lang="tr"
                    />
                  </td>
                  <td className="text-meta text-fg-muted">
                    {entry.project_name || '—'}
                  </td>
                  <td className="text-meta tabular-nums text-fg-subtle">
                    {formatTimestamp(entry.updated_at)}
                  </td>
                  <td className="text-center">
                    <button
                      type="button"
                      onClick={() => onDeleteTmEntry(entry.id)}
                      aria-label="TM kaydını sil"
                      title="Kaydı Sil"
                      className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {!isLoading && filtered.length > visibleLimit && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-3 text-ui text-fg-muted">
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
              className="hm-btn hm-btn-tonal tabular-nums"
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
