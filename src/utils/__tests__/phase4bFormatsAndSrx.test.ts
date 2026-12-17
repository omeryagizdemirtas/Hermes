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
  analyzeProjectSegments,
  buildContextRecordsFromSegments,
} from '../analysisUtils';
import {
  detectFileFormat,
  exportOriginalFormat,
  importTranslationFile,
  type ImportedProjectPayload,
} from '../fileFormats';
import { inspectXlsxFile } from '../formats/xlsxFormat';
import {
  BUILT_IN_SRX_RULESET,
  parseSrxXml,
  segmentTextWithSrx,
} from '../srxSegmentation';

function makeProject(
  imported: ImportedProjectPayload,
  segments: Segment[],
  confirmedSegmentIds?: Record<string, boolean>
): Project {
  return {
    id: 'phase4b-proj',
    name: imported.projectName,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds:
      confirmedSegmentIds ?? imported.confirmedSegmentIds ?? {},
    importedFile: imported.importedFile,
    structuredSegments: segments,
    updatedAt: Date.now(),
  };
}

function makeTextFile(
  content: string,
  name: string,
  type = 'text/plain'
): File {
  const file = new File([content], name, { type });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', { value: async () => content });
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

async function createSampleXlsxBytes(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
</Types>`
  );
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="UI" sheetId="1" r:id="rId1"/>
    <sheet name="Pricing" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`
  );
  zip.file(
    'xl/sharedStrings.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="5" uniqueCount="5">
  <si><t>Source</t></si>
  <si><t>Target</t></si>
  <si><t>Save changes</t></si>
  <si><t>Total cost</t></si>
  <si><t>Monthly plan</t></si>
</sst>`
  );
  // Sheet 1: Header row + styled text cell + numeric cell + formula cell!
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s" s="1"><v>0</v></c>
      <c r="B1" t="s" s="1"><v>1</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s" s="2"><v>2</v></c>
      <c r="B2" s="3"/>
      <c r="C2"><v>150</v></c>
      <c r="D2"><f>C2*2</f><v>300</v></c>
    </row>
  </sheetData>
</worksheet>`
  );
  // Sheet 2: Second worksheet with string & formula
  zip.file(
    'xl/worksheets/sheet2.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
      <c r="B1" t="s"><v>1</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s"><v>4</v></c>
      <c r="C2"><f>SUM(10,20)</f><v>30</v></c>
    </row>
  </sheetData>
</worksheet>`
  );
  return zip.generateAsync({ type: 'uint8array' });
}

describe('Phase 4B — Agency & Localization File Formats + SRX 2.0 Engine', () => {
  beforeEach(() => {
    capturedExports.length = 0;
    localStorage.clear();
  });

  it('detects all Phase 4B formats accurately', () => {
    expect(detectFileFormat('contract.sdlxliff')).toBe('sdlxliff');
    expect(detectFileFormat('review.mqxliff')).toBe('mqxliff');
    expect(detectFileFormat('messages.po')).toBe('po');
    expect(detectFileFormat('template.pot')).toBe('po');
    expect(detectFileFormat('en.yaml')).toBe('yaml');
    expect(detectFileFormat('config.YML')).toBe('yaml');
    expect(detectFileFormat('README.md')).toBe('md');
    expect(detectFileFormat('strings.xlsx')).toBe('xlsx');
  });

  it('round-trips .sdlxliff preserving <sdl:seg-defs>, states, locks, and inline tags (<g>, <x/>)', async () => {
    const sdlXml = `<?xml version="1.0" encoding="utf-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" xmlns:sdl="http://sdl.com/FileTypes/SdlXliff/1.0" version="1.2">
  <file original="guide.docx" source-language="en-US" target-language="tr-TR" datatype="x-sdlfilterframework2">
    <body>
      <trans-unit id="tu-1">
        <source>Click Save. Locked sentence.</source>
        <seg-source>
          <mrk mtype="seg" mid="1">Click <g id="1">Save</g> now<x id="2"/>.</mrk>
          <mrk mtype="seg" mid="2">Locked clause.</mrk>
        </seg-source>
        <target>
          <mrk mtype="seg" mid="1"/>
          <mrk mtype="seg" mid="2">Kilitli madde.</mrk>
        </target>
        <sdl:seg-defs>
          <sdl:seg id="1" conf="Draft" origin="interactive"/>
          <sdl:seg id="2" conf="Translated" locked="true" percent="100"/>
        </sdl:seg-defs>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(sdlXml, 'package.sdlxliff', 'application/xml')
    );

    expect(imported.importedFile.format).toBe('sdlxliff');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].source).toBe('Click <g id="1">Save</g> now<x id="2"/>.');
    expect(imported.segments[0].locked).toBeUndefined();
    expect(imported.segments[1].target).toBe('Kilitli madde.');
    expect(imported.segments[1].locked).toBe(true);
    expect(imported.confirmedSegmentIds?.[imported.segments[1].id]).toBe(true);
    expect(imported.confirmedSegmentIds?.[imported.segments[0].id]).toBeUndefined();

    const updatedSegments: Segment[] = [
      {
        ...imported.segments[0],
        target: 'Şimdi <g id="1">Kaydet</g>e tıklayın<x id="2"/>.',
      },
      imported.segments[1],
    ];
    const confirmedMap = {
      [updatedSegments[0].id]: true,
      [updatedSegments[1].id]: true,
    };

    await exportOriginalFormat(
      makeProject(imported, updatedSegments, confirmedMap),
      updatedSegments,
      { emptySegmentPolicy: 'keep-empty' }
    );

    expect(capturedExports).toHaveLength(1);
    expect(capturedExports[0].filename).toBe('package-ceviri.sdlxliff');
    const outXml = String(capturedExports[0].content);

    const parsed = new DOMParser().parseFromString(outXml, 'application/xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    // SDL metadata & namespace preserved
    expect(outXml).toContain('http://sdl.com/FileTypes/SdlXliff/1.0');
    const sdlSegs = Array.from(parsed.getElementsByTagNameNS('*', 'seg'));
    expect(sdlSegs[0].getAttribute('conf')).toBe('Translated');
    expect(sdlSegs[0].getAttribute('origin')).toBe('interactive');
    expect(sdlSegs[1].getAttribute('locked')).toBe('true');

    // Inline <g> and <x/> preserved as real XML nodes inside target <mrk mid="1">
    const targetEl = parsed.getElementsByTagNameNS('*', 'target')[0];
    const targetMrks = Array.from(targetEl.getElementsByTagNameNS('*', 'mrk'));
    expect(targetMrks[0].getElementsByTagNameNS('*', 'g')).toHaveLength(1);
    expect(targetMrks[0].getElementsByTagNameNS('*', 'x')).toHaveLength(1);
    expect(targetMrks[0].textContent).toContain('Kaydet');
  });

  it('round-trips .mqxliff preserving xmlns:mq, mq:status, mq:locked, mq:comments, and inline tags', async () => {
    const mqXml = `<?xml version="1.0" encoding="utf-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" xmlns:mq="MQXliff" version="1.2">
  <file original="manual.docx" source-language="en-US" target-language="tr-TR" datatype="x-memoq">
    <body>
      <trans-unit id="1" mq:status="NotStarted" mq:locked="false">
        <source>Press <ph id="1">{key}</ph> to continue.</source>
        <target/>
        <mq:comments><mq:comment>Kısa tutun</mq:comment></mq:comments>
      </trans-unit>
      <trans-unit id="2" mq:status="ManuallyConfirmed" mq:locked="true">
        <source>Copyright 2026</source>
        <target>Telif Hakkı 2026</target>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const imported = await importTranslationFile(
      makeTextFile(mqXml, 'memoq-job.mqxliff', 'application/xml')
    );

    expect(imported.importedFile.format).toBe('mqxliff');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].comment).toBe('Kısa tutun');
    expect(imported.segments[1].locked).toBe(true);
    expect(imported.confirmedSegmentIds?.[imported.segments[1].id]).toBe(true);

    const updatedSegments: Segment[] = [
      {
        ...imported.segments[0],
        target: 'Devam etmek için <ph id="1">{key}</ph> tuşuna basın.',
      },
      imported.segments[1],
    ];

    await exportOriginalFormat(
      makeProject(imported, updatedSegments, {
        [updatedSegments[0].id]: true,
        [updatedSegments[1].id]: true,
      }),
      updatedSegments,
      { emptySegmentPolicy: 'keep-empty' }
    );

    const outXml = String(capturedExports[0].content);
    expect(capturedExports[0].filename).toBe('memoq-job-ceviri.mqxliff');
    expect(outXml).toContain('xmlns:mq="MQXliff"');
    const parsed = new DOMParser().parseFromString(outXml, 'application/xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    const tus = Array.from(parsed.getElementsByTagNameNS('*', 'trans-unit'));
    expect(tus[0].getAttribute('mq:status')).toBe('ManuallyConfirmed');
    expect(tus[0].getElementsByTagNameNS('*', 'ph')).toHaveLength(2); // 1 in source, 1 in target
    expect(tus[1].getAttribute('mq:locked')).toBe('true');
  });

  it('preserves escaped XML text (&lt;b&gt;x&lt;/b&gt;), real inline tags, and unchanged segments in .sdlxliff and .mqxliff round-trips', async () => {
    // 1. SDLXLIFF round-trip
    const sdlXml = `<?xml version="1.0" encoding="utf-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" xmlns:sdl="http://sdl.com/FileTypes/SdlXliff/1.0" version="1.2">
  <file original="escaped.docx" source-language="en-US" target-language="tr-TR" datatype="x-sdlfilterframework2">
    <body>
      <trans-unit id="tu-1">
        <source>&lt;b&gt;x&lt;/b&gt; &lt;b&gt;x&lt;/b&gt; Use &lt;b&gt;x&lt;/b&gt; with Save</source>
        <seg-source>
          <mrk mtype="seg" mid="1">&lt;b&gt;x&lt;/b&gt;</mrk>
          <mrk mtype="seg" mid="2">&lt;b&gt;x&lt;/b&gt;</mrk>
          <mrk mtype="seg" mid="3">Use &lt;b&gt;x&lt;/b&gt; with <g id="1">Save</g></mrk>
        </seg-source>
        <target>
          <mrk mtype="seg" mid="1">&lt;b&gt;x&lt;/b&gt;</mrk>
          <mrk mtype="seg" mid="2"/>
          <mrk mtype="seg" mid="3"/>
        </target>
        <sdl:seg-defs>
          <sdl:seg id="1" conf="Draft" origin="tm"/>
          <sdl:seg id="2" conf="Unspecified"/>
          <sdl:seg id="3" conf="Unspecified"/>
        </sdl:seg-defs>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const sdlImported = await importTranslationFile(
      makeTextFile(sdlXml, 'escaped.sdlxliff', 'application/xml')
    );
    expect(sdlImported.segments).toHaveLength(3);
    expect(sdlImported.segments[0].source).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(sdlImported.segments[0].target).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(sdlImported.segments[1].source).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(sdlImported.segments[2].source).toBe(
      'Use &lt;b&gt;x&lt;/b&gt; with <g id="1">Save</g>'
    );

    const sdlSegments: Segment[] = [
      sdlImported.segments[0], // untouched
      sdlImported.segments[1], // untranslated -> fallback-source writes escaped text
      {
        ...sdlImported.segments[2],
        target: 'Metin &lt;b&gt;x&lt;/b&gt; ve <g id="1">Kaydet</g>',
      },
    ];

    await exportOriginalFormat(
      makeProject(sdlImported, sdlSegments),
      sdlSegments,
      { emptySegmentPolicy: 'fallback-source' }
    );

    const sdlOut = String(capturedExports[0].content);
    const sdlParsed = new DOMParser().parseFromString(sdlOut, 'application/xml');
    expect(sdlParsed.querySelector('parsererror')).toBeNull();
    const sdlTarget = sdlParsed.getElementsByTagNameNS('*', 'target')[0];
    const sdlMrks = Array.from(sdlTarget.getElementsByTagNameNS('*', 'mrk'));
    expect(sdlMrks).toHaveLength(3);

    // mid="1" (untouched): escaped text must NOT turn into <b> element
    expect(sdlMrks[0].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(sdlMrks[0].textContent).toBe('<b>x</b>');
    // mid="2" (fallback-source): escaped text must NOT turn into <b> element
    expect(sdlMrks[1].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(sdlMrks[1].textContent).toBe('<b>x</b>');
    // mid="3" (mixed): &lt;b&gt;x&lt;/b&gt; stays text, <g id="1"> stays real XML element
    expect(sdlMrks[2].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(sdlMrks[2].getElementsByTagNameNS('*', 'g')).toHaveLength(1);
    expect(sdlMrks[2].textContent).toBe('Metin <b>x</b> ve Kaydet');
    expect(sdlOut).not.toContain('<b>x</b>');

    // 2. MQXLIFF round-trip
    capturedExports.length = 0;
    const mqXml = `<?xml version="1.0" encoding="utf-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" xmlns:mq="MQXliff" version="1.2">
  <file original="escaped.docx" source-language="en-US" target-language="tr-TR" datatype="x-memoq">
    <body>
      <trans-unit id="1" mq:status="PreTranslated">
        <source>&lt;b&gt;x&lt;/b&gt;</source>
        <target>&lt;b&gt;x&lt;/b&gt;</target>
      </trans-unit>
      <trans-unit id="2" mq:status="NotStarted">
        <source>&lt;b&gt;x&lt;/b&gt;</source>
        <target/>
      </trans-unit>
      <trans-unit id="3" mq:status="NotStarted">
        <source>Keep &lt;b&gt;x&lt;/b&gt; and <ph id="1">{v}</ph></source>
        <target/>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const mqImported = await importTranslationFile(
      makeTextFile(mqXml, 'escaped.mqxliff', 'application/xml')
    );
    expect(mqImported.segments).toHaveLength(3);
    expect(mqImported.segments[0].source).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(mqImported.segments[0].target).toBe('&lt;b&gt;x&lt;/b&gt;');

    const mqSegments: Segment[] = [
      mqImported.segments[0], // untouched -> keeps text AND mq:status="PreTranslated"
      mqImported.segments[1], // untranslated -> fallback-source
      {
        ...mqImported.segments[2],
        target: '&lt;b&gt;x&lt;/b&gt; ve <ph id="1">{v}</ph> koru',
      },
    ];

    await exportOriginalFormat(
      makeProject(mqImported, mqSegments),
      mqSegments,
      { emptySegmentPolicy: 'fallback-source' }
    );

    const mqOut = String(capturedExports[0].content);
    const mqParsed = new DOMParser().parseFromString(mqOut, 'application/xml');
    expect(mqParsed.querySelector('parsererror')).toBeNull();
    const mqTus = Array.from(mqParsed.getElementsByTagNameNS('*', 'trans-unit'));
    const mqTargets = mqTus.map(
      (tu) => tu.getElementsByTagNameNS('*', 'target')[0]
    );

    // TU 1 (untouched): escaped text preserved & mq:status untouched
    expect(mqTargets[0].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(mqTargets[0].textContent).toBe('<b>x</b>');
    expect(mqTus[0].getAttribute('mq:status')).toBe('PreTranslated');
    // TU 2 (fallback-source): escaped text preserved
    expect(mqTargets[1].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(mqTargets[1].textContent).toBe('<b>x</b>');
    // TU 3 (mixed): escaped text + real <ph>
    expect(mqTargets[2].getElementsByTagNameNS('*', 'b')).toHaveLength(0);
    expect(mqTargets[2].getElementsByTagNameNS('*', 'ph')).toHaveLength(1);
    expect(mqTargets[2].textContent).toBe('<b>x</b> ve {v} koru');
    expect(mqOut).not.toContain('<b>x</b>');
  });

  it('round-trips GNU Gettext .po preserving headers, msgctxt, developer comments, plurals, and multiline escapes', async () => {
    const rawPo = [
      'msgid ""',
      'msgstr ""',
      '"Project-Id-Version: Hermes 1.6\\n"',
      '"Language: tr\\n"',
      '"Plural-Forms: nplurals=2; plural=(n != 1);\\n"',
      '',
      '#. Button label on checkout dialog',
      '#: src/checkout.tsx:42',
      'msgctxt "checkout.button"',
      'msgid "Confirm \\"Order\\"\\nNow"',
      'msgstr ""',
      '',
      '#. File counter',
      '#: src/files.tsx:18',
      'msgid "%d file"',
      'msgid_plural "%d files"',
      'msgstr[0] ""',
      'msgstr[1] ""',
      '',
    ].join('\n');

    const imported = await importTranslationFile(
      makeTextFile(rawPo, 'tr.po')
    );

    expect(imported.importedFile.format).toBe('po');
    // 1 singular + 2 plural slots = 3 segments (header excluded)
    expect(imported.segments).toHaveLength(3);
    expect(imported.segments[0].meta?.poContext).toBe('checkout.button');
    expect(imported.segments[0].meta?.poDeveloperComment).toContain(
      'Button label on checkout dialog'
    );
    expect(imported.segments[0].meta?.poDeveloperComment).toContain(
      'src/checkout.tsx:42'
    );
    expect(imported.segments[0].source).toBe('Confirm "Order"\nNow');
    expect(imported.segments[1].meta?.poPluralIndex).toBe(0);
    expect(imported.segments[2].meta?.poPluralIndex).toBe(1);

    const translated: Segment[] = [
      { ...imported.segments[0], target: '"Siparişi" Onayla\nŞimdi' },
      { ...imported.segments[1], target: '%d dosya' },
      { ...imported.segments[2], target: '%d dosya' },
    ];

    await exportOriginalFormat(
      makeProject(imported, translated),
      translated,
      { emptySegmentPolicy: 'keep-empty' }
    );

    const outPo = String(capturedExports[0].content);
    expect(capturedExports[0].filename).toBe('tr-ceviri.po');
    // Header, developer comments, msgctxt, and plural entries preserved
    expect(outPo).toContain('"Project-Id-Version: Hermes 1.6\\n"');
    expect(outPo).toContain('#. Button label on checkout dialog');
    expect(outPo).toContain('msgctxt "checkout.button"');
    expect(outPo).toContain('\\"Siparişi\\" Onayla\\n');
    expect(outPo).toContain('msgstr[0] "%d dosya"');
    expect(outPo).toContain('msgstr[1] "%d dosya"');

    // Re-importing exported PO yields exact translations back
    const reimported = await importTranslationFile(makeTextFile(outPo, 'tr-ceviri.po'));
    expect(reimported.segments[0].target).toBe('"Siparişi" Onayla\nŞimdi');
    expect(reimported.segments[1].target).toBe('%d dosya');
  });

  it('round-trips .yaml preserving comments, key order, and nested keyPath + CAT Grid %103 matching', async () => {
    const rawYaml = [
      '# Main authentication copy',
      'auth:',
      '  login:',
      '    # Primary submit CTA',
      '    button: "Sign In" # inline note',
      '    title: Welcome back',
      '  retries: 3',
      '',
    ].join('\n');

    const imported = await importTranslationFile(
      makeTextFile(rawYaml, 'en.yaml')
    );

    expect(imported.importedFile.format).toBe('yaml');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].meta?.keyPath).toBe('auth.login.button');
    expect(imported.segments[1].meta?.keyPath).toBe('auth.login.title');

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'Giriş Yap' },
      { ...imported.segments[1], target: 'Tekrar hoş geldiniz' },
    ];

    // Verify CAT Grid %103 key match works for YAML segments
    const contextRecords = buildContextRecordsFromSegments(translated);
    const analysis = await analyzeProjectSegments(imported.segments, 'EN', {
      tmContextRecords: contextRecords,
      skipStoredTmContext: true,
      scoreLookup: (q) => q.map(() => 0),
    });
    expect(analysis.contextBreakdown.keyMatch103).toBe(2);

    await exportOriginalFormat(
      makeProject(imported, translated),
      translated
    );

    const outYaml = String(capturedExports[0].content);
    expect(capturedExports[0].filename).toBe('en-ceviri.yaml');
    expect(outYaml).toContain('# Main authentication copy');
    expect(outYaml).toContain('# Primary submit CTA');
    expect(outYaml).toContain('# inline note');
    expect(outYaml).toContain('Giriş Yap');
    expect(outYaml).toContain('Tekrar hoş geldiniz');
    expect(outYaml).toContain('retries: 3');
  });

  it('round-trips .md protecting fenced code blocks, inline code, and link URLs while translating human text', async () => {
    const rawMd = [
      '# Getting Started',
      '',
      'Run `npm run build` and visit [Hermes Docs](https://hermes.dev/docs) now.',
      '',
      '- First item',
      '- Second item',
      '',
      '```ts',
      'const untouched = "Do not translate code";',
      '```',
      '',
    ].join('\n');

    const imported = await importTranslationFile(
      makeTextFile(rawMd, 'guide.md')
    );

    expect(imported.importedFile.format).toBe('md');
    expect(imported.segments).toHaveLength(4);
    // Code block must NOT be extracted as a translatable segment
    expect(
      imported.segments.some((s) => s.source.includes('untouched'))
    ).toBe(false);
    // Inline code and link URL must be protected inside tags
    expect(imported.segments[1].source).toContain('<ph id="c1"/>');
    expect(imported.segments[1].source).toContain('<g id="l1">Hermes Docs</g>');
    expect(imported.segments[1].source).not.toContain('https://hermes.dev/docs');

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'Başlangıç' },
      {
        ...imported.segments[1],
        target:
          'Şimdi <ph id="c1"/> komutunu çalıştırın ve <g id="l1">Hermes Belgeleri</g> sayfasını ziyaret edin.',
      },
      { ...imported.segments[2], target: 'İlk madde' },
      { ...imported.segments[3], target: 'İkinci madde' },
    ];

    await exportOriginalFormat(
      makeProject(imported, translated),
      translated
    );

    const outMd = String(capturedExports[0].content);
    expect(capturedExports[0].filename).toBe('guide-ceviri.md');
    expect(outMd).toContain('# Başlangıç');
    expect(outMd).toContain(
      'Şimdi `npm run build` komutunu çalıştırın ve [Hermes Belgeleri](https://hermes.dev/docs) sayfasını ziyaret edin.'
    );
    expect(outMd).toContain('- İlk madde');
    expect(outMd).toContain('- İkinci madde');
    expect(outMd).toContain('const untouched = "Do not translate code";');
  });

  it('round-trips multi-row GFM Markdown tables preserving newlines and | column boundaries', async () => {
    const rawMd = [
      '# Shortcut Table',
      '',
      '| Action | Shortcut | Notes |',
      '| :--- | :---: | ---: |',
      '| Confirm segment | `Ctrl+Enter` | Saves to TM |',
      '| Quick add term | `Ctrl+T` | See [Guide](https://hermes.dev/guide) |',
      '',
      'Final paragraph below table.',
      '',
    ].join('\n');

    const imported = await importTranslationFile(
      makeTextFile(rawMd, 'table.md')
    );

    const translated = imported.segments.map((seg) => {
      const map: Record<string, string> = {
        'Shortcut Table': 'Kısayol Tablosu',
        Action: 'İşlem',
        Shortcut: 'Kısayol',
        Notes: 'Notlar',
        'Confirm segment': 'Segmenti onayla',
        'Saves to TM': "TM'ye kaydeder",
        'Quick add term': 'Hızlı terim ekle',
        'See <g id="l1">Guide</g>': '<g id="l1">Kılavuza</g> bakın',
        'Final paragraph below table.': 'Tablonun altındaki son paragraf.',
      };
      return {
        ...seg,
        target: map[seg.source] ?? seg.source,
      };
    });

    await exportOriginalFormat(
      makeProject(imported, translated),
      translated,
      { emptySegmentPolicy: 'fallback-source' }
    );

    const outMd = String(capturedExports[0].content);
    const outLines = outMd.split('\n');
    expect(outLines).toEqual([
      '# Kısayol Tablosu',
      '',
      '| İşlem | Kısayol | Notlar |',
      '| :--- | :---: | ---: |',
      "| Segmenti onayla | `Ctrl+Enter` | TM'ye kaydeder |",
      '| Hızlı terim ekle | `Ctrl+T` | [Kılavuza](https://hermes.dev/guide) bakın |',
      '',
      'Tablonun altındaki son paragraf.',
      '',
    ]);
  });

  it('clears #, fuzzy flag on translated .po entries while preserving other flags like c-format and keeping #, fuzzy on untranslated entries', async () => {
    const rawPo = [
      'msgid ""',
      'msgstr ""',
      '"Language: tr\\n"',
      '',
      '#, fuzzy',
      'msgid "Save changes"',
      'msgstr "Eski taslak"',
      '',
      '#, fuzzy, c-format',
      'msgid "Deleted %d file"',
      'msgstr "Silindi"',
      '',
      '#, fuzzy',
      'msgid "Leave untranslated"',
      'msgstr ""',
      '',
    ].join('\n');

    const imported = await importTranslationFile(
      makeTextFile(rawPo, 'fuzzy.po')
    );
    expect(imported.segments).toHaveLength(3);

    const updated: Segment[] = [
      { ...imported.segments[0], target: 'Değişiklikleri kaydet' },
      { ...imported.segments[1], target: '%d dosya silindi' },
      { ...imported.segments[2], target: '' }, // untranslated!
    ];

    await exportOriginalFormat(
      makeProject(imported, updated, {
        [updated[0].id]: true,
        [updated[1].id]: true,
      }),
      updated,
      { emptySegmentPolicy: 'keep-empty' }
    );

    const outPo = String(capturedExports[0].content);
    // Entry 1: standalone `#, fuzzy` line must be completely removed
    expect(outPo).toContain('msgid "Save changes"\nmsgstr "Değişiklikleri kaydet"');
    expect(outPo).not.toContain('#, fuzzy\nmsgid "Save changes"');

    // Entry 2: `#, fuzzy, c-format` must become `#, c-format`
    expect(outPo).toContain('#, c-format\nmsgid "Deleted %d file"\nmsgstr "%d dosya silindi"');
    expect(outPo).not.toContain('fuzzy, c-format');

    // Entry 3 (still empty): keeps `#, fuzzy`
    expect(outPo).toContain('#, fuzzy\nmsgid "Leave untranslated"\nmsgstr ""');
  });

  it('round-trips multi-sheet .xlsx preserving formulas, numbers, sheet names, and cell styles', async () => {
    const xlsxBytes = await createSampleXlsxBytes();
    const xlsxFile = makeBinaryFile(
      xlsxBytes,
      'strings.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );

    const preview = await inspectXlsxFile(xlsxFile);
    expect(preview.sheets).toHaveLength(2);
    expect(preview.sheets.map((s) => s.name)).toEqual(['UI', 'Pricing']);

    const imported = await importTranslationFile(xlsxFile, {
      xlsxOptions: {
        mode: 'columns',
        sourceCol: 'A',
        targetCol: 'B',
        skipHeaderRow: true,
      },
    });

    expect(imported.importedFile.format).toBe('xlsx');
    expect(imported.segments).toHaveLength(2);
    expect(imported.segments[0].source).toBe('Save changes');
    expect(imported.segments[0].meta?.xlsxTargetCellRef).toBe('B2');
    expect(imported.segments[1].source).toBe('Monthly plan');
    expect(imported.segments[1].meta?.xlsxSheetName).toBe('Pricing');

    const translated: Segment[] = [
      { ...imported.segments[0], target: 'Değişiklikleri kaydet' },
      { ...imported.segments[1], target: 'Aylık plan' },
    ];

    await exportOriginalFormat(
      makeProject(imported, translated),
      translated
    );

    expect(capturedExports).toHaveLength(1);
    expect(capturedExports[0].filename).toBe('strings-ceviri.xlsx');
    const outZip = await JSZip.loadAsync(
      capturedExports[0].content as Uint8Array
    );
    const outWb = await outZip.file('xl/workbook.xml')!.async('string');
    const outSheet1 = await outZip.file('xl/worksheets/sheet1.xml')!.async('string');
    const outSheet2 = await outZip.file('xl/worksheets/sheet2.xml')!.async('string');
    const outSst = await outZip.file('xl/sharedStrings.xml')!.async('string');

    // Sheet names, formulas, numbers, and B2 style `s="3"` all preserved!
    expect(outWb).toContain('name="UI"');
    expect(outWb).toContain('name="Pricing"');
    expect(outSheet1).toContain('<f>C2*2</f>');
    expect(outSheet1).toContain('<v>150</v>');
    expect(outSheet1).toContain('s="3"');
    expect(outSheet2).toContain('<f>SUM(10,20)</f>');
    expect(outSst).toContain('Değişiklikleri kaydet');
    expect(outSst).toContain('Aylık plan');
  });

  it('segments Turkish/English abbreviations & decimals cleanly via SRX 2.0 and parses custom .srx XML rulesets', () => {
    // Turkish abbreviations: Prof., Dr., Doç., Av., vb., örn., bkz., yy., Md. + decimal 3.14
    const trSample = 'Prof. Dr. Ahmet geldi. İkinci cümle.';
    expect(segmentTextWithSrx(trSample, 'TR', BUILT_IN_SRX_RULESET)).toEqual([
      'Prof. Dr. Ahmet geldi.',
      'İkinci cümle.',
    ]);

    const trRich =
      'Doç. Av. Yılmaz örn. 3.14 sayısını vb. anlattı (bkz. Md. 4). 20. yüzyıl sona erdi!';
    expect(segmentTextWithSrx(trRich, 'TR', BUILT_IN_SRX_RULESET)).toEqual([
      'Doç. Av. Yılmaz örn. 3.14 sayısını vb. anlattı (bkz. Md. 4).',
      '20. yüzyıl sona erdi!',
    ]);

    // English abbreviations: Mr., Mrs., Ms., e.g., i.e., vs., Fig., No.
    const enSample =
      'Mr. Smith checked Fig. 2 vs. No. 5 (e.g. 3.14 ratios). Then Mrs. Lee agreed.';
    expect(segmentTextWithSrx(enSample, 'EN', BUILT_IN_SRX_RULESET)).toEqual([
      'Mr. Smith checked Fig. 2 vs. No. 5 (e.g. 3.14 ratios).',
      'Then Mrs. Lee agreed.',
    ]);

    // Custom SRX 2.0 XML import: protect custom abbreviation `Kıs.` and split on semicolon `; `
    const customSrxXml = `<?xml version="1.0" encoding="UTF-8"?>
<srx version="2.0" xmlns="http://www.lisa.org/srx20">
  <header segmentsubflows="yes" cascade="yes"/>
  <body>
    <languagerules>
      <languagerule languagerulename="CustomTR">
        <rule break="no">
          <beforebreak>Kıs\\.\\s+</beforebreak>
          <afterbreak></afterbreak>
        </rule>
        <rule break="yes">
          <beforebreak>[.;]\\s+</beforebreak>
          <afterbreak>\\S</afterbreak>
        </rule>
      </languagerule>
    </languagerules>
    <maprules>
      <languagemap languagepattern=".*" languagerulename="CustomTR"/>
    </maprules>
  </body>
</srx>`;

    const customRuleset = parseSrxXml(customSrxXml, 'custom-tr.srx');
    expect(customRuleset.languageRules).toHaveLength(1);
    const customSegs = segmentTextWithSrx(
      'Kıs. açıklama burada; ikinci parça burada.',
      'TR',
      customRuleset
    );
    expect(customSegs).toEqual([
      'Kıs. açıklama burada;',
      'ikinci parça burada.',
    ]);
  });

  it('keeps built-in SRX rules case-sensitive so lowercase rules do not match uppercase sentence starts', () => {
    expect(
      segmentTextWithSrx(
        'The war ended in 1945. Everyone went home.',
        'auto',
        BUILT_IN_SRX_RULESET
      )
    ).toEqual(['The war ended in 1945.', 'Everyone went home.']);

    expect(
      segmentTextWithSrx(
        'I said no. She left anyway.',
        'auto',
        BUILT_IN_SRX_RULESET
      )
    ).toEqual(['I said no.', 'She left anyway.']);

    expect(
      segmentTextWithSrx(
        'He waited... Then he left.',
        'auto',
        BUILT_IN_SRX_RULESET
      )
    ).toEqual(['He waited...', 'Then he left.']);

    expect(
      segmentTextWithSrx('20. yüzyıl başladı.', 'auto', BUILT_IN_SRX_RULESET)
    ).toEqual(['20. yüzyıl başladı.']);

    expect(
      segmentTextWithSrx('Dr. Smith arrived.', 'auto', BUILT_IN_SRX_RULESET)
    ).toEqual(['Dr. Smith arrived.']);
  });
});
