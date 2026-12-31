import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeQaIssueFingerprint,
  runDeterministicQa,
  runSpellingQa,
} from '../engine/deterministicQa';
import { preTranslateSegmentWithContext } from '../engine/geminiPreTranslate';
import { projectMemoryIds } from '../utils/tmMemories';
import { runGeminiQa } from '../engine/geminiQa';
import {
  createWordMatcher,
  isSpellCheckSupported,
  replaceMisspelling,
  type SpellChecker,
} from '../spell/spellChecker';
import type {
  AiSettings,
  ApiKeyStatus,
  GlossaryTerm,
  LanguageCode,
  PendingAiSuggestion,
  Project,
  QaChecklistRule,
  QaEditorSettings,
  QaIssue,
  Segment,
  SettingsTab,
} from '../types/qa';
import { applySegmentsToProject } from '../utils/projectModel';
import { markAsOwn } from '../utils/propagation';
import { useEventCallback } from './useEventCallback';
import { useSpellChecker } from './useSpellChecker';
import type { NotifyFn } from './useAppSettings';

export interface ToastState {
  message: string;
  variant: 'success' | 'error' | 'info';
  action?: {
    label: string;
    onClick: () => void;
  };
}

export interface ProjectQaState {
  issues: QaIssue[];
  hasRunQa: boolean;
  aiError: string | null;
  /** The issues include the spelling check. */
  spellingChecked?: boolean;
}

export const EMPTY_QA_STATE: ProjectQaState = {
  issues: [],
  hasRunQa: false,
  aiError: null,
};

const EMPTY_WORDS: string[] = [];
const EMPTY_PENDING_SUGGESTIONS: Record<string, PendingAiSuggestion> = {};

/**
 * Shared toast notification state used across QA, AI, Project, and Export hooks.
 */
export function useToast() {
  const [toastState, setToastState] = useState<ToastState | null>(null);

  const showToast: NotifyFn = useCallback(
    (
      msg: string,
      variant: 'success' | 'error' | 'info' = 'success',
      action?: { label: string; onClick: () => void }
    ) => {
      setToastState({ message: msg, variant, action });
    },
    []
  );

  const dismissToast = useCallback(() => {
    setToastState(null);
  }, []);

  useEffect(() => {
    if (!toastState) return;
    const duration = toastState.action
      ? 6000
      : toastState.variant === 'error'
        ? 4500
        : 2800;
    const timer = setTimeout(() => setToastState(null), duration);
    return () => clearTimeout(timer);
  }, [toastState]);

  return { toastState, showToast, dismissToast };
}

export interface UseQaAndAiOptions {
  activeProject: Project;
  segments: Segment[];
  /** The selected file, or everything: what the AI works on and the list shows. */
  viewSegments?: Segment[];
  glossaryTerms: GlossaryTerm[];
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  activeLocalOnly: boolean;
  aiSettings: AiSettings;
  geminiKeyStatus: ApiKeyStatus;
  deeplKeyStatus: ApiKeyStatus;
  qaEditorSettings: QaEditorSettings;
  globalChecklistRules: QaChecklistRule[];
  personalDictionary?: string[];
  onSaveAiSettings: (next: AiSettings) => void;
  updateActiveProject: (updater: (proj: Project) => Project) => void;
  applyAiTranslatedTarget: (
    targetProjectId: string,
    segmentId: string,
    translatedText: string
  ) => void;
  handleFocusSegment: (segmentId: string) => void;
  openSettingsAtTab: (tab: SettingsTab) => void;
  onOpenQaPanel: () => void;
  showToast: NotifyFn;
}

/**
 * Manages deterministic QA, semantic AI QA (Gemini / Local LLM with NDA guard),
 * context-aware single & batch AI pre-translation, one-click QA fix application,
 * and per-project QA report state.
 */
