// @vitest-environment jsdom
import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project, Segment } from '../../types/qa';

interface CapturedExport {
  filename: string;
  content: string | Blob | Uint8Array;
  mimeType: string;
}

const capturedExports: CapturedExport[] = [];

vi.mock('../downloadUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../downloadUtils')>();
  return {
    ...actual,
    saveExportedFile: vi.fn(
      async (
        filename: string,
        content: string | Blob | Uint8Array,
        mimeType: string
      ) => {
        capturedExports.push({ filename, content, mimeType });
        return { saved: true, savedPath: filename };
      }
    ),
  };
});

import {
  countUntranslatedSegments,
  exportOriginalFormat,
  importTranslationFile,
  type ImportedProjectPayload,
} from '../fileFormats';

const WORD_NS =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function makeProject(
  imported: ImportedProjectPayload,
  segments: Segment[]
): Project {
  return {
    id: 'roundtrip-proj-1',
    name: imported.projectName,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: {},
    importedFile: imported.importedFile,
    structuredSegments: segments,
    updatedAt: Date.now(),
  };
}

function makeTextFile(
  content: string,
  name: string,
  type = 'application/xml'
): File {
  const file = new File([content], name, { type });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', {
      value: async () => content,
    });
  }
  return file;
}

function makeBinaryFile(bytes: Uint8Array, name: string, type: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const arrayBuffer = copy.buffer;
  const file = new File([arrayBuffer], name, { type });
  if (typeof file.arrayBuffer !== 'function') {
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => arrayBuffer,
    });
  }
  return file;
}

async function createRichDocxBytes(
  documentXml: string,
  extraParts: Record<string, string> = {}
): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file('word/document.xml', documentXml);
  for (const [path, xml] of Object.entries(extraParts)) {
    zip.file(path, xml);
  }
  return zip.generateAsync({ type: 'uint8array' });
}

