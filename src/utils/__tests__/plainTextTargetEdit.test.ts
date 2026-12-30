import { describe, expect, it } from 'vitest';
import type { Project } from '../../types/qa';
import { applySegmentsToProject, createProject } from '../projectModel';
import { applyRawTextEdit } from '../rawTextEdit';
import { buildSegments } from '../segmenter';

const project = (over: Partial<Project> = {}): Project => ({
  ...createProject('p'),
  sourceText: 'Welcome. Good morning.\n\nSee you.',
  targetText: 'Hoş geldiniz. Günaydın.\n\nGörüşürüz.',
  ...over,
});

const segmentsOf = (p: Project) =>
  p.structuredSegments ??
  buildSegments(p.sourceText, p.targetText, p.segmentationMode);

const typeInto = (p: Project, id: string, target: string) =>
  applySegmentsToProject(
    p,
    segmentsOf(p).map((s) => (s.id === id ? { ...s, target } : s))
  );

const targets = (p: Project) => segmentsOf(p).map((s) => s.target);

describe('target edits in plain-text projects', () => {
  it('keeps a second sentence in the segment it was typed in', () => {
    let p = project();
    for (const text of ['Hoş geldiniz. K', 'Hoş geldiniz. Ko', 'Hoş geldiniz. Kon']) {
      p = typeInto(p, 'seg-1', text);
    }
    expect(targets(p)).toEqual(['Hoş geldiniz. Kon', 'Günaydın.', 'Görüşürüz.']);
    expect(p.targetText).toBe('Hoş geldiniz. Kon Günaydın.\n\nGörüşürüz.');
  });

  it('does not pull the next translation up when a target is cleared', () => {
    const p = typeInto(project(), 'seg-1', '');
    expect(targets(p)).toEqual(['', 'Günaydın.', 'Görüşürüz.']);
  });

  it('keeps line breaks inside the edited segment', () => {
    const p = typeInto(project(), 'seg-1', 'Hoş\ngeldiniz.');
    expect(targets(p)).toEqual(['Hoş\ngeldiniz.', 'Günaydın.', 'Görüşürüz.']);
  });

  it('carries locks, notes and limits over and leaves the source text alone', () => {
    const before = project({
      sourceText: '  Welcome.  Good morning.\n\nSee you.\n',
      lockedSegmentIds: { 'seg-2': true },
      segmentComments: { 'seg-3': 'note' },
      maxCharsBySegmentId: { 'seg-1': 40 },
    });
    const p = typeInto(before, 'seg-1', 'Selam.');
    const [first, second, third] = segmentsOf(p);
    expect(first.maxChars).toBe(40);
    expect(second.locked).toBe(true);
    expect(third.comment).toBe('note');
    expect(p.sourceText).toBe(before.sourceText);
  });

  it('keeps the identity of rows that were not edited', () => {
    const p = typeInto(project(), 'seg-1', 'Selam.');
    const next = typeInto(p, 'seg-1', 'Selam!');
    expect(segmentsOf(next)[1]).toBe(segmentsOf(p)[1]);
  });

  it('still lets a raw text edit rebuild the rows', () => {
    const edited = typeInto(project(), 'seg-1', 'Selam.');
    const p = applyRawTextEdit(edited, { sourceText: 'Only line.', targetText: 'Tek satır.' });
    expect(targets(p)).toEqual(['Tek satır.']);
  });
});
