import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteTermbase,
  listTermbases,
  saveTermbase,
} from '../services/termbaseService';
import type { Termbase } from '../types/qa';
import type { NotifyFn } from './useAppSettings';

/** All shared termbases. Changes show at once and are written one after the other. */
export function useTermbases(showToast: NotifyFn) {
  const [termbases, setTermbases] = useState<Termbase[]>([]);
  const latestRef = useRef<Termbase[]>([]);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: Termbase[]) => {
    latestRef.current = next;
    setTermbases(next);
  }, []);

  const report = useCallback(
    (what: string, err: unknown) =>
      showToast(`${what}: ${err instanceof Error ? err.message : String(err)}`, 'error'),
    [showToast]
  );

  useEffect(() => {
    let cancelled = false;
    listTermbases()
      .then((list) => {
        if (!cancelled) show(list);
      })
      .catch((err) => report('Ortak terimceler yüklenemedi', err));
    return () => {
      cancelled = true;
    };
  }, [show, report]);

  /** Resolves to false when it could not be written; what is stored is then shown again. */
  const commit = useCallback(
    (next: Termbase[], write: () => Promise<void>): Promise<boolean> => {
      show(next);
      const result = queueRef.current.then(async () => {
        try {
          await write();
          return true;
        } catch (err) {
          report('Terimce kaydedilemedi', err);
          await listTermbases().then(show, () => {});
          return false;
        }
      });
      queueRef.current = result;
      return result;
    },
    [show, report]
  );

  const addTermbase = useCallback(
    (termbase: Termbase) =>
      commit([...latestRef.current, termbase], () => saveTermbase(termbase)),
    [commit]
  );

  const updateTermbase = useCallback(
    (id: string, updater: (termbase: Termbase) => Termbase) => {
      const current = latestRef.current.find((t) => t.id === id);
      if (!current) return Promise.resolve(false);
      const next = updater(current);
      return commit(
        latestRef.current.map((t) => (t.id === id ? next : t)),
        () => saveTermbase(next)
      );
    },
    [commit]
  );

  const removeTermbase = useCallback(
    (id: string) =>
      commit(
        latestRef.current.filter((t) => t.id !== id),
        () => deleteTermbase(id)
      ),
    [commit]
  );

  return { termbases, addTermbase, updateTermbase, removeTermbase };
}

export type TermbasesApi = ReturnType<typeof useTermbases>;