describe('Faz 1C — Round-trip data safety & ugly-file regression tests', () => {
  beforeEach(() => {
    capturedExports.length = 0;
  });

  it('preserves DOCX footnotes, endnotes, bookmarks, comments, fields, drawings, hyperlinks, and footnotes.xml/endnotes.xml', async () => {
    const footnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="${WORD_NS}">
  <w:footnote w:id="1"><w:p><w:r><w:t>Original footnote body text.</w:t></w:r></w:p></w:footnote>
</w:footnotes>`;
    const endnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:endnotes xmlns:w="${WORD_NS}">
  <w:endnote w:id="2"><w:p><w:r><w:t>Original endnote body text.</w:t></w:r></w:p></w:endnote>
</w:endnotes>`;

    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="left"/></w:pPr>
      <w:bookmarkStart w:id="0" w:name="_RefFootnote"/>
      <w:r><w:t>See the annual financial report.</w:t></w:r>
      <w:r>
        <w:rPr>
          <w:rStyle w:val="FootnoteReference"/>
          <w:vertAlign w:val="superscript"/>
        </w:rPr>
        <w:footnoteReference w:id="1"/>
      </w:r>
      <w:bookmarkEnd w:id="0"/>
    </w:p>
    <w:p>
      <w:commentRangeStart w:id="10"/>
      <w:r>
        <w:t>Clause with mixed endnote and drawing.</w:t>
        <w:endnoteReference w:id="2"/>
        <w:drawing/>
      </w:r>
      <w:r><w:fldChar w:fldCharType="begin"/></w:r>
      <w:r><w:instrText> PAGE </w:instrText></w:r>
      <w:r><w:fldChar w:fldCharType="end"/></w:r>
      <w:commentRangeEnd w:id="10"/>
      <w:r><w:commentReference w:id="10"/></w:r>
    </w:p>
    <w:p>
      <w:hyperlink r:id="rId5">
        <w:r><w:t>Visit Hermes Docs</w:t></w:r>
      </w:hyperlink>
    </w:p>
  </w:body>
</w:document>`;

    const docxBytes = await createRichDocxBytes(docXml, {
      'word/footnotes.xml': footnotesXml,
      'word/endnotes.xml': endnotesXml,
    });
    const docxFile = makeBinaryFile(
      docxBytes,
      'rapor-dipnotlu.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );

    const imported = await importTranslationFile(docxFile);
    expect(imported.segments).toHaveLength(5);
    expect(imported.segments[0].source).toBe(
      'See the annual financial report.[fn1]'
    );
    expect(imported.segments[1].source).toBe(
      'Clause with mixed endnote and drawing.[en1]'
    );
    expect(imported.segments[2].source).toBe('Visit Hermes Docs');
    expect(imported.segments[3].source).toBe('Original footnote body text.');
    expect(imported.segments[3].meta?.docxPartPath).toBe('word/footnotes.xml');
    expect(imported.segments[4].source).toBe('Original endnote body text.');
    expect(imported.segments[4].meta?.docxPartPath).toBe('word/endnotes.xml');

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'Yıllık mali raporu inceleyin.[fn1]' },
      {
        ...imported.segments[1],
        target: 'Sonnot ve çizim içeren madde.[en1]',
      },
      { ...imported.segments[2], target: 'Hermes Belgelerini Ziyaret Edin' },
      { ...imported.segments[3], target: 'Çevrilmiş dipnot gövde metni.' },
      { ...imported.segments[4], target: 'Çevrilmiş sonnot gövde metni.' },
    ];

    const res = await exportOriginalFormat(
      makeProject(imported, translated),
      translated,
      { emptySegmentPolicy: 'keep-empty' }
    );
    expect(res.saved).toBe(true);

    const outZip = await JSZip.loadAsync(
      capturedExports[0].content as Uint8Array
    );
    // word/footnotes.xml and word/endnotes.xml are updated with translated bodies while preserving structure
    const outFootnotesXml = await outZip
      .file('word/footnotes.xml')
      ?.async('string');
    const outEndnotesXml = await outZip
      .file('word/endnotes.xml')
      ?.async('string');
    expect(outFootnotesXml).toContain('Çevrilmiş dipnot gövde metni.');
    expect(outEndnotesXml).toContain('Çevrilmiş sonnot gövde metni.');

    const outDocXml = await outZip.file('word/document.xml')?.async('string');
    expect(outDocXml).toBeDefined();
    const parsedDoc = new DOMParser().parseFromString(
      outDocXml!,
      'application/xml'
    );
    expect(parsedDoc.querySelector('parsererror')).toBeNull();

    const paragraphs = Array.from(parsedDoc.getElementsByTagNameNS(WORD_NS, 'p'));
    expect(paragraphs).toHaveLength(3);

    // Paragraph 1: translated text + preserved footnoteReference (with superscript rPr) + bookmarks
    const p0Text = Array.from(paragraphs[0].getElementsByTagNameNS(WORD_NS, 't'))
      .map((t) => t.textContent ?? '')
      .join('');
    expect(p0Text).toBe('Yıllık mali raporu inceleyin.');
    const fnRefs = paragraphs[0].getElementsByTagNameNS(
      WORD_NS,
      'footnoteReference'
    );
    expect(fnRefs).toHaveLength(1);
    expect(fnRefs[0].getAttributeNS(WORD_NS, 'id') || fnRefs[0].getAttribute('w:id')).toBe(
      '1'
    );
    const fnRun = fnRefs[0].parentElement!;
    expect(fnRun.getElementsByTagNameNS(WORD_NS, 'vertAlign')).toHaveLength(1);
    expect(paragraphs[0].getElementsByTagNameNS(WORD_NS, 'bookmarkStart')).toHaveLength(1);
    expect(paragraphs[0].getElementsByTagNameNS(WORD_NS, 'bookmarkEnd')).toHaveLength(1);

    // Paragraph 2: translated text + preserved endnoteReference, drawing, fldChar, instrText, comments
    const p1Text = Array.from(paragraphs[1].getElementsByTagNameNS(WORD_NS, 't'))
      .map((t) => t.textContent ?? '')
      .join('');
    expect(p1Text).toBe('Sonnot ve çizim içeren madde.');
    expect(paragraphs[1].getElementsByTagNameNS(WORD_NS, 'endnoteReference')).toHaveLength(1);
    expect(paragraphs[1].getElementsByTagNameNS(WORD_NS, 'drawing')).toHaveLength(1);
    expect(paragraphs[1].getElementsByTagNameNS(WORD_NS, 'fldChar')).toHaveLength(2);
    expect(paragraphs[1].getElementsByTagNameNS(WORD_NS, 'instrText')).toHaveLength(1);
    expect(paragraphs[1].getElementsByTagNameNS(WORD_NS, 'commentRangeStart')).toHaveLength(1);
    expect(paragraphs[1].getElementsByTagNameNS(WORD_NS, 'commentRangeEnd')).toHaveLength(1);
    expect(paragraphs[1].getElementsByTagNameNS(WORD_NS, 'commentReference')).toHaveLength(1);

    // Paragraph 3: <w:hyperlink> preserved with r:id and translated text inside
    const hyperlinks = paragraphs[2].getElementsByTagNameNS(WORD_NS, 'hyperlink');
    expect(hyperlinks).toHaveLength(1);
    expect(
      hyperlinks[0].getAttributeNS(REL_NS, 'id') ||
        hyperlinks[0].getAttribute('r:id')
    ).toBe('rId5');
    const linkText = Array.from(
      hyperlinks[0].getElementsByTagNameNS(WORD_NS, 't')
    )
      .map((t) => t.textContent ?? '')
      .join('');
    expect(linkText).toBe('Hermes Belgelerini Ziyaret Edin');
  });

  it('round-trips DOCX tables preserving rows, cells, and translated cell paragraphs', async () => {
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p><w:r><w:t>Pricing Summary</w:t></w:r></w:p>
    <w:tbl>
      <w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Description</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Translation</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Quality assurance review</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`;

    const docxBytes = await createRichDocxBytes(docXml);
    const imported = await importTranslationFile(
      makeBinaryFile(
        docxBytes,
        'tablo.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    );

    expect(imported.segments.map((s) => s.source)).toEqual([
      'Pricing Summary',
      'Item',
      'Description',
      'Translation',
      'Quality assurance review',
    ]);

    const targets = [
      'Fiyat Özeti',
      'Kalem',
      'Açıklama',
      'Çeviri',
      'Kalite kontrol incelemesi',
    ];
    const translated = imported.segments.map((s, idx) => ({
      ...s,
      target: targets[idx],
    }));

    const res = await exportOriginalFormat(
      makeProject(imported, translated),
      translated,
      { emptySegmentPolicy: 'keep-empty' }
    );
    expect(res.saved).toBe(true);

    const outBytes = capturedExports[0].content as Uint8Array;
    const outZip = await JSZip.loadAsync(outBytes);
    const outXml = await outZip.file('word/document.xml')?.async('string');
    const parsedDoc = new DOMParser().parseFromString(outXml!, 'application/xml');
    expect(parsedDoc.querySelector('parsererror')).toBeNull();
    expect(parsedDoc.getElementsByTagNameNS(WORD_NS, 'tbl')).toHaveLength(1);
    expect(parsedDoc.getElementsByTagNameNS(WORD_NS, 'tr')).toHaveLength(2);
    expect(parsedDoc.getElementsByTagNameNS(WORD_NS, 'tc')).toHaveLength(4);

    // Re-import exported DOCX to confirm exact cell text round-trip
    const reimported = await importTranslationFile(
      makeBinaryFile(
        outBytes,
        'tablo-ceviri.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    );
    expect(reimported.segments.map((s) => s.source)).toEqual(targets);
  });

  it('round-trips XLIFF 1.2 inline tags (<g>, <x/>, <ph>) as real XML nodes both untouched and translated, with graceful broken-XML fallback', async () => {
    const rawXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="app.tsx" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="save_hint">
        <source>Click <g id="1" ctype="bold">Save</g> to continue<x id="2" ctype="lb"/></source>
        <target>Devam etmek için <g id="1" ctype="bold">Kaydet</g>e tıklayın<x id="2" ctype="lb"/></target>
      </trans-unit>
      <trans-unit id="count_hint">
        <source>Total: <ph id="3">{count}</ph> items</source>
        <target>Toplam: <ph id="3">{count}</ph> öğe</target>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff, 'inline-tags.xlf')
    );

    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].source).toBe(
      'Click <g id="1" ctype="bold">Save</g> to continue<x id="2" ctype="lb"/>'
    );
    expect(imported.segments[0].target).toBe(
      'Devam etmek için <g id="1" ctype="bold">Kaydet</g>e tıklayın<x id="2" ctype="lb"/>'
    );
    expect(imported.segments[1].target).toBe('Toplam: <ph id="3">{count}</ph> öğe');

    // 1. Untouched import -> export preserves exact XML nodes (NOT escaped &lt;g&gt;)
    const untouchedRes = await exportOriginalFormat(
      makeProject(imported, imported.segments),
      imported.segments,
      { emptySegmentPolicy: 'keep-empty' }
    );
    expect(untouchedRes.saved).toBe(true);
    expect(untouchedRes.warnings).toBeUndefined();

    const untouchedXml = capturedExports[0].content as string;
    expect(untouchedXml).not.toContain('&lt;g');
    expect(untouchedXml).not.toContain('&lt;x');
    expect(untouchedXml).not.toContain('xmlns=""');

    const untouchedDoc = new DOMParser().parseFromString(
      untouchedXml,
      'application/xml'
    );
    expect(untouchedDoc.querySelector('parsererror')).toBeNull();
    const targets0 = Array.from(untouchedDoc.getElementsByTagNameNS('*', 'target'));
    expect(targets0).toHaveLength(2);
    const gNode = targets0[0].getElementsByTagNameNS('*', 'g')[0];
    const xNode = targets0[0].getElementsByTagNameNS('*', 'x')[0];
    expect(gNode).toBeDefined();
    expect(gNode.getAttribute('id')).toBe('1');
    expect(gNode.getAttribute('ctype')).toBe('bold');
    expect(gNode.textContent).toBe('Kaydet');
    expect(xNode).toBeDefined();
    expect(xNode.getAttribute('id')).toBe('2');
    expect(xNode.getAttribute('ctype')).toBe('lb');

    // 2. Translated target with edited text inside <g> & raw ampersand remains valid XML nodes
    capturedExports.length = 0;
    const translatedSegs: Segment[] = [
      {
        ...imported.segments[0],
        target:
          'İlerlemek için <g id="1" ctype="bold">Kaydet & Çık</g> düğmesine basın<x id="2" ctype="lb"/>',
      },
      imported.segments[1],
    ];
    await exportOriginalFormat(
      makeProject(imported, translatedSegs),
      translatedSegs,
      { emptySegmentPolicy: 'keep-empty' }
    );
    const translatedXml = capturedExports[0].content as string;
    const translatedDoc = new DOMParser().parseFromString(
      translatedXml,
      'application/xml'
    );
    expect(translatedDoc.querySelector('parsererror')).toBeNull();
    const t0 = translatedDoc.getElementsByTagNameNS('*', 'target')[0];
    expect(t0.getElementsByTagNameNS('*', 'g')[0].textContent).toBe(
      'Kaydet & Çık'
    );
    expect(t0.getElementsByTagNameNS('*', 'x')[0].getAttribute('id')).toBe('2');

    // 3. Broken XML tag falls back safely to plain text with warning instead of crashing
    capturedExports.length = 0;
    const brokenSegs: Segment[] = [
      {
        ...imported.segments[0],
        target: 'Devam etmek için <g id="1">Kaydet</x> bozuk etiket',
      },
      imported.segments[1],
    ];
    const brokenRes = await exportOriginalFormat(
      makeProject(imported, brokenSegs),
      brokenSegs,
      { emptySegmentPolicy: 'keep-empty' }
    );
    expect(brokenRes.saved).toBe(true);
    expect(brokenRes.warnings?.length).toBeGreaterThan(0);
    const brokenXml = capturedExports[0].content as string;
    const brokenDoc = new DOMParser().parseFromString(
      brokenXml,
      'application/xml'
    );
    expect(brokenDoc.querySelector('parsererror')).toBeNull();
  });

  it('honors emptySegmentPolicy keep-empty vs fallback-source on XLIFF (and counts untranslated segments)', async () => {
    const rawXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="strings.ts" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="u1">
        <source>Hello world</source>
      </trans-unit>
      <trans-unit id="u2">
        <source>Pending <g id="1">English</g> sentence</source>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff, 'partial.xlf')
    );

    const partialSegments: Segment[] = [
      { ...imported.segments[0], target: 'Merhaba dünya' },
      { ...imported.segments[1], target: '' },
    ];

    expect(countUntranslatedSegments(partialSegments)).toBe(1);

    // 1. keep-empty: untranslated <target> MUST stay empty with state="new" (no English source copied)
    await exportOriginalFormat(
      makeProject(imported, partialSegments),
      partialSegments,
      { emptySegmentPolicy: 'keep-empty' }
    );
    const keepEmptyXml = capturedExports[0].content as string;
    const keepEmptyDoc = new DOMParser().parseFromString(
      keepEmptyXml,
      'application/xml'
    );
    const keepTargets = Array.from(
      keepEmptyDoc.getElementsByTagNameNS('*', 'target')
    );
    expect(keepTargets).toHaveLength(2);
    expect(keepTargets[0].textContent).toBe('Merhaba dünya');
    expect(keepTargets[1].textContent).toBe('');
    expect(keepTargets[1].childNodes.length).toBe(0);
    expect(keepTargets[1].getAttribute('state')).toBe('new');

    // 2. fallback-source: untranslated <target> copies source including its <g id="1"> XML node
    capturedExports.length = 0;
    await exportOriginalFormat(
      makeProject(imported, partialSegments),
      partialSegments,
      { emptySegmentPolicy: 'fallback-source' }
    );
    const fallbackXml = capturedExports[0].content as string;
    const fallbackDoc = new DOMParser().parseFromString(
      fallbackXml,
      'application/xml'
    );
    const fallbackTargets = Array.from(
      fallbackDoc.getElementsByTagNameNS('*', 'target')
    );
    expect(fallbackTargets).toHaveLength(2);
    expect(fallbackTargets[0].textContent).toBe('Merhaba dünya');
    expect(fallbackTargets[1].textContent).toBe('Pending English sentence');
    expect(fallbackTargets[1].getElementsByTagNameNS('*', 'g')).toHaveLength(1);
    expect(
      fallbackTargets[1].getElementsByTagNameNS('*', 'g')[0].getAttribute('id')
    ).toBe('1');
  });

  it('round-trips XLIFF 2.0 inline tags (<pc>, <sc/>, <ec/>) and honors keep-empty state="initial"', async () => {
    const rawXliff20 = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="2.0" xmlns="urn:oasis:names:tc:xliff:document:2.0" srcLang="en" trgLang="tr">
  <file id="f1">
    <unit id="u1">
      <segment>
        <source>Press <pc id="1">Save</pc> or <sc id="2"/>cancel<ec startRef="2"/></source>
      </segment>
    </unit>
    <unit id="u2">
      <segment>
        <source>Untranslated line</source>
      </segment>
    </unit>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff20, 'v2-inline.xliff')
    );

    expect(imported.segments[0].source).toBe(
      'Press <pc id="1">Save</pc> or <sc id="2"/>cancel<ec startRef="2"/>'
    );

    const edited: Segment[] = [
      {
        ...imported.segments[0],
        target:
          '<pc id="1">Kaydet</pc> düğmesine basın veya <sc id="2"/>iptal edin<ec startRef="2"/>',
      },
      { ...imported.segments[1], target: '' },
    ];

    await exportOriginalFormat(makeProject(imported, edited), edited, {
      emptySegmentPolicy: 'keep-empty',
    });

    const outXml = capturedExports[0].content as string;
    expect(outXml).not.toContain('&lt;pc');
    expect(outXml).not.toContain('xmlns=""');

    const doc = new DOMParser().parseFromString(outXml, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const segEls = Array.from(doc.getElementsByTagNameNS('*', 'segment'));
    expect(segEls).toHaveLength(2);

    const tgt0 = segEls[0].getElementsByTagNameNS('*', 'target')[0];
    expect(tgt0.getElementsByTagNameNS('*', 'pc')[0].textContent).toBe('Kaydet');
    expect(tgt0.getElementsByTagNameNS('*', 'sc')[0].getAttribute('id')).toBe('2');
    expect(tgt0.getElementsByTagNameNS('*', 'ec')[0].getAttribute('startRef')).toBe('2');

    const tgt1 = segEls[1].getElementsByTagNameNS('*', 'target')[0];
    expect(tgt1.textContent).toBe('');
    expect(segEls[1].getAttribute('state')).toBe('initial');
  });

  it('preserves escaped XML entities (&lt;b&gt;, &amp;) and CDATA in standard .xliff without injecting real DOM tags', async () => {
    const rawXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="docs.ts" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="u_esc">
        <source>Use &lt;b&gt; tag &amp; entities</source>
      </trans-unit>
      <trans-unit id="u_cdata">
        <source><![CDATA[Click <here>]]></source>
      </trans-unit>
      <trans-unit id="u_mixed">
        <source>Type &lt;b&gt; inside <g id="1">Editor</g></source>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(rawXliff, 'escaped-entities.xliff')
    );

    expect(imported.segments).toHaveLength(3);
    expect(imported.segments[0].source).toBe('Use &lt;b&gt; tag &amp; entities');
    expect(imported.segments[1].source).toBe('<![CDATA[Click <here>]]>');
    expect(imported.segments[2].source).toBe(
      'Type &lt;b&gt; inside <g id="1">Editor</g>'
    );

    const translated: Segment[] = [
      {
        ...imported.segments[0],
        target: '&lt;b&gt; etiketini &amp; varlıkları kullanın',
      },
      {
        ...imported.segments[1],
        target: '<![CDATA[<buraya> tıklayın]]>',
      },
      {
        ...imported.segments[2],
        target: '<g id="1">Editör</g> içinde &lt;b&gt; yazın',
      },
    ];

    const res = await exportOriginalFormat(
      makeProject(imported, translated),
      translated,
      { emptySegmentPolicy: 'keep-empty' }
    );
    expect(res.saved).toBe(true);
    expect(res.warnings).toBeUndefined();

    const outXml = capturedExports[0].content as string;
    const doc = new DOMParser().parseFromString(outXml, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();

    const targets = Array.from(doc.getElementsByTagNameNS('*', 'target'));
    expect(targets).toHaveLength(3);

    // 1. Escaped &lt;b&gt; MUST stay literal text ("<b> etiketini & varlıkları kullanın"), NOT a real <b> element!
    expect(targets[0].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(targets[0].textContent).toBe('<b> etiketini & varlıkları kullanın');

    // 2. CDATA with unclosed <buraya> MUST round-trip cleanly without parsererror fallback
    expect(targets[1].getElementsByTagNameNS('*', 'buraya')).toHaveLength(0);
    expect(targets[1].textContent).toBe('<buraya> tıklayın');

    // 3. Mixed segment keeps real <g id="1"> element while keeping &lt;b&gt; as literal text
    expect(targets[2].getElementsByTagNameNS('*', 'g')).toHaveLength(1);
    expect(targets[2].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(targets[2].textContent).toBe('Editör içinde <b> yazın');
  });
});
