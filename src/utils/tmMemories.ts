import type { Project } from '../types/qa';

/** Holds everything saved before 2.1 and every project that has not chosen another. */
export const GENERAL_MEMORY_ID = 1;

type MemoryLinks = Pick<Project, 'tmMemoryId' | 'tmReferenceIds'>;

export function mainMemoryId(project: MemoryLinks): number {
  return project.tmMemoryId ?? GENERAL_MEMORY_ID;
}

/** Every memory the project may read: its own first, then its references in order. */
export function projectMemoryIds(project: MemoryLinks): number[] {
  return [...new Set([mainMemoryId(project), ...(project.tmReferenceIds ?? [])])];
}

/** Links a project to `[main, ...references]`; the main memory is never also a reference. */
export function withMemories<T extends MemoryLinks>(
  project: T,
  main: number,
  references: readonly number[]
): T {
  const refs = [...new Set(references)].filter((id) => id !== main);
  return {
    ...project,
    tmMemoryId: main,
    tmReferenceIds: refs.length > 0 ? refs : undefined,
  };
}

/** Moves an item one place up; the first one stays. */
export function moveUp(ids: readonly number[], id: number): number[] {
  const next = [...ids];
  const i = next.indexOf(id);
  if (i > 0) [next[i - 1], next[i]] = [next[i], next[i - 1]];
  return next;
}

/** Projects the entries of a memory came from, the largest first. */
export function countByProject(
  entries: readonly { project_name: string }[]
): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { project_name } of entries) {
    counts.set(project_name, (counts.get(project_name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'tr'));
}
