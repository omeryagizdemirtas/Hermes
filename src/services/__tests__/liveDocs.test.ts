// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildPreTranslatePrompt,
  preTranslateSegmentWithContext,
} from '../../engine/geminiPreTranslate';
import {
  addLiveDoc,
  deleteLiveDoc,
  getLiveDocPairs,
  listLiveDocs,
  searchLiveDocs,
  searchLiveDocsConcordance,
  setLiveDocMemory,
} from '../liveDocsService';
import { invokeLlmTranslate } from '../llmService';
import { listTmMemories } from '../tmService';
import { DEFAULT_AI_SETTINGS } from '../../types/qa';

vi.mock('../llmService', () => ({
  invokeLlmTranslate: vi.fn(async () => ({ translation: 'x' })),
}));

const pair = (source_text: string, target_text: string) => ({ source_text, target_text });

const contract = (memoryId: number | null = null) =>
  addLiveDoc({
    memoryId,
    name: 'Sözleşme',
    sourceLang: 'EN',
    targetLang: 'TR',
    pairs: [
      pair('The parties agree.', 'Taraflar anlaşır.'),
      pair('The tenant pays the rent monthly.', 'KİRACI KIRMIZI defteri aylık öder.'),
      pair('Half a pair', ''),
      pair('This agreement ends in May.', 'Bu sözleşme mayısta biter.'),
    ],
  });

beforeEach(() => localStorage.clear());

describe('LiveDocs browser store', () => {
  it('keeps complete pairs apart from the TM', async () => {
    const doc = await contract();
    expect(doc).toMatchObject({ name: 'Sözleşme', pair_count: 3, source_lang: 'EN' });
    expect(await getLiveDocPairs(doc.id)).toHaveLength(3);
    expect((await listTmMemories())[0].entry_count).toBe(0);
    expect(await deleteLiveDoc(doc.id)).toBe(true);
    expect(await listLiveDocs()).toEqual([]);
  });

  it('finds a similar sentence with its neighbours', async () => {
    await contract();
    const [match] = await searchLiveDocs([1], 'The tenant pays the rent yearly.', 50, 5, 'EN', 'TR');
    expect(match).toMatchObject({
      document_name: 'Sözleşme',
      position: 1,
      previous: pair('The parties agree.', 'Taraflar anlaşır.'),
      next: pair('This agreement ends in May.', 'Bu sözleşme mayısta biter.'),
    });
    expect(match.score).toBeGreaterThan(70);
    expect(match.score).toBeLessThan(100);
    expect(await searchLiveDocs([1], 'The tenant pays the rent monthly.', 50, 5, 'DE', 'TR')).toEqual([]);
  });

  it('shows a bound document only to projects linked to its memory', async () => {
    const doc = await contract(2);
    const seenBy = async (memoryIds: number[]) => {
      const similar = await searchLiveDocs(memoryIds, 'The parties agree.', 50, 5, 'EN', 'TR');
      const found = await searchLiveDocsConcordance(memoryIds, 'parties', 5, 'EN', 'TR');
      expect(found).toHaveLength(similar.length);
      return similar.length === 1;
    };
    expect(await seenBy([1])).toBe(false);
    expect(await seenBy([1, 2])).toBe(true);
    await setLiveDocMemory(doc.id, null);
    expect(await seenBy([1])).toBe(true);
    await setLiveDocMemory(doc.id, 3);
    expect(await seenBy([1, 2])).toBe(false);
  });

  it('keeps documents from before 2.2 visible everywhere', async () => {
    await contract();
    const key = 'hermes_livedocs_fallback_v1';
    const [{ memory_id: _none, ...old }] = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify([old]));
    expect(await searchLiveDocs([7], 'The parties agree.', 50, 5, 'EN', 'TR')).toHaveLength(1);
  });

  it('tells İ/i from I/ı in Turkish', async () => {
    await contract();
    const count = async (q: string) =>
      (await searchLiveDocsConcordance([1], q, 10, 'EN', 'TR')).length;
    expect(await count('kiracı')).toBe(1);
    expect(await count('kırmızı')).toBe(1);
    expect(await count('kıracı')).toBe(0);
    expect(await count('kirmizı')).toBe(0);
  });
});

it('never sends another client\'s reference sentences to the AI', async () => {
  await contract(2);
  const promptFor = async (memoryIds: number[]) => {
    vi.mocked(invokeLlmTranslate).mockClear();
    await preTranslateSegmentWithContext({
      segments: [{ id: 's', index: 1, lineGroup: 0, source: 'The parties agree.', target: '' }],
      segmentIndexInList: 0,
      memoryIds,
      glossaryTerms: [],
      settings: { ...DEFAULT_AI_SETTINGS, useLiveDocs: true },
      sourceLang: 'EN',
      targetLang: 'TR',
    });
    return vi.mocked(invokeLlmTranslate).mock.calls[0][0].prompt;
  };
  expect(await promptFor([1])).not.toContain('Taraflar anlaşır.');
  expect(await promptFor([2])).toContain('Taraflar anlaşır.');
});

it('adds reference sentences to the AI prompt only when given', () => {
  const input = {
    current: { id: 's', index: 1, lineGroup: 0, source: 'Hello.', target: '' },
    glossaryTerms: [],
    srcLangLabel: 'EN',
    tgtLangLabel: 'TR',
  };
  expect(buildPreTranslatePrompt(input)).not.toContain('Referans Belgelerden');
  expect(
    buildPreTranslatePrompt({
      ...input,
      liveDocMatches: [{ ...pair('Hello!', 'Selam!'), score: 90 }],
    })
  ).toContain('[%90] Kaynak: "Hello!" => Hedef: "Selam!"');
});
