import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SAMPLE_GLOSSARY,
  SAMPLE_GLOSSARY_ENTRIES,
  SAMPLE_SOURCE_TEXT,
  SAMPLE_TARGET_TEXT,
} from '../data/sampleData';
import { isTauriRuntime } from '../services/tmService';
import {
  LANGUAGE_OPTIONS,
  resolveSegmentStatus,
  type AiToneProfile,
  type ErrorSpanAnnotation,
  type GlossaryTerm,
  type LanguageCode,
  type Project,
  type ProjectMqmConfig,
  type QaChecklistRule,
  type QaEditorSettings,
  type Segment,
  type SegmentStatus,
} from '../types/qa';
import {
  resolveProjectGlossary,
  serializeGlossaryToText,
} from '../utils/glossary';
import {
  deleteDocxBinaryBuffer,
  deleteProjectFromStorage,
  loadAllProjectsFromStorage,
  loadProjectsSyncFallback,
  saveProjectsOrderToStorage,
  saveProjectsToLocalStorage,
  saveProjectToStorage,
} from '../utils/projectStorage';
import {
  buildSegments,
  reconstructSourceText,
  reconstructTargetText,
} from '../utils/segmenter';
import {
  commitSplitOrMergeToProject,
  mergeSegments,
  splitSegmentAt,
  undoSplitOrMergeOnProject,
  type SplitMergeUndoRecord,
} from '../utils/segmentSplitMerge';
import type { NotifyFn } from './useAppSettings';
import { useEventCallback } from './useEventCallback';

/**
 * Writes an updated segment list back into the project, keeping
 * structured (imported) and plain-text projects in sync.
 */
export function applySegmentsToProject(
  p: Project,
  updated: Segment[]
): Project {
  if (p.importedFile) {
    return {
      ...p,
      structuredSegments: updated,
      sourceText: updated.map((s) => s.source).join('\n'),
      targetText: updated.map((s) => s.target).join('\n'),
    };
  }
  if (Array.isArray(p.structuredSegments)) {
    return {
      ...p,
      structuredSegments: updated,
      sourceText: reconstructSourceText(updated),
      targetText: reconstructTargetText(updated),
    };
  }
  return { ...p, targetText: reconstructTargetText(updated) };
}

export function getLangIso(code: LanguageCode): string {
  return LANGUAGE_OPTIONS.find((l) => l.code === code)?.iso ?? 'en-US';
}

export function createProject(
  name: string,
  glossaryText = '',
  glossaryEntries?: GlossaryTerm[],
  sourceLang: LanguageCode = 'EN',
  targetLang: LanguageCode = 'TR'
): Project {
  const randomSuffix = Math.random().toString(36).slice(2, 7);
  return {
    id: `proj-${Date.now()}-${randomSuffix}`,
    name,
    sourceLang,
    targetLang,
    sourceText: '',
    targetText: '',
    glossaryText,
    glossaryEntries,
    segmentationMode: 'auto',
    confirmedSegmentIds: {},
    updatedAt: Date.now(),
  };
}

export interface UseProjectsOptions {
  qaEditorSettings: QaEditorSettings;
  showToast: NotifyFn;
}

/**
 * Manages the multi-project workspace state, SQLite/localStorage hydration &
 * debounced persistence, project CRUD, NDA (`localOnlyPolicy`) toggle, language
 * pair state, derived/structured segment mutations, confirmation/propagation,
 * locks, comments, and Split/Merge undo history.
 */
