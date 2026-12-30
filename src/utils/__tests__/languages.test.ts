import { describe, expect, it } from 'vitest';
import { runDeterministicQa } from '../../engine/deterministicQa';
import {
  DEFAULT_QA_EDITOR_SETTINGS,
  LANGUAGE_OPTIONS,
  type GlossaryTerm,
  type LanguageCode,
  type Segment,
} from '../../types/qa';
import { compileAutoSuggestGlossary } from '../autoSuggest';
import { formatLongDate, monthNamesOf } from '../localDates';
import { sentenceGap, splitWords } from '../scripts';
import { findSmartSplitPosition } from '../segmentSplitMerge';
import { splitLineIntoSentences } from '../segmenter';
import { findNormalizedWordMatches } from '../textNorm';
import { matchesGlossaryTermInText } from '../turkishMorph';
import { buildLookupUrl, BUILTIN_WEB_SOURCES, unsupportedReason } from '../webLookup';

const segment = (source: string, target: string): Segment => ({
  id: 's1',
  index: 1,
  lineGroup: 0,
  source,
  target,
});

const qa = (
  source: string,
  target: string,
  from: LanguageCode,
  to: LanguageCode,
  terms: GlossaryTerm[] = []
) =>
  runDeterministicQa([segment(source, target)], terms, DEFAULT_QA_EDITOR_SETTINGS, from, to);

const term = (source: string, target: string, forbidden = false): GlossaryTerm => ({
  id: `${source}-${target}`,
  source,
  target,
  domain: 'Genel',
  forbidden,
});

describe('language list', () => {
  it('has unique codes and valid locales', () => {
    const codes = LANGUAGE_OPTIONS.map((o) => o.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const { code, iso } of LANGUAGE_OPTIONS) {
      expect(new Intl.Locale(iso).language.toUpperCase()).toBe(code);
    }
  });

  it('looks words up only where the site covers the language', () => {
    const linguee = BUILTIN_WEB_SOURCES.find((s) => s.id === 'linguee')!;
    expect(buildLookupUrl(linguee, 'дом', { source: 'RU', target: 'EN' })).toContain(
      'russian-english'
    );
    expect(unsupportedReason(linguee, { source: 'EN', target: 'KO' })).toContain('Korece');
  });
});

describe('sentences', () => {
  it.each<[LanguageCode, string, string[]]>([
    ['ZH', '请保存文件。然后关闭窗口！“好的。”他说。', ['请保存文件。', '然后关闭窗口！', '“好的。”', '他说。']],
    ['JA', '保存します。 次へ進みます。', ['保存します。', '次へ進みます。']],
    ['RU', 'Программа, т.е. пакет, готова. Запустите её.', ['Программа, т.е. пакет, готова.', 'Запустите её.']],
    ['RU', 'См. рис. 5 и ул. Ленина. Далее.', ['См. рис. 5 и ул. Ленина.', 'Далее.']],
    ['CS', 'Schůzka je 14. května 2026. Přijďte.', ['Schůzka je 14. května 2026.', 'Přijďte.']],
    ['DE', 'Am 14. Mai beginnt es. Kommen Sie.', ['Am 14. Mai beginnt es.', 'Kommen Sie.']],
    ['EL', 'Είστε έτοιμοι; Ξεκινήστε τώρα.', ['Είστε έτοιμοι;', 'Ξεκινήστε τώρα.']],
    ['FR', '« Bonjour. » Il entre.', ['« Bonjour. »', 'Il entre.']],
    ['KO', '파일을 저장하세요. 창을 닫으세요.', ['파일을 저장하세요.', '창을 닫으세요.']],
  ])('%s: %s', (lang, text, expected) => {
    expect(splitLineIntoSentences(text, lang)).toEqual(expected);
  });

  it('keeps a semicolon inside a sentence outside Greek', () => {
    expect(splitLineIntoSentences('Guarda; luego cierra.', 'ES')).toHaveLength(1);
  });

  it('joins Chinese sentences without a space', () => {
    expect(sentenceGap('保存文件。', '关闭窗口。')).toBe('');
    expect(sentenceGap('[1]保存文件。[/1]', '关闭')).toBe('');
    expect(sentenceGap('Save it.', 'Close it.')).toBe(' ');
    expect(sentenceGap('저장하세요.', '닫으세요.')).toBe(' ');
  });

  it('offers a split after a Chinese sentence', () => {
    expect(findSmartSplitPosition('保存文件。关闭窗口。')).toBe(5);
  });
});

