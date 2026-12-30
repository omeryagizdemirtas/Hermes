// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { importTranslationFile } from '../fileFormats';
import { groupIntoParagraphs, readingParts } from '../documentFlow';
import {
  alignmentProblem,
  rowsFromBilingualFile,
  stripMarkup,
  unitsFromFile,
  unitsFromText,
} from '../referenceDocs';

const MD = '# Title\n\nFirst sentence. Second `code` sentence.\n\n- Item one.\n';

const tmx = (a: string, b: string) =>
  new File(
    [
      `<?xml version="1.0"?><tmx version="1.4"><header srclang="${a}"/><body><tu>
       <tuv xml:lang="${a}"><seg>one</seg></tuv><tuv xml:lang="${b}"><seg>two</seg></tuv>
       </tu></body></tmx>`,
    ],
    'm.tmx'
  );

describe('reading reference documents', () => {
  it('removes markup but keeps variables', () => {
    expect(stripMarkup('Open <g id="1">the</g> [1]door[/1]<x id="2"/> {0} %s')).toBe(
      'Open the door {0} %s'
    );
  });

  it('splits pasted text into sentences and marks paragraphs', () => {
    expect(unitsFromText('Bir cümle. İki cümle.\n\nÜçüncü.', 'TR')).toEqual([
      { text: 'Bir cümle.', startsParagraph: true },
      { text: 'İki cümle.', startsParagraph: false },
      { text: 'Üçüncü.', startsParagraph: true },
    ]);
  });

  it('keeps Markdown paragraphs and inline code', async () => {
    expect(await unitsFromFile(new File([MD], 'a.md'), 'EN')).toEqual([
      { text: 'Title', startsParagraph: true },
      { text: 'First sentence.', startsParagraph: true },
      { text: 'Second code sentence.', startsParagraph: false },
      { text: 'Item one.', startsParagraph: true },
    ]);
  });

  it('keeps every subtitle as one unit', async () => {
    const srt = '1\n00:00:01,000 --> 00:00:02,000\nHi. You\nthere.\n\n2\n00:00:03,000 --> 00:00:04,000\nBye.\n';
    const units = await unitsFromFile(new File([srt], 'a.srt'), 'EN');
    expect(units.map((u) => u.text)).toEqual(['Hi. You there.', 'Bye.']);
  });

  it('turns a bilingual file to the wanted direction or refuses it', async () => {
    const row = async (a: string, b: string) => {
      const [{ source, target }] = await rowsFromBilingualFile(tmx(a, b), 'EN', 'TR');
      return [source, target];
    };
    expect(await row('en-US', 'tr-TR')).toEqual(['one', 'two']);
    expect(await row('tr', 'en')).toEqual(['two', 'one']);
    await expect(row('de', 'tr')).rejects.toThrow('DE → TR');
    await expect(unitsFromFile(new File(['x'], 'a.pdf'), 'EN')).rejects.toThrow('a.pdf');
  });

  it('refuses texts that would exhaust the memory', () => {
    const units = (n: number) =>
      Array.from({ length: n }, () => ({ text: 'x', startsParagraph: true }));
    expect(alignmentProblem(units(3000), units(3000))).toBeNull();
    expect(alignmentProblem(units(20_000), units(10))).toContain('Bölüm bölüm');
    expect(alignmentProblem([], units(1))).toContain('Kaynak');
  });
});

describe('Son Okuma document flow', () => {
  it('puts Markdown sentences of one line into one paragraph', async () => {
    const { segments, importedFile } = await importTranslationFile(new File([MD], 'a.md'));
    const sizes = groupIntoParagraphs(segments, importedFile.mdTemplate).map((p) => p.length);
    expect(sizes).toEqual([1, 2, 1]);
  });

  it('hides formatting, keeps variables and the place of each part', () => {
    expect(readingParts('<b>Merhaba</b> {name}')).toEqual([
      { text: 'Merhaba', start: 3, isTag: false },
      { text: ' ', start: 14, isTag: false },
      { text: '{name}', start: 15, isTag: true },
    ]);
  });
});
