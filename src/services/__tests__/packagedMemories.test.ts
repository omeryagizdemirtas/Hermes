import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

import { importPackagedMemories } from '../tmService';

const file = (fileName: string) => ({
  fileName,
  read: async () => new TextEncoder().encode(fileName),
});

describe('memories of a Trados package', () => {
  let memories: { id: number; name: string; entry_count: number }[];
  beforeEach(() => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    memories = [{ id: 1, name: 'Genel', entry_count: 9 }];
    invoke.mockReset();
    invoke.mockImplementation(async (command: string, args, options) => {
      if (command === 'tm_list_memories') return memories.map((m) => ({ ...m }));
      if (command === 'tm_create_memory') {
        const made = { id: memories.length + 1, name: args.name, entry_count: 0 };
        memories.push(made);
        return { ...made };
      }
      if (command === 'tm_delete_memory') {
        memories = memories.filter((m) => m.id !== args.id);
        return;
      }
      const name = new TextDecoder().decode(args);
      if (name === 'broken.sdltm') throw 'Trados belleği okunamadı';
      const units = name === 'other.sdltm' ? 0 : 5;
      memories.find((m) => String(m.id) === options.headers['memory-id'])!.entry_count += units;
      return units;
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('go into one new memory, in order', async () => {
    const result = await importPackagedMemories(
      'İş (ajans)',
      [file('main.sdltm'), file('project.sdltm')],
      'EN',
      'DE'
    );
    expect(result).toEqual({
      memory: { id: 2, name: 'İş (ajans)', entry_count: 10 },
      failed: [],
    });
    const sent = invoke.mock.calls.filter(([c]) => c === 'tm_import_sdltm');
    expect(sent.map(([, data]) => new TextDecoder().decode(data))).toEqual([
      'main.sdltm',
      'project.sdltm',
    ]);
    expect(sent[0][2].headers).toEqual({
      'memory-id': '2',
      'source-lang': 'EN',
      'target-lang': 'DE',
    });
  });

  it('never join the memory of another package with the same name', async () => {
    memories.push({ id: 2, name: 'iş (AJANS)', entry_count: 3 });
    const { memory } = await importPackagedMemories('İş (ajans)', [file('a.sdltm')], 'EN', 'DE');
    expect(memory?.name).toBe('İş (ajans) (2)');
    expect(memories[1].entry_count).toBe(3);
  });

  it('leave no empty memory behind, and say what could not be read', async () => {
    const result = await importPackagedMemories(
      'İş',
      [file('broken.sdltm'), file('other.sdltm')],
      'EN',
      'DE'
    );
    expect(result).toEqual({
      memory: null,
      failed: [{ fileName: 'broken.sdltm', message: 'Trados belleği okunamadı' }],
    });
    expect(memories.map((m) => m.name)).toEqual(['Genel']);
  });
});