describe('words and terms', () => {
  it('cuts text without spaces into pairs, as the database does', () => {
    expect(splitWords('保存文件')).toEqual(['保存', '存文', '文件']);
    expect(splitWords('使用api时。')).toEqual(['使用', 'api', '时']);
    expect(splitWords('파일을 저장')).toEqual(['파일을', '저장']);
  });

  it('finds terms inside Chinese and before Korean particles', () => {
    expect(matchesGlossaryTermInText('请打开设置窗口。', '设置', 'ZH')).toBe(true);
    expect(matchesGlossaryTermInText('请打开窗口。', '设置', 'ZH')).toBe(false);
    expect(matchesGlossaryTermInText('회의를 시작합니다', '회의', 'KO')).toBe(true);
    expect(matchesGlossaryTermInText('사회의 문제', '회의', 'KO')).toBe(false);
    expect(findNormalizedWordMatches('请打开设置窗口', ['设置'], 'ZH')).toEqual([
      { start: 3, end: 5, normalizedTerm: '设置' },
    ]);
    const compiled = compileAutoSuggestGlossary([term('设置', 'ayarlar')], 'ZH', 'TR');
    expect('请打开设置窗口'.match(compiled!.sourceRegex!)).toEqual(['设置']);
  });

  it('follows Azerbaijani suffixes', () => {
    expect(matchesGlossaryTermInText('Müqavilələr imzalandı', 'müqavilə', 'AZ')).toBe(true);
  });

  it('accepts another ending of an approved term, but not for a forbidden one', () => {
    const approved = [term('program', 'программа')];
    expect(qa('Open the program', 'Запуск программы', 'EN', 'RU', approved)).toEqual([]);
    expect(qa('Open the program', 'Запуск приложения', 'EN', 'RU', approved)).toMatchObject([
      { category: 'glossary_violation' },
    ]);
    const banned = [term('', 'программа', true)];
    expect(qa('Call the coder now', 'Позовите программиста', 'EN', 'RU', banned)).toEqual([]);
  });
});

describe('numbers and dates', () => {
  it.each(LANGUAGE_OPTIONS.map((o) => o.code))('reads its own long date: %s', (code) => {
    for (let month = 1; month <= 12; month++) {
      const date = formatLongDate({ year: 2026, month, day: 14 }, code);
      const issues = qa('2026-' + String(month).padStart(2, '0') + '-14', date, 'EN', code);
      expect(issues, date).toEqual([]);
    }
  });

  it('knows twelve months wherever they have names', () => {
    for (const { code } of LANGUAGE_OPTIONS) {
      const numbers = new Set(monthNamesOf(code).values());
      expect(numbers.size, code).toBe(['JA', 'KO'].includes(code) ? 0 : 12);
    }
  });

  it.each<[LanguageCode, string, string]>([
    ['RU', 'It costs 1,250,000.50 in total', 'Всего стоит 1 250 000,50 рублей'],
    ['ZH', 'See chapter 3 for 25 examples', '第3章有25个例子，请参阅相关内容'],
    ['ZH', 'Due on May 14 at noon today', '截止日期为5月14日中午十二点'],
    ['KO', 'See chapter 3 of the manual', '설명서의 제3장을 참조하세요'],
    ['CS', 'Due by May 14, 2026 at noon', 'Termín je 14. 5. 2026 v poledne'],
    ['HU', 'Due by May 14, 2026 at noon', 'Határidő: 2026. május 14. délben'],
  ])('%s: %s', (lang, source, target) => {
    expect(qa(source, target, 'EN', lang)).toEqual([]);
  });

  it('still reports a wrong number and writes the fix in the target style', () => {
    const [issue] = qa('It costs 149.90 euros', 'Es kostet 148,90 Euro', 'EN', 'DE');
    expect(issue.suggestedFix).toBe('Es kostet 149,90 Euro');
    const [chinese] = qa('See chapter 3 of the manual', '请参阅手册第4章的内容', 'EN', 'ZH');
    expect(chinese.suggestedFix).toBe('请参阅手册第3章的内容');
  });

  it('writes a date fix in the target language', () => {
    const [issue] = qa('Due May 14, 2026', 'Срок: 15 мая 2026', 'EN', 'RU');
    expect(issue.suggestedFix).toContain('14 мая 2026');
  });
});

describe('other checks', () => {
  it('weighs Chinese characters in the length check', () => {
    expect(
      qa('Please save the file before closing the window.', '关闭窗口前请保存文件。', 'EN', 'ZH')
    ).toEqual([]);
    expect(
      qa('Please save the file before closing the window.', '保存。', 'EN', 'ZH')
    ).toMatchObject([{ category: 'length_anomaly' }]);
  });

  it('knows low and same-side quotation marks', () => {
    expect(qa('He said “hello” to us', 'Er sagte „hallo“ zu uns', 'EN', 'DE')).toEqual([]);
    expect(qa('He said “hello” to us', 'Powiedział „cześć” nam', 'EN', 'PL')).toEqual([]);
    expect(qa('He said “hello” to us', 'Hän sanoi ”terve” meille', 'EN', 'FI')).toEqual([]);
    expect(qa('He said “hello” to us', 'Er sagte „hallo zu uns', 'EN', 'DE')).toMatchObject([
      { category: 'unpaired_quotes' },
    ]);
  });

  it('finds links and codes that touch Chinese text', () => {
    expect(
      qa('Visit https://a.com for SKU92A', '请访问https://a.com。型号SKU92A的说明', 'EN', 'ZH')
    ).toEqual([]);
  });
});
