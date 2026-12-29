// @vitest-environment jsdom
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import type { Project, Segment } from '../../types/qa';

const captured = vi.hoisted(() => ({ content: null as unknown }));
vi.mock('../downloadUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../downloadUtils')>()),
  saveExportedFile: async (_name: string, content: unknown) => {
    captured.content = content;
    return { saved: true };
  },
}));

import { exportOriginalFormat, importTranslationFile } from '../fileFormats';
import {
  canMergeWithNext,
  mergeSegments,
  splitSegmentAt,
} from '../segmentSplitMerge';

type Edit = (segments: Segment[]) => Segment[];

function makeFile(content: string | Uint8Array, name: string): File {
  const bytes =
    typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const file = new File([bytes as BlobPart], name);
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => bytes.slice().buffer,
  });
  Object.defineProperty(file, 'text', {
    value: async () => new TextDecoder().decode(bytes),
  });
  return file;
}

async function roundTrip(file: File, edit: Edit): Promise<Segment[]> {
  const imported = await importTranslationFile(file);
  await exportOriginalFormat(
    { id: 'x', importedFile: imported.importedFile } as Project,
    edit(imported.segments)
  );
  return imported.segments;
}

async function roundTripZip(
  name: string,
  part: string,
  xml: string,
  edit: Edit
) {
  const zip = new JSZip();
  zip.file(part, xml);
  const segments = await roundTrip(
    makeFile(await zip.generateAsync({ type: 'uint8array' }), name),
    edit
  );
  const out = await JSZip.loadAsync(captured.content as Uint8Array);
  const doc = new DOMParser().parseFromString(
    await out.file(part)!.async('string'),
    'application/xml'
  );
  expect(doc.querySelector('parsererror')).toBeNull();
  return { segments, doc };
}

const setTargets =
  (...targets: string[]): Edit =>
  (segs) =>
    segs.map((s, i) => ({ ...s, target: targets[i] ?? '' }));

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const docx = (paragraphs: string[], edit: Edit) =>
  roundTripZip(
    'a.docx',
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"><w:body>${paragraphs
      .map((p) => `<w:p>${p}</w:p>`)
      .join('')}</w:body></w:document>`,
    edit
  );
const run = (text: string) =>
  `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const link = (text: string, id: string) =>
  `<w:hyperlink r:id="${id}">${run(text)}</w:hyperlink>`;
const note = (id: string) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`;
const links = (doc: Document) =>
  Array.from(doc.getElementsByTagName('w:hyperlink')).map((h) => [
    h.getAttribute('r:id'),
    h.textContent,
  ]);
/** Text with page breaks as "|" in document order. */
const layout = (doc: Document) =>
  Array.from(doc.querySelectorAll('*'))
    .map((el) =>
      el.localName === 't'
        ? el.textContent
        : el.localName === 'br' && el.getAttribute('w:type') === 'page'
          ? '|'
          : ''
    )
    .join('');

describe('DOCX page breaks', () => {
  const br = '<w:br w:type="page"/>';
  it.each([
    ['own run, trailing', `${run('Hello')}<w:r>${br}</w:r>`, 'Merhaba|'],
    ['own run, leading', `<w:r>${br}</w:r>${run('Hello')}`, '|Merhaba'],
    ['same run, trailing', `<w:r><w:t>Hello</w:t>${br}</w:r>`, 'Merhaba|'],
    ['same run, leading', `<w:r>${br}<w:t>Hello</w:t></w:r>`, '|Merhaba'],
  ])('survive export: %s', async (_n, paragraph, expected) => {
    const { segments, doc } = await docx([paragraph], setTargets('Merhaba'));
    expect(segments[0].source).toBe('Hello');
    expect(layout(doc)).toBe(expected);
  });
});

describe('DOCX page break between words', () => {
  it('does not glue the words together', async () => {
    const { segments, doc } = await docx(
      ['<w:r><w:t>One</w:t><w:br w:type="page"/><w:t>Two</w:t></w:r>'],
      setTargets('Bir İki')
    );
    expect(segments[0].source).toBe('One Two');
    expect(layout(doc)).toBe('Bir İki|');
  });
});

describe('DOCX paragraph merge', () => {
  const p = (t: string, id: string) => run(`${t} `) + link(`link${id}`, id);

  it('keeps every hyperlink', async () => {
    const { doc } = await docx([p('A', 'r1'), p('B', 'r2')], (s) =>
      mergeSegments(s, 0, 'docx')
    );
    expect(links(doc)).toEqual([
      ['r1', 'linkr1'],
      ['r2', 'linkr2'],
    ]);
  });

  it('keeps hyperlinks when three paragraphs are merged', async () => {
    const { doc } = await docx(
      [p('A', 'r1'), p('B', 'r2'), p('C', 'r3')],
      (s) => mergeSegments(mergeSegments(s, 0, 'docx'), 0, 'docx')
    );
    expect(links(doc).map(([id]) => id)).toEqual(['r1', 'r2', 'r3']);
  });

  it('keeps footnote references', async () => {
    const { doc } = await docx(
      [run('One') + note('1'), run('Two') + note('2')],
      (s) => mergeSegments(s, 0, 'docx')
    );
    expect(
      Array.from(doc.getElementsByTagName('w:footnoteReference')).map((n) =>
        n.getAttribute('w:id')
      )
    ).toEqual(['1', '2']);
  });

  it('does not mix up a link when the other paragraph is one single link', async () => {
    const { doc } = await docx([p('A', 'r1'), link('whole', 'r2')], (s) =>
      mergeSegments(s, 0, 'docx')
    );
    expect(links(doc)[0]).toEqual(['r1', 'linkr1']);
    expect(layout(doc)).toContain('whole');
  });
});

describe('XLIFF', () => {
  const xliff = (body: string) =>
    makeFile(
      `<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2"><file source-language="en" target-language="tr"><body>${body}</body></file></xliff>`,
      'a.xlf'
    );

  it('does not treat an alt-trans suggestion as the translation', async () => {
    const segs = await roundTrip(
      xliff(
        '<trans-unit id="1"><source>Save</source><alt-trans><target>OLD</target></alt-trans></trans-unit>'
      ),
      setTargets('Kaydet')
    );
    expect(segs[0].target).toBe('');
    const doc = new DOMParser().parseFromString(
      String(captured.content),
      'application/xml'
    );
    const unit = doc.getElementsByTagName('trans-unit')[0];
    const own = Array.from(unit.children).find((c) => c.localName === 'target');
    expect(own?.textContent).toBe('Kaydet');
    expect(unit.querySelector('alt-trans > target')?.textContent).toBe('OLD');
  });

  it('skips translate="no", including inherited, but honors an override', async () => {
    const unit = (id: string, attr = '') =>
      `<trans-unit id="${id}" ${attr}><source>S${id}</source><target>T${id}</target></trans-unit>`;
    const segs = await roundTrip(
      xliff(
        `${unit('1')}${unit('2', 'translate="no"')}<group translate="no">${unit('3')}${unit('4', 'translate="yes"')}</group>`
      ),
      (s) => s.map((x) => ({ ...x, target: 'NEW' }))
    );
    expect(segs.map((s) => s.source)).toEqual(['S1', 'S4']);
    const out = String(captured.content);
    expect(out).toContain('T2');
    expect(out).toContain('T3');
  });
});

