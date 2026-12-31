// @vitest-environment jsdom
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { Project } from '../../types/qa';
import { analyzeProjectSegments } from '../analysisUtils';
import type { SaveFileResult } from '../downloadUtils';
import { groupFilesIntoParagraphs } from '../documentFlow';
import {
  exportOriginalFormat,
  importTranslationFile,
  type ImportedProjectPayload,
} from '../fileFormats';
import {
  addFilesToProject,
  createFileIds,
  fileLabels,
  fileOfSegment,
  fileView,
  moveFileInProject,
  removeFileFromProject,
  segmentsOfFile,
  summarizeFiles,
} from '../projectFiles';
import { applySegmentsToProject, createProject } from '../projectModel';
import {
  canMergeWithNext,
  commitSplitOrMergeToProject,
  mergeSegments,
  splitSegmentAt,
  undoSplitOrMergeOnProject,
} from '../segmentSplitMerge';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

async function zipFile(name: string, parts: Record<string, string>): Promise<File> {
  const zip = new JSZip();
  for (const [path, xml] of Object.entries(parts)) zip.file(path, xml);
  return file(name, await zip.generateAsync({ type: 'uint8array' }));
}

function file(name: string, content: string | Uint8Array): File {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const made = new File([bytes as BlobPart], name);
  // jsdom files cannot be read
  Object.defineProperty(made, 'arrayBuffer', { value: async () => bytes.slice().buffer });
  Object.defineProperty(made, 'text', { value: async () => new TextDecoder().decode(bytes) });
  return made;
}

const docx = (name: string, ...paragraphs: string[]) =>
  zipFile(name, {
    'word/document.xml': `<w:document xmlns:w="${W}"><w:body>${paragraphs
      .map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`)
      .join('')}</w:body></w:document>`,
  });

const pptx = () =>
  zipFile('sunum.pptx', {
    'ppt/presentation.xml': `<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/slide" Target="slides/slide1.xml"/></Relationships>`,
    'ppt/slides/slide1.xml': `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>First slide</a:t></a:r></a:p><a:p><a:r><a:t>Save changes</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  });

const xlsx = () =>
  zipFile('tablo.xlsx', {
    'xl/workbook.xml': `<workbook xmlns="${S}" xmlns:r="${R}"><sheets><sheet name="UI" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/sharedStrings.xml': `<sst xmlns="${S}" count="3" uniqueCount="3"><si><t>Source</t></si><si><t>Save changes</t></si><si><t>Total cost</t></si></sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${S}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row><row r="3"><c r="A3" t="s"><v>2</v></c><c r="C3"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>`,
  });

const xliff = (seg: string, attrs = '', tail = '') =>
  `<?xml version="1.0" encoding="utf-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" ${attrs} version="1.2"><file original="a" source-language="en-US" target-language="tr-TR" datatype="plaintext"><body>${seg}</body></file>${tail}</xliff>`;

/** One file of every supported format. */
async function everyFormat(): Promise<File[]> {
  return [
    await docx('belge.docx', 'Save changes', 'The first one. The second one.'),
    file('metin.txt', '\nSave changes\n\nAnother paragraph here.\n'),
    file(
      'altyazi.srt',
      '1\n00:00:01,000 --> 00:00:02,000\nHello there.\n\n2\n00:00:03,000 --> 00:00:04,500\nGoodbye.\n'
    ),
    file('en.json', '{\n  "menu": { "save": "Save changes" },\n  "n": 3\n}\n'),
    file('en.yaml', 'menu:\n  save: Save changes # keep\n  open: "Open file"\n'),
    file('msgs.po', 'msgid ""\nmsgstr ""\n\n#: a.c\nmsgid "Save changes"\nmsgstr ""\n\nmsgid "Open file"\nmsgstr ""\n'),
    file('oku.md', '# Title here\n\nSome text. More text.\n\n- item one\n'),
    file(
      'a.resx',
      '<?xml version="1.0" encoding="utf-8"?>\n<root><data name="Save" xml:space="preserve"><value>Save changes</value></data></root>'
    ),
    file('b.xliff', xliff('<trans-unit id="1"><source>Save changes</source><target/></trans-unit>')),
    file(
      'c.sdlxliff',
      xliff(
        '<trans-unit id="t1"><source>Click now.</source><seg-source><mrk mtype="seg" mid="1">Click now.</mrk></seg-source><target><mrk mtype="seg" mid="1"/></target><sdl:seg-defs><sdl:seg id="1" conf="Draft"/></sdl:seg-defs></trans-unit>',
        'xmlns:sdl="http://sdl.com/FileTypes/SdlXliff/1.0"'
      )
    ),
    file(
      'd.mqxliff',
      xliff(
        '<trans-unit id="1" mq:status="NotStarted"><source>Click now.</source><target/></trans-unit>',
        'xmlns:mq="MQXliff"'
      )
    ),
    await xlsx(),
    await pptx(),
  ];
}

