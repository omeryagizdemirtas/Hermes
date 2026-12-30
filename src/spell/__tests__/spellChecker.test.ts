import { describe, expect, it } from 'vitest';
import { SAMPLE_TARGET_TEXT } from '../../data/sampleData';
import type { GlossaryTerm } from '../../types/qa';
import enData from '../dictionaries/en.bin?inline';
import trData from '../dictionaries/tr.bin?inline';
import { createSpellChecker, type SpellLanguage } from '../spellChecker';
import { SpellDictionary } from '../spellDictionary';

const load = async (dataUrl: string) =>
  new SpellDictionary(await (await fetch(dataUrl)).arrayBuffer());
const dictionaries = { TR: await load(trData), EN: await load(enData) };

function check(
  target: string,
  {
    source = '',
    language = 'TR' as SpellLanguage,
    glossaryTerms = [] as GlossaryTerm[],
    customWords = [] as string[],
  } = {}
) {
  return createSpellChecker({
    dictionary: dictionaries[language],
    language,
    glossaryTerms,
    customWords,
  }).check(target, source);
}
const words = (...args: Parameters<typeof check>) => check(...args).map((f) => f.word);
const term = (source: string, target: string): GlossaryTerm => ({
  id: source,
  source,
  target,
  domain: 'Genel',
});

describe('Turkish spelling', () => {
  it('finds common misspellings and offers the right correction first', () => {
    const cases: Record<string, string> = {
      yanlız: 'yalnız',
      herkez: 'herkes',
      orjinal: 'orijinal',
      şöför: 'şoför',
      birşey: 'bir şey',
      guncelleme: 'güncelleme',
      degisiklikleri: 'değişiklikleri',
      dosyayi: 'dosyayı',
      kaydedidli: 'kaydedildi',
    };
    for (const [wrong, right] of Object.entries(cases)) {
      const [finding] = check(`Lütfen ${wrong} için bekleyin.`);
      expect(finding?.word).toBe(wrong);
      expect(finding.suggestions[0]).toBe(right);
    }
  });

  it('offers two words only as the best explanation', () => {
    expect(check('Lütfen herkez gelsin.')[0].suggestions).not.toContain('her kez');
  });

  it('rejects endings that break softening or vowel harmony', () => {
    expect(words('kitapı okulı evlar saatı kontrolu gitiyor')).toEqual([
      'kitapı',
      'okulı',
      'evlar',
      'saatı',
      'kontrolu',
      'gitiyor',
    ]);
  });

  it('accepts inflected words, neologisms and circumflexes', () => {
    for (const text of [
      'Kitabını evdekilerin saatinden önce kontrolüne almışlardı.',
      'Değişiklikleriniz kaydedilemeyebilir; kaydedemeyebilirsiniz ya da çalışmayabilir.',
      'Öğelerin önizlemesini çevrimiçi arabirimde görüntüleyebilirsiniz.',
      'Yoksayılacak segmentleri veritabanına aktaramıyoruz.',
      'Yapay zekâ kâğıt üzerindeki hatayı çözmüş; hukuku ve hakkı korumuş.',
      'Şehrin ağzındaki oğluna ismini, resmini ve kaydını göndermiş.',
      'İnternete bağlanamadığınızda etiketi ve bloğu güncelleyemezsiniz.',
      'Beğendiklerimizi arkadaşlarınızla paylaşabilir misiniz?',
    ]) {
      expect(words(text), text).toEqual([]);
    }
  });

  it('follows Turkish casing', () => {
    expect(words('IŞIK KAPATILDI. İşlem ve Isı ayarları AÇILDI.')).toEqual([]);
    expect(words('BAĞLNTI kesildi.')).toEqual(['BAĞLNTI']);
    expect(check('Guncelleme bitti.')[0].suggestions[0]).toBe('Güncelleme');
    expect(check('yarın ankara tarafına')[0].suggestions[0]).toBe('Ankara');
  });

  it('stays silent on the sample project', () => {
    expect(words(SAMPLE_TARGET_TEXT, { source: 'Dashboard' })).toEqual([]);
  });
});

