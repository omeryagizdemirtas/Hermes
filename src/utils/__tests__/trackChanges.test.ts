import { describe, expect, it } from 'vitest';
import type { Project } from '../../types/qa';
import { applyRawTextEdit } from '../rawTextEdit';
import { trackProjectUpdate } from '../revision';
import { diffTrackedText } from '../trackChanges';

const short = (before: string, after: string) =>
  diffTrackedText(before, after)
    .map((p) => (p.kind === 'equal' ? p.text : p.kind === 'delete' ? `[-${p.text}-]` : `{+${p.text}+}`))
    .join('');

describe('diffTrackedText', () => {
  it('marks changed words only', () => {
    expect(short('Dosya kaydedildi.', 'Belge kaydedildi.')).toBe(
      '[-Dosya-]{+Belge+} kaydedildi.'
    );
    expect(short('Dosya kaydedildi', 'Dosya başarıyla kaydedildi')).toBe(
      'Dosya {+başarıyla +}kaydedildi'
    );
    expect(short('Aynı', 'Aynı')).toBe('Aynı');
    expect(short('', 'Yeni')).toBe('{+Yeni+}');
    expect(short('Eski', '')).toBe('[-Eski-]');
  });

  it('shows neighbouring replacements as one phrase', () => {
    expect(short('kırmızı araba geldi', 'mavi otobüs geldi')).toBe(
      '[-kırmızı araba-]{+mavi otobüs+} geldi'
    );
  });

  it('sees case, white space and Turkish letters', () => {
    expect(short('ısı', 'İsı')).toBe('[-ısı-]{+İsı+}');
    expect(short('a  b', 'a b')).toBe('a[-  -]{+ +}b');
  });

  it('never cuts a tag in two', () => {
    expect(short('<g id="1">Kaydet</g>', '<g id="2">Kaydet</g>')).toBe(
      '[-<g id="1">-]{+<g id="2">+}Kaydet</g>'
    );
    expect(short('{count} dosya', '{total} dosya')).toBe('[-{count}-]{+{total}+} dosya');
  });

  it('always rebuilds both versions', () => {
    const words = ['bir', 'iki ', ' ', '.', '[1]', 'İ', '\n', '👍', '{x}'];
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 300; round++) {
      const make = () =>
        Array.from({ length: random(12) }, () => words[random(words.length)]).join('');
      const before = make();
      const after = make();
      const parts = diffTrackedText(before, after);
      const side = (skip: string) =>
        parts.filter((p) => p.kind !== skip).map((p) => p.text).join('');
      expect(side('insert')).toBe(before);
      expect(side('delete')).toBe(after);
    }
  });

  it('stays fast on very long texts', () => {
    const long = (w: string) => Array.from({ length: 5000 }, (_, i) => `${w}${i}`).join(' ');
    const parts = diffTrackedText(long('a'), long('b'));
    expect(parts.map((p) => p.kind)).toEqual(['delete', 'insert']);
  });
});

describe('raw text edits', () => {
  const project: Project = {
    id: 'p',
    name: 'P',
    sourceText: 'One\nTwo',
    targetText: 'Bir!\nİki',
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: {},
    updatedAt: 1,
    workMode: 'revision',
    revisionBaselines: { 'seg-1': { target: 'Bir', confirmed: true } },
    reviewedSegmentIds: { 'seg-2': true },
  };

  it('moves tracked changes and approvals with their row', () => {
    const next = trackProjectUpdate(
      project,
      applyRawTextEdit(project, {
        sourceText: 'Zero\nOne\nTwo',
        targetText: 'Sıfır\nBir!\nİki',
      })
    );
    expect(next.revisionBaselines).toEqual({
      'seg-2': { target: 'Bir', confirmed: true },
    });
    expect(next.reviewedSegmentIds).toEqual({ 'seg-3': true });
  });
});
