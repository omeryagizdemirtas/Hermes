import { useCallback, useMemo, useState } from 'react';
import {
  SAMPLE_GLOSSARY,
  SAMPLE_GLOSSARY_ENTRIES,
  SAMPLE_SOURCE_TEXT,
  SAMPLE_TARGET_TEXT,
} from '../data/sampleData';
import type {
  AiToneProfile,
  ErrorSpanAnnotation,
  GlossaryTerm,
  LanguageCode,
  Project,
  ProjectMqmConfig,
  Termbase,
  QaChecklistRule,
  QaEditorSettings,
  Segment,
} from '../types/qa';
import {
  resolveProjectGlossary,
  serializeGlossaryToText,
} from '../utils/glossary';
import { linkedTermbases, mergeTerms } from '../utils/termbases';
import { createProject } from '../utils/projectModel';
import { pruneImages } from '../services/imageService';
import {
  addFilesToProject,
  createFileIds,
  fileIdOf,
  hasSeveralFiles,
  moveFileInProject,
  projectFiles,
  removeFileFromProject,
  segmentsOfFile,
} from '../utils/projectFiles';
import type { ImportedProjectPayload } from '../utils/fileFormats';
import { deleteProjectFromStorage, forgetFileAsset } from '../utils/projectStorage';
import { trackProjectUpdate } from '../utils/revision';
import type { NotifyFn } from './useAppSettings';
import { useDerivedSegments } from './useDerivedSegments';
import { useEventCallback } from './useEventCallback';
import { useProjectPersistence } from './useProjectPersistence';
import { useSegmentActions } from './useSegmentActions';
import { useSplitMerge } from './useSplitMerge';

export interface UseProjectsOptions {
  qaEditorSettings: QaEditorSettings;
  /** Shared termbases the project may be linked to. */
  termbases?: Termbase[];
  showToast: NotifyFn;
}

const NO_TERMBASES: Termbase[] = [];

/**
 * The project workspace: tabs, language pair, project settings and glossary.
 * Saving, segment edits and split / merge live in their own hooks.
 */
