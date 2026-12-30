import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isTauriRuntime } from '../services/tmService';
import type { Project } from '../types/qa';
import { createProject } from '../utils/projectModel';
import {
  loadAllProjectsFromStorage,
  loadProjectsSyncFallback,
  saveProjectsOrderToStorage,
  saveProjectsToLocalStorage,
  saveProjectToStorage,
} from '../utils/projectStorage';
import type { NotifyFn } from './useAppSettings';

/**
 * Owns the project list and keeps it saved: startup hydration, debounced
 * SQLite / localStorage autosave, and the save-before-close guard. Whoever
 * changes a project must add its ID to `dirtyProjectIdsRef` (or set
 * `orderDirtyRef` for tab order / selection), otherwise it is not saved.
 */
export function useProjectPersistence(showToast: NotifyFn) {
  const initialState = useMemo(() => {
    if (isTauriRuntime()) {
      const placeholder = createProject('Proje 1');
      return {
        projects: [placeholder],
        activeProjectId: placeholder.id,
      };
    }
    return loadProjectsSyncFallback(createProject);
  }, []);

  const [projects, setProjects] = useState<Project[]>(initialState.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    initialState.activeProjectId
  );
  const isProjectsHydratedRef = useRef(!isTauriRuntime());
  const dirtyProjectIdsRef = useRef<Set<string>>(new Set());
  const orderDirtyRef = useRef<boolean>(false);

  // Hydrate projects from Rust/SQLite on Tauri startup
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

  // After a crash the editor is unmounted and the timer above is cancelled
  useEffect(
    () => () => void flushPendingProjectSaves(),
    [flushPendingProjectSaves]
  );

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

  /** Writes pending edits now; false when some could not be saved. */
  const saveNow = useCallback(async () => {
    await flushPendingProjectSaves();
    return dirtyProjectIdsRef.current.size === 0 && !orderDirtyRef.current;
  }, [flushPendingProjectSaves]);

  return {
    projects,
    setProjects,
    activeProjectId,
    setActiveProjectId,
    dirtyProjectIdsRef,
    orderDirtyRef,
    latestProjectsRef,
    inFlightSavePromiseRef,
    saveNow,
  };
}
