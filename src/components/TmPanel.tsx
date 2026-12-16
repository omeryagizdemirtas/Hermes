import { useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { getTmBackendLabel, isSqliteTmBackend } from '../services/tmService';
import type { LanguageCode, Segment, TmEntry, TmMatch } from '../types/qa';
import {
  formatTmShortcutSummary,
  TM_INSERT_ACTION_IDS,
  type ShortcutBindings,
} from '../utils/shortcutProfiles';
import { splitTextForHighlight } from '../utils/textNorm';
import { computeTmDiffParts } from '../utils/wordDiff';

interface TmPanelProps {
  tmCount: number;
  activeSegment: Segment | null;
  sourceLang?: LanguageCode;
  targetLang?: LanguageCode;
  shortcutBindings?: ShortcutBindings;
  fuzzyMatches: TmMatch[];
  isSearchingFuzzy: boolean;
  concordanceQuery: string;
  onConcordanceQueryChange: (q: string) => void;
  concordanceResults: TmEntry[];
  isSearchingConcordance: boolean;
  onApplyTmTarget: (targetText: string, label?: string) => void;
  onDeleteTmEntry: (id: number) => void;
  onImportTmxFile: (file: File) => void;
  onExportTmx: () => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

function getScoreBadgeClasses(score: number): string {
  if (score >= 100) {
    return 'border-success-border bg-success-soft text-success-fg';
  }
  if (score >= 75) {
    return 'border-orange-border bg-orange-soft text-orange-fg';
  }
  return 'border-dashed border-yellow-border bg-yellow-soft text-yellow-fg';
}

function formatDateShort(ts: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function HighlightQueryText({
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
      {chunks.map((chunk, i) =>
        chunk.matched ? (
          <mark
            key={i}
            className="rounded-xs bg-mark-bg px-0.5 font-semibold text-warning-fg"
          >
            {chunk.text}
          </mark>
        ) : (
          <span key={i}>{chunk.text}</span>
        )
      )}
    </>
  );
}

export function TmPanel({
  tmCount,
  activeSegment,
  sourceLang,
  targetLang,
  shortcutBindings,
  fuzzyMatches,
  isSearchingFuzzy,
  concordanceQuery,
  onConcordanceQueryChange,
  concordanceResults,
  isSearchingConcordance,
  onApplyTmTarget,
  onDeleteTmEntry,
  onImportTmxFile,
  onExportTmx,
  searchInputRef,
}: TmPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backendLabel = getTmBackendLabel();
  const isSqlite = isSqliteTmBackend();
  const isConcordanceMode = concordanceQuery.trim().length > 0;
  const concordanceHint = shortcutBindings?.concordance || 'F3';
  const confirmHint = shortcutBindings?.confirm_next_unconfirmed || 'Ctrl+Enter';
  const tmSummaryHint = shortcutBindings
    ? formatTmShortcutSummary(shortcutBindings)
    : 'Ctrl+1..9';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportTmxFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* TM Summary & TMX Import/Export Bar */}
      <div className="border-b border-line-subtle p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-badge border border-accent-border bg-accent-soft px-2.5 py-0.5 text-xs font-semibold tabular-nums text-accent-fg">
              <Database className="h-3.5 w-3.5 text-accent-icon" />
              {tmCount} kayıtlı segment
            </span>
            <span
              className={`rounded-xs px-1.5 py-0.5 text-xs font-medium ${
                isSqlite
                  ? 'bg-success-soft text-success-fg'
                  : 'bg-muted text-fg-muted'
              }`}
              title={
                isSqlite
                  ? 'Yerel SQLite WAL (1W/4R) + FTS5 Trigram motoru aktif (lingoguard_tm.db)'
                  : 'Tarayıcı geliştirme modu (localStorage yedeği)'
              }
            >
              {backendLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".tmx,.xml"
              onChange={handleFileChange}
              className="hidden"
              aria-label="TMX dosyası seç"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary transition hover:border-accent-border hover:bg-subtle"
              title="Standart TMX (.tmx) dosyasından çeviri belleği içe aktar"
            >
              <Upload className="h-3.5 w-3.5 text-accent-icon" />
              TMX İçe Aktar
            </button>
            <button
              type="button"
              disabled={tmCount === 0}
              onClick={onExportTmx}
              className="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary transition hover:border-success-border hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40"
              title="Çeviri belleğini standart TMX (.tmx) formatında indir"
            >
              <Download className="h-3.5 w-3.5 text-success-icon" />
              TMX Dışa Aktar
            </button>
          </div>
        </div>

        {/* Concordance Search Input (F3) */}
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Bağlam içi arama (Concordance)"
            value={concordanceQuery}
            onChange={(e) => onConcordanceQueryChange(e.target.value)}
            placeholder={`Bağlam içi arama (Concordance)... (Seç + ${concordanceHint})`}
            className="w-full rounded-control border border-line bg-input py-2 pl-8 pr-8 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
          />
          {concordanceQuery && (
            <button
              type="button"
              onClick={() => onConcordanceQueryChange('')}
              aria-label="Aramayı temizle"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xs p-1 text-fg-muted hover:bg-subtle-hover hover:text-fg"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Results Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {isConcordanceMode ? (
          /* Concordance Search Results */
          <>
            <div className="flex items-center justify-between text-xs text-fg-muted">
              <span>
                <strong className="font-semibold text-warning-fg">
                  &ldquo;{concordanceQuery.trim()}&rdquo;
                </strong>{' '}
                için bağlam içi arama
              </span>
              <span className="tabular-nums text-fg-secondary">
                {isSearchingConcordance
                  ? 'Aranıyor...'
                  : `${concordanceResults.length} sonuç`}
              </span>
            </div>

            {!isSearchingConcordance && concordanceResults.length === 0 ? (
              <div className="rounded-card border border-line-subtle bg-subtle p-6 text-center text-[13px] text-fg-muted">
                Çeviri belleğinde bu ifadeyi içeren kayıt bulunamadı.
              </div>
            ) : (
              concordanceResults.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-card border border-line-subtle bg-subtle p-3.5 transition hover:border-line"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-xs border border-warning-border bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-fg">
                      Concordance
                    </span>
                    <div className="flex items-center gap-2">
                      {entry.project_name && (
                        <span className="max-w-[130px] truncate text-xs text-fg-subtle">
                          {entry.project_name}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteTmEntry(entry.id)}
                        aria-label="TM kaydını sil"
                        title="Bu TM kaydını sil"
                        className="rounded-xs p-1 text-fg-subtle transition hover:bg-danger-soft hover:text-danger-fg"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-2 text-[13px] leading-relaxed text-fg-secondary">
                    <HighlightQueryText
                      text={entry.source_text}
                      query={concordanceQuery}
                      lang={sourceLang}
                    />
                  </p>
                  <div className="mt-2 rounded-control border border-line-subtle bg-surface p-2.5 text-[13px] leading-relaxed text-fg">
                    <HighlightQueryText
                      text={entry.target_text}
                      query={concordanceQuery}
                      lang={targetLang ?? 'TR'}
                    />
                  </div>

                  {activeSegment && (
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="text-xs tabular-nums text-fg-subtle">
                        {formatDateShort(entry.updated_at)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onApplyTmTarget(
                            entry.target_text,
                            `Segment #${activeSegment.index}`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-badge bg-success-solid px-2.5 py-1 text-xs font-semibold text-success-on-solid transition hover:bg-success-solid-hover"
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                        #{activeSegment.index}&apos;e Uygula
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        ) : (
          /* Fuzzy Matches for Focused Segment */
          <>
            {!activeSegment ? (
              <div className="flex flex-col items-center justify-center gap-2.5 py-12 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-card border border-line-subtle bg-subtle text-accent-icon">
                  <Database className="h-5 w-5" />
                </div>
                <p className="font-heading text-[15px] font-semibold text-fg">
                  Bir segment seçin
                </p>
                <p className="max-w-xs text-[13px] leading-relaxed text-fg-muted">
                  Soldaki editörde herhangi bir segmente odaklandığınızda,
                  çeviri belleğindeki %50–%100 benzer eşleşmeler ve kelime
                  farkları burada otomatik listelenir.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-accent-icon" />
                    <span>
                      Segment{' '}
                      <strong className="font-mono text-accent-fg">
                        #{activeSegment.index}
                      </strong>{' '}
                      eşleşmeleri
                    </span>
                  </span>
                  {fuzzyMatches.length > 0 && (
                    <span className="font-mono text-xs text-fg-subtle">
                      {tmSummaryHint}
                    </span>
                  )}
                </div>

                {isSearchingFuzzy ? (
                  <div className="rounded-control border border-line-subtle bg-subtle p-4 text-center text-[13px] text-fg-muted">
                    Çeviri belleği taranıyor...
                  </div>
                ) : fuzzyMatches.length === 0 ? (
                  <div className="rounded-card border border-line-subtle bg-subtle p-6 text-center">
                    <p className="text-[13px] font-medium text-fg-secondary">
                      %50 ve üzeri TM eşleşmesi bulunamadı
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
                      Segmentleri <code className="text-fg">{confirmHint}</code>{' '}
                      veya onay butonuyla onayladığınızda çeviri belleğine
                      otomatik eklenir.
                    </p>
                  </div>
                ) : (
                  fuzzyMatches.map((match, idx) => {
                    const diffParts =
                      Array.isArray(match.diff) && match.diff.length > 0
                        ? match.diff
                        : computeTmDiffParts(
                            activeSegment.source,
                            match.source_text,
                            sourceLang
                          );

                    return (
                      <div
                        key={match.id}
                        className="rounded-card border border-line-subtle bg-subtle p-3.5 transition hover:border-line"
                      >
                        {/* Score & Shortcut Row */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-badge border px-2 py-0.5 text-xs font-bold tabular-nums ${getScoreBadgeClasses(
                                match.score
                              )}`}
                            >
                              {match.score >= 100 ? (
                                <CheckCircle2
                                  className="h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : match.score >= 75 ? (
                                <Sparkles
                                  className="h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <AlertTriangle
                                  className="h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              %{match.score}
                              {match.score === 100 ? ' Tam' : ''}
                            </span>

                            {idx < 9 &&
                              (shortcutBindings
                                ? shortcutBindings[TM_INSERT_ACTION_IDS[idx]]
                                : `Ctrl+${idx + 1}`) && (
                                <kbd className="rounded-xs border border-line bg-surface px-1.5 py-0.5 font-mono text-xs text-fg-secondary">
                                  {shortcutBindings
                                    ? shortcutBindings[TM_INSERT_ACTION_IDS[idx]]
                                    : `Ctrl+${idx + 1}`}
                                </kbd>
                              )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {match.project_name && (
                              <span
                                className="max-w-[115px] truncate text-xs text-fg-subtle"
                                title={match.project_name}
                              >
                                {match.project_name}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteTmEntry(match.id)}
                              aria-label="TM kaydını sil"
                              title="Bu TM kaydını sil"
                              className="rounded-xs p-1 text-fg-subtle transition hover:bg-danger-soft hover:text-danger-fg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Source Word-Level Diff (computed by Rust hybrid engine) */}
                        <div className="mt-2.5 rounded-control border border-line-subtle bg-surface p-2.5 text-[13px] leading-relaxed">
                          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                            Kaynak Farkı (Diff)
                          </div>
                          <div className="flex flex-wrap gap-x-1 gap-y-0.5">
                            {diffParts.map((tok, tIdx) => {
                              if (tok.op === 'delete') {
                                return (
                                  <span
                                    key={tIdx}
                                    className="rounded-xs bg-danger-soft px-1 text-danger-fg line-through decoration-2"
                                    title="Mevcut kaynakta var, TM kaydında yok"
                                  >
                                    <span className="sr-only">silinen: </span>
                                    {tok.text}
                                  </span>
                                );
                              }
                              if (tok.op === 'insert') {
                                return (
                                  <span
                                    key={tIdx}
                                    className="rounded-xs bg-success-soft px-1 text-success-fg underline decoration-success-icon decoration-2 underline-offset-2"
                                    title="TM kaydında farklı/ek kelime"
                                  >
                                    <span className="sr-only">eklenen: </span>
                                    {tok.text}
                                  </span>
                                );
                              }
                              return (
                                <span key={tIdx} className="text-fg-secondary">
                                  {tok.text}
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        {/* TM Target & Apply */}
                        <div className="mt-2.5 rounded-control border border-success-border bg-success-soft p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wide text-success-fg">
                              Kayıtlı Çeviri
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onApplyTmTarget(
                                  match.target_text,
                                  `%${match.score} TM eşleşmesi`
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-badge bg-success-solid px-2.5 py-1 text-xs font-semibold text-success-on-solid shadow-xs transition hover:bg-success-solid-hover"
                            >
                              <Wand2 className="h-3.5 w-3.5" />
                              Uygula
                            </button>
                          </div>
                          <p className="mt-1.5 text-[13px] leading-relaxed text-fg">
                            {match.target_text}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
