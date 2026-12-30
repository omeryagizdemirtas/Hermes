import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bulkUpsertTmEntries,
  deleteTmEntry,
  getTmCount,
  listAllTmEntries,
  searchTmConcordance,
  searchTmFuzzy,
  searchTmSubsegments,
  upsertTmEntry,
} from '../services/tmService';
import type {
  GlossaryTerm,
  LanguageCode,
  Project,
  QaEditorSettings,
  Segment,
  TmEntry,
  TmMatch,
} from '../types/qa';
import {
  exportGlossaryAsCsv,
  exportGlossaryAsTbx,
  parseGlossaryCsv,
  parseGlossaryTbx,
} from '../utils/tbxUtils';
import { extractTmPhrases, type TmPhrase } from '../utils/predictiveTyping';
import { downloadTmxFile, parseTmxXml } from '../utils/tmxUtils';
import type { NotifyFn } from './useAppSettings';
import { getLangIso } from '../utils/projectModel';

export interface UseTmAndGlossaryOptions {
  activeProject: Project;
  segments: Segment[];
  activeSegment: Segment | null;
  glossaryTerms: GlossaryTerm[];
  setProjectGlossaryTerms: (terms: GlossaryTerm[]) => void;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  qaEditorSettings: QaEditorSettings;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onFocusSegment?: (segmentId: string) => void;
  showToast: NotifyFn;
}

/**
 * Manages Translation Memory (SQLite WAL + FTS5 fuzzy/concordance search,
 * TMX import/export, confirm auto-save) and Termbase (CRUD, CSV/TBX I/O).
 */