export function useQaAndAi({
  activeProject,
  segments,
  viewSegments = segments,
  glossaryTerms,
  sourceLang,
  targetLang,
  activeLocalOnly,
  aiSettings,
  geminiKeyStatus,
  deeplKeyStatus,
  qaEditorSettings,
  globalChecklistRules,
  personalDictionary = EMPTY_WORDS,
  onSaveAiSettings,
  updateActiveProject,
  applyAiTranslatedTarget,
  handleFocusSegment,
  openSettingsAtTab,
  onOpenQaPanel,
  showToast,
}: UseQaAndAiOptions) {
  const [qaByProject, setQaByProject] = useState<
    Record<string, ProjectQaState>
  >({});
  const [isAiLoading, setIsAiLoading] = useState(false);

  // Context-Aware AGT Pre-Translate & Ghost Suggestion state
  const [translatingSegmentId, setTranslatingSegmentId] = useState<
    string | null
  >(null);
  const [pendingSuggestionsByProject, setPendingSuggestionsByProject] =
    useState<Record<string, Record<string, PendingAiSuggestion>>>({});
  const pendingSuggestions =
    pendingSuggestionsByProject[activeProject.id] ?? EMPTY_PENDING_SUGGESTIONS;
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const latestSegmentsRef = useRef<Segment[]>(segments);
  latestSegmentsRef.current = segments;
  const activeProjectIdRef = useRef<string>(activeProject.id);
  activeProjectIdRef.current = activeProject.id;

  // Abort any running batch pre-translation whenever the user switches to another project tab
  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
    };
  }, [activeProject.id]);

  const combinedChecklistRules = useMemo<QaChecklistRule[]>(
    () => [
      ...globalChecklistRules.map((r) => ({ ...r, scope: 'global' as const })),
      ...(activeProject.qaChecklistRules ?? []).map((r) => ({
        ...r,
        scope: 'project' as const,
      })),
    ],
    [globalChecklistRules, activeProject.qaChecklistRules]
  );

  const customWords = useMemo(
    () => [...(activeProject.customDictionary ?? []), ...personalDictionary],
    [activeProject.customDictionary, personalDictionary]
  );
  const spell = useSpellChecker({
    enabled: qaEditorSettings.checkSpelling,
    targetLang,
    glossaryTerms,
    customWords,
  });

  const rawActiveQa = qaByProject[activeProject.id] ?? EMPTY_QA_STATE;
  const ignoredFingerprints = activeProject.ignoredQaFingerprints ?? {};

  // Hydrate reactive `ignored` flag & stable fingerprints across both deterministic & AI findings
  const activeQa = useMemo<ProjectQaState>(() => {
    if (rawActiveQa.issues.length === 0) return rawActiveQa;
    // Words added to a dictionary disappear from the report at once
    const isCustomWord = isSpellCheckSupported(targetLang)
      ? createWordMatcher(customWords, targetLang)
      : () => false;
    const showSpelling = qaEditorSettings.checkSpelling;
    const visible = rawActiveQa.issues.filter(
      ({ spelling, applied }) =>
        !spelling || (showSpelling && (applied || !isCustomWord(spelling.word)))
    );
    return {
      ...rawActiveQa,
      spellingChecked: showSpelling && rawActiveQa.spellingChecked,
      issues: visible.map((issue) => {
        const fp =
          issue.fingerprint ??
          computeQaIssueFingerprint(
            issue.segmentId,
            issue.category,
            issue.title
          );
        const isIgnored = Boolean(ignoredFingerprints[fp]);
        if (issue.fingerprint === fp && Boolean(issue.ignored) === isIgnored) {
          return issue;
        }
        return { ...issue, fingerprint: fp, ignored: isIgnored };
      }),
    };
  }, [
    rawActiveQa,
    ignoredFingerprints,
    customWords,
    targetLang,
    qaEditorSettings.checkSpelling,
  ]);

  /** Findings of the selected file; the rules still compare it with the other files. */
  const viewIssues = useMemo(() => {
    if (viewSegments === segments) return activeQa.issues;
    const shown = new Set(viewSegments.map((s) => s.id));
    return activeQa.issues.filter((i) => shown.has(i.segmentId));
  }, [activeQa.issues, segments, viewSegments]);

  const openQaCount = useMemo(
    () => viewIssues.filter((i) => !i.applied && !i.ignored).length,
    [viewIssues]
  );

  const effectiveToneProfile =
    activeProject.toneProfile ?? aiSettings.toneProfile ?? 'default';

  const isActiveProviderReady =
    aiSettings.provider === 'local'
      ? aiSettings.localModel.trim().length > 0
      : geminiKeyStatus.hasKey;
  const isCloudBlockedByNda =
    activeLocalOnly && aiSettings.provider === 'gemini';
  const usesDeepl = aiSettings.preTranslateEngine === 'deepl';
  const isPreTranslateReady = usesDeepl ? deeplKeyStatus.hasKey : isActiveProviderReady;
  const isPreTranslateBlockedByNda = usesDeepl ? activeLocalOnly : isCloudBlockedByNda;
  const engineLabel = usesDeepl ? 'DeepL' : 'AGT';

  const updateActiveQa = useCallback(
    (updater: (state: ProjectQaState) => ProjectQaState) => {
      setQaByProject((prev) => ({
        ...prev,
        [activeProject.id]: updater(prev[activeProject.id] ?? EMPTY_QA_STATE),
      }));
    },
    [activeProject.id]
  );

  const setProjectQa = useCallback(
    (projectId: string, qaState: ProjectQaState) => {
      setQaByProject((prev) => ({
        ...prev,
        [projectId]: qaState,
      }));
    },
    []
  );

  const clearProjectQa = useCallback((projectId: string) => {
    setQaByProject((prev) => {
      const next = { ...prev };
      delete next[projectId];
      return next;
    });
    setPendingSuggestionsByProject((prev) => {
      if (!prev[projectId]) return prev;
      const next = { ...prev };
      delete next[projectId];
      return next;
    });
  }, []);

  const resetActiveQa = useCallback(() => {
    updateActiveQa(() => EMPTY_QA_STATE);
  }, [updateActiveQa]);

  // Refresh/clean stale QA findings when segment boundaries/indices change via Split or Merge
  const syncQaAfterStructuralChange = useCallback(
    (nextSegments: Segment[], affectedSegmentIds: Set<string>) => {
      updateActiveQa((prevQa) => {
        if (!prevQa.hasRunQa) return prevQa;
        const spellChecker = spell.getSpellChecker();
        const freshDet = runDeterministicQa(
          nextSegments,
          glossaryTerms,
          qaEditorSettings,
          sourceLang,
          targetLang,
          {
            defaultMaxChars: activeProject.defaultMaxChars,
            checklistRules: combinedChecklistRules,
            ignoredFingerprints: activeProject.ignoredQaFingerprints,
            spellChecker,
          }
        );
        const indexById = new Map<string, number>();
        for (const s of nextSegments) {
          indexById.set(s.id, s.index);
        }
        const survivingAiIssues = prevQa.issues
          .filter(
            (issue) =>
              issue.engine === 'ai' &&
              !affectedSegmentIds.has(issue.segmentId) &&
              indexById.has(issue.segmentId)
          )
          .map((issue) => ({
            ...issue,
            segmentIndex: indexById.get(issue.segmentId)!,
          }));

        return {
          ...prevQa,
          issues: [...freshDet, ...survivingAiIssues],
          spellingChecked: Boolean(spellChecker),
        };
      });
    },
    [
      updateActiveQa,
      glossaryTerms,
      qaEditorSettings,
      sourceLang,
      targetLang,
      activeProject.defaultMaxChars,
      activeProject.ignoredQaFingerprints,
      combinedChecklistRules,
      spell.getSpellChecker,
    ]
  );

  const loadSpellChecker = useCallback(async (): Promise<
    SpellChecker | undefined
  > => {
    try {
      return await spell.loadSpellChecker();
    } catch {
      showToast(
        'Yazım sözlüğü açılamadı; yazım denetimi atlandı.',
        'error'
      );
      return undefined;
    }
  }, [spell.loadSpellChecker, showToast]);

  // Turning the check on after a QA run adds its findings without repeating the
  // rest of the run (which may include a paid AI request)
  const needsSpelling =
    spell.isActive && rawActiveQa.hasRunQa && !rawActiveQa.spellingChecked;
  useEffect(() => {
    if (!needsSpelling) return;
    const projectId = activeProject.id;
    let cancelled = false;
    void loadSpellChecker().then((checker) => {
      if (cancelled) return;
      const found = checker
        ? runSpellingQa(latestSegmentsRef.current, checker)
        : [];
      setQaByProject((prev) => {
        const state = prev[projectId];
        if (!state?.hasRunQa) return prev;
        return {
          ...prev,
          [projectId]: {
            ...state,
            issues: [...state.issues.filter((i) => !i.spelling), ...found],
            spellingChecked: true,
          },
        };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [needsSpelling, activeProject.id, loadSpellChecker]);

  const handleGeminiButtonClick = useCallback(() => {
    if (isCloudBlockedByNda) {
      openSettingsAtTab('ai-api');
      showToast(
        'Bu proje NDA / Yalnızca Yerel Modda kilitli; bulut AI kullanılamaz. Yerel LLM sağlayıcısına geçebilirsiniz.',
        'error'
      );
      return;
    }
    if (!isActiveProviderReady) {
      openSettingsAtTab('ai-api');
      return;
    }
    const nextEnabled = !aiSettings.enabled;
    onSaveAiSettings({ ...aiSettings, enabled: nextEnabled });
    const providerLabel =
      aiSettings.provider === 'local' ? 'Yerel LLM' : 'Gemini AI';
    showToast(
      nextEnabled
        ? `${providerLabel} denetimi açıldı.`
        : `${providerLabel} denetimi kapatıldı.`
    );
  }, [
    isCloudBlockedByNda,
    isActiveProviderReady,
    aiSettings,
    openSettingsAtTab,
    onSaveAiSettings,
    showToast,
  ]);

  const handleRunQa = useCallback(async () => {
    if (segments.length === 0) return;

    onOpenQaPanel();
    const projectIdAtStart = activeProject.id;
    const localOnlyAtStart = activeLocalOnly;
    const spellChecker = spell.getSpellChecker() ?? (await loadSpellChecker());
    // Also after a failure: the next run tries again
    const spellingChecked = spell.isActive;
    const deterministicIssues = runDeterministicQa(
      segments,
      glossaryTerms,
      qaEditorSettings,
      sourceLang,
      targetLang,
      {
        defaultMaxChars: activeProject.defaultMaxChars,
        checklistRules: combinedChecklistRules,
        ignoredFingerprints: activeProject.ignoredQaFingerprints,
        spellChecker,
      }
    );

    setQaByProject((prev) => ({
      ...prev,
      [projectIdAtStart]: {
        issues: deterministicIssues,
        hasRunQa: true,
        aiError: null,
        spellingChecked,
      },
    }));

    if (aiSettings.enabled && isCloudBlockedByNda) {
      showToast(
        'NDA Modu aktif: yalnızca kural tabanlı QA çalıştırıldı (bulut AI atlandı).',
        'info'
      );
      return;
    }

    if (isActiveProviderReady && aiSettings.enabled) {
      setIsAiLoading(true);
      try {
        const aiIssues = await runGeminiQa(
          viewSegments,
          glossaryTerms,
          aiSettings,
          sourceLang,
          targetLang,
          undefined,
          localOnlyAtStart
        );
        setQaByProject((prev) => ({
          ...prev,
          [projectIdAtStart]: {
            issues: [...deterministicIssues, ...aiIssues],
            hasRunQa: true,
            aiError: null,
            spellingChecked,
          },
        }));
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Yapay zekâ denetimi sırasında beklenmeyen bir hata oluştu.';
        setQaByProject((prev) => ({
          ...prev,
          [projectIdAtStart]: {
            issues: deterministicIssues,
            hasRunQa: true,
            aiError: message,
            spellingChecked,
          },
        }));
      } finally {
        setIsAiLoading(false);
      }
    }
  }, [
    activeProject.id,
    activeProject.defaultMaxChars,
    activeProject.ignoredQaFingerprints,
    combinedChecklistRules,
    activeLocalOnly,
    segments,
    viewSegments,
    glossaryTerms,
    qaEditorSettings,
    aiSettings,
    isActiveProviderReady,
    isCloudBlockedByNda,
    sourceLang,
    targetLang,
    onOpenQaPanel,
    showToast,
    spell.isActive,
    spell.getSpellChecker,
    loadSpellChecker,
  ]);

  const handlePreTranslateSegment = useCallback(
    async (segmentId: string) => {
      if (isPreTranslateBlockedByNda) {
        showToast(
          'Bu proje NDA / Yalnızca Yerel Modda kilitli; bulut AI kullanılamaz. Ayarlar → AI & API sekmesinden Yerel LLM seçebilirsiniz.',
          'error'
        );
        return;
      }
      if (!isPreTranslateReady) {
        showToast(
          usesDeepl
            ? 'DeepL ön çevirisi için Ayarlar → AI & API sekmesinden API anahtarınızı kaydedin.'
            : aiSettings.provider === 'local'
            ? 'Yerel LLM için Ayarlar → AI & API sekmesinden bir model adı belirtin.'
            : 'AI Ön Çeviri için Ayarlar → AI & API sekmesinden Gemini API anahtarını OS kasasına kaydedin.',
          'error'
        );
        return;
      }

      const idx = segments.findIndex((s) => s.id === segmentId);
      if (idx === -1) return;
      if (segments[idx].locked) {
        showToast(
          `Segment #${segments[idx].index} kilitli — AI Ön Çeviri uygulanmadı.`,
          'info'
        );
        return;
      }

      const projectIdAtStart = activeProject.id;
      const segmentNumber = segments[idx].index;
      setTranslatingSegmentId(segmentId);
      try {
        const res = await preTranslateSegmentWithContext({
          segments,
          segmentIndexInList: idx,
          memoryIds: projectMemoryIds(activeProject),
          glossaryTerms,
          settings: aiSettings,
          sourceLang,
          targetLang,
          toneProfile: effectiveToneProfile,
          localOnlyPolicy: activeLocalOnly,
        });
        if (res.translation) {
          if (aiSettings.suggestionMode === 'ghost') {
            setPendingSuggestionsByProject((prev) => ({
              ...prev,
              [projectIdAtStart]: {
                ...(prev[projectIdAtStart] ?? {}),
                [segmentId]: {
                  segmentId,
                  translation: res.translation,
                  toneProfile: res.toneProfile,
                  tmMatchCount: res.tmMatchCount,
                  glossaryTermCount: res.glossaryTermCount,
                  createdAt: Date.now(),
                },
              },
            }));
            if (activeProjectIdRef.current === projectIdAtStart) {
              showToast(
                `Segment #${segmentNumber} için ${engineLabel} önerisi hazır (Tab ile kabul edebilir veya yan panelden uygulayabilirsiniz).`,
                'info'
              );
            }
          } else {
            applyAiTranslatedTarget(
              projectIdAtStart,
              segmentId,
              res.translation
            );
            setPendingSuggestionsByProject((prev) => {
              const projMap = prev[projectIdAtStart];
              if (!projMap?.[segmentId]) return prev;
              const nextProjMap = { ...projMap };
              delete nextProjMap[segmentId];
              return { ...prev, [projectIdAtStart]: nextProjMap };
            });
            showToast(
              `Segment #${segmentNumber} ${engineLabel} ile ön çevrildi (Makine Taslağı — onay bekliyor).`
            );
          }
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'AI ön çeviri sırasında hata oluştu.',
          'error'
        );
      } finally {
        setTranslatingSegmentId((prev) => (prev === segmentId ? null : prev));
      }
    },
    [
      activeProject.id,
      activeProject.tmMemoryId,
      activeProject.tmReferenceIds,
      isPreTranslateBlockedByNda,
      isPreTranslateReady,
    usesDeepl,
    engineLabel,
      aiSettings,
      effectiveToneProfile,
      activeLocalOnly,
      segments,
      glossaryTerms,
      sourceLang,
      targetLang,
      applyAiTranslatedTarget,
      showToast,
    ]
  );

  const handleAcceptPendingSuggestion = useEventCallback(
    (segmentId: string) => {
      const pending = pendingSuggestions[segmentId];
      if (!pending) return;
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;
      if (seg.locked) {
        showToast(`Segment #${seg.index} kilitli — öneri uygulanmadı.`, 'info');
        return;
      }
      applyAiTranslatedTarget(
        activeProject.id,
        segmentId,
        pending.translation
      );
      setPendingSuggestionsByProject((prev) => {
        const projMap = prev[activeProject.id];
        if (!projMap?.[segmentId]) return prev;
        const nextProjMap = { ...projMap };
        delete nextProjMap[segmentId];
        return { ...prev, [activeProject.id]: nextProjMap };
      });
      showToast(
        `Öneri Segment #${seg.index} içine Makine Taslağı olarak eklendi.`
      );
    }
  );

  const handleDismissPendingSuggestion = useEventCallback(
    (segmentId: string) => {
      setPendingSuggestionsByProject((prev) => {
        const projMap = prev[activeProject.id];
        if (!projMap?.[segmentId]) return prev;
        const nextProjMap = { ...projMap };
        delete nextProjMap[segmentId];
        return { ...prev, [activeProject.id]: nextProjMap };
      });
    }
  );

  // Stable per-row wrapper (avoids re-creating an inline arrow on every App render)
  const handlePreTranslateSegmentStable = useEventCallback(
    (segmentId: string) => {
      void handlePreTranslateSegment(segmentId);
    }
  );

  const handleCancelBatchPreTranslate = useCallback(() => {
    batchAbortRef.current?.abort();
  }, []);

  const handlePreTranslateEmptySegments = useCallback(async () => {
    if (isPreTranslateBlockedByNda) {
      showToast(
        'Bu proje NDA / Yalnızca Yerel Modda kilitli; bulut AI kullanılamaz. Ayarlar → AI & API sekmesinden Yerel LLM seçebilirsiniz.',
        'error'
      );
      return;
    }
    if (!isPreTranslateReady) {
      showToast(
        usesDeepl
          ? 'DeepL ön çevirisi için Ayarlar → AI & API sekmesinden API anahtarınızı kaydedin.'
          : aiSettings.provider === 'local'
          ? 'Toplu Yerel LLM ön çeviri için Ayarlar → AI & API sekmesinden bir model adı belirtin.'
          : 'Toplu AI Ön Çeviri için Ayarlar → AI & API sekmesinden Gemini API anahtarını OS kasasına kaydedin.',
        'error'
      );
      return;
    }

    const emptySegmentIds = viewSegments
      .filter(
        (s) =>
          !s.locked &&
          s.source.trim().length > 0 &&
          s.target.trim().length === 0
      )
      .map((s) => s.id);

    if (emptySegmentIds.length === 0) {
      showToast('Ön çevrilecek boş segment bulunamadı.', 'info');
      return;
    }

    const projectIdAtStart = activeProject.id;
    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBatchProgress({ current: 0, total: emptySegmentIds.length });

    let completed = 0;
    let skipped = 0;
    const localOnlyAtStart = activeLocalOnly;

    try {
      for (let i = 0; i < emptySegmentIds.length; i++) {
        if (
          controller.signal.aborted ||
          activeProjectIdRef.current !== projectIdAtStart
        ) {
          break;
        }
        const segId = emptySegmentIds[i];
        const currentList = latestSegmentsRef.current;
        const segIdx = currentList.findIndex((s) => s.id === segId);
        if (segIdx === -1) continue;
        const seg = currentList[segIdx];
        // Skip if user concurrently typed a translation or locked the segment while batch was running
        if (seg.locked || seg.target.trim().length > 0) continue;

        setBatchProgress({ current: i + 1, total: emptySegmentIds.length });
        setTranslatingSegmentId(seg.id);

        try {
          const res = await preTranslateSegmentWithContext({
            segments: currentList,
            segmentIndexInList: segIdx,
            memoryIds: projectMemoryIds(activeProject),
            glossaryTerms,
            settings: aiSettings,
            sourceLang,
            targetLang,
            toneProfile: effectiveToneProfile,
            localOnlyPolicy: localOnlyAtStart,
            signal: controller.signal,
          });

          if (controller.signal.aborted) break;

          if (res.translation) {
            applyAiTranslatedTarget(
              projectIdAtStart,
              seg.id,
              res.translation
            );
            completed++;
          } else {
            skipped++;
          }
        } catch (segErr) {
          if (segErr instanceof DOMException && segErr.name === 'AbortError') {
            throw segErr;
          }
          const msg = segErr instanceof Error ? segErr.message : '';
          // Recover from single-segment malformed JSON / empty content errors without aborting the entire batch
          const isRecoverableParseError =
            msg.includes('JSON') ||
            msg.includes('boş içerik') ||
            msg.includes('çeviri metni üretmedi') ||
            msg.includes('güvenlik');
          if (isRecoverableParseError) {
            skipped++;
          } else {
            throw segErr;
          }
        }

        // Gentle throttle between sequential calls to avoid rate-limit spikes
        if (i < emptySegmentIds.length - 1 && !controller.signal.aborted) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      if (controller.signal.aborted) {
        showToast(
          `Toplu ön çeviri iptal edildi (${completed} segment çevrildi).`,
          'info'
        );
      } else if (skipped > 0) {
        showToast(
          `${completed} segment ${usesDeepl ? 'DeepL' : 'AI'} ile ön çevrildi, ${skipped} segment yanıt hatası nedeniyle atlandı.`,
          completed > 0 ? 'info' : 'error'
        );
      } else {
        showToast(
          `${completed} boş segment ${usesDeepl ? 'DeepL' : 'bağlamlı AI'} ile ön çevrildi (Taslak/AI).`
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast(
          `Toplu ön çeviri iptal edildi (${completed} segment çevrildi).`,
          'info'
        );
      } else {
        const baseMsg =
          err instanceof Error
            ? err.message
            : 'Toplu ön çeviri sırasında hata oluştu.';
        const suffix =
          completed > 0 ? ` (Tamamlanan ${completed} segment korundu.)` : '';
        showToast(`${baseMsg}${suffix}`, 'error');
      }
    } finally {
      setTranslatingSegmentId(null);
      setBatchProgress(null);
      batchAbortRef.current = null;
    }
  }, [
    activeProject.id,
    activeProject.tmMemoryId,
    activeProject.tmReferenceIds,
    isPreTranslateBlockedByNda,
    isPreTranslateReady,
    usesDeepl,
    engineLabel,
    aiSettings,
    effectiveToneProfile,
    activeLocalOnly,
    viewSegments,
    glossaryTerms,
    sourceLang,
    targetLang,
    applyAiTranslatedTarget,
    showToast,
  ]);

  const handleSelectIssue = useCallback(
    (issue: QaIssue) => {
      handleFocusSegment(issue.segmentId);
    },
    [handleFocusSegment]
  );

  const handleApplyFix = useCallback(
    (issue: QaIssue, customFix?: string) => {
      const targetSeg = segments.find((s) => s.id === issue.segmentId);
      // A spelling fix replaces the word in the text as it is now
      const fixText =
        issue.spelling && customFix && targetSeg
          ? replaceMisspelling(targetSeg.target, issue.spelling.word, customFix)
          : (customFix ?? issue.suggestedFix);
      if (!fixText) return;
      if (targetSeg?.locked) {
        showToast(
          `Segment #${targetSeg.index} kilitli — düzeltme uygulanmadı. Önce kilidi açın.`,
          'info'
        );
        return;
      }

      const updatedSegments = segments.map((seg) =>
        seg.id === issue.segmentId ? { ...seg, target: fixText } : seg
      );

      updateActiveProject((p) => ({
        ...applySegmentsToProject(p, updatedSegments),
        propagatedSegmentIds: markAsOwn(p.propagatedSegmentIds, [
          issue.segmentId,
        ]),
      }));
      handleFocusSegment(issue.segmentId);

      const refreshedDet = runDeterministicQa(
        updatedSegments,
        glossaryTerms,
        qaEditorSettings,
        sourceLang,
        targetLang,
        {
          defaultMaxChars: activeProject.defaultMaxChars,
          checklistRules: combinedChecklistRules,
          ignoredFingerprints: activeProject.ignoredQaFingerprints,
        }
      );

      updateActiveQa((state) => ({
        ...state,
        issues: state.issues.map((item) => {
          if (item.id === issue.id) {
            return { ...item, applied: true };
          }

          if (!item.applied && item.engine === 'deterministic') {
            if (
              item.category === 'source_to_target_inconsistency' ||
              item.category === 'target_to_source_inconsistency'
            ) {
              const stillExists = refreshedDet.find(
                (r) =>
                  r.segmentId === item.segmentId && r.category === item.category
              );
              if (!stillExists) {
                return { ...item, applied: true };
              }
              return {
                ...item,
                title: stillExists.title,
                description: stillExists.description,
                suggestedFix: stillExists.suggestedFix,
                conflictingSegments: stillExists.conflictingSegments,
              };
            }

            if (item.segmentId === issue.segmentId) {
              const matchingRefreshed = refreshedDet.find(
                (r) =>
                  r.segmentId === item.segmentId &&
                  r.category === item.category &&
                  r.title === item.title
              );
              if (matchingRefreshed) {
                return {
                  ...item,
                  description: matchingRefreshed.description,
                  suggestedFix: matchingRefreshed.suggestedFix,
                };
              }
            }
          }
          return item;
        }),
      }));
    },
    [
      activeProject.defaultMaxChars,
      activeProject.ignoredQaFingerprints,
      combinedChecklistRules,
      segments,
      glossaryTerms,
      qaEditorSettings,
      sourceLang,
      targetLang,
      updateActiveProject,
      handleFocusSegment,
      updateActiveQa,
      showToast,
    ]
  );

  return {
    activeQa,
    viewIssues,
    openQaCount,
    isAiLoading,
    translatingSegmentId,
    pendingSuggestions,
    batchProgress,
    isActiveProviderReady,
    isCloudBlockedByNda,
    isPreTranslateReady,
    isPreTranslateBlockedByNda,
    usesDeepl,
    effectiveToneProfile,
    updateActiveQa,
    setProjectQa,
    clearProjectQa,
    resetActiveQa,
    syncQaAfterStructuralChange,
    handleGeminiButtonClick,
    handleRunQa,
    handlePreTranslateSegment,
    handlePreTranslateSegmentStable,
    handleAcceptPendingSuggestion,
    handleDismissPendingSuggestion,
    handlePreTranslateEmptySegments,
    handleCancelBatchPreTranslate,
    handleSelectIssue,
    handleApplyFix,
  };
}
