import { beforeEach, describe, expect, it } from 'vitest';
import type { Segment } from '../../types/qa';
import { analyzeProjectSegments } from '../../utils/analysisUtils';
import {
  countByProject,
  moveUp,
  projectMemoryIds,
  withMemories,
} from '../../utils/tmMemories';
import {
  batchBestTmScores,
  createTmMemory,
  deleteTmMemory,
  listTmEntries,
  listTmMemories,
  moveTmEntries,
  renameTmMemory,
  searchTmConcordance,
  searchTmFuzzy,
  searchTmSubsegments,
  upsertTmEntry,
} from '../tmService';

const SRC = 'The merger price is confidential';

beforeEach(() => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  });
});

const targets = async (ids: number[]) =>
  (await searchTmFuzzy(ids, SRC, 50, 5, 'EN', 'TR')).map((m) => m.target_text);

describe('project links', () => {
  it('uses the general memory until the project chooses another', () => {
    expect(projectMemoryIds({})).toEqual([1]);
    const acme = withMemories({}, 2, []);
    expect(projectMemoryIds(acme)).toEqual([2]);
    expect(projectMemoryIds(withMemories(acme, 2, [3, 1, 3, 2]))).toEqual([2, 3, 1]);
    expect(moveUp([3, 1, 4], 4)).toEqual([3, 4, 1]);
    expect(moveUp([3, 1], 3)).toEqual([3, 1]);
  });
});

describe('separate memories', () => {
  it('shows nothing of a memory the project is not linked to', async () => {
    const acme = (await createTmMemory('Acme')).id;
    await upsertTmEntry(acme, SRC, 'Birleşme bedeli gizlidir', 'A', 'EN', 'TR');
    const segment: Segment = { id: 's', index: 1, lineGroup: 0, source: SRC, target: '' };
    for (const [ids, found] of [[[1], 0], [[], 0], [[1, acme], 1]] as const) {
      expect(await targets([...ids])).toHaveLength(found);
      expect(await searchTmConcordance(ids, 'merger', 5, 'EN', 'TR')).toHaveLength(found);
      expect(await searchTmSubsegments(ids, 'A merger price', 5, 'EN', 'TR')).toHaveLength(found);
      expect(await batchBestTmScores(ids, [SRC], 50, 'EN', 'TR')).toEqual([found * 100]);
      const analysis = await analyzeProjectSegments([segment], 'EN', {
        targetLang: 'TR',
        memoryIds: ids,
      });
      expect(analysis.buckets.find((b) => b.key === 'exact')?.segments).toBe(found);
    }
  });

  it('keeps one translation per memory and puts the main memory first', async () => {
    const acme = (await createTmMemory('Acme')).id;
    await upsertTmEntry(acme, SRC, 'Acme çevirisi', 'A', 'EN', 'TR');
    await upsertTmEntry(1, SRC, 'Genel çeviri', 'B', 'EN', 'TR');
    expect(await targets([acme, 1])).toEqual(['Acme çevirisi', 'Genel çeviri']);
    expect(await targets([1, acme])).toEqual(['Genel çeviri', 'Acme çevirisi']);
    await upsertTmEntry(acme, SRC, 'Genel çeviri', 'A', 'EN', 'TR');
    expect(await targets([acme, 1])).toEqual(['Genel çeviri']);
  });

  it('creates, renames, fills by moving and deletes a memory', async () => {
    const acme = (await createTmMemory(' Acme  Hukuk ')).id;
    await expect(createTmMemory('acme hukuk')).rejects.toThrow('zaten var');
    await renameTmMemory(acme, 'Acme');
    await upsertTmEntry(1, SRC, 'Bir', 'A', 'EN', 'TR');
    await upsertTmEntry(1, 'Other', 'Diğer', 'B', 'EN', 'TR');
    expect(countByProject(await listTmEntries([1]))).toEqual([
      { name: 'A', count: 1 },
      { name: 'B', count: 1 },
    ]);
    expect(await moveTmEntries(1, acme, ['A'])).toBe(1);
    expect((await listTmMemories()).map((m) => [m.name, m.entry_count])).toEqual([
      ['Genel', 1],
      ['Acme', 1],
    ]);
    await expect(deleteTmMemory(1)).rejects.toThrow('silinemez');
    await deleteTmMemory(acme);
    expect(await listTmEntries([1, acme])).toHaveLength(1);
  });
});