describe('legacy text encodings', () => {
  // "ağaç şı" in windows-1254
  const cp1254 = [0x61, 0xf0, 0x61, 0xe7, 0x20, 0xfe, 0xfd];
  const srtHead = [
    ...new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,000\n'),
  ];

  it.each([
    ['srt', new Uint8Array([...srtHead, ...cp1254])],
    ['txt', new Uint8Array(cp1254)],
  ])('reads windows-1254 .%s', async (ext, bytes) => {
    const { segments } = await importTranslationFile(makeFile(bytes, `a.${ext}`));
    expect(segments[0].source).toBe('ağaç şı');
  });

  it('still reads UTF-8 and UTF-16', async () => {
    const utf16 = new Uint8Array(
      new Uint16Array(Array.from('\uFEFFağaç', (c) => c.charCodeAt(0))).buffer
    );
    for (const f of [makeFile('ağaç', 'a.txt'), makeFile(utf16, 'a.txt')]) {
      const { segments } = await importTranslationFile(f);
      expect(segments[0].source).toBe('ağaç');
    }
  });
});

describe('PPTX run formatting', () => {
  const r = (text: string, attrs = '') =>
    `<a:r><a:rPr lang="en-US" ${attrs}/><a:t>${text}</a:t></a:r>`;
  const pptx = (paragraph: string, edit: Edit) =>
    roundTripZip(
      'a.pptx',
      'ppt/slides/slide1.xml',
      `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="urn:p"><a:p>${paragraph}</a:p></p:sld>`,
      edit
    );
  const runs = (doc: Document) =>
    Array.from(doc.getElementsByTagName('a:r')).map((el) => [
      el.textContent,
      el.getElementsByTagName('a:rPr')[0]?.getAttribute('b') === '1',
    ]);

  it('stays on the words it belongs to', async () => {
    const { segments, doc } = await pptx(
      r('Bold', 'b="1"') + r(' normal text'),
      setTargets('normal metin [1]Kalın[/1]')
    );
    expect(segments[0].source).toBe('[1]Bold[/1] normal text');
    expect(runs(doc)).toEqual([
      ['normal metin ', false],
      ['Kalın', true],
    ]);
  });

  it('adds no tags for uniform text split into proofing runs', async () => {
    const { segments } = await pptx(
      r('Hel', 'dirty="0"') + r('lo', 'err="1"'),
      setTargets('Merhaba')
    );
    expect(segments[0].source).toBe('Hello');
  });

  it('keeps literal citations', async () => {
    const { doc } = await pptx(
      r('See [1] in ') + r('book', 'b="1"'),
      (s) => s
    );
    expect(runs(doc)).toEqual([
      ['See [1] in ', false],
      ['book', true],
    ]);
  });

  it('keeps formatting when the segment is split inside a tag', async () => {
    const { doc } = await pptx(
      r('Very bold words', 'b="1"') + r(' and then much more normal text'),
      (s) => {
        const at = s[0].source.indexOf('bold');
        const filled = [{ ...s[0], target: s[0].source }];
        return splitSegmentAt(filled, 0, at, at);
      }
    );
    const text = runs(doc).map(([t]) => t).join('');
    expect(text).not.toMatch(/\[\/?\d+\]/);
    expect(text.replace(/\s+/g, ' ')).toBe(
      'Very bold words and then much more normal text'
    );
  });

  it('never merges different paragraphs of the same slide', async () => {
    await pptx(r('One') + '</a:p><a:p>' + r('Two'), (s) => {
      expect(s).toHaveLength(2);
      expect(canMergeWithNext(s, 0, 'pptx').canMerge).toBe(false);
      return s;
    });
  });
});

describe('agency XLIFF', () => {
  it.each(['sdlxliff', 'mqxliff'])(
    'skips translate="no" units: .%s',
    async (ext) => {
      const { segments } = await importTranslationFile(
        makeFile(
          '<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2"><file><body><trans-unit id="1"><source>Yes</source></trans-unit><trans-unit id="2" translate="no"><source>No</source></trans-unit></body></file></xliff>',
          'a.' + ext
        )
      );
      expect(segments.map((s) => s.source)).toEqual(['Yes']);
    }
  );
});
