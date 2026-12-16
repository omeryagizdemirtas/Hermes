import { describe, expect, it } from 'vitest';
import {
  findNextMissingAtomicTag,
  getMissingSourceTagIndices,
  parseAtomicTags,
} from '../atomicTags';
import { findNextMissingTag } from '../tagUtils';

describe('Phase 4A — Atomic Inline Tag & ICU MessageFormat Parser', () => {
  it('parses XLIFF/HTML tags, software placeholders, printf specifiers, and escapes with exact offsets while ignoring Turkish %20', () => {
    const sample =
      'Merhaba <g id="1" ctype="bold">{username}</g>, {{count}} adet ${item} için %1$s (%20 indirim) <x id="2"/>\\n<b>Tamam</b><br/>';
    const tokens = parseAtomicTags(sample);

    // Every token's [start, end) slice must equal its raw text verbatim
    for (const t of tokens) {
      expect(sample.slice(t.start, t.end)).toBe(t.raw);
    }

    expect(tokens.map((t) => ({ raw: t.raw, kind: t.kind }))).toEqual([
      { raw: '<g id="1" ctype="bold">', kind: 'markup_open' },
      { raw: '{username}', kind: 'placeholder' },
      { raw: '</g>', kind: 'markup_close' },
      { raw: '{{count}}', kind: 'placeholder' },
      { raw: '${item}', kind: 'placeholder' },
      { raw: '%1$s', kind: 'printf' },
      { raw: '<x id="2"/>', kind: 'markup_self' },
      { raw: '\\n', kind: 'escape' },
      { raw: '<b>', kind: 'markup_open' },
      { raw: '</b>', kind: 'markup_close' },
      { raw: '<br/>', kind: 'markup_self' },
    ]);

    // %20 (Turkish percentage) must NEVER be misclassified as a printf tag
    expect(tokens.some((t) => t.raw === '%20')).toBe(false);
  });

  it('locks ICU MessageFormat plural/select headers and braces as atomic while keeping human branch text editable', () => {
    const icu =
      '{count, plural, =0 {Hiç dosya yok} one {# dosya ve {username} seçildi} other {<b>#</b> dosya seçildi}}';
    const tokens = parseAtomicTags(icu);

    for (const t of tokens) {
      expect(icu.slice(t.start, t.end)).toBe(t.raw);
    }

    expect(tokens.map((t) => ({ raw: t.raw, kind: t.kind }))).toEqual([
      { raw: '{count, plural, =0 {', kind: 'icu_open' },
      { raw: '}', kind: 'icu_close' },
      { raw: 'one {', kind: 'icu_branch' },
      { raw: '{username}', kind: 'placeholder' },
      { raw: '}', kind: 'icu_close' },
      { raw: 'other {', kind: 'icu_branch' },
      { raw: '<b>', kind: 'markup_open' },
      { raw: '</b>', kind: 'markup_close' },
      { raw: '}', kind: 'icu_close' },
      { raw: '}', kind: 'icu_close' },
    ]);

    // Verify human branch texts lie strictly OUTSIDE atomic tag ranges
    const editableRanges: string[] = [];
    let cursor = 0;
    for (const t of tokens) {
      if (t.start > cursor) {
        editableRanges.push(icu.slice(cursor, t.start));
      }
      cursor = t.end;
    }
    const joinedEditable = editableRanges.join('|');
    expect(joinedEditable).toContain('Hiç dosya yok');
    expect(joinedEditable).toContain('# dosya ve ');
    expect(joinedEditable).toContain(' seçildi');
    expect(joinedEditable).toContain('#');
    expect(joinedEditable).toContain(' dosya seçildi');
  });

  it('handles ICU select, offset, simple formatters, and malformed braces safely', () => {
    const selectStr =
      '{gender, select, male {Ona gönder} female {Ona gönder} other {Onlara gönder}} — {price, number, currency}';
    const tokens = parseAtomicTags(selectStr);
    expect(tokens.some((t) => t.kind === 'icu_open' && t.raw.includes('select'))).toBe(
      true
    );
    expect(tokens.some((t) => t.kind === 'icu_branch' && t.raw === 'female {')).toBe(
      true
    );
    expect(
      tokens.some(
        (t) => t.kind === 'icu_format' && t.raw === '{price, number, currency}'
      )
    ).toBe(true);

    // Malformed unclosed ICU must not throw and should still parse valid inner tags
    const broken = '{count, plural, =0 {Unclosed <b>bold</b>';
    expect(() => parseAtomicTags(broken)).not.toThrow();
    const brokenTokens = parseAtomicTags(broken);
    expect(brokenTokens.map((t) => t.raw)).toEqual(['<b>', '</b>']);
  });

  it('maps compact numbered labels (<g id="1"> -> 1, </g> -> /1, <x id="2"/> -> 2/) and syncs numbering when target reorders tags', () => {
    const source =
      'Click <g id="1" ctype="bold">Save</g> or press <pc id="3">Enter</pc><x id="2"/> and <i>confirm</i>.';
    const sourceTokens = parseAtomicTags(source);

    expect(
      sourceTokens.map((t) => ({ raw: t.raw, compact: t.compactLabel }))
    ).toEqual([
      { raw: '<g id="1" ctype="bold">', compact: '1' },
      { raw: '</g>', compact: '/1' },
      { raw: '<pc id="3">', compact: '3' },
      { raw: '</pc>', compact: '/3' },
      { raw: '<x id="2"/>', compact: '2/' },
      { raw: '<i>', compact: '4' },
      { raw: '</i>', compact: '/4' },
    ]);

    // Target reorders <i> before <g id="1">: source-synchronized numbering keeps <i> as 4 and <g id="1"> as 1!
    const target =
      '<i>Onaylayın</i><x id="2"/> veya <g id="1" ctype="bold">Kaydet</g> düğmesine basın.';
    const targetTokens = parseAtomicTags(target, { referenceSource: source });

    expect(
      targetTokens.map((t) => ({ raw: t.raw, compact: t.compactLabel }))
    ).toEqual([
      { raw: '<i>', compact: '4' },
      { raw: '</i>', compact: '/4' },
      { raw: '<x id="2"/>', compact: '2/' },
      { raw: '<g id="1" ctype="bold">', compact: '1' },
      { raw: '</g>', compact: '/1' },
    ]);
  });

  it('detects missing tags accurately (duplicate-aware) and inserts the next missing tag in order', () => {
    const source =
      'Open <g id="1">${fileName}</g> and press <x id="2"/><x id="2"/> to save {0}.';

    // Empty target -> all 6 source tags are missing; first next missing tag is <g id="1">
    expect(getMissingSourceTagIndices(source, '')).toEqual(
      new Set([0, 1, 2, 3, 4, 5])
    );
    expect(findNextMissingAtomicTag(source, '')).toBe('<g id="1">');
    expect(findNextMissingTag(source, '')).toBe('<g id="1">');

    // Partially translated: <g id="1">, ${fileName}, </g>, and ONE <x id="2"/> inserted
    const partial =
      '<g id="1">${fileName}</g> dosyasını açın ve <x id="2"/> basın.';
    // Index 4 (second <x id="2"/>) and index 5 ({0}) are still missing
    expect(getMissingSourceTagIndices(source, partial)).toEqual(new Set([4, 5]));
    expect(findNextMissingAtomicTag(source, partial)).toBe('<x id="2"/>');

    // After inserting second <x id="2"/>, next missing tag is {0}
    const partial2 = partial + '<x id="2"/>';
    expect(findNextMissingTag(source, partial2)).toBe('{0}');

    // Once all tags match in count (regardless of order), zero missing tags remain
    const complete =
      '{0} kaydetmek için <x id="2"/> <g id="1">${fileName}</g> açın<x id="2"/>.';
    expect(getMissingSourceTagIndices(source, complete).size).toBe(0);
    expect(findNextMissingAtomicTag(source, complete)).toBeNull();
  });
});
