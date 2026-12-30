import { describe, expect, it } from 'vitest';
import {
  alignSentences as alignUnits,
  editAlignment,
  lengthRatio,
  needsCheck,
  rowsFromPairs,
  type AlignRow,
} from '../liveAlign';

/** One paragraph, or one paragraph per sentence. */
const units = (texts: string[], separate = false) =>
  texts.map((text, i) => ({ text, startsParagraph: separate || i === 0 }));
const alignSentences = (source: string[], target: string[], separate = false) =>
  alignUnits(units(source, separate), units(target, separate));

const pairs = (rows: AlignRow[]) => rows.map((r) => [r.source, r.target]);

const EN = [
  'This agreement starts on 1 March 2024.',
  'The supplier delivers the goods to the warehouse of the customer.',
  'Payment is due within 30 days.',
  'Late payments bear interest.',
  'Both parties keep all information confidential during and after the term.',
  'Istanbul courts have jurisdiction.',
];
const TR = [
  'Bu sözleşme 1 Mart 2024 tarihinde başlar.',
  'Tedarikçi, malları müşterinin deposuna teslim eder.',
  'Ödeme 30 gün içinde yapılır.',
  'Geciken ödemelere faiz işler.',
  'Taraflar, süre boyunca ve sonrasında tüm bilgileri gizli tutar.',
  'İstanbul mahkemeleri yetkilidir.',
];

describe('alignSentences', () => {
  it('pairs parallel texts one to one', () => {
    expect(pairs(alignSentences(EN, TR))).toEqual(EN.map((s, i) => [s, TR[i]]));
  });

  it('recovers after a sentence that was not translated', () => {
    const rows = alignSentences(EN, TR.filter((_, i) => i !== 1));
    expect(rows).toHaveLength(6);
    expect(rows[1]).toMatchObject({ source: EN[1], target: '' });
    expect(pairs(rows).slice(2)).toEqual(EN.slice(2).map((s, i) => [s, TR[i + 2]]));
  });

  it('recovers after a sentence that was added', () => {
    const added = 'Bu cümle yalnızca çeviride bulunan uzunca bir açıklamadır.';
    const rows = alignSentences(EN, [...TR.slice(0, 3), added, ...TR.slice(3)]);
    expect(pairs(rows)).toContainEqual(['', added]);
    expect(pairs(rows)).toContainEqual([EN[5], TR[5]]);
    expect(pairs(rows)).toContainEqual([EN[2], TR[2]]);
  });

  it('joins two sentences that were translated as one, and the reverse', () => {
    const joined = 'Tedarikçi, malları müşterinin deposuna teslim eder ve ödeme 30 gün içinde yapılır.';
    const rows = alignSentences(EN, [TR[0], joined, ...TR.slice(3)]);
    expect(pairs(rows)[1]).toEqual([`${EN[1]} ${EN[2]}`, joined]);
    expect(pairs(rows)).toHaveLength(5);

    const reverse = alignSentences([TR[0], joined, ...TR.slice(3)], EN);
    expect(pairs(reverse)[1]).toEqual([joined, `${EN[1]} ${EN[2]}`]);
  });

  it('treats differently written numbers as the same anchor', () => {
    const rows = alignSentences(
      ['Total: 1,250.50', 'Tax: 80.00'],
      ['Bilgi notu', 'Toplam: 1.250,50', 'Vergi: 80,00'],
      true
    );
    expect(pairs(rows)).toEqual([
      ['', 'Bilgi notu'],
      ['Total: 1,250.50', 'Toplam: 1.250,50'],
      ['Tax: 80.00', 'Vergi: 80,00'],
    ]);
  });

  it('follows paragraphs when lengths say little', () => {
    const rows = alignUnits(
      [
        { text: 'Yes. ', startsParagraph: true },
        { text: 'Go on now.', startsParagraph: false },
        { text: 'Stop it.', startsParagraph: true },
      ],
      [
        { text: 'Evet, devam edin.', startsParagraph: true },
        { text: 'Durun artık.', startsParagraph: true },
      ]
    );
    expect(rows.map((r) => r.target)).toEqual(['Evet, devam edin.', 'Durun artık.']);
  });

  it('handles an empty side', () => {
    expect(pairs(alignSentences([], ['x']))).toEqual([['', 'x']]);
    expect(alignSentences([], [])).toEqual([]);
  });

  it('never loses or reorders text, also in long and uneven documents', () => {
    const long = Array.from({ length: 3000 }, (_, i) => `${EN[i % 6]} (${i})`);
    const target = Array.from({ length: 2600 }, (_, i) => `${TR[i % 6]} (${i})`);
    const rows = alignSentences(long, target);
    const text = (side: 'source' | 'target') =>
      rows.map((r) => r[side]).filter(Boolean).join(' ');
    expect(text('source')).toBe(long.join(' '));
    expect(text('target')).toBe(target.join(' '));
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });
});

describe('editAlignment', () => {
  const rows = rowsFromPairs([
    { source: 'A', target: 'a' },
    { source: 'B', target: 'b' },
    { source: 'C', target: 'c' },
  ]);

  it('shifts one side down and back up', () => {
    const down = editAlignment(rows, { type: 'shift-down', index: 1, side: 'target' });
    expect(pairs(down)).toEqual([['A', 'a'], ['B', ''], ['C', 'b'], ['', 'c']]);
    const up = editAlignment(down, { type: 'shift-up', index: 1, side: 'target' });
    expect(pairs(up)).toEqual(pairs(rows));
  });

  it('joins text when shifting up into a full cell', () => {
    const up = editAlignment(rows, { type: 'shift-up', index: 1, side: 'source' });
    expect(pairs(up)).toEqual([['A B', 'a'], ['C', 'b'], ['', 'c']]);
    expect(editAlignment(rows, { type: 'shift-up', index: 0, side: 'source' })).toBe(rows);
  });

  it('merges, removes and splits', () => {
    expect(pairs(editAlignment(rows, { type: 'merge', index: 0 }))).toEqual([
      ['A B', 'a b'],
      ['C', 'c'],
    ]);
    expect(editAlignment(rows, { type: 'merge', index: 2 })).toBe(rows);
    expect(pairs(editAlignment(rows, { type: 'remove', index: 1 }))).toEqual([
      ['A', 'a'],
      ['C', 'c'],
    ]);
    const two = rowsFromPairs([{ source: 'One. Two.', target: 'Bir.' }, { source: '', target: 'İki.' }]);
    const split = editAlignment(two, { type: 'split', index: 0, side: 'source' });
    expect(pairs(split)[0]).toEqual(['One.', 'Bir.']);
    expect(split[1].source).toBe('Two.');
    expect(editAlignment(rows, { type: 'split', index: 0, side: 'source' })).toBe(rows);
  });

  it('keeps row ids unique', () => {
    const next = editAlignment(rows, { type: 'shift-down', index: 0, side: 'source' });
    expect(new Set(next.map((r) => r.id)).size).toBe(4);
  });
});

it('flags pairs that deserve a look', () => {
  const rows = rowsFromPairs(EN.map((source, i) => ({ source, target: TR[i] })));
  const ratio = lengthRatio(rows);
  expect(rows.some((r) => needsCheck(r, ratio))).toBe(false);
  expect(needsCheck({ id: 1, source: EN[2], target: '' }, ratio)).toBe(true);
  expect(needsCheck({ id: 1, source: EN[2], target: 'Ödeme 45 gün içinde yapılır.' }, ratio)).toBe(true);
  expect(needsCheck({ id: 1, source: EN[4], target: 'Evet.' }, ratio)).toBe(true);
});
