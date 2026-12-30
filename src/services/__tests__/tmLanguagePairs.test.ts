// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { analyzeProjectSegments } from '../../utils/analysisUtils';
import { buildTmxXml, parseTmxXml } from '../../utils/tmxUtils';
import {
  batchBestTmScores,
  bulkUpsertTmEntries,
  listTmEntries,
  searchTmConcordance,
  searchTmFuzzy,
  upsertTmEntry,
} from '../tmService';

const SRC = 'Save the document';

beforeEach(async () => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  });
  await upsertTmEntry(1, SRC, 'Belgeyi kaydet', 'P', 'EN', 'TR');
  await upsertTmEntry(1, SRC, 'Dokument speichern', 'P', 'EN', 'DE');
});

describe('translation memory language pairs', () => {
  it('keeps one translation per pair and updates it in place', async () => {
    await upsertTmEntry(1, SRC, 'Belgeyi kaydedin', 'P', 'en-US', 'tr-TR');
    expect(
      (await listTmEntries([1])).map((e) => [e.target_lang, e.target_text]).sort()
    ).toEqual([
      ['DE', 'Dokument speichern'],
      ['TR', 'Belgeyi kaydedin'],
    ]);
  });

  it('only suggests translations of the requested pair', async () => {
    const targets = async (lang: string) => [
      (await searchTmFuzzy([1], SRC, 50, 5, 'EN', lang)).map((m) => m.target_text),
      (await searchTmConcordance([1], 'document', 5, 'EN', lang)).map(
        (m) => m.target_text
      ),
      await batchBestTmScores([1], [SRC], 50, 'EN', lang),
    ];
    expect(await targets('DE')).toEqual([
      ['Dokument speichern'],
      ['Dokument speichern'],
      [100],
    ]);
    expect(await targets('FR')).toEqual([[], [], [0]]);
  });

  it('does not count another language as an analysis match', async () => {
    const segment = {
      id: 's',
      index: 1,
      lineGroup: 0,
      source: SRC,
      target: '',
    };
    const exact = async (targetLang: 'TR' | 'FR') => {
      const summary = await analyzeProjectSegments([segment], 'EN', { targetLang, memoryIds: [1] });
      return summary.buckets.find((b) => b.key === 'exact')?.segments;
    };
    expect(await exact('TR')).toBe(1);
    expect(await exact('FR')).toBe(0);
  });

  it('round-trips every entry through TMX with its own languages', async () => {
    await upsertTmEntry(1, 'Merhaba', 'Hello', 'P', 'TR', 'EN');
    const before = await listTmEntries([1]);
    const xml = buildTmxXml(before, 'en-US', 'tr-TR');
    expect(xml).toContain('srclang="*all*"');
    expect(xml).toContain('xml:lang="de-DE"');

    localStorage.setItem('hermes_tm_fallback_v1', '[]');
    // The active project is EN>TR: the file's own labels must win
    await bulkUpsertTmEntries(1, parseTmxXml(xml), 'EN', 'TR');
    const pairs = (list: typeof before) =>
      list
        .map((e) => [e.source_lang, e.target_lang, e.source_text, e.target_text].join('|'))
        .sort();
    expect(pairs(await listTmEntries([1]))).toEqual(pairs(before));
  });

  it('imports every target language of a multilingual unit', () => {
    const tuv = (lang: string, text: string) =>
      `<tuv xml:lang="${lang}"><seg>${text}</seg></tuv>`;
    const parsed = parseTmxXml(
      `<tmx version="1.4"><header srclang="en"/><body><tu>${tuv('de', 'Hallo')}${tuv('en', 'Hello')}${tuv('tr', 'Merhaba')}</tu></body></tmx>`
    );
    expect(parsed.map((p) => [p.source_text, p.target_lang, p.target_text])).toEqual([
      ['Hello', 'DE', 'Hallo'],
      ['Hello', 'TR', 'Merhaba'],
    ]);
  });
});