/** The exported file as text; archives as their parts. */
async function exported(project: Project, segments = project.structuredSegments!) {
  let out: { name: string; content: string | Blob | Uint8Array } | null = null;
  await exportOriginalFormat(project, segments, {
    emptySegmentPolicy: 'keep-empty',
    save: async (name, content): Promise<SaveFileResult> => {
      out = { name, content };
      return { saved: true };
    },
  });
  const { name, content } = out!;
  if (typeof content === 'string') return { name, parts: { '': content } };
  const bytes =
    content instanceof Uint8Array
      ? content
      : await new Promise<Uint8Array>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
          reader.readAsArrayBuffer(content);
        });
  const zip = await JSZip.loadAsync(bytes);
  const parts: Record<string, string> = {};
  for (const path of Object.keys(zip.files).sort()) {
    parts[path] = await zip.files[path].async('string');
  }
  return { name, parts };
}

function single(payload: ImportedProjectPayload): Project {
  return {
    ...createProject('tek'),
    importedFile: payload.importedFile,
    structuredSegments: payload.segments,
    confirmedSegmentIds: payload.confirmedSegmentIds ?? {},
  };
}

/** Confirms and translates the same way wherever the segment is. */
function translate(p: Project): Project {
  return {
    ...applySegmentsToProject(
      p,
      p.structuredSegments!.map((s) => ({ ...s, target: `«${s.source}»` }))
    ),
    confirmedSegmentIds: Object.fromEntries(p.structuredSegments!.map((s) => [s.id, true])),
  };
}

function together(payloads: ImportedProjectPayload[]): Project {
  return addFilesToProject(createProject('çok'), payloads, createFileIds(payloads.length));
}

async function read(files: File[]) {
  return Promise.all(files.map((f) => importTranslationFile(f, { sourceLang: 'EN' })));
}

const text = async (...files: Array<[string, string]>) =>
  read(files.map(([name, content]) => file(name, content)));