export function useProjects({
  qaEditorSettings,
  termbases = NO_TERMBASES,
  showToast,
}: UseProjectsOptions) {
  const {
    projects,
    setProjects,
    activeProjectId,
    setActiveProjectId,
    dirtyProjectIdsRef,
    orderDirtyRef,
    latestProjectsRef,
    inFlightSavePromiseRef,
    saveNow,
  } = useProjectPersistence(showToast);

  const [highlightedSegmentId, setHighlightedSegmentId] = useState<
    string | null
  >(null);
  const [highlightToken, setHighlightToken] = useState(0);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const sourceLang: LanguageCode = activeProject.sourceLang ?? 'EN';
  const targetLang: LanguageCode = activeProject.targetLang ?? 'TR';
  const activeLocalOnly = Boolean(activeProject.localOnlyPolicy);

  const updateProject = useCallback(
    (projectId: string, updater: (proj: Project) => Project) => {
      dirtyProjectIdsRef.current.add(projectId);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? { ...trackProjectUpdate(p, updater(p)), updatedAt: Date.now() }
            : p
        )
      );
    },
    []
  );

  const updateActiveProject = useCallback(
    (updater: (proj: Project) => Project) => updateProject(activeProject.id, updater),
    [activeProject.id, updateProject]
  );

  const appendAndSelectProject = useCallback((newProj: Project) => {
    dirtyProjectIdsRef.current.add(newProj.id);
    orderDirtyRef.current = true;
    setProjects((prev) => [...prev, newProj]);
    setActiveProjectId(newProj.id);
  }, []);

  const segments = useDerivedSegments(activeProject);

  /** The file shown on its own, by project; missing means all files. */
  const [shownFiles, setShownFiles] = useState<Record<string, string>>({});
  const shownFileId = shownFiles[activeProject.id];
  const activeFileId =
    hasSeveralFiles(activeProject) &&
    activeProject.files?.some((f) => f.id === shownFileId)
      ? shownFileId
      : null;
  /** What the editor shows: the segments of the selected file, or all of them. */
  const viewSegments = useMemo(
    () => (activeFileId ? segmentsOfFile(segments, activeFileId) : segments),
    [segments, activeFileId]
  );

  const projectTerms = useMemo(
    () => resolveProjectGlossary(activeProject),
    // Editing a segment replaces the project, but must not recompile every term
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeProject.glossaryEntries, activeProject.glossaryText]
  );
  /** The terms in force: the project's own and those of its linked termbases. */
  const glossaryTerms = useMemo(
    () =>
      mergeTerms(
        projectTerms,
        linkedTermbases(activeProject.termbaseIds, termbases, sourceLang, targetLang),
        sourceLang,
        targetLang
      ),
    [projectTerms, activeProject.termbaseIds, termbases, sourceLang, targetLang]
  );

  const updateProjectTerms = useCallback(
    (updater: (terms: GlossaryTerm[]) => GlossaryTerm[]) => {
      updateActiveProject((p) => {
        const nextTerms = updater(resolveProjectGlossary(p));
        return {
          ...p,
          glossaryEntries: nextTerms,
          glossaryText: serializeGlossaryToText(nextTerms),
        };
      });
    },
    [updateActiveProject]
  );

  const activeSegment = useMemo(
    () => segments.find((s) => s.id === highlightedSegmentId) ?? null,
    [segments, highlightedSegmentId]
  );

  const showFile = useCallback(
    (projectId: string, fileId: string | null) =>
      setShownFiles(({ [projectId]: _old, ...rest }) =>
        fileId ? { ...rest, [projectId]: fileId } : rest
      ),
    []
  );

  const handleFocusSegment = useEventCallback((segmentId: string) => {
    // A segment of another file is only reachable when all files are shown
    if (activeFileId && !viewSegments.some((s) => s.id === segmentId)) {
      showFile(activeProject.id, null);
    }
    setHighlightedSegmentId(segmentId);
    setHighlightToken((t) => t + 1);
  });

  const handleSelectFile = useEventCallback((fileId: string | null) => {
    showFile(activeProject.id, fileId);
    const active = segments.find((s) => s.id === highlightedSegmentId);
    if (fileId && (!active || fileIdOf(active) !== fileId)) {
      setHighlightedSegmentId(segmentsOfFile(segments, fileId)[0]?.id ?? null);
    }
  });

  type SyncQa = (nextSegments: Segment[], affectedIds: Set<string>) => void;

  /** Adds read files to a project; the user may have opened another one meanwhile. */
  const addFiles = useEventCallback(
    (projectId: string, payloads: ImportedProjectPayload[], syncQa: SyncQa) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) return;
      const ids = createFileIds(payloads.length);
      updateProject(projectId, (p) => addFilesToProject(p, payloads, ids));
      if (projectId !== activeProject.id) return;
      const next = addFilesToProject(project, payloads, ids).structuredSegments ?? [];
      syncQa(next, new Set());
      showFile(projectId, null);
      setHighlightedSegmentId(next.find((s) => s.fileId === ids[0])?.id ?? null);
      setHighlightToken((t) => t + 1);
    }
  );

  const removeFile = useEventCallback((fileId: string, syncQa: SyncQa) => {
    const file = activeProject.files?.find((f) => f.id === fileId);
    const next = removeFileFromProject(activeProject, fileId);
    if (!file || next === activeProject) return;
    updateActiveProject((p) => removeFileFromProject(p, fileId));
    forgetFileAsset(file.info);
    if (segments.find((s) => s.id === highlightedSegmentId)?.fileId === fileId) {
      setHighlightedSegmentId(null);
    }
    syncQa(next.structuredSegments ?? [], new Set());
    showToast(`"${file.info.fileName}" projeden çıkarıldı.`);
  });

  const moveFile = useEventCallback((fileId: string, by: -1 | 1, syncQa: SyncQa) => {
    const next = moveFileInProject(activeProject, fileId, by);
    if (next === activeProject) return;
    updateActiveProject((p) => moveFileInProject(p, fileId, by));
    syncQa(next.structuredSegments ?? [], new Set());
  });

  // Language pair handlers
  const handleSourceLangChange = useCallback(
    (lang: LanguageCode) => {
      updateActiveProject((p) => ({ ...p, sourceLang: lang }));
    },
    [updateActiveProject]
  );

  const handleTargetLangChange = useCallback(
    (lang: LanguageCode) => {
      updateActiveProject((p) => ({ ...p, targetLang: lang }));
    },
    [updateActiveProject]
  );

  const handleSwapLanguages = useCallback(() => {
    updateActiveProject((p) => ({
      ...p,
      sourceLang: p.targetLang ?? 'TR',
      targetLang: p.sourceLang ?? 'EN',
    }));
  }, [updateActiveProject]);

  // Project Tabs actions
  const handleSelectProject = useCallback((projectId: string) => {
    orderDirtyRef.current = true;
    setActiveProjectId(projectId);
    setHighlightedSegmentId(null);
  }, []);

  const handleCreateProject = useCallback(() => {
    const nextNum = projects.length + 1;
    const newProj = createProject(
      `Yeni Proje ${nextNum}`,
      '',
      [],
      sourceLang,
      targetLang
    );
    appendAndSelectProject(newProj);
    setHighlightedSegmentId(null);
  }, [projects.length, sourceLang, targetLang, appendAndSelectProject]);

  const handleRenameProject = useCallback(
    (projectId: string, newName: string) => {
      dirtyProjectIdsRef.current.add(projectId);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? { ...p, name: newName, updatedAt: Date.now() }
            : p
        )
      );
    },
    []
  );

  const handleDeleteProject = useCallback(
    (projectId: string, onAfterDelete?: (deletedId: string) => void) => {
      const targetProj = latestProjectsRef.current.projects.find(
        (p) => p.id === projectId
      );
      if (targetProj) projectFiles(targetProj).forEach((f) => forgetFileAsset(f.info));

      dirtyProjectIdsRef.current.delete(projectId);
      orderDirtyRef.current = true;

      // Wait for any in-flight save so it cannot re-insert the deleted project.
      void Promise.resolve(inFlightSavePromiseRef.current)
        .catch(() => {})
        .then(() =>
          Promise.all([
            deleteProjectFromStorage(projectId),
            pruneImages(projectId, []),
          ])
        )
        .catch((err) => {
          showToast(
            err instanceof Error
              ? `Proje veritabanından silinemedi: ${err.message}`
              : 'Proje veritabanından silinemedi.',
            'error'
          );
        });

      setProjects((prev) => {
        if (prev.length === 1) {
          const fresh = createProject('Proje 1');
          dirtyProjectIdsRef.current.add(fresh.id);
          setActiveProjectId(fresh.id);
          return [fresh];
        }
        const idx = prev.findIndex((p) => p.id === projectId);
        const remaining = prev.filter((p) => p.id !== projectId);
        if (projectId === activeProjectId) {
          const fallback = remaining[Math.max(0, idx - 1)] ?? remaining[0];
          setActiveProjectId(fallback.id);
        }
        return remaining;
      });

      onAfterDelete?.(projectId);
      setHighlightedSegmentId(null);
    },
    [activeProjectId, showToast]
  );

  const handleToggleLocalOnlyPolicy = useCallback(() => {
    const nextLocalOnly = !activeProject.localOnlyPolicy;
    updateActiveProject((p) => ({
      ...p,
      localOnlyPolicy: nextLocalOnly,
    }));
    showToast(
      nextLocalOnly
        ? 'NDA / Yalnızca Yerel Mod açıldı — bulut AI çağrıları ağ katmanında engellenir.'
        : 'NDA / Yalnızca Yerel Mod kapatıldı.',
      'info'
    );
  }, [activeProject.localOnlyPolicy, updateActiveProject, showToast]);

  const handleSetProjectToneProfile = useCallback(
    (toneProfile: AiToneProfile) => {
      updateActiveProject((p) => ({
        ...p,
        toneProfile,
      }));
    },
    [updateActiveProject]
  );

  const handleToggleIgnoreQaFingerprint = useEventCallback(
    (fingerprint: string) => {
      if (!fingerprint) return;
      // Decided up front: React may run the updater only after the toast is shown
      const nextIgnored = !activeProject.ignoredQaFingerprints?.[fingerprint];
      updateActiveProject((p) => {
        const nextMap = { ...(p.ignoredQaFingerprints ?? {}) };
        if (nextIgnored) nextMap[fingerprint] = true;
        else delete nextMap[fingerprint];
        return { ...p, ignoredQaFingerprints: nextMap };
      });
      showToast(
        nextIgnored
          ? 'Bulgu yanlış pozitif olarak yoksayıldı — sonraki denetimlerde gizlenecek.'
          : 'Yoksayma kaldırıldı — bulgu tekrar aktif.',
        'info'
      );
    }
  );

  const handleSaveCustomDictionary = useCallback(
    (words: string[]) => {
      updateActiveProject((p) => ({ ...p, customDictionary: words }));
    },
    [updateActiveProject]
  );

  const handleSaveProjectChecklistRules = useCallback(
    (rules: QaChecklistRule[]) => {
      const normalized = rules.map((r) => ({
        ...r,
        scope: 'project' as const,
      }));
      updateActiveProject((p) => ({
        ...p,
        qaChecklistRules: normalized,
      }));
    },
    [updateActiveProject]
  );

  const handleUpdateMqmConfig = useCallback(
    (nextConfig: ProjectMqmConfig) => {
      updateActiveProject((p) => ({
        ...p,
        mqmConfig: nextConfig,
      }));
    },
    [updateActiveProject]
  );

  const handleAddErrorSpan = useEventCallback((span: ErrorSpanAnnotation) => {
    updateActiveProject((p) => ({
      ...p,
      errorSpans: [...(p.errorSpans ?? []), span],
    }));
    showToast(
      `Hata işareti eklendi (${span.severity.toUpperCase()}): "${span.selectedText.slice(0, 32)}"`,
      'info'
    );
  });

  const handleDeleteErrorSpan = useEventCallback((spanId: string) => {
    updateActiveProject((p) => ({
      ...p,
      errorSpans: (p.errorSpans ?? []).filter((s) => s.id !== spanId),
    }));
  });

  // Project-wide Default Character Limit
  const handleSetProjectDefaultMaxChars = useCallback(
    (maxChars: number | undefined) => {
      const normalized =
        maxChars !== undefined && Number.isFinite(maxChars) && maxChars > 0
          ? Math.min(100_000, Math.trunc(maxChars))
          : undefined;

      updateActiveProject((p) => ({
        ...p,
        defaultMaxChars: normalized,
      }));

      showToast(
        normalized !== undefined
          ? `Proje geneli karakter limiti ${normalized} olarak ayarlandı.`
          : 'Proje geneli karakter limiti kaldırıldı.',
        'info'
      );
    },
    [updateActiveProject, showToast]
  );

  const segmentActions = useSegmentActions({
    activeProject,
    segments,
    viewSegments,
    qaEditorSettings,
    updateActiveProject,
    setProjects,
    dirtyProjectIdsRef,
    showToast,
  });

  const splitMerge = useSplitMerge({
    activeProject,
    segments,
    updateActiveProject,
    setProjects,
    setHighlightedSegmentId,
    dirtyProjectIdsRef,
    latestProjectsRef,
    showToast,
  });

  const loadSampleProject = useCallback(
    (onResetQa: () => void, onSwitchToEditor: () => void) => {
      updateActiveProject((p) => ({
        ...p,
        sourceLang: 'EN',
        targetLang: 'TR',
        importedFile: undefined,
        files: undefined,
        tradosPackage: undefined,
        structuredSegments: undefined,
        sourceText: SAMPLE_SOURCE_TEXT,
        targetText: SAMPLE_TARGET_TEXT,
        glossaryText: SAMPLE_GLOSSARY,
        glossaryEntries: SAMPLE_GLOSSARY_ENTRIES,
        confirmedSegmentIds: {},
        aiTranslatedSegmentIds: {},
        propagatedSegmentIds: {},
        workMode: undefined,
        revisionBaselines: {},
        reviewedSegmentIds: {},
        images: {},
        segmentImageIds: {},
        lockedSegmentIds: {},
        segmentComments: {},
        maxCharsBySegmentId: {},
        defaultMaxChars: undefined,
        errorSpans: [],
      }));
      onResetQa();
      setHighlightedSegmentId(null);
      onSwitchToEditor();
      showToast('Örnek İngilizce–Türkçe proje yüklendi.');
    },
    [updateActiveProject, showToast]
  );

  const resetActiveProject = useCallback(
    (onResetQa: () => void) => {
      updateActiveProject((p) => ({
        ...p,
        importedFile: undefined,
        files: undefined,
        tradosPackage: undefined,
        structuredSegments: undefined,
        sourceText: '',
        targetText: '',
        confirmedSegmentIds: {},
        aiTranslatedSegmentIds: {},
        propagatedSegmentIds: {},
        workMode: undefined,
        revisionBaselines: {},
        reviewedSegmentIds: {},
        images: {},
        segmentImageIds: {},
        lockedSegmentIds: {},
        segmentComments: {},
        maxCharsBySegmentId: {},
        defaultMaxChars: undefined,
        errorSpans: [],
      }));
      onResetQa();
      setHighlightedSegmentId(null);
      showToast('Aktif proje metinleri temizlendi.');
    },
    [updateActiveProject, showToast]
  );

  return {
    saveNow,
    projects,
    activeProject,
    activeProjectId,
    sourceLang,
    targetLang,
    activeLocalOnly,
    segments,
    viewSegments,
    activeFileId,
    handleSelectFile,
    addFiles,
    removeFile,
    moveFile,
    projectTerms,
    glossaryTerms,
    activeSegment,
    highlightedSegmentId,
    setHighlightedSegmentId,
    highlightToken,
    handleFocusSegment,
    updateActiveProject,
    appendAndSelectProject,
    updateProjectTerms,
    handleSourceLangChange,
    handleTargetLangChange,
    handleSwapLanguages,
    handleSelectProject,
    handleCreateProject,
    handleRenameProject,
    handleDeleteProject,
    handleToggleLocalOnlyPolicy,
    handleSetProjectToneProfile,
    handleToggleIgnoreQaFingerprint,
    handleSaveProjectChecklistRules,
    handleSaveCustomDictionary,
    handleUpdateMqmConfig,
    handleAddErrorSpan,
    handleDeleteErrorSpan,
    handleSetProjectDefaultMaxChars,
    ...segmentActions,
    ...splitMerge,
    loadSampleProject,
    resetActiveProject,
  };
}