export function useProjects({
  qaEditorSettings,
  showToast,
}: UseProjectsOptions) {
  const initialState = useMemo(() => {
    if (isTauriRuntime()) {
      const placeholder = createProject('Proje 1');
      return {
        projects: [placeholder],
        activeProjectId: placeholder.id,
        migratedCount: 0,
      };
    }
    return loadProjectsSyncFallback(createProject);
  }, []);

  const [projects, setProjects] = useState<Project[]>(initialState.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    initialState.activeProjectId
  );
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<
    string | null
  >(null);
  const [highlightToken, setHighlightToken] = useState(0);

  const isProjectsHydratedRef = useRef(!isTauriRuntime());
  const dirtyProjectIdsRef = useRef<Set<string>>(new Set());
  const orderDirtyRef = useRef<boolean>(false);

  // Per-project Undo history for Split & Merge structural operations
  const undoSnapshotsRef = useRef<
    Record<string, Array<{ record: SplitMergeUndoRecord; qaSnapshot: unknown }>>
  >({});

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const sourceLang: LanguageCode = activeProject.sourceLang ?? 'EN';
  const targetLang: LanguageCode = activeProject.targetLang ?? 'TR';
  const activeLocalOnly = Boolean(activeProject.localOnlyPolicy);

  // Hydrate projects from Rust/SQLite on Tauri startup (including one-time localStorage migration)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    void loadAllProjectsFromStorage(createProject)
      .then((loaded) => {
        if (cancelled) return;
        dirtyProjectIdsRef.current.clear();
        orderDirtyRef.current = false;
        setProjects(loaded.projects);
        setActiveProjectId(loaded.activeProjectId);
        isProjectsHydratedRef.current = true;
        if (loaded.migratedCount > 0) {
          showToast(
            `${loaded.migratedCount} proje yerel SQLite veritabanına taşındı.`,
            'info'
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        isProjectsHydratedRef.current = true;
        showToast(
          err instanceof Error
            ? `Projeler veritabanından yüklenemedi: ${err.message}`
            : 'Projeler veritabanından yüklenemedi.',
          'error'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Debounced auto-save: in Tauri saves ONLY dirty project(s) to SQLite; in web saves to localStorage
  const latestProjectsRef = useRef({ projects, activeProjectId });
  latestProjectsRef.current = { projects, activeProjectId };

  // Single in-flight save mutex + lightweight follow-up queue so rapid edits during
  // a large .docx/.xlsx/.pptx save never trigger concurrent duplicate binary writes
  const inFlightSavePromiseRef = useRef<Promise<void> | null>(null);
  const resaveRequestedRef = useRef<boolean>(false);

  const flushPendingProjectSaves = useCallback(async () => {
    if (!isProjectsHydratedRef.current) return;

    if (inFlightSavePromiseRef.current) {
      resaveRequestedRef.current = true;
      await inFlightSavePromiseRef.current;
      return;
    }

    const runSaveLoop = async () => {
      do {
        resaveRequestedRef.current = false;

        if (isTauriRuntime()) {
          const dirtyIds = Array.from(dirtyProjectIdsRef.current);
          const shouldSaveOrder = orderDirtyRef.current;
          if (dirtyIds.length === 0 && !shouldSaveOrder) {
            continue;
          }

          dirtyProjectIdsRef.current.clear();
          orderDirtyRef.current = false;

          try {
            for (const id of dirtyIds) {
              const currentProjects = latestProjectsRef.current.projects;
              const idx = currentProjects.findIndex((p) => p.id === id);
              if (idx !== -1) {
                await saveProjectToStorage(currentProjects[idx], idx);
              }
            }
            if (shouldSaveOrder) {
              const snap = latestProjectsRef.current;
              await saveProjectsOrderToStorage(
                snap.projects.map((p) => p.id),
                snap.activeProjectId
              );
            }
          } catch (err) {
            for (const id of dirtyIds) {
              dirtyProjectIdsRef.current.add(id);
            }
            if (shouldSaveOrder) orderDirtyRef.current = true;
            showToast(
              err instanceof Error
                ? `Proje kaydedilemedi: ${err.message}`
                : 'Proje veritabanına kaydedilemedi.',
              'error'
            );
            break;
          }
        } else {
          if (dirtyProjectIdsRef.current.size === 0 && !orderDirtyRef.current) {
            continue;
          }
          dirtyProjectIdsRef.current.clear();
          orderDirtyRef.current = false;
          try {
            const snap = latestProjectsRef.current;
            saveProjectsToLocalStorage(snap.projects, snap.activeProjectId);
          } catch (err) {
            showToast(
              err instanceof Error
                ? err.message
                : 'Proje yerel depolamaya kaydedilemedi.',
              'error'
            );
            break;
          }
        }
      } while (
        resaveRequestedRef.current ||
        dirtyProjectIdsRef.current.size > 0 ||
        orderDirtyRef.current
      );
    };

    const promise = runSaveLoop().finally(() => {
      inFlightSavePromiseRef.current = null;
    });
    inFlightSavePromiseRef.current = promise;
    await promise;
  }, [showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void flushPendingProjectSaves();
    }, 400);
    return () => clearTimeout(timer);
  }, [projects, activeProjectId, flushPendingProjectSaves]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      void flushPendingProjectSaves();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [flushPendingProjectSaves]);

  // Tauri native CloseRequested flush guard: the window closes only once every edit is
  // in SQLite. If saving fails or stalls, the user decides whether to close anyway.
  const isClosingRef = useRef(false);
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;

    const closeWindow = () => {
      void invoke('confirm_window_close').catch(() => {});
    };
    const closeAnyway = { label: 'Kaydetmeden kapat', onClick: closeWindow };

    void listen('hermes://flush-before-close', async () => {
      // Tells Rust the page is alive, so it must not force-close during the save
      void invoke('ack_window_close').catch(() => {});
      if (isClosingRef.current) return;
      isClosingRef.current = true;

      const progressTimer = setTimeout(
        () => showToast('Değişiklikler kaydediliyor, ardından kapanacak…', 'info'),
        1000
      );
      const stalledTimer = setTimeout(
        () =>
          showToast('Kaydetme beklenenden uzun sürüyor.', 'error', closeAnyway),
        20_000
      );
      let saved = false;
      try {
        await flushPendingProjectSaves();
        saved = dirtyProjectIdsRef.current.size === 0 && !orderDirtyRef.current;
      } catch {
        saved = false;
      } finally {
        clearTimeout(progressTimer);
        clearTimeout(stalledTimer);
        isClosingRef.current = false;
      }

      if (saved || !isProjectsHydratedRef.current) {
        closeWindow();
      } else {
        showToast(
          'Değişiklikler kaydedilemediği için pencere kapatılmadı.',
          'error',
          closeAnyway
        );
      }
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [flushPendingProjectSaves, showToast]);

  const updateActiveProject = useCallback(
    (updater: (proj: Project) => Project) => {
      dirtyProjectIdsRef.current.add(activeProject.id);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProject.id
            ? { ...updater(p), updatedAt: Date.now() }
            : p
        )
      );
    },
    [activeProject.id]
  );

  const appendAndSelectProject = useCallback((newProj: Project) => {
    dirtyProjectIdsRef.current.add(newProj.id);
    orderDirtyRef.current = true;
    setProjects((prev) => [...prev, newProj]);
    setActiveProjectId(newProj.id);
  }, []);

  // Structural-sharing cache for derived (plain-text) segments so unchanged rows keep identity
  const derivedSegmentCacheRef = useRef<Map<string, Segment>>(new Map());

  const segments = useMemo(() => {
    const confirmed = activeProject.confirmedSegmentIds ?? {};
    const aiDrafts = activeProject.aiTranslatedSegmentIds ?? {};
    if (Array.isArray(activeProject.structuredSegments)) {
      return activeProject.structuredSegments.map((seg) => {
        const status = resolveSegmentStatus(seg, confirmed, aiDrafts);
        return seg.status === status ? seg : { ...seg, status };
      });
    }
    const built = buildSegments(
      activeProject.sourceText,
      activeProject.targetText,
      activeProject.segmentationMode
    );
    const locks = activeProject.lockedSegmentIds ?? {};
    const comments = activeProject.segmentComments ?? {};
    const maxCharsMap = activeProject.maxCharsBySegmentId ?? {};
    const prevCache = derivedSegmentCacheRef.current;
    const nextCache = new Map<string, Segment>();

    const result = built.map((seg) => {
      const locked = locks[seg.id] ? true : undefined;
      const comment = comments[seg.id] ? comments[seg.id] : undefined;
      const maxChars =
        maxCharsMap[seg.id] && maxCharsMap[seg.id] > 0
          ? maxCharsMap[seg.id]
          : undefined;
      const status = resolveSegmentStatus(seg, confirmed, aiDrafts);
      const prev = prevCache.get(seg.id);
      const reusable =
        prev !== undefined &&
        prev.index === seg.index &&
        prev.lineGroup === seg.lineGroup &&
        prev.source === seg.source &&
        prev.target === seg.target &&
        prev.locked === locked &&
        prev.comment === comment &&
        prev.maxChars === maxChars &&
        prev.status === status;
      const finalSeg: Segment = reusable
        ? prev
        : {
            ...seg,
            status,
            ...(locked ? { locked } : {}),
            ...(comment ? { comment } : {}),
            ...(maxChars !== undefined ? { maxChars } : {}),
          };
      nextCache.set(seg.id, finalSeg);
      return finalSeg;
    });

    derivedSegmentCacheRef.current = nextCache;
    return result;
  }, [
    activeProject.importedFile,
    activeProject.structuredSegments,
    activeProject.sourceText,
    activeProject.targetText,
    activeProject.segmentationMode,
    activeProject.confirmedSegmentIds,
    activeProject.aiTranslatedSegmentIds,
    activeProject.lockedSegmentIds,
    activeProject.segmentComments,
    activeProject.maxCharsBySegmentId,
  ]);

  const glossaryTerms = useMemo(
    () => resolveProjectGlossary(activeProject),
    [activeProject]
  );

  const setProjectGlossaryTerms = useCallback(
    (nextTerms: GlossaryTerm[]) => {
      updateActiveProject((p) => ({
        ...p,
        glossaryEntries: nextTerms,
        glossaryText: serializeGlossaryToText(nextTerms),
      }));
    },
    [updateActiveProject]
  );

  const activeSegment = useMemo(
    () => segments.find((s) => s.id === highlightedSegmentId) ?? null,
    [segments, highlightedSegmentId]
  );

  const handleFocusSegment = useCallback((segmentId: string) => {
    setHighlightedSegmentId(segmentId);
    setHighlightToken((t) => t + 1);
  }, []);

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
      if (targetProj?.importedFile?.docxAssetKey) {
        deleteDocxBinaryBuffer(targetProj.importedFile.docxAssetKey);
      }
      if (targetProj?.importedFile?.xlsxAssetKey) {
        deleteDocxBinaryBuffer(targetProj.importedFile.xlsxAssetKey);
      }
      if (targetProj?.importedFile?.pptxAssetKey) {
        deleteDocxBinaryBuffer(targetProj.importedFile.pptxAssetKey);
      }

      dirtyProjectIdsRef.current.delete(projectId);
      orderDirtyRef.current = true;

      // Wait for any in-flight save so it cannot re-insert the deleted project.
      void Promise.resolve(inFlightSavePromiseRef.current)
        .catch(() => {})
        .then(() => deleteProjectFromStorage(projectId))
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

  // Stable identity (useEventCallback) so memoized rows are not invalidated on every keystroke.
  const handleSegmentTargetChange = useEventCallback(
    (segmentId: string, newTarget: string) => {
      const current = segments.find((s) => s.id === segmentId);
      if (!current || current.locked) return;
      // The editor echoes programmatic updates (with LF line ends): not a user edit
      if (newTarget === current.target.replace(/\r\n?/g, '\n')) return;

      const isNowEmpty = newTarget.trim().length === 0;
      const updatedSegments = segments.map((seg) => {
        if (seg.id !== segmentId) return seg;
        // Preserve `machine_draft` until confirmed unless user clears the target completely.
        // Editing a confirmed segment reopens it as a draft.
        const nextStatus: SegmentStatus = isNowEmpty
          ? 'empty'
          : seg.status === 'machine_draft'
            ? 'machine_draft'
            : 'draft';
        return { ...seg, target: newTarget, status: nextStatus };
      });
      updateActiveProject((p) => {
        const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
        if (isNowEmpty) {
          delete nextAiMap[segmentId];
        }
        const nextConfirmed = { ...p.confirmedSegmentIds };
        delete nextConfirmed[segmentId];
        return {
          ...applySegmentsToProject(p, updatedSegments),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });
    }
  );

  const handleBulkUpdateTargets = useEventCallback(
    (updates: Record<string, string>) => {
      const changedIds = new Set<string>();
      const updatedSegments = segments.map((seg): Segment => {
        const target = updates[seg.id];
        if (target === undefined || seg.locked || target === seg.target) {
          return seg;
        }
        changedIds.add(seg.id);
        const status: SegmentStatus =
          target.trim().length === 0
            ? 'empty'
            : seg.status === 'machine_draft'
              ? 'machine_draft'
              : 'draft';
        return { ...seg, target, status };
      });
      if (changedIds.size === 0) return;
      updateActiveProject((p) => {
        const nextConfirmed = { ...p.confirmedSegmentIds };
        const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
        for (const id of changedIds) {
          delete nextConfirmed[id];
          if (updates[id].trim().length === 0) delete nextAiMap[id];
        }
        return {
          ...applySegmentsToProject(p, updatedSegments),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });
    }
  );

  const applyAiTranslatedTarget = useCallback(
    (targetProjectId: string, segmentId: string, translatedText: string) => {
      dirtyProjectIdsRef.current.add(targetProjectId);
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== targetProjectId) return p;

          const currentSegments: Segment[] = Array.isArray(p.structuredSegments)
            ? p.structuredSegments
            : buildSegments(p.sourceText, p.targetText, p.segmentationMode);

          const targetSeg = currentSegments.find((s) => s.id === segmentId);
          if (!targetSeg || targetSeg.locked) return p;

          const updatedSegments = currentSegments.map((seg) =>
            seg.id === segmentId
              ? {
                  ...seg,
                  target: translatedText,
                  status: 'machine_draft' as const,
                }
              : seg
          );

          const nextConfirmed = { ...p.confirmedSegmentIds };
          delete nextConfirmed[segmentId];
          const nextAiMap = {
            ...(p.aiTranslatedSegmentIds ?? {}),
            [segmentId]: true,
          };

          return {
            ...applySegmentsToProject(p, updatedSegments),
            confirmedSegmentIds: nextConfirmed,
            aiTranslatedSegmentIds: nextAiMap,
            updatedAt: Date.now(),
          };
        })
      );
    },
    []
  );

  /**
   * Confirms a segment and (optionally) auto-propagates its translation to every
   * other unlocked segment with the exact same trimmed source text.
   */
  const confirmSegmentWithPropagation = useEventCallback(
    (segmentId: string, onAfterConfirm?: (id: string) => void) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;

      const confirmedMap = activeProject.confirmedSegmentIds;
      const sourceKey = seg.source.trim();
      const translation = seg.target;
      const propagateConfirm = qaEditorSettings.autoPropagationConfirm;
      const propagatedIds = new Set<string>();

      if (
        qaEditorSettings.autoPropagation &&
        sourceKey.length > 0 &&
        translation.trim().length > 0
      ) {
        for (const other of segments) {
          if (other.id === seg.id || other.locked) continue;
          if (other.source.trim() !== sourceKey) continue;

          const isConfirmed = Boolean(confirmedMap[other.id]);
          const isEmpty = other.target.trim().length === 0;
          if (
            !qaEditorSettings.autoPropagationOverwriteConfirmed &&
            isConfirmed &&
            !isEmpty
          ) {
            continue;
          }
          if (
            other.target === translation &&
            (!propagateConfirm || isConfirmed)
          ) {
            continue;
          }
          propagatedIds.add(other.id);
        }
      }

      const updatedSegments =
        propagatedIds.size > 0
          ? segments.map((s) =>
              propagatedIds.has(s.id) ? { ...s, target: translation } : s
            )
          : null;

      updateActiveProject((p) => {
        const nextConfirmed = { ...p.confirmedSegmentIds, [segmentId]: true };
        const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
        delete nextAiMap[segmentId];
        if (!updatedSegments) {
          const confirmedSegs = Array.isArray(p.structuredSegments)
            ? p.structuredSegments.map((s) =>
                s.id === segmentId ? { ...s, status: 'confirmed' as const } : s
              )
            : undefined;
          return {
            ...p,
            ...(confirmedSegs ? { structuredSegments: confirmedSegs } : {}),
            confirmedSegmentIds: nextConfirmed,
            aiTranslatedSegmentIds: nextAiMap,
          };
        }
        for (const id of propagatedIds) {
          delete nextAiMap[id];
          if (propagateConfirm) {
            nextConfirmed[id] = true;
          } else {
            delete nextConfirmed[id];
          }
        }
        const finalSegs = updatedSegments.map((s) => {
          if (s.id === segmentId) return { ...s, status: 'confirmed' as const };
          if (propagatedIds.has(s.id)) {
            return {
              ...s,
              status: propagateConfirm
                ? ('confirmed' as const)
                : ('draft' as const),
            };
          }
          return s;
        });
        return {
          ...applySegmentsToProject(p, finalSegs),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });

      onAfterConfirm?.(segmentId);

      if (propagatedIds.size > 0) {
        showToast(
          `${propagatedIds.size} tekrar eden segmente otomatik uygulandı${
            propagateConfirm ? ' (onaylandı)' : ' (taslak)'
          }.`,
          'info'
        );
      }
    }
  );

  const confirmSegmentWithoutTm = useEventCallback((segmentId: string) => {
    const seg = segments.find((s) => s.id === segmentId);
    if (!seg) return;

    updateActiveProject((p) => {
      const nextConfirmed = { ...p.confirmedSegmentIds, [segmentId]: true };
      const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
      delete nextAiMap[segmentId];
      const confirmedSegs = Array.isArray(p.structuredSegments)
        ? p.structuredSegments.map((s) =>
            s.id === segmentId ? { ...s, status: 'confirmed' as const } : s
          )
        : undefined;
      return {
        ...p,
        ...(confirmedSegs ? { structuredSegments: confirmedSegs } : {}),
        confirmedSegmentIds: nextConfirmed,
        aiTranslatedSegmentIds: nextAiMap,
      };
    });

    showToast(
      `Segment #${seg.index} TM'ye yazılmadan onaylandı.`,
      'info'
    );
  });

  const toggleConfirmSegment = useEventCallback(
    (segmentId: string, onAfterConfirm?: (id: string) => void) => {
      if (activeProject.confirmedSegmentIds[segmentId]) {
        updateActiveProject((p) => {
          const nextMap = { ...p.confirmedSegmentIds };
          delete nextMap[segmentId];
          const updatedStructured = Array.isArray(p.structuredSegments)
            ? p.structuredSegments.map((s) => {
                if (s.id !== segmentId) return s;
                const unconfirmedStatus: SegmentStatus =
                  s.target.trim().length === 0
                    ? 'empty'
                    : p.aiTranslatedSegmentIds?.[segmentId]
                      ? 'machine_draft'
                      : 'draft';
                return { ...s, status: unconfirmedStatus };
              })
            : undefined;
          return {
            ...p,
            ...(updatedStructured
              ? { structuredSegments: updatedStructured }
              : {}),
            confirmedSegmentIds: nextMap,
          };
        });
        return;
      }
      confirmSegmentWithPropagation(segmentId, onAfterConfirm);
    }
  );

  // Segment Lock / Unlock
  const handleToggleLockSegment = useEventCallback((segmentId: string) => {
    const seg = segments.find((s) => s.id === segmentId);
    if (!seg) return;
    const nextLocked = !seg.locked;

    updateActiveProject((p) => {
      const nextLocks = { ...(p.lockedSegmentIds ?? {}) };
      if (nextLocked) nextLocks[segmentId] = true;
      else delete nextLocks[segmentId];

      if (Array.isArray(p.structuredSegments)) {
        return {
          ...p,
          ...(!p.importedFile ? { lockedSegmentIds: nextLocks } : {}),
          structuredSegments: p.structuredSegments.map((s) => {
            if (s.id !== segmentId) return s;
            const next: Segment = { ...s };
            if (nextLocked) next.locked = true;
            else delete next.locked;
            return next;
          }),
        };
      }
      return { ...p, lockedSegmentIds: nextLocks };
    });

    showToast(
      nextLocked
        ? `Segment #${seg.index} kilitlendi (salt-okunur).`
        : `Segment #${seg.index} kilidi açıldı.`,
      'info'
    );
  });

  // Segment Comments / Notes
  const handleSetSegmentComment = useEventCallback(
    (segmentId: string, comment: string) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;
      const trimmed = comment.trim();

      updateActiveProject((p) => {
        const nextComments = { ...(p.segmentComments ?? {}) };
        if (trimmed) nextComments[segmentId] = trimmed;
        else delete nextComments[segmentId];

        if (Array.isArray(p.structuredSegments)) {
          return {
            ...p,
            ...(!p.importedFile ? { segmentComments: nextComments } : {}),
            structuredSegments: p.structuredSegments.map((s) => {
              if (s.id !== segmentId) return s;
              const next: Segment = { ...s };
              if (trimmed) next.comment = trimmed;
              else delete next.comment;
              return next;
            }),
          };
        }
        return { ...p, segmentComments: nextComments };
      });

      showToast(
        trimmed
          ? `Segment #${seg.index} notu kaydedildi.`
          : `Segment #${seg.index} notu silindi.`,
        trimmed ? 'success' : 'info'
      );
    }
  );

  // Segment-level Character Limit (`maxChars`)
  const handleSetSegmentMaxChars = useEventCallback(
    (segmentId: string, maxChars: number | undefined) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;
      const normalized =
        maxChars !== undefined && Number.isFinite(maxChars) && maxChars > 0
          ? Math.min(100_000, Math.trunc(maxChars))
          : undefined;

      updateActiveProject((p) => {
        const nextMap = { ...(p.maxCharsBySegmentId ?? {}) };
        if (normalized !== undefined) nextMap[segmentId] = normalized;
        else delete nextMap[segmentId];

        if (Array.isArray(p.structuredSegments)) {
          return {
            ...p,
            ...(!p.importedFile ? { maxCharsBySegmentId: nextMap } : {}),
            structuredSegments: p.structuredSegments.map((s) => {
              if (s.id !== segmentId) return s;
              const next: Segment = { ...s };
              if (normalized !== undefined) next.maxChars = normalized;
              else delete next.maxChars;
              return next;
            }),
          };
        }
        return { ...p, maxCharsBySegmentId: nextMap };
      });

      showToast(
        normalized !== undefined
          ? `Segment #${seg.index} karakter limiti ${normalized} olarak ayarlandı.`
          : `Segment #${seg.index} karakter limiti kaldırıldı.`,
        'info'
      );
    }
  );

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

  const pushSplitMergeUndoSnapshot = useCallback(
    (projectId: string, record: SplitMergeUndoRecord, qaSnapshot: unknown) => {
      const stack = undoSnapshotsRef.current[projectId] ?? [];
      undoSnapshotsRef.current[projectId] = [
        ...stack.slice(-19),
        { record, qaSnapshot },
      ];
    },
    []
  );

  const undoSplitMerge = useEventCallback(
    <TQa,>(
      projectId: string,
      restoreQa: (projId: string, qaSnapshot: TQa) => void
    ) => {
      const stack = undoSnapshotsRef.current[projectId];
      if (!stack || stack.length === 0) return;
      const snapshot = stack[stack.length - 1];
      undoSnapshotsRef.current[projectId] = stack.slice(0, -1);

      const current = latestProjectsRef.current.projects.find(
        (p) => p.id === projectId
      );
      if (!current) return;
      if (!undoSplitOrMergeOnProject(current, snapshot.record)) {
        showToast(
          'Segment yapısı sonradan değiştiği için bölme / birleştirme geri alınamadı.',
          'error'
        );
        return;
      }

      dirtyProjectIdsRef.current.add(projectId);
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          const restored = undoSplitOrMergeOnProject(p, snapshot.record);
          return restored ? { ...restored, updatedAt: Date.now() } : p;
        })
      );
      restoreQa(projectId, snapshot.qaSnapshot as TQa);
      showToast('Bölme / birleştirme işlemi geri alındı.', 'info');
    }
  );

  const splitSegment = useEventCallback(
    <TQa,>(
      segmentId: string,
      sourceSplitPos: number,
      targetSplitPos: number | undefined,
      currentQaSnapshot: TQa,
      syncQa: (nextSegments: Segment[], affectedIds: Set<string>) => void,
      restoreQa: (projId: string, qaSnapshot: TQa) => void
    ) => {
      const idx = segments.findIndex((s) => s.id === segmentId);
      if (idx === -1) return;
      const originalSeg = segments[idx];

      try {
        const nextSegments = splitSegmentAt(
          segments,
          idx,
          sourceSplitPos,
          targetSplitPos
        );
        const part1 = nextSegments[idx];
        const part2 = nextSegments[idx + 1];
        const projId = activeProject.id;

        pushSplitMergeUndoSnapshot(
          projId,
          { before: segments, after: nextSegments, index: idx },
          currentQaSnapshot
        );
        updateActiveProject((p) =>
          commitSplitOrMergeToProject(p, nextSegments, [part1.id, part2.id])
        );
        syncQa(nextSegments, new Set([originalSeg.id, part1.id, part2.id]));
        setHighlightedSegmentId(part1.id);

        showToast(
          `Segment #${originalSeg.index} iki parçaya bölündü (#${part1.index} ve #${part2.index}).`,
          'success',
          {
            label: 'Geri Al',
            onClick: () => undoSplitMerge(projId, restoreQa),
          }
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Segment bölünemedi.',
          'error'
        );
      }
    }
  );

  const mergeSegmentWithNext = useEventCallback(
    <TQa,>(
      segmentId: string,
      currentQaSnapshot: TQa,
      syncQa: (nextSegments: Segment[], affectedIds: Set<string>) => void,
      restoreQa: (projId: string, qaSnapshot: TQa) => void
    ) => {
      const idx = segments.findIndex((s) => s.id === segmentId);
      if (idx === -1 || idx >= segments.length - 1) return;
      const segA = segments[idx];
      const segB = segments[idx + 1];

      try {
        const nextSegments = mergeSegments(
          segments,
          idx,
          activeProject.importedFile
        );
        const merged = nextSegments[idx];
        const projId = activeProject.id;

        pushSplitMergeUndoSnapshot(
          projId,
          { before: segments, after: nextSegments, index: idx },
          currentQaSnapshot
        );
        updateActiveProject((p) =>
          commitSplitOrMergeToProject(p, nextSegments, [merged.id], [segB.id])
        );
        syncQa(nextSegments, new Set([segA.id, segB.id, merged.id]));
        setHighlightedSegmentId(merged.id);

        showToast(
          `Segment #${segA.index} ve #${segB.index} birleştirildi.`,
          'success',
          {
            label: 'Geri Al',
            onClick: () => undoSplitMerge(projId, restoreQa),
          }
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Segmentler birleştirilemedi.',
          'error'
        );
      }
    }
  );

  const clearUnlockedTargets = useEventCallback((onResetQa: () => void) => {
    const clearIds = new Set<string>();
    let lockedCount = 0;
    const aiMap = activeProject.aiTranslatedSegmentIds ?? {};
    for (const s of segments) {
      if (s.locked) {
        lockedCount++;
        continue;
      }
      if (
        s.target.length > 0 ||
        activeProject.confirmedSegmentIds[s.id] ||
        aiMap[s.id]
      ) {
        clearIds.add(s.id);
      }
    }

    if (clearIds.size === 0) {
      showToast('Temizlenecek hedef metin bulunamadı.', 'info');
      return;
    }

    const updatedSegments = segments.map((s) =>
      clearIds.has(s.id)
        ? { ...s, target: '', status: 'empty' as const }
        : s
    );

    updateActiveProject((p) => {
      const nextConfirmed = { ...p.confirmedSegmentIds };
      const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
      for (const id of clearIds) {
        delete nextConfirmed[id];
        delete nextAiMap[id];
      }
      return {
        ...applySegmentsToProject(p, updatedSegments),
        confirmedSegmentIds: nextConfirmed,
        aiTranslatedSegmentIds: nextAiMap,
        errorSpans: (p.errorSpans ?? []).filter((s) => !clearIds.has(s.segmentId)),
      };
    });
    onResetQa();

    showToast(
      `${clearIds.size} segmentin hedef metni temizlendi${
        lockedCount > 0 ? ` (${lockedCount} kilitli segment korundu)` : ''
      }.`
    );
  });

  const loadSampleProject = useCallback(
    (onResetQa: () => void, onSwitchToEditor: () => void) => {
      updateActiveProject((p) => ({
        ...p,
        sourceLang: 'EN',
        targetLang: 'TR',
        importedFile: undefined,
        structuredSegments: undefined,
        sourceText: SAMPLE_SOURCE_TEXT,
        targetText: SAMPLE_TARGET_TEXT,
        glossaryText: SAMPLE_GLOSSARY,
        glossaryEntries: SAMPLE_GLOSSARY_ENTRIES,
        confirmedSegmentIds: {},
        aiTranslatedSegmentIds: {},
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
        structuredSegments: undefined,
        sourceText: '',
        targetText: '',
        confirmedSegmentIds: {},
        aiTranslatedSegmentIds: {},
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
    projects,
    activeProject,
    activeProjectId,
    sourceLang,
    targetLang,
    activeLocalOnly,
    segments,
    glossaryTerms,
    activeSegment,
    highlightedSegmentId,
    setHighlightedSegmentId,
    highlightToken,
    handleFocusSegment,
    updateActiveProject,
    appendAndSelectProject,
    setProjectGlossaryTerms,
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
    handleUpdateMqmConfig,
    handleAddErrorSpan,
    handleDeleteErrorSpan,
    handleSegmentTargetChange,
    handleBulkUpdateTargets,
    applyAiTranslatedTarget,
    confirmSegmentWithPropagation,
    confirmSegmentWithoutTm,
    toggleConfirmSegment,
    handleToggleLockSegment,
    handleSetSegmentComment,
    handleSetSegmentMaxChars,
    handleSetProjectDefaultMaxChars,
    splitSegment,
    mergeSegmentWithNext,
    clearUnlockedTargets,
    loadSampleProject,
    resetActiveProject,
  };
}
