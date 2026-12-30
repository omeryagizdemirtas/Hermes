import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createTmMemory,
  deleteTmMemory,
  listTmMemories,
  moveTmEntries,
  renameTmMemory,
} from '../services/tmService';
import type { Project, TmMemory } from '../types/qa';
import { mainMemoryId, projectMemoryIds, withMemories } from '../utils/tmMemories';
import type { NotifyFn } from './useAppSettings';

interface UseTmMemoriesOptions {
  projects: Project[];
  activeProject: Project;
  updateActiveProject: (updater: (project: Project) => Project) => void;
  /** Changes whenever TM contents change; `onChanged` asks for that. */
  tmVersion: number;
  onChanged: () => void;
  showToast: NotifyFn;
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err ?? 'Bilinmeyen hata');
}

/** The translation memories, and which of them the active project is linked to. */
export function useTmMemories({
  projects,
  activeProject,
  updateActiveProject,
  tmVersion,
  onChanged,
  showToast,
}: UseTmMemoriesOptions) {
  const [memories, setMemories] = useState<TmMemory[]>([]);

  useEffect(() => {
    let cancelled = false;
    listTmMemories()
      .then((list) => {
        if (!cancelled) setMemories(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tmVersion]);

  // Keeps its identity until the links change, so searches do not run again
  const linkKey = projectMemoryIds(activeProject).join(',');
  const memoryIds = useMemo(() => linkKey.split(',').map(Number), [linkKey]);

  const linkMemories = useCallback(
    (main: number, references: readonly number[]) =>
      updateActiveProject((p) => withMemories(p, main, references)),
    [updateActiveProject]
  );

  /** Reports a failure and answers whether the change was made. */
  const change = useCallback(
    async <T,>(run: () => Promise<T>, done: (result: T) => string) => {
      try {
        const result = await run();
        onChanged();
        showToast(done(result));
        return result;
      } catch (err) {
        showToast(reasonOf(err), 'error');
        return null;
      }
    },
    [onChanged, showToast]
  );

  const createMemory = useCallback(
    (name: string) =>
      change(
        () => createTmMemory(name),
        (m) => `“${m.name}” belleği oluşturuldu.`
      ),
    [change]
  );

  const renameMemory = useCallback(
    async (id: number, name: string) =>
      (await change(
        async () => {
          await renameTmMemory(id, name);
          return true;
        },
        () => 'Bellek yeniden adlandırıldı.'
      )) ?? false,
    [change]
  );

  /** Projects that save to the memory; it cannot be deleted while there are any. */
  const projectsSavingTo = useCallback(
    (id: number) => projects.filter((p) => mainMemoryId(p) === id).map((p) => p.name),
    [projects]
  );

  const deleteMemory = useCallback(
    async (id: number) => {
      if (projectsSavingTo(id).length > 0) return false;
      return (
        (await change(
          async () => {
            await deleteTmMemory(id);
            return true;
          },
          () => 'Bellek kayıtlarıyla birlikte silindi.'
        )) ?? false
      );
    },
    [change, projectsSavingTo]
  );

  const moveEntries = useCallback(
    async (from: number, to: number, projectNames: readonly string[]) =>
      (await change(
        () => moveTmEntries(from, to, projectNames),
        (count) => `${count} kayıt taşındı.`
      )) !== null,
    [change]
  );

  return {
    memories,
    memoryIds,
    linkMemories,
    createMemory,
    renameMemory,
    deleteMemory,
    moveEntries,
    projectsSavingTo,
  };
}

export type TmMemoriesApi = ReturnType<typeof useTmMemories>;
