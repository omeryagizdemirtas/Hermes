// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { Project, Segment } from '../../types/qa';

const captured = vi.hoisted(() => ({ content: '' }));
vi.mock('../downloadUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../downloadUtils')>()),
  saveExportedFile: async (_name: string, content: string) => {
    captured.content = content;
    return { saved: true };
  },
}));

import { exportOriginalFormat, importTranslationFile } from '../fileFormats';
import {
  commitSplitOrMergeToProject,
  mergeSegments,
  splitSegmentAt,
  undoSplitOrMergeOnProject,
} from '../segmentSplitMerge';
import { matchesGlossaryTermInText } from '../turkishMorph';

const seg = (id: string, index: number, source: string, maxChars?: number): Segment => ({
  id,
  index,
  lineGroup: 0,
  source,
  target: '',
  ...(maxChars ? { maxChars } : {}),
});
const limits = (segments?: Segment[]) => segments?.map((s) => s.maxChars);
const project = (structuredSegments: Segment[]) =>
  ({ id: 'p', confirmedSegmentIds: {}, structuredSegments }) as unknown as Project;

describe('character limits on split / merge', () => {
  it('shares the limit when splitting and restores it when merging back', () => {
    const split = splitSegmentAt([seg('a', 1, 'aaaa bbbb', 41)], 0, 4);
    expect(limits(split)).toEqual([20, 20]);
    expect(limits(mergeSegments(split, 0))).toEqual([41]);
  });

  it('keeps a limit that only one merged segment has', () => {
    const merged = mergeSegments([seg('a', 1, 'aa'), seg('b', 2, 'bb', 30)], 0);
    expect(limits(merged)).toEqual([30]);
  });

  it('stores the new limits in plain-text projects', () => {
    const split = splitSegmentAt([seg('a', 1, 'aaaa bbbb', 41)], 0, 4);
    const p = commitSplitOrMergeToProject(project(split), split, []);
    expect(Object.values(p.maxCharsBySegmentId ?? {})).toEqual([20, 20]);
  });

  it('undo restores the original limit, or the one changed since', () => {
    const before = [seg('a', 1, 'aaaa bbbb', 41)];
    const after = splitSegmentAt(before, 0, 4);
    const undo = (current: Segment[]) =>
      limits(
        undoSplitOrMergeOnProject(project(current), { before, after, index: 0 })
          ?.structuredSegments
      );
    expect(undo(after)).toEqual([41]);
    expect(undo([{ ...after[0], maxChars: 50 }, after[1]])).toEqual([71]);
    expect(undo(after.map((s) => ({ ...s, maxChars: undefined })))).toEqual([
      undefined,
    ]);
  });
});

describe('Turkish glossary: vowel drop', () => {
  it.each(['sürme', 'sürmek', 'sürmü'])('"%s" is not "sürüm"', (word) => {
    expect(matchesGlossaryTermInText(`Araba ${word} dersi`, 'sürüm', 'TR')).toBe(false);
  });
  it.each(['sürüm', 'sürümü', 'sürümünde', 'sürümler'])('"%s" is "sürüm"', (word) => {
    expect(matchesGlossaryTermInText(`Yeni ${word} hazır`, 'sürüm', 'TR')).toBe(true);
  });
  it('still accepts real vowel drops', () => {
    expect(matchesGlossaryTermInText('Bu metni oku', 'metin', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Uykusu var', 'uyku', 'TR')).toBe(true);
  });
});

describe('JSON export', () => {
  async function exportJson(
    raw: string,
    translate: (source: string) => string,
    edit = (segments: Segment[]) => segments
  ) {
    const file = new File([raw], 'a.json');
    Object.defineProperty(file, 'text', { value: async () => raw });
    const { segments, importedFile } = await importTranslationFile(file);
    await exportOriginalFormat(
      { id: 'x', importedFile } as Project,
      edit(segments).map((s) => ({ ...s, target: translate(s.source) }))
    );
    return captured.content;
  }

  it('changes only the translated strings', async () => {
    const raw =
      '{\r\n\t"b": "Hello",\r\n\t"10": "Ten", "2": "Two",\r\n\t"id": 12345678901234567890,\r\n\t"ratio": 1.0, "exp": 1E5,\r\n\t"a.b": { "x\\"y": ["Hello", null, true, [], {}, "" ] },\r\n\t"url": "a\\/b", "e": "caf\\u00e9"\r\n}';
    expect(await exportJson(raw, (s) => (s === 'Hello' ? 'Mer"haba\n' : s))).toBe(
      raw.replaceAll('"Hello"', '"Mer\\"haba\\n"')
    );
  });

  it('exports what JSON.parse sees for nested and duplicate keys', async () => {
    const out = await exportJson(
      '{"k":"old","k":"new","__proto__":{"t":"x"},"list":[["a"],{"0":"b"}]}',
      (s) => s.toUpperCase()
    );
    expect(out).toBe(
      '{"k":"old","k":"NEW","__proto__":{"t":"X"},"list":[["A"],{"0":"B"}]}'
    );
  });

  it('supports old projects that only stored a key path', async () => {
    const out = await exportJson(
      '{"a.b":"flat","c":{"d":["deep"]}}',
      (s) => s.toUpperCase(),
      (segments) =>
        segments.map((s, i) => ({
          ...s,
          meta: { keyPath: ['a.b', 'c.d[0]'][i] },
        }))
    );
    expect(out).toBe('{"a.b":"FLAT","c":{"d":["DEEP"]}}');
  });
});
