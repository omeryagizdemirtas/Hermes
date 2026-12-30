// @vitest-environment jsdom
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import type { LanguageCode, Project, Segment } from '../../types/qa';

const captured = vi.hoisted(() => ({ content: null as unknown }));
vi.mock('../downloadUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../downloadUtils')>()),
  saveExportedFile: async (_name: string, content: unknown) => {
    captured.content = content;
    return { saved: true };
  },
}));

import { runDeterministicQa } from '../../engine/deterministicQa';
import { DEFAULT_QA_EDITOR_SETTINGS } from '../../types/qa';
import { exportOriginalFormat, importTranslationFile } from '../fileFormats';
import { textDir } from '../scripts';
import { splitLineIntoSentences } from '../segmenter';
import { findNormalizedWordMatches, normalizeForSearch } from '../textNorm';
import { hasInflectedTerm, matchesGlossaryTermInText } from '../turkishMorph';

const qa = (source: string, target: string, from: LanguageCode, to: LanguageCode) =>
  runDeterministicQa(
    [{ id: 's', index: 1, lineGroup: 0, source, target }],
    [],
    DEFAULT_QA_EDITOR_SETTINGS,
    from,
    to
  );

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';

/** Translates every paragraph of a one-part Office file and returns the part. */
async function translate(
  name: string,
  part: string,
  xml: string,
  targets: string[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<Document> {
  const zip = new JSZip();
  zip.file(part, xml);
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const file = new File([bytes as BlobPart], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.slice().buffer });
  const imported = await importTranslationFile(file);
  await exportOriginalFormat(
    { id: 'x', importedFile: imported.importedFile, sourceLang, targetLang } as Project,
    imported.segments.map((s: Segment, i: number) => ({ ...s, target: targets[i] ?? '' }))
  );
  const out = await JSZip.loadAsync(captured.content as Uint8Array);
  return new DOMParser().parseFromString(
    await out.file(part)!.async('string'),
    'application/xml'
  );
}

const word = (body: string) =>
  `<w:document xmlns:w="${WORD}"><w:body>${body}</w:body></w:document>`;
const names = (el: Element | undefined) =>
  el ? Array.from(el.children).map((c) => c.localName) : [];

describe('Arabic text', () => {
  it('is searched without vowel signs', () => {
    expect(normalizeForSearch('كِتَابٌ  جديـد', 'ar')).toBe('كتاب جديد');
  });

  it('finds a term behind the article and one-letter words', () => {
    for (const text of ['البرنامج جاهز', 'والبرنامج جاهز', 'للبرنامج', 'برنامج جديد']) {
      expect(matchesGlossaryTermInText(text, 'برنامج', 'AR'), text).toBe(true);
    }
    expect(matchesGlossaryTermInText('مبرنامج', 'برنامج', 'AR')).toBe(false);
    expect(findNormalizedWordMatches('افتح البرنامج', ['برنامج'], 'AR')).toEqual([
      { start: 7, end: 13, normalizedTerm: 'برنامج' },
    ]);
    expect(hasInflectedTerm('افتح ملفاتهم', 'ملفات', 'AR')).toBe(true);
  });

  it('ends sentences at its own question mark', () => {
    expect(splitLineIntoSentences('هل أنت جاهز؟ ابدأ الآن.', 'AR')).toEqual([
      'هل أنت جاهز؟',
      'ابدأ الآن.',
    ]);
  });

  it('reads Arabic digits, dates and joined numbers', () => {
    expect(qa('Costs 1,250.50 on May 14, 2026', 'التكلفة ١٬٢٥٠٫٥٠ في ١٤ مايو ٢٠٢٦', 'EN', 'AR')).toEqual([]);
    expect(qa('Costs 25 on May 14, 2026 now', 'التكلفة 25 في 14 أيار 2026 الآن', 'EN', 'AR')).toEqual([]);
    const [issue] = qa('It costs 149.90 today', 'التكلفة ١٤٨٫٩٠ اليوم', 'EN', 'AR');
    expect(issue.suggestedFix).toBe('التكلفة ١٤٩٫٩٠ اليوم');
  });

  it('may hold direction marks and joiners, other text may not', () => {
    expect(qa('Open Hermes now', 'افتح \u200FHermes\u200F الآن', 'EN', 'AR')).toEqual([]);
    expect(qa('Open Hermes now', 'Hermes\u200F uygulamasını aç', 'EN', 'TR')).toMatchObject([
      { category: 'whitespace_unicode' },
    ]);
  });
});

describe('direction', () => {
  it('comes from the language', () => {
    expect([textDir('AR'), textDir('ar'), textDir('az-AZ'), textDir(undefined)]).toEqual([
      'rtl',
      'rtl',
      'ltr',
      'auto',
    ]);
  });

  it('is turned in Word, in schema order and with bold kept', async () => {
    const doc = await translate(
      'a.docx',
      'word/document.xml',
      word(
        `<w:p><w:pPr><w:keepNext/><w:jc w:val="both"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/><w:lang w:val="en-US"/></w:rPr><w:t>Title</w:t></w:r></w:p>` +
          `<w:p><w:r><w:t>Stays</w:t></w:r></w:p>`
      ),
      ['عنوان'],
      'EN',
      'AR'
    );
    const [first, second] = Array.from(doc.getElementsByTagNameNS(WORD, 'p'));
    expect(names(first.getElementsByTagNameNS(WORD, 'pPr')[0])).toEqual(['keepNext', 'bidi', 'jc']);
    expect(names(first.getElementsByTagNameNS(WORD, 'rPr')[0])).toEqual([
      'b', 'bCs', 'sz', 'szCs', 'rtl', 'lang',
    ]);
    expect(first.getElementsByTagNameNS(WORD, 'szCs')[0].getAttributeNS(WORD, 'val')).toBe('28');
    // Not translated: the English text is left as it was
    expect(second.getElementsByTagNameNS(WORD, 'bidi')).toHaveLength(0);
  });

  it('is turned back when Arabic is the source', async () => {
    const doc = await translate(
      'a.docx',
      'word/document.xml',
      word(
        `<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:rPr><w:rtl/></w:rPr><w:t>عنوان</w:t></w:r></w:p>`
      ),
      ['Başlık'],
      'AR',
      'TR'
    );
    expect(doc.getElementsByTagNameNS(WORD, 'bidi')).toHaveLength(0);
    expect(doc.getElementsByTagNameNS(WORD, 'rtl')).toHaveLength(0);
  });

  it('is turned in PowerPoint together with the alignment', async () => {
    const slide = (pPr: string, text: string) =>
      `<p:sld xmlns:a="${DRAWING}" xmlns:p="urn:p"><a:p>${pPr}<a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`;
    const pPrOf = async (pPr: string, target: string, from: LanguageCode, to: LanguageCode) => {
      const doc = await translate('a.pptx', 'ppt/slides/slide1.xml', slide(pPr, 'Text'), [target], from, to);
      const el = doc.getElementsByTagNameNS(DRAWING, 'p')[0].children[0];
      return [el.localName, el.getAttribute('rtl'), el.getAttribute('algn')];
    };
    expect(await pPrOf('', 'نص', 'EN', 'AR')).toEqual(['pPr', '1', 'r']);
    expect(await pPrOf('<a:pPr algn="ctr"/>', 'نص', 'EN', 'AR')).toEqual(['pPr', '1', 'ctr']);
    expect(await pPrOf('<a:pPr algn="r" rtl="1"/>', 'Metin', 'AR', 'TR')).toEqual(['pPr', '0', 'l']);
  });
});
