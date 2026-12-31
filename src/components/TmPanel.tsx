import { useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Search,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { getTmBackendLabel, isSqliteTmBackend } from '../services/tmService';
import type { LiveDocMatch } from '../services/liveDocsService';
import type { LanguageCode, Segment, TmEntry, TmMatch } from '../types/qa';
import {
  TM_INSERT_ACTION_IDS,
  type ShortcutBindings,
} from '../utils/shortcutProfiles';
import { computeTmDiffParts } from '../utils/wordDiff';
import { LiveDocsMatches } from './LiveDocsMatches';
import { HighlightQueryText, MatchDiff } from './MatchText';
import { TmMemoryLinks, type TmMemoryLinksProps } from './TmMemoryLinks';
import { textDir } from '../utils/scripts';
import { GENERAL_MEMORY_ID } from '../utils/tmMemories';

interface TmPanelProps {
  tmCount: number;
  tmMemories: TmMemoryLinksProps;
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
  /** Undefined while there is no reference document. */
  liveDocs?: { matches: LiveDocMatch[]; concordance: LiveDocMatch[] };
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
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

export function TmPanel({
  tmCount,
  tmMemories,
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
  liveDocs,
  searchInputRef,
}: TmPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backendLabel = getTmBackendLabel();
  const isSqlite = isSqliteTmBackend();
  const isConcordanceMode = concordanceQuery.trim().length > 0;
  const concordanceHint = shortcutBindings?.concordance || 'F3';
  const confirmHint =
    shortcutBindings?.confirm_next_unconfirmed || 'Ctrl+Enter';

  const [mainMemory] = tmMemories.linkedIds;
  const memoryIdOf = (entry: TmEntry) => entry.memory_id ?? GENERAL_MEMORY_ID;
  const mainCount =
    tmMemories.memories.find((m) => m.id === mainMemory)?.entry_count ?? 0;
  /** Where an entry comes from; the memory only matters once there are several. */
  const originOf = (entry: TmEntry) => {
    const memory =
      tmMemories.memories.length > 1
        ? tmMemories.memories.find((m) => m.id === memoryIdOf(entry))?.name
        : undefined;
    return [memory, entry.project_name].filter(Boolean).join(' · ');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportTmxFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-4 pb-2 pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-meta font-medium text-fg-muted">
            Çeviri belleği{' '}
            <span
              className="font-normal tabular-nums text-fg-subtle"
              title={
                isSqlite
                  ? 'Yerel SQLite WAL (1W/4R) + FTS5 Trigram motoru aktif (hermes_tm.db)'
                  : `Tarayıcı geliştirme modu (${backendLabel} yedeği)`
              }
            >
              {tmCount} kayıt
            </span>
          </h3>

          <div className="-mr-1.5 inline-flex items-center gap-0.5">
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
              className="hm-btn hm-btn-icon hm-btn-sm"
              aria-label="TMX içe aktar"
              title="Bir TMX dosyasını projenin ana belleğine aktar"
            >
              <Upload aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={mainCount === 0}
              onClick={onExportTmx}
              className="hm-btn hm-btn-icon hm-btn-sm"
              aria-label="TMX dışa aktar"
              title="Projenin ana belleğini TMX olarak dışa aktar"
            >
              <Download aria-hidden="true" />
            </button>
          </div>
        </div>

        <TmMemoryLinks {...tmMemories} />

        {/* Concordance Search Input (F3) */}
        <div className="relative mt-1.5">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Bağlam içi arama (Concordance)"
            value={concordanceQuery}
            onChange={(e) => onConcordanceQueryChange(e.target.value)}
            placeholder={`Bellekte ara (metni seç + ${concordanceHint})`}
            className="hm-field h-[30px] w-full pl-8 pr-8"
          />
          {concordanceQuery && (
            <button
              type="button"
              onClick={() => onConcordanceQueryChange('')}
              aria-label="Aramayı temizle"
              className="hm-btn hm-btn-icon hm-btn-sm absolute right-[3px] top-1/2 -translate-y-1/2"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Results Body — Hairline-Divided Feed */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isConcordanceMode ? (
          <>
            <div className="flex items-center justify-between px-4 py-1.5 text-meta text-fg-muted">
              <span>
                <strong className="font-medium text-fg">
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
              <div className="px-4 py-12 text-center text-ui text-fg-muted">
                Çeviri belleğinde bu ifadeyi içeren kayıt bulunamadı.
              </div>
            ) : (
              <div className="divide-y divide-line-subtle">
                {concordanceResults.map((entry) => (
                  <div key={entry.id} className="group/tm px-4 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-meta tabular-nums text-fg-subtle">
                        {formatDateShort(entry.updated_at)}
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className="max-w-[170px] truncate text-meta text-fg-subtle"
                          title={originOf(entry)}
                        >
                          {originOf(entry)}
                        </span>
                        {memoryIdOf(entry) === mainMemory && (
                          <button
                            type="button"
                            onClick={() => onDeleteTmEntry(entry.id)}
                            aria-label="TM kaydını sil"
                            title="Bu TM kaydını sil"
                            className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p dir={textDir(sourceLang)} className="mt-0.5 text-ui leading-relaxed text-fg-muted">
                      <HighlightQueryText
                        text={entry.source_text}
                        query={concordanceQuery}
                        lang={sourceLang}
                      />
                    </p>
                    <p dir={textDir(targetLang)} className="mt-1 text-body text-fg">
                      <HighlightQueryText
                        text={entry.target_text}
                        query={concordanceQuery}
                        lang={targetLang ?? 'TR'}
                      />
                    </p>

                    {activeSegment && (
                      <div className="mt-1.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            onApplyTmTarget(
                              entry.target_text,
                              `Segment #${activeSegment.index}`,
                            )
                          }
                          className="hm-btn hm-btn-tonal hm-btn-sm tabular-nums"
                        >
                          <Wand2 aria-hidden="true" />#{activeSegment.index}
                          &apos;e Uygula
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          /* Fuzzy Matches for Focused Segment */
          <>
            {!activeSegment ? (
              <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-16 text-center">
                <p className="text-body font-semibold text-fg">
                  Bir segment seçin
                </p>
                <p className="max-w-xs text-ui leading-relaxed text-fg-muted">
                  Soldaki editörde herhangi bir segmente odaklandığınızda,
                  çeviri belleğindeki %50–%100 benzer eşleşmeler ve kelime
                  farkları burada otomatik listelenir.
                </p>
              </div>
            ) : (
              <>
                {isSearchingFuzzy ? (
                  <div className="px-4 py-3 text-ui text-fg-muted">
                    Çeviri belleği taranıyor...
                  </div>
                ) : fuzzyMatches.length === 0 ? (
                  <div className="px-4 pb-6 pt-1">
                    <p className="text-ui text-fg-secondary">
                      %50 ve üzeri TM eşleşmesi bulunamadı
                    </p>
                    <p className="mt-1 text-meta leading-relaxed text-fg-subtle">
                      Segmentleri <kbd className="hm-kbd">{confirmHint}</kbd>{' '}
                      veya onay butonuyla onayladığınızda çeviri belleğine
                      otomatik eklenir.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-line-subtle">
                    {fuzzyMatches.map((match, idx) => {
                      const diffParts =
                        Array.isArray(match.diff) && match.diff.length > 0
                          ? match.diff
                          : computeTmDiffParts(
                              activeSegment.source,
                              match.source_text,
                              sourceLang,
                            );

                      return (
                        <div key={match.id} className="group/tm px-4 py-2.5">
                          {/* Score & Shortcut Row */}
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 text-ui font-semibold tabular-nums ${
                                  match.score >= 100
                                    ? 'text-success-fg'
                                    : match.score >= 75
                                      ? 'text-fg'
                                      : 'text-warning-fg'
                                }`}
                              >
                                {match.score >= 100 ? (
                                  <CheckCircle2
                                    className="h-3.5 w-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : match.score < 75 ? (
                                  <AlertTriangle
                                    className="h-3.5 w-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : null}
                                %{match.score}
                                {match.score === 100 ? ' Tam' : ''}
                              </span>

                              {idx < 9 &&
                                (shortcutBindings
                                  ? shortcutBindings[TM_INSERT_ACTION_IDS[idx]]
                                  : `Ctrl+${idx + 1}`) && (
                                  <kbd className="hm-kbd">
                                    {shortcutBindings
                                      ? shortcutBindings[
                                          TM_INSERT_ACTION_IDS[idx]
                                        ]
                                      : `Ctrl+${idx + 1}`}
                                  </kbd>
                                )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span
                                className="max-w-[170px] truncate text-meta text-fg-subtle"
                                title={originOf(match)}
                              >
                                {originOf(match)}
                              </span>
                              {memoryIdOf(match) === mainMemory && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteTmEntry(match.id)}
                                  aria-label="TM kaydını sil"
                                  title="Bu TM kaydını sil"
                                  className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
                                >
                                  <Trash2 aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Source Word-Level Diff */}
                          <div dir={textDir(sourceLang)} className="mt-1 text-ui leading-relaxed text-fg-muted">
                            <MatchDiff parts={diffParts} origin="TM kaydında" />
                          </div>

                          {/* TM Target & Apply */}
                          <div className="mt-1.5 flex items-start justify-between gap-3">
                            <p dir={textDir(targetLang)} className="min-w-0 flex-1 text-body text-fg">
                              {match.target_text}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                onApplyTmTarget(
                                  match.target_text,
                                  `%${match.score} TM eşleşmesi`,
                                )
                              }
                              className="hm-btn hm-btn-tonal hm-btn-sm"
                            >
                              <Wand2 aria-hidden="true" />
                              Uygula
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {liveDocs && (isConcordanceMode || activeSegment) && (
          <LiveDocsMatches
            matches={isConcordanceMode ? liveDocs.concordance : liveDocs.matches}
            query={isConcordanceMode ? concordanceQuery.trim() : undefined}
            sourceLang={sourceLang}
            targetLang={targetLang}
            segmentIndex={activeSegment?.index}
            onApply={onApplyTmTarget}
          />
        )}
      </div>
    </div>
  );
}
