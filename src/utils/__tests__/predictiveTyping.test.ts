import { describe, expect, it } from 'vitest';
import type { GlossaryTerm } from '../../types/qa';
import { parseAtomicTags } from '../atomicTags';
import { compileAutoSuggestGlossary } from '../autoSuggest';
import {
  buildPredictionIndex,
  extractTmPhrases,
  foldKeepingLength,
  predictCompletion,
  type TmPhrase,
} from '../predictiveTyping';

const term = (source: string, target: string, extra = {}): GlossaryTerm => ({
  id: source,
  source,
  target,
  domain: 'Genel' as GlossaryTerm['domain'],
  ...extra,
});

function indexFor(
  source: string,
  { terms = [], phrases = [] }: { terms?: GlossaryTerm[]; phrases?: TmPhrase[] } = {}
) {
  return buildPredictionIndex(
    source,
    'tr-TR',
    compileAutoSuggestGlossary(terms, 'EN', 'TR'),
    phrases
  );
}

/** `|` marks the caret. */
function predict(index: ReturnType<typeof indexFor>, marked: string) {
  const caret = marked.indexOf('|');
  return predictCompletion(index, marked.replace('|', ''), caret)?.suffix ?? null;
}

describe('TM phrases', () => {
  const entries = [
    ['Check the power supply before use.', 'Kullanmadan önce güç kaynağı kontrol edilmelidir.'],
    ['The power supply is not included.', 'Kutuda güç kaynağı bulunmaz.'],
    ['Close the window.', 'Pencereyi kapatın.'],
    ['Open the window to continue.', 'Devam etmek için pencereyi açın.'],
  ].map(([source_text, target_text]) => ({ source_text, target_text }));

  it('takes the part that follows the shared source phrase', () => {
    const phrases = extractTmPhrases(
      'Replace the power supply every two years.',
      entries,
      'EN',
      'TR'
    );
    expect(phrases[0].text).toBe('güç kaynağı');
    const all = phrases.map((p) => p.text).join('|');
    expect(all).not.toContain('Pencereyi');
    expect(all).not.toContain('Kutuda');
  });

  it('trusts a single entry only when it covers most of the source', () => {
    const [close] = [entries[2]];
    expect(extractTmPhrases('Close the window', [close], 'EN', 'TR').map((p) => p.text)).toEqual([
      'Pencereyi kapatın',
      'kapatın',
    ]);
    expect(extractTmPhrases('Close all files in this window', [close], 'EN', 'TR')).toEqual([]);
  });

  it('never cuts a phrase out of a tag or across one', () => {
    const phrases = extractTmPhrases(
      'Save the file now',
      [{ source_text: 'Save the file now', target_text: 'Dosyayı <b class="kalın yazı">hemen</b> kaydedin {adet} kez' }],
      'EN',
      'TR'
    );
    for (const { text } of phrases) {
      expect(text).not.toMatch(/[<>{}]|kalın|class|adet/);
      expect(text).not.toBe('hemen kaydedin');
    }
  });

  it('stays fast with long entries', () => {
    const long = Array.from({ length: 30 }, (_, i) => ({
      source_text: `word${i % 7} common phrase here `.repeat(12),
      target_text: `sözcük${i % 5} ortak ifade burada `.repeat(12),
    }));
    const started = performance.now();
    extractTmPhrases('a common phrase here with word3 '.repeat(4), long, 'EN', 'TR');
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('completion at the caret', () => {
  const index = indexFor('Replace the power supply', {
    phrases: [
      { text: 'güç kaynağı', score: 2 },
      { text: 'güçlü bağlantı', score: 1.5 },
    ],
  });

  it('continues the word or the phrase that was started', () => {
    expect(predict(index, 'gü|')).toBe('ç kaynağı');
    expect(predict(index, 'Eski güç |')).toBe('kaynağı');
    expect(predict(index, 'Eski güç kay|')).toBe('nağı');
    expect(predict(index, 'güçl|')).toBe('ü bağlantı');
    expect(predict(index, 'GÜÇ KAY|')).toBe('NAĞI');
  });

  it('stays quiet when there is nothing useful to add', () => {
    for (const marked of [
      '|',
      'g|',
      'gü|zel',
      'başka |',
      'güç. |',
      'güç\n|',
      'güç kaynağı|',
      'güç kaynağı ve güç |',
    ]) {
      expect(predict(index, marked), marked).toBeNull();
    }
    expect(predictCompletion(null, 'gü', 2)).toBeNull();
  });

  it('matches Turkish İ/ı and keeps offsets', () => {
    expect(foldKeepingLength('IĞDIR İZMİR', 'tr')).toBe('ığdır izmir');
    expect(foldKeepingLength('İstanbul', 'en')).toHaveLength(8);
    const tr = indexFor('Processor speed', { terms: [term('processor speed', 'işlemci hızı')] });
    expect(predict(tr, 'İşlem|')).toBe('ci hızı');
    expect(predict(tr, 'Işlem|')).toBeNull();
  });

  it('prefers glossary terms of this segment and skips forbidden ones', () => {
    const terms = [
      term('power supply', 'güç ünitesi'),
      term('Replace', 'güçlendir', { forbidden: true }),
      term('battery', 'güç hücresi'),
    ];
    const withTerms = indexFor('Replace the power supply', {
      terms,
      phrases: [{ text: 'güç kaynağı', score: 2 }],
    });
    expect(predict(withTerms, 'gü|')).toBe('ç ünitesi');
    expect(predict(withTerms, 'güç hüc|')).toBeNull();
  });

  it('completes numbers and tags the target still lacks', () => {
    const nums = indexFor('Wait 2.500 ms for {count} files <1>now</1>');
    expect(predict(nums, 'En az 2|')).toBe('.500 ms');
    expect(predict(nums, '2.500 ms ve 2|')).toBeNull();
    expect(predict(nums, '{|')).toBe('count}');
    expect(predict(nums, '{count} ve {|')).toBeNull();
  });
});

describe('atomic tag safety', () => {
  const source = 'Open <a href="x">power supply</a> settings';
  const index = indexFor(source, { phrases: [{ text: 'güç kaynağı', score: 2 }] });

  it('offers nothing at any position inside a tag', () => {
    const target = 'gü<a href="x">gü</a>';
    for (const tag of parseAtomicTags(target, { referenceSource: source })) {
      for (let caret = tag.start + 1; caret < tag.end; caret++) {
        expect(predictCompletion(index, target, caret)).toBeNull();
      }
    }
    expect(predictCompletion(index, target, target.indexOf('</a>'))?.suffix).toBe('ç kaynağı');
  });

  it('does not read context through a tag, and accepting keeps every tag whole', () => {
    expect(predict(index, 'güç <b>|')).toBeNull();
    const target = 'Aç: <a href="x">gü</a>';
    const caret = target.indexOf('</a>');
    const { suffix } = predictCompletion(index, target, caret)!;
    const next = target.slice(0, caret) + suffix + target.slice(caret);
    const raw = (text: string) =>
      parseAtomicTags(text, { referenceSource: source }).map((t) => t.raw);
    expect(raw(next)).toEqual(raw(target));
  });
});
