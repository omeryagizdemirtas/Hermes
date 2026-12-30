// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { buildPreTranslatePrompt } from '../../engine/geminiPreTranslate';
import {
  addLiveDoc,
  deleteLiveDoc,
  getLiveDocPairs,
  listLiveDocs,
  searchLiveDocs,
  searchLiveDocsConcordance,
} from '../liveDocsService';
import { listTmMemories } from '../tmService';

const pair = (source_text: string, target_text: string) => ({ source_text, target_text });

const contract = () =>
  addLiveDoc({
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
    const [match] = await searchLiveDocs('The tenant pays the rent yearly.', 50, 5, 'EN', 'TR');
    expect(match).toMatchObject({
      document_name: 'Sözleşme',
      position: 1,
      previous: pair('The parties agree.', 'Taraflar anlaşır.'),
      next: pair('This agreement ends in May.', 'Bu sözleşme mayısta biter.'),
    });
    expect(match.score).toBeGreaterThan(70);
    expect(match.score).toBeLessThan(100);
    expect(await searchLiveDocs('The tenant pays the rent monthly.', 50, 5, 'DE', 'TR')).toEqual([]);
  });

  it('tells İ/i from I/ı in Turkish', async () => {
    await contract();
    const count = async (q: string) =>
      (await searchLiveDocsConcordance(q, 10, 'EN', 'TR')).length;
    expect(await count('kiracı')).toBe(1);
    expect(await count('kırmızı')).toBe(1);
    expect(await count('kıracı')).toBe(0);
    expect(await count('kirmizı')).toBe(0);
  });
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