describe('projects with several files', () => {
  it('exports every format exactly as a project of its own would', async () => {
    const payloads = await read(await everyFormat());
    const project = translate(together(payloads));
    expect(new Set(project.files!.map((f) => f.info.format)).size).toBe(
      13
    );
    for (const [i, f] of project.files!.entries()) {
      const alone = await exported(translate(single(payloads[i])));
      const fromProject = await exported(
        fileView(project, f),
        segmentsOfFile(project.structuredSegments!, f.id)
      );
      expect(fromProject, f.info.fileName).toEqual(alone);
      expect(JSON.stringify(alone.parts), f.info.fileName).toContain('«');
    }
  });

  it('numbers segments through the files and keeps their IDs apart', async () => {
    const project = together(await text(['a.txt', 'One\n\nTwo'], ['b.txt', 'One\n\nTwo']));
    const segments = project.structuredSegments!;
    expect(segments.map((s) => s.index)).toEqual([1, 2, 3, 4]);
    expect(new Set(segments.map((s) => s.id)).size).toBe(4);
    const lines = segments.map((s) => s.lineGroup);
    expect(lines).toEqual([...lines].sort((a, b) => a - b));
    expect(new Set(lines).size).toBe(4);
    expect(project.importedFile).toBeUndefined();
  });

  it('adds a file to a single-file project without touching its segments', async () => {
    const [a, b] = await text(['a.txt', 'One\n\nTwo'], ['b.json', '{"k":"Three"}']);
    const before = { ...single(a), confirmedSegmentIds: { [a.segments[0].id]: true } };
    const after = addFilesToProject(before, [b], createFileIds(1));
    expect(after.files!.map((f) => f.info.fileName)).toEqual(['a.txt', 'b.json']);
    expect(after.structuredSegments!.slice(0, 2).map((s) => s.id)).toEqual(
      a.segments.map((s) => s.id)
    );
    expect(after.confirmedSegmentIds).toEqual(before.confirmedSegmentIds);
    expect(fileOfSegment(after, after.structuredSegments![2])?.info.fileName).toBe('b.json');
    expect(summarizeFiles(after, after.structuredSegments!).map((f) => f.percent)).toEqual([50, 0]);
  });

  it('removes a file with everything recorded for it, and moves files', async () => {
    const project = together(
      await text(['a.txt', 'One'], ['b.txt', 'Two'], ['c.txt', 'Three'])
    );
    const [a, b, c] = project.files!;
    const [, segB, segC] = project.structuredSegments!;
    const image = { id: 'i', name: 'x.png', mime: 'image/png' as const, size: 1 };
    const full: Project = {
      ...project,
      confirmedSegmentIds: { [segB.id]: true, [segC.id]: true },
      revisionBaselines: { [segB.id]: { target: '', confirmed: false } },
      images: { i: image },
      segmentImageIds: { [segB.id]: ['i'] },
    };
    const less = removeFileFromProject(full, b.id);
    expect(less.files).toEqual([a, c]);
    expect(less.structuredSegments!.map((s) => [s.source, s.index])).toEqual([
      ['One', 1],
      ['Three', 2],
    ]);
    expect(less.confirmedSegmentIds).toEqual({ [segC.id]: true });
    expect(less.revisionBaselines).toEqual({});
    expect(less.images).toEqual({});

    const moved = moveFileInProject(full, c.id, -1);
    expect(moved.structuredSegments!.map((s) => s.source)).toEqual(['One', 'Three', 'Two']);
    expect(moved.confirmedSegmentIds).toEqual(full.confirmedSegmentIds);
    const lines = moved.structuredSegments!.map((s) => s.lineGroup);
    expect(new Set(lines).size).toBe(3);
    expect(moveFileInProject(full, a.id, -1)).toBe(full);
    // The last file stays: an empty project is made by clearing it
    const one = removeFileFromProject(less, c.id);
    expect(removeFileFromProject(one, a.id)).toBe(one);
  });

  it('splits and merges inside one file only', async () => {
    // Paragraph numbers in meta start again in every file
    const files = [
      await docx('a.docx', 'Alpha one. Alpha two.', 'Alpha three.'),
      await docx('b.docx', 'Beta one. Beta two.', 'Beta three.'),
    ];
    const payloads = await read(files);
    const project = together(payloads);
    const segments = project.structuredSegments!;
    const lastOfA = payloads[0].segments.length - 1;
    expect(canMergeWithNext(segments, lastOfA, 'docx').canMerge).toBe(false);
    expect(() => mergeSegments(segments, lastOfA, 'docx')).toThrow('Farklı dosyalardaki');

    const merged = mergeSegments(segments, 1, 'docx');
    const alone = mergeSegments(payloads[0].segments, 1, 'docx');
    const [a, b] = project.files!;
    expect(segmentsOfFile(merged, a.id).map((s) => s.meta)).toEqual(alone.map((s) => s.meta));
    expect(segmentsOfFile(merged, b.id).map((s) => s.meta)).toEqual(
      payloads[1].segments.map((s) => s.meta)
    );
    expect(merged.map((s) => s.index)).toEqual(merged.map((_, i) => i + 1));

    const committed = translate(commitSplitOrMergeToProject(project, merged, [], []));
    const out = await exported(
      fileView(committed, b),
      segmentsOfFile(committed.structuredSegments!, b.id)
    );
    expect(out).toEqual(await exported(translate(single(payloads[1]))));

    const split = splitSegmentAt(segments, segments.length - 1, 5);
    expect(split.every((s) => s.fileId)).toBe(true);
    expect(split.at(-1)!.fileId).toBe(b.id);
    const undone = undoSplitOrMergeOnProject(
      commitSplitOrMergeToProject(project, split, [], []),
      { before: segments, after: split, index: segments.length - 1 }
    );
    expect(undone!.structuredSegments!.map((s) => [s.id, s.index, s.fileId])).toEqual(
      segments.map((s) => [s.id, s.index, s.fileId])
    );
  });

  it('keeps the paragraphs of different files apart while reading', async () => {
    const payloads = await read([
      await docx('a.docx', 'Only one.'),
      await docx('b.docx', 'Only one.'),
      file('c.md', 'Some text. More text.\n'),
    ]);
    const project = together(payloads);
    const paragraphs = groupFilesIntoParagraphs(project.structuredSegments!, project.files!);
    expect(paragraphs.map((p) => p.map((s) => s.source))).toEqual([
      ['Only one.'],
      ['Only one.'],
      ['Some text.', 'More text.'],
    ]);
  });

  it('counts a text repeated across files once in full, and files add up', async () => {
    const project = together(
      await text(['a.txt', 'Save all changes\n\nOpen file'], ['b.txt', 'Save all changes\n\nClose it now'])
    );
    const names = fileLabels(project.files!);
    const result = await analyzeProjectSegments(project.structuredSegments!, 'EN', {
      targetLang: 'TR',
      scoreLookup: async (queries) => queries.map(() => 0),
      fileLabels: names,
    });
    const words = (r: typeof result, key: string) =>
      r.buckets.find((b) => b.key === key)!.words;
    expect(result.totalWords).toBe(11);
    expect(words(result, 'repetition')).toBe(3);
    expect(result.files!.map((f) => [f.label, f.result.totalWords])).toEqual([
      ['a.txt', 5],
      ['b.txt', 6],
    ]);
    expect(words(result.files![0].result, 'no_match')).toBe(5);
    expect(words(result.files![1].result, 'repetition')).toBe(3);
  });

  it('tells files with the same name apart', async () => {
    const project = together(await text(['a.txt', 'One'], ['a.txt', 'Two']));
    expect(Object.values(fileLabels(project.files!))).toEqual(['a.txt', 'a.txt (2)']);
  });
});