export function useTmAndGlossary({
  activeProject,
  segments,
  activeSegment,
  glossaryTerms,
  setProjectGlossaryTerms,
  sourceLang,
  targetLang,
  qaEditorSettings,
  onSegmentTargetChange,
  onFocusSegment,
  showToast,
}: UseTmAndGlossaryOptions) {
  const [tmCount, setTmCount] = useState(0);
  const [tmVersion, setTmVersion] = useState(0);
  const [fuzzyMatches, setFuzzyMatches] = useState<TmMatch[]>([]);
  const [isSearchingFuzzy, setIsSearchingFuzzy] = useState(false);
  const [tmPhrases, setTmPhrases] = useState<{
    segmentId: string;
    phrases: TmPhrase[];
  } | null>(null);
  const [concordanceQuery, setConcordanceQuery] = useState('');
  const [concordanceResults, setConcordanceResults] = useState<TmEntry[]>([]);
  const [isSearchingConcordance, setIsSearchingConcordance] = useState(false);
  const tmSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Load total TM entry count
  useEffect(() => {
    let cancelled = false;
    void getTmCount()
      .then((count) => {
        if (!cancelled) setTmCount(count);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tmVersion]);

  // Debounced Fuzzy TM search whenever active segment source or TM contents change
  useEffect(() => {
    const querySource = activeSegment?.source.trim() ?? '';
    if (!activeSegment || !querySource) {
      setFuzzyMatches([]);
      setIsSearchingFuzzy(false);
      return;
    }

    let cancelled = false;
    setIsSearchingFuzzy(true);

    const timer = setTimeout(() => {
      void searchTmFuzzy(querySource, 50, 10, sourceLang, targetLang)
        .then((matches) => {
          if (!cancelled) {
            setFuzzyMatches(matches);
            setIsSearchingFuzzy(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setFuzzyMatches([]);
            setIsSearchingFuzzy(false);
          }
        });
    }, 75);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeSegment?.id,
    activeSegment?.source,
    sourceLang,
    targetLang,
    tmVersion,
  ]);

  // Phrases for predictive typing: looked up once per segment, never while typing
  const isPredicting = qaEditorSettings.predictiveTypingEnabled;
  useEffect(() => {
    const source = activeSegment?.source.trim() ?? '';
    setTmPhrases(null);
    if (!isPredicting || !activeSegment || !source) return;

    let cancelled = false;
    const segmentId = activeSegment.id;
    const timer = setTimeout(() => {
      searchTmSubsegments(source, 30, sourceLang, targetLang)
        .then((entries) => {
          if (cancelled) return;
          setTmPhrases({
            segmentId,
            phrases: extractTmPhrases(source, entries, sourceLang, targetLang),
          });
        })
        .catch(() => {});
    }, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isPredicting,
    activeSegment?.id,
    activeSegment?.source,
    sourceLang,
    targetLang,
    tmVersion,
  ]);

  // Concordance TM search
  useEffect(() => {
    const trimmed = concordanceQuery.trim();
    if (!trimmed) {
      setConcordanceResults([]);
      setIsSearchingConcordance(false);
      return;
    }

    let cancelled = false;
    setIsSearchingConcordance(true);

    const timer = setTimeout(() => {
      void searchTmConcordance(trimmed, 50, sourceLang, targetLang)
        .then((results) => {
          if (!cancelled) {
            setConcordanceResults(results);
            setIsSearchingConcordance(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setConcordanceResults([]);
            setIsSearchingConcordance(false);
          }
        });
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [concordanceQuery, sourceLang, targetLang, tmVersion]);

  const saveSegmentToTm = useCallback(
    (segmentId: string, text?: string) => {
      if (!qaEditorSettings.autoSaveToTmOnConfirm) return;
      const seg = segments.find((s) => s.id === segmentId);
      const target = text ?? seg?.target ?? '';
      if (!seg || !seg.source.trim() || !target.trim()) return;

      void upsertTmEntry(
        seg.source,
        target,
        activeProject.name,
        sourceLang,
        targetLang
      )
        .then(() => {
          setTmVersion((v) => v + 1);
        })
        .catch((err) => {
          const reason = err instanceof Error ? err.message : String(err ?? '');
          showToast(
            `Segment #${seg.index} onaylandı ama çeviri belleğine kaydedilemedi${
              reason ? `: ${reason}` : '.'
            }`,
            'error'
          );
        });
    },
    [
      segments,
      activeProject.name,
      sourceLang,
      targetLang,
      qaEditorSettings.autoSaveToTmOnConfirm,
      showToast,
    ]
  );

  const handleApplyTmTarget = useCallback(
    (targetText: string, label?: string) => {
      if (!activeSegment) return;
      if (activeSegment.locked) {
        showToast(
          `Segment #${activeSegment.index} kilitli — TM çevirisi uygulanmadı.`,
          'info'
        );
        return;
      }
      onSegmentTargetChange(activeSegment.id, targetText);
      onFocusSegment?.(activeSegment.id);
      showToast(
        label
          ? `${label} Segment #${activeSegment.index} içine uygulandı.`
          : `TM çevirisi Segment #${activeSegment.index} içine uygulandı.`
      );
    },
    [activeSegment, onSegmentTargetChange, onFocusSegment, showToast]
  );

  const handleDeleteTmEntry = useCallback(
    async (id: number) => {
      try {
        await deleteTmEntry(id);
        setTmVersion((v) => v + 1);
        showToast('TM kaydı silindi.');
      } catch {
        showToast('TM kaydı silinemedi.', 'error');
      }
    },
    [showToast]
  );

  const handleImportTmxFile = useCallback(
    async (file: File) => {
      try {
        if (file.size === 0) {
          showToast('Yüklenen TMX dosyası boş (0 bayt).', 'error');
          return;
        }
        const text = await file.text();
        const parsed = parseTmxXml(text, activeProject.name);
        if (parsed.length === 0) {
          showToast(
            'TMX dosyasında geçerli iki dilli çeviri birimi (<tu>/<tuv>) bulunamadı.',
            'error'
          );
          return;
        }
        const importedCount = await bulkUpsertTmEntries(
          parsed,
          sourceLang,
          targetLang
        );
        setTmVersion((v) => v + 1);
        showToast(`${importedCount} segment TMX dosyasından içe aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'TMX dosyası içe aktarılamadı.',
          'error'
        );
      }
    },
    [activeProject.name, sourceLang, targetLang, showToast]
  );

  const handleExportTmx = useCallback(async () => {
    try {
      const allEntries = await listAllTmEntries();
      if (allEntries.length === 0) {
        showToast('Dışa aktarılacak TM kaydı yok.', 'info');
        return;
      }
      const res = await downloadTmxFile(
        allEntries,
        getLangIso(sourceLang),
        getLangIso(targetLang)
      );
      if (res.saved) {
        showToast(
          `${allEntries.length} TM kaydı (.tmx) kendi dil etiketleriyle dışa aktarıldı.`
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'TMX dışa aktarma sırasında hata oluştu.',
        'error'
      );
    }
  }, [sourceLang, targetLang, showToast]);

  // Termbase (MultiTerm) CRUD & CSV / TBX Import-Export
  const handleAddTerm = useCallback(
    (newTerm: Omit<GlossaryTerm, 'id'>) => {
      const entry: GlossaryTerm = {
        ...newTerm,
        id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setProjectGlossaryTerms([entry, ...glossaryTerms]);
      showToast(
        entry.forbidden
          ? `Yasaklı terim eklendi: "${entry.target}"`
          : `Terim eklendi: "${entry.source}" → "${entry.target}"`
      );
    },
    [glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleDeleteTerm = useCallback(
    (id: string) => {
      setProjectGlossaryTerms(glossaryTerms.filter((t) => t.id !== id));
    },
    [glossaryTerms, setProjectGlossaryTerms]
  );

  const handleToggleForbiddenTerm = useCallback(
    (id: string) => {
      setProjectGlossaryTerms(
        glossaryTerms.map((t) =>
          t.id === id ? { ...t, forbidden: !t.forbidden } : t
        )
      );
    },
    [glossaryTerms, setProjectGlossaryTerms]
  );

  const handleClearTerms = useCallback(() => {
    setProjectGlossaryTerms([]);
  }, [setProjectGlossaryTerms]);

  const handleBulkAddTerms = useCallback(
    (incoming: GlossaryTerm[]) => {
      setProjectGlossaryTerms([...incoming, ...glossaryTerms]);
      showToast(`${incoming.length} terim terimceye eklendi.`);
    },
    [glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleImportGlossaryCsv = useCallback(
    async (file: File) => {
      try {
        if (file.size === 0) {
          showToast('Yüklenen CSV dosyası boş (0 bayt).', 'error');
          return;
        }
        const text = await file.text();
        const parsed = parseGlossaryCsv(text);
        if (parsed.length === 0) {
          showToast(
            'CSV dosyasında geçerli kaynak/hedef terim çifti bulunamadı.',
            'error'
          );
          return;
        }
        setProjectGlossaryTerms([...parsed, ...glossaryTerms]);
        showToast(`${parsed.length} terim CSV dosyasından içe aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'CSV terimce dosyası okunamadı.',
          'error'
        );
      }
    },
    [glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleExportGlossaryCsv = useCallback(async () => {
    try {
      const res = await exportGlossaryAsCsv(activeProject.name, glossaryTerms);
      if (res.saved) {
        showToast(`${glossaryTerms.length} terim (.csv) olarak dışa aktarıldı.`);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'CSV terimce dışa aktarma başarısız oldu.',
        'error'
      );
    }
  }, [activeProject.name, glossaryTerms, showToast]);

  const handleImportGlossaryTbx = useCallback(
    async (file: File) => {
      try {
        if (file.size === 0) {
          showToast('Yüklenen TBX dosyası boş (0 bayt).', 'error');
          return;
        }
        const text = await file.text();
        const parsed = parseGlossaryTbx(text, getLangIso(sourceLang));
        if (parsed.length === 0) {
          showToast(
            'TBX dosyasında geçerli <termEntry> veya <conceptEntry> kaydı bulunamadı.',
            'error'
          );
          return;
        }
        setProjectGlossaryTerms([...parsed, ...glossaryTerms]);
        showToast(`${parsed.length} terim TBX dosyasından içe aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'TBX dosyası içe aktarılamadı.',
          'error'
        );
      }
    },
    [sourceLang, glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleExportGlossaryTbx = useCallback(async () => {
    try {
      const res = await exportGlossaryAsTbx(
        activeProject.name,
        glossaryTerms,
        getLangIso(sourceLang),
        getLangIso(targetLang)
      );
      if (res.saved) {
        showToast(`${glossaryTerms.length} terim (.tbx) olarak dışa aktarıldı.`);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'TBX terimce dışa aktarma başarısız oldu.',
        'error'
      );
    }
  }, [activeProject.name, glossaryTerms, sourceLang, targetLang, showToast]);

  return {
    tmCount,
    tmVersion,
    tmPhrases,
    fuzzyMatches,
    isSearchingFuzzy,
    concordanceQuery,
    setConcordanceQuery,
    concordanceResults,
    isSearchingConcordance,
    tmSearchInputRef,
    saveSegmentToTm,
    handleApplyTmTarget,
    handleDeleteTmEntry,
    handleImportTmxFile,
    handleExportTmx,
    handleAddTerm,
    handleDeleteTerm,
    handleToggleForbiddenTerm,
    handleClearTerms,
    handleBulkAddTerms,
    handleImportGlossaryCsv,
    handleExportGlossaryCsv,
    handleImportGlossaryTbx,
    handleExportGlossaryTbx,
  };
}
