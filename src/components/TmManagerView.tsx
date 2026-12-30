import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getTmBackendLabel,
  isSqliteTmBackend,
  listTmEntries,
} from '../services/tmService';
import type { TmMemoriesApi } from '../hooks/useTmMemories';
import type { TmEntry } from '../types/qa';
import { GENERAL_MEMORY_ID, countByProject } from '../utils/tmMemories';
import {
  normalizeForSearch,
  splitTextForHighlight,
} from '../utils/textNorm';
import { ConfirmDialog } from './ConfirmDialog';
import { MemoryNameDialog, MoveEntriesDialog } from './TmMemoryDialogs';

interface TmManagerViewProps {
  tmMemories: TmMemoriesApi;
  tmVersion: number;
  onDeleteTmEntry: (id: number) => void;
  onImportTmxFile: (file: File, memoryId: number) => void;
  onExportTmx: (memoryId: number) => void;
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
  tmMemories,
  tmVersion,
  onDeleteTmEntry,
  onImportTmxFile,
  onExportTmx,
}: TmManagerViewProps) {
  const { memories, memoryIds } = tmMemories;
  const [selectedId, setSelectedId] = useState(memoryIds[0]);
  const selected = memories.find((m) => m.id === selectedId) ?? memories[0];
  const memoryId = selected?.id;
  const usedBy = selected ? tmMemories.projectsSavingTo(selected.id) : [];
  const [dialog, setDialog] = useState<'new' | 'rename' | 'move' | 'delete' | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const [entries, setEntries] = useState<TmEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_ROWS);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backendLabel = getTmBackendLabel();
  const isSqlite = isSqliteTmBackend();

  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (memoryId === undefined) return;
    let cancelled = false;
    setIsLoading(true);
    listTmEntries([memoryId])
      .then((all) => {
        if (!cancelled) setEntries(all);
      })
      .catch(() => {
        if (!cancelled) setEntries([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memoryId, tmVersion, reloads]);

  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_ROWS);
  }, [query, memoryId, tmVersion]);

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
          if (f && memoryId !== undefined) onImportTmxFile(f, memoryId);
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
              {memories.reduce((sum, m) => sum + m.entry_count, 0)} kayıt ·{' '}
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
            Onayladığınız segment çiftleri. Her proje kendi ana belleğine
            kaydeder ve yalnızca bağlı olduğu bellekleri görür.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setReloads((n) => n + 1)}
            className="hm-btn"
          >
            <RefreshCw
              className={isLoading ? 'animate-spin' : undefined}
              aria-hidden="true"
            />
            Yenile
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Bellekler" className="min-w-0">
          <ul className="space-y-0.5">
            {memories.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  aria-current={m.id === memoryId ? 'true' : undefined}
                  onClick={() => setSelectedId(m.id)}
                  className={`hm-menu-item text-left ${
                    m.id === memoryId ? 'bg-accent-soft font-medium' : ''
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate" title={m.name}>
                    {m.name}
                  </span>
                  <span className="text-meta font-normal tabular-nums text-fg-muted">
                    {m.entry_count}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setDialog('new')}
            className="hm-btn hm-btn-sm mt-1.5"
          >
            <Plus aria-hidden="true" />
            Yeni bellek
          </button>
        </nav>

        <div className="min-w-0 space-y-4">
          {selected && (
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-section font-semibold text-fg">{selected.name}</h3>
                <p className="mt-0.5 text-meta text-fg-muted">
                  {usedBy.length > 0
                    ? `Ana bellek olduğu projeler: ${usedBy.join(', ')}`
                    : 'Hiçbir projenin ana belleği değil.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="hm-btn hm-btn-sm"
                >
                  <Upload aria-hidden="true" />
                  TMX İçe Aktar
                </button>
                <button
                  type="button"
                  disabled={entries.length === 0}
                  onClick={() => memoryId !== undefined && onExportTmx(memoryId)}
                  className="hm-btn hm-btn-sm"
                >
                  <Download aria-hidden="true" />
                  TMX Dışa Aktar
                </button>
                <button type="button" onClick={() => setDialog('rename')} className="hm-btn hm-btn-sm">
                  <Pencil aria-hidden="true" />
                  Yeniden adlandır
                </button>
                <button
                  type="button"
                  disabled={isLoading || entries.length === 0}
                  onClick={() => setDialog('move')}
                  className="hm-btn hm-btn-sm"
                >
                  <ArrowRightLeft aria-hidden="true" />
                  Kayıt taşı
                </button>
                {selected.id !== GENERAL_MEMORY_ID && (
                  <button
                    type="button"
                    disabled={usedBy.length > 0}
                    title={
                      usedBy.length > 0
                        ? 'Önce bu projelere Bağlam panelinden başka bir ana bellek seçin'
                        : undefined
                    }
                    onClick={() => setDialog('delete')}
                    className="hm-btn hm-btn-sm hm-btn-danger"
                  >
                    <Trash2 aria-hidden="true" />
                    Belleği sil
                  </button>
                )}
              </div>
            </div>
          )}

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
                      <td dir="auto" className="text-body text-fg-secondary">
                        <HighlightMatch text={entry.source_text} query={query} />
                      </td>
                      <td dir="auto" className="text-body text-fg">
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
      </div>

      {dialog === 'new' && (
        <MemoryNameDialog
          onSave={async (name) => {
            const created = await tmMemories.createMemory(name);
            if (created) setSelectedId(created.id);
            return created !== null;
          }}
          onClose={closeDialog}
        />
      )}
      {dialog === 'rename' && selected && (
        <MemoryNameDialog
          memory={selected}
          onSave={(name) => tmMemories.renameMemory(selected.id, name)}
          onClose={closeDialog}
        />
      )}
      {dialog === 'move' && selected && (
        <MoveEntriesDialog
          from={selected}
          memories={memories}
          projectCounts={countByProject(entries)}
          onCreate={tmMemories.createMemory}
          onMove={(to, names) => tmMemories.moveEntries(selected.id, to, names)}
          onClose={closeDialog}
        />
      )}
      <ConfirmDialog
        isOpen={dialog === 'delete' && selected !== undefined}
        title={`“${selected?.name}” silinsin mi?`}
        description={`İçindeki ${selected?.entry_count} kayıt da silinir. Bu belleğe bağlı LiveDocs belgeleri silinmez, ama LiveDocs sayfasında yeni bir bellek seçilene kadar hiçbir projede görünmez. Bu işlem geri alınamaz; önce TMX olarak dışa aktarabilirsiniz.`}
        confirmLabel="Belleği sil"
        onConfirm={() => {
          closeDialog();
          if (selected) void tmMemories.deleteMemory(selected.id);
        }}
        onCancel={closeDialog}
      />
    </div>
  );
}