describe('English spelling', () => {
  it('finds misspellings', () => {
    const found = check("We recieve teh seperate files and don't definately care.", {
      language: 'EN',
    });
    expect(found.map((f) => [f.word, f.suggestions[0]])).toEqual([
      ['recieve', 'receive'],
      ['teh', 'the'],
      ['seperate', 'separate'],
      ['definately', 'definitely'],
    ]);
  });

  it('accepts American and British spelling, possessives and software terms', () => {
    const text =
      "The user's favourite colour isn't the default color. Organise or organize the plugin's metadata in the dropdown; it’s online.";
    expect(words(text, { language: 'EN' })).toEqual([]);
  });
});

describe('text that is not prose', () => {
  it('ignores tags, placeholders, links, numbers and codes', () => {
    for (const text of [
      '<g id="1">Kaydet</g> ve <x id="2"/> [h1]Başlık[/h1] [1]metin[/1]',
      '{0} dosya, {userNam} için %s, %1$s, %ld, %@ ve {{ adet_x }} ${degisken}',
      '{count, plural, one {# dosya} other {# dosya}} seçildi',
      'https://ornek.com/sayfaa ve www.sitee.net adresi, destekk@firmaa.com.tr',
      'SKU-92A, ERR_404, A4x, 3üncü, 12GB, 2026’da, v1.7.0-betta kodları',
      'C:\\Dosyalarr\\belge, /usr/binn/x, ayarlar.jsonn yerine config.json ve `kodd`',
      'getUserNme ve GitHub ile TBMM ile NATO’nun kararı',
      'Dosya\\nadı &nbsp; --verbos #etikett @kullanicii',
    ]) {
      expect(words(text), text).toEqual([]);
    }
  });

  it('checks the prose around a tag', () => {
    const [finding] = check('<b>Degişiklik</b> kaydedildi {0}.');
    expect(finding.word).toBe('Degişiklik');
    expect(finding.ranges).toEqual([{ start: 3, end: 13 }]);
  });
});

describe('exempt words', () => {
  it('accepts glossary terms, inflected as well', () => {
    const glossaryTerms = [term('Flurbox', 'Zırtlak Paneli'), term('', 'fişmekân')];
    const text = 'Zırtlak ekranı, zırtlağı ve Zırtlak’ın fişmekândan flurbox ayarı';
    expect(words(text).length).toBeGreaterThan(0);
    expect(words(text, { glossaryTerms })).toEqual([]);
  });

  it('accepts custom dictionary words with their endings', () => {
    expect(words('Sprintlerde bızdık bızdığa')).not.toEqual([]);
    expect(
      words('Sprintlerde bızdık bızdığa', { customWords: ['sprint', 'bızdık'] })
    ).toEqual([]);
  });

  it('accepts names and brands taken over from the source', () => {
    expect(
      words('Qwertix sunucusunu, Qwertixi ve qwertixten gelenleri başlatın', {
        source: 'Start the Qwertix server',
      })
    ).toEqual([]);
  });

  it('leaves probable names alone but finds slips in title case', () => {
    expect(words('Bugün Xavquel ve Kubernetes’te çalışıyoruz.')).toEqual([]);
    expect(words('Genel Güvenlk Ayarları')).toEqual(['Güvenlk']);
  });

  it('reports a repeated word once, with every position', () => {
    const [finding, ...rest] = check('kelme ve kelme');
    expect(rest).toEqual([]);
    expect(finding.ranges).toEqual([
      { start: 0, end: 5 },
      { start: 9, end: 14 },
    ]);
  });
});

describe('dictionary file', () => {
  it('refuses unknown data', () => {
    expect(() => new SpellDictionary(new ArrayBuffer(16))).toThrow(/okunamadı/);
  });

  it('checks a large project quickly', () => {
    const checker = createSpellChecker({
      dictionary: dictionaries.TR,
      language: 'TR',
      glossaryTerms: [],
      customWords: [],
    });
    const started = performance.now();
    for (let i = 0; i < 5000; i++) checker.check(SAMPLE_TARGET_TEXT.split('\n')[i % 3], '');
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
