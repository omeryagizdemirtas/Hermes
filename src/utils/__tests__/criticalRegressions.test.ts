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
  commitSplitOrMergeToProject,
  mergeSegments,
  splitSegmentAt,
  undoSplitOrMergeOnProject,
} from '../segmentSplitMerge';

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const run = (text: string, bold = false) =>
  `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;

async function roundTrip(
  paragraphs: string[],
  edit: (segments: Segment[]) => Segment[]
) {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<w:document ${NS}><w:body>${paragraphs.map((p) => `<w:p>${p}</w:p>`).join('')}</w:body></w:document>`
  );
  const bytes = await zip.generateAsync({ type: 'arraybuffer' });
  const file = new File([bytes], 'a.docx');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes });
  const imported = await importTranslationFile(file);
  await exportOriginalFormat(
    { id: 'x', importedFile: imported.importedFile } as Project,
    edit(imported.segments)
  );
  const out = await JSZip.loadAsync(captured.content as Uint8Array);
  const xml = await out.file('word/document.xml')!.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const runs = Array.from(doc.getElementsByTagName('w:r'));
  return {
    text: runs.map((r) => r.textContent).join(''),
    bold: runs
      .filter((r) => r.getElementsByTagName('w:b').length > 0)
      .map((r) => r.textContent),
  };
}

describe('DOCX literal bracketed numbers (citations)', () => {
  it('survive export in plain paragraphs', async () => {
    const out = await roundTrip([run('See [1] and [23].')], (segs) =>
      segs.map((s) => ({ ...s, target: 'Bkz. [1] ve [23].' }))
    );
    expect(out.text).toBe('Bkz. [1] ve [23].');
  });

  it('survive next to real formatting tags without being confused with them', async () => {
    const out = await roundTrip(
      [run('See [1] and ') + run('bold', true) + run(' text [2]')],
      (segs) => segs
    );
    expect(out).toEqual({ text: 'See [1] and bold text [2]', bold: ['bold'] });
  });

  it.each([
    ['citation first', [run('See [1] now')], [run('a ') + run('bold', true)]],
    ['citation second', [run('a ') + run('bold', true)], [run('See [1] now')]],
  ])('survive merging with a formatted paragraph: %s', async (_n, a, b) => {
    const out = await roundTrip([...a, ...b], (segs) =>
      mergeSegments(segs, 0, 'docx')
    );
    expect(out.text).toContain('See [1] now');
    expect(out.bold).toEqual(['bold']);
  });
});

describe('undoSplitOrMergeOnProject', () => {
  const segments = (): Segment[] => [
    { id: 'a', index: 1, lineGroup: 0, source: 'one two', target: 'bir iki', maxChars: 9, status: 'confirmed' },
    { id: 'b', index: 2, lineGroup: 1, source: 'three', target: 'üç', status: 'draft' },
    { id: 'c', index: 3, lineGroup: 2, source: 'four', target: '', status: 'empty' },
  ];
  const project = (segs: Segment[]): Project => ({
    id: 'p',
    name: 'p',
    sourceText: '',
    targetText: '',
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: { a: true },
    structuredSegments: segs,
    updatedAt: 0,
  });
  const edit = (p: Project, id: string, target: string): Project => ({
    ...p,
    structuredSegments: p.structuredSegments!.map((s) =>
      s.id === id ? { ...s, target } : s
    ),
  });
  const split = () => {
    const before = segments();
    const after = splitSegmentAt(before, 0, 3, 3);
    const record = { before, after, index: 0 };
    return {
      record,
      p: commitSplitOrMergeToProject(project(before), after, [after[0].id, after[1].id]),
    };
  };
  const merge = () => {
    const before = segments();
    const after = mergeSegments(before, 0);
    const record = { before, after, index: 0 };
    return { record, p: commitSplitOrMergeToProject(project(before), after, ['a'], ['b']) };
  };

  it.each([
    ['split', split],
    ['merge', merge],
  ])('restores rows and confirmation, keeping unrelated work: %s', (_n, op) => {
    const { p, record } = op();
    const later = { ...edit(p, 'c', 'dört'), name: 'renamed' };
    const undone = undoSplitOrMergeOnProject(later, record)!;
    expect(undone.name).toBe('renamed');
    expect(undone.confirmedSegmentIds).toEqual({ a: true });
    expect(undone.structuredSegments).toMatchObject([
      segments()[0],
      segments()[1],
      { ...segments()[2], target: 'dört' },
    ]);
  });

  it('keeps text typed into the split / merged rows as a draft', () => {
    const s = split();
    const undoneSplit = undoSplitOrMergeOnProject(edit(s.p, 'a', 'BİR'), s.record)!;
    expect(undoneSplit.structuredSegments![0]).toMatchObject({ target: 'BİR iki', status: 'draft' });
    expect(undoneSplit.confirmedSegmentIds).toEqual({});

    const m = merge();
    const undoneMerge = undoSplitOrMergeOnProject(edit(m.p, 'a', 'YENİ'), m.record)!;
    expect(undoneMerge.structuredSegments!.map((x) => x.target)).toEqual(['YENİ', '', '']);
  });

  it('refuses when the segment structure changed again', () => {
    const { p, record } = split();
    const replaced = { ...p, structuredSegments: segments() };
    expect(undoSplitOrMergeOnProject(replaced, record)).toBeNull();
  });
});
