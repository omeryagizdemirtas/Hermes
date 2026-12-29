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
  detectFileFormat,
  exportOriginalFormat,
  importTranslationFile,
  type ImportedProjectPayload,
} from '../fileFormats';
import { canMergeWithNext } from '../segmentSplitMerge';
import { matchesGlossaryTermInText } from '../turkishMorph';

const WORD_NS =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DRAWINGML_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PML_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';

function makeProject(
  imported: ImportedProjectPayload,
  segments: Segment[]
): Project {
  return {
    id: 'packet2a-proj-1',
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

describe('Paket 2A — DOCX deepening, PPTX/RESX round-trip, and Turkish morphology', () => {
  beforeEach(() => {
    capturedExports.length = 0;
  });

  it('round-trips DOCX header, footer, footnote, text box, content control, multiple hyperlinks, and mid-paragraph footnote order', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}">
  <w:body>
    <w:p>
      <w:r><w:t>Read the </w:t></w:r>
      <w:hyperlink r:id="rId10"><w:r><w:t>Terms of Service</w:t></w:r></w:hyperlink>
      <w:r><w:t> and </w:t></w:r>
      <w:hyperlink r:id="rId11"><w:r><w:t>Privacy Policy</w:t></w:r></w:hyperlink>
      <w:r><w:t>.</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Revenue grew 12%</w:t></w:r>
      <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>
      <w:r><w:t> in Q4.</w:t></w:r>
    </w:p>
    <w:p>
      <w:sdt>
        <w:sdtPr><w:alias w:val="StatusField"/></w:sdtPr>
        <w:sdtContent><w:r><w:t>Approved Document</w:t></w:r></w:sdtContent>
      </w:sdt>
    </w:p>
    <w:p>
      <w:r>
        <w:drawing>
          <w:txbxContent>
            <w:p><w:r><w:t>Callout Box Text</w:t></w:r></w:p>
          </w:txbxContent>
        </w:drawing>
      </w:r>
    </w:p>
  </w:body>
</w:document>`
    );
    zip.file(
      'word/header1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="${WORD_NS}">
  <w:p><w:r><w:t>Confidential Header</w:t></w:r></w:p>
</w:hdr>`
    );
    zip.file(
      'word/footer1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="${WORD_NS}">
  <w:p><w:r><w:t>Copyright Footer</w:t></w:r></w:p>
</w:ftr>`
    );
    zip.file(
      'word/footnotes.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="${WORD_NS}">
  <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
  <w:footnote w:id="1"><w:p><w:r><w:t>Audited Q4 figure.</w:t></w:r></w:p></w:footnote>
</w:footnotes>`
    );

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const imported = await importTranslationFile(
      makeBinaryFile(
        bytes,
        'deep-word.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    );

    expect(imported.segments.map((s) => s.source)).toEqual([
      'Read the [h1]Terms of Service[/h1] and [h2]Privacy Policy[/h2].',
      'Revenue grew 12%[fn1] in Q4.',
      'Approved Document',
      'Callout Box Text',
      'Confidential Header',
      'Copyright Footer',
      'Audited Q4 figure.',
    ]);
    expect(imported.segments.map((s) => s.meta?.docxPartPath)).toEqual([
      'word/document.xml',
      'word/document.xml',
      'word/document.xml',
      'word/document.xml',
      'word/header1.xml',
      'word/footer1.xml',
      'word/footnotes.xml',
    ]);

    // Merging across different DOCX parts is blocked
    expect(
      canMergeWithNext(imported.segments[3], imported.segments[4], 'docx')
    ).toMatchObject({ canMerge: false });

    // Translate (intentionally reordering hyperlinks [h2] before [h1] and moving [fn1]!)
    const targets = [
      'Lütfen [h2]Gizlilik Politikası[/h2] ve [h1]Hizmet Koşulları[/h1] metinlerini okuyun.',
      '4. çeyrekte gelir[fn1] %12 arttı.',
      'Onaylı Belge',
      'Bilgi Kutusu Metni',
      'Gizli Üst Bilgi',
      'Telif Alt Bilgisi',
      'Denetlenmiş 4. çeyrek verisi.',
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

    const outZip = await JSZip.loadAsync(
      capturedExports[0].content as Uint8Array
    );
    const parser = new DOMParser();

    // Check document.xml: reordered hyperlinks keep their original r:id targets
    const outDoc = parser.parseFromString(
      (await outZip.file('word/document.xml')!.async('string')),
      'application/xml'
    );
    const p0 = outDoc.getElementsByTagNameNS(WORD_NS, 'p')[0];
    const p0Links = Array.from(p0.getElementsByTagNameNS(WORD_NS, 'hyperlink'));
    expect(p0Links).toHaveLength(2);
    expect(
      p0Links[0].getAttributeNS(REL_NS, 'id') || p0Links[0].getAttribute('r:id')
    ).toBe('rId11');
    expect(p0Links[0].textContent).toBe('Gizlilik Politikası');
    expect(
      p0Links[1].getAttributeNS(REL_NS, 'id') || p0Links[1].getAttribute('r:id')
    ).toBe('rId10');
    expect(p0Links[1].textContent).toBe('Hizmet Koşulları');

    // Check mid-paragraph footnote reference order relative to text runs
    const p1 = outDoc.getElementsByTagNameNS(WORD_NS, 'p')[1];
    const p1Runs = Array.from(p1.childNodes).filter(
      (n) => n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'r'
    ) as Element[];
    const p1Sequence = p1Runs.map((r) => {
      const fn = r.getElementsByTagNameNS(WORD_NS, 'footnoteReference')[0];
      if (fn) return `[fn:${fn.getAttributeNS(WORD_NS, 'id') || fn.getAttribute('w:id')}]`;
      return r.textContent ?? '';
    });
    expect(p1Sequence).toEqual(['4. çeyrekte gelir', '[fn:1]', ' %12 arttı.']);

    // Check sdtContent and txbxContent updates
    expect(outDoc.getElementsByTagNameNS(WORD_NS, 'sdtContent')[0].textContent).toBe(
      'Onaylı Belge'
    );
    expect(
      outDoc.getElementsByTagNameNS(WORD_NS, 'txbxContent')[0].textContent?.trim()
    ).toBe('Bilgi Kutusu Metni');

    // Check header, footer, and footnotes XML parts updated
    expect(await outZip.file('word/header1.xml')!.async('string')).toContain(
      'Gizli Üst Bilgi'
    );
    expect(await outZip.file('word/footer1.xml')!.async('string')).toContain(
      'Telif Alt Bilgisi'
    );
    expect(await outZip.file('word/footnotes.xml')!.async('string')).toContain(
      'Denetlenmiş 4. çeyrek verisi.'
    );
  });

  it('round-trips .pptx preserving slide order, speaker notes, styles, slide number fields, and media assets', async () => {
    expect(detectFileFormat('deck.pptx')).toBe('pptx');

    const zip = new JSZip();
    zip.file(
      'ppt/slides/slide1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="${PML_NS}" xmlns:a="${DRAWINGML_NS}">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:txBody>
          <a:p><a:r><a:rPr lang="en-US" b="1"/><a:t>Quarterly Launch</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`
    );
    zip.file(
      'ppt/notesSlides/notesSlide1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:p="${PML_NS}" xmlns:a="${DRAWINGML_NS}">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:txBody>
          <a:p><a:r><a:t>Remember to thank the QA team.</a:t></a:r></a:p>
          <a:p><a:fld id="{1}" type="slidenum"><a:t>1</a:t></a:fld></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:notes>`
    );
    zip.file(
      'ppt/slides/slide2.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="${PML_NS}" xmlns:a="${DRAWINGML_NS}">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:txBody>
          <a:p><a:r><a:t>Roadmap Overview</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`
    );
    zip.file(
      'ppt/slides/slide10.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="${PML_NS}" xmlns:a="${DRAWINGML_NS}">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:txBody>
          <a:p><a:r><a:t>Closing Slide</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`
    );
    zip.file('ppt/media/image1.png', new Uint8Array([137, 80, 78, 71]));

    const pptxBytes = await zip.generateAsync({ type: 'uint8array' });
    const imported = await importTranslationFile(
      makeBinaryFile(
        pptxBytes,
        'roadmap.pptx',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      )
    );

    expect(imported.importedFile.format).toBe('pptx');
    // Numeric slide order: slide1 -> notesSlide1 -> slide2 -> slide10 (slidenum field skipped)
    expect(imported.segments.map((s) => s.source)).toEqual([
      'Quarterly Launch',
      'Remember to thank the QA team.',
      'Roadmap Overview',
      'Closing Slide',
    ]);
    expect(imported.segments[1].meta?.pptxIsNotes).toBe(true);

    // Cross-slide/block merging is blocked
    expect(
      canMergeWithNext(imported.segments[0], imported.segments[1], 'pptx')
    ).toMatchObject({ canMerge: false });

    const targets = [
      'Çeyreklik Lansman',
      'QA ekibine teşekkür etmeyi unutmayın.',
      'Yol Haritası Özeti',
      'Kapanış Slaydı',
    ];
    const translated = imported.segments.map((s, i) => ({
      ...s,
      target: targets[i],
    }));

    const res = await exportOriginalFormat(
      makeProject(imported, translated),
      translated,
      { emptySegmentPolicy: 'keep-empty' }
    );
    expect(res.saved).toBe(true);
    expect(capturedExports[0].filename).toBe('roadmap-ceviri.pptx');

    const outZip = await JSZip.loadAsync(
      capturedExports[0].content as Uint8Array
    );
    const outSlide1 = await outZip.file('ppt/slides/slide1.xml')!.async('string');
    const outNotes1 = await outZip
      .file('ppt/notesSlides/notesSlide1.xml')!
      .async('string');
    const outSlide10 = await outZip.file('ppt/slides/slide10.xml')!.async('string');

    expect(outSlide1).toContain('Çeyreklik Lansman');
    expect(outSlide1).toContain('b="1"'); // run formatting preserved
    expect(outNotes1).toContain('QA ekibine teşekkür etmeyi unutmayın.');
    expect(outNotes1).toContain('type="slidenum"'); // slide number field preserved
    expect(outSlide10).toContain('Kapanış Slaydı');
    expect(
      await outZip.file('ppt/media/image1.png')!.async('uint8array')
    ).toEqual(new Uint8Array([137, 80, 78, 71]));
  });

  it('round-trips .resx preserving comments, keyPath, XML headers, and binary/typed resource entries', async () => {
    expect(detectFileFormat('Resources.tr.resx')).toBe('resx');

    const rawResx = `<?xml version="1.0" encoding="utf-8"?>
<root>
  <resheader name="resmimetype">
    <value>text/microsoft-resx</value>
  </resheader>
  <resheader name="version">
    <value>2.0</value>
  </resheader>
  <data name="AppTitle" xml:space="preserve">
    <value>Hermes Localization Studio</value>
    <comment>Displayed in the main window title bar</comment>
  </data>
  <data name="AppIcon" type="System.Resources.ResXFileRef, System.Windows.Forms">
    <value>Resources\\app.ico;System.Drawing.Icon, System.Drawing</value>
  </data>
  <data name="BinaryBlob" mimetype="application/x-microsoft.net.object.binary.base64">
    <value>AAEAAAD/////AQAAAAAAAAAMAgAAA</value>
  </data>
  <data name="SaveButton" xml:space="preserve">
    <value>Save Changes</value>
  </data>
</root>`;

    const imported = await importTranslationFile(
      makeTextFile(rawResx, 'Strings.resx', 'application/xml')
    );

    expect(imported.importedFile.format).toBe('resx');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0]).toMatchObject({
      source: 'Hermes Localization Studio',
      meta: {
        keyPath: 'AppTitle',
        resxName: 'AppTitle',
        resxComment: 'Displayed in the main window title bar',
      },
    });
    expect(imported.segments[1]).toMatchObject({
      source: 'Save Changes',
      meta: {
        keyPath: 'SaveButton',
        resxName: 'SaveButton',
      },
    });

    // Cross-key merging is blocked
    expect(
      canMergeWithNext(imported.segments[0], imported.segments[1], 'resx')
    ).toMatchObject({ canMerge: false });

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'Hermes Yerelleştirme Stüdyosu' },
      { ...imported.segments[1], target: 'Değişiklikleri Kaydet' },
    ];

    const res = await exportOriginalFormat(
      makeProject(imported, translated),
      translated,
      { emptySegmentPolicy: 'keep-empty' }
    );
    expect(res.saved).toBe(true);
    expect(capturedExports[0].filename).toBe('Strings-ceviri.resx');

    const outXml = capturedExports[0].content as string;
    expect(outXml).toContain('<?xml version="1.0" encoding="utf-8"?>');
    expect(outXml).toContain('text/microsoft-resx');
    expect(outXml).toContain('Hermes Yerelleştirme Stüdyosu');
    expect(outXml).toContain('Displayed in the main window title bar');
    expect(outXml).toContain('Değişiklikleri Kaydet');
    // Binary & file-ref entries remain completely untouched
    expect(outXml).toContain('Resources\\app.ico;System.Drawing.Icon, System.Drawing');
    expect(outXml).toContain('AAEAAAD/////AQAAAAAAAAAMAgAAA');
  });

  it('prevents standalone -si possessive drop false positives (demokrasi vs demokrata) and enforces vowel harmony on apostrophe inflections (Ankara\'de)', () => {
    // Standalone noun ending in -si MUST NOT drop -si and match unrelated stem `demokrat`
    expect(
      matchesGlossaryTermInText('Bu demokrata oy vermedi.', 'demokrasi', 'TR')
    ).toBe(false);
    // Genuine inflections of `demokrasi` still match
    expect(
      matchesGlossaryTermInText('Demokrasiye bağlı kalmalıyız.', 'demokrasi', 'TR')
    ).toBe(true);
    // Multi-word compound nouns still allow possessive head drop (`çeviri belleği`, `kullanıcı sözleşmesi`)
    expect(
      matchesGlossaryTermInText(
        'Çeviri belleğinde kayıt bulundu.',
        'çeviri belleği',
        'TR'
      )
    ).toBe(true);
    expect(
      matchesGlossaryTermInText(
        'Kullanıcı sözleşmelerinde belirtilmiştir.',
        'kullanıcı sözleşmesi',
        'TR'
      )
    ).toBe(true);

    // Apostrophe-inflected proper nouns enforce stem vowel harmony
    expect(
      matchesGlossaryTermInText("Yarın Ankara'de toplantı var.", 'Ankara', 'TR')
    ).toBe(false);
    expect(
      matchesGlossaryTermInText("Yarın Ankara'da toplantı var.", 'Ankara', 'TR')
    ).toBe(true);
    expect(
      matchesGlossaryTermInText(
        "Yarın istanbul'da buluşuyoruz.",
        'İSTANBUL',
        'TR'
      )
    ).toBe(true);
  });
});
