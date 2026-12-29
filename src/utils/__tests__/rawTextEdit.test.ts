import { describe, expect, it } from 'vitest';
import type { Project } from '../../types/qa';
import { applyRawTextEdit } from '../rawTextEdit';
import { buildSegments } from '../segmenter';

const SOURCE = 'Apple\nBanana\nCherry';
const TARGET = 'Elma\nMuz\nKiraz';
const ids = buildSegments(SOURCE, TARGET, 'line').map((s) => s.id);

const project = (over: Partial<Project> = {}): Project => ({
  id: 'p',
  name: 'p',
  sourceText: SOURCE,
  targetText: TARGET,
  glossaryText: '',
  segmentationMode: 'line',
  confirmedSegmentIds: { [ids[1]]: true, [ids[2]]: true },
  lockedSegmentIds: { [ids[2]]: true },
  segmentComments: { [ids[1]]: 'note' },
  updatedAt: 0,
  ...over,
});

/** Source texts of the rows flagged in \`map\`. */
const rows = (p: Project, map: Record<string, unknown> | undefined) =>
  buildSegments(p.sourceText, p.targetText, p.segmentationMode)
    .filter((s) => map?.[s.id])
    .map((s) => s.source);

describe('applyRawTextEdit', () => {
  it('moves state with its row when a line is inserted in both texts', () => {
    const mid = applyRawTextEdit(project(), {
      targetText: 'YENİ\n' + TARGET,
    });
    // Until the source follows, no pair matches what was confirmed
    expect(rows(mid, mid.confirmedSegmentIds)).toEqual([]);

    const p = applyRawTextEdit(project({ targetText: '\n' + TARGET, sourceText: 'New\n' + SOURCE, structuredSegments: buildSegments(SOURCE, TARGET, 'line') }), {});
    expect(rows(p, p.confirmedSegmentIds)).toEqual(['Banana', 'Cherry']);
    expect(rows(p, p.lockedSegmentIds)).toEqual(['Cherry']);
    expect(rows(p, p.segmentComments)).toEqual(['Banana']);
  });

  it('never leaves a confirmation on a sentence that was not confirmed', () => {
    const p = applyRawTextEdit(project(), { sourceText: 'New\n' + SOURCE });
    expect(rows(p, p.confirmedSegmentIds)).toEqual([]);
  });

  it('drops only the confirmation of the edited row', () => {
    const src = applyRawTextEdit(project(), {
      sourceText: 'Apple\nBananas\nCherry',
    });
    expect(rows(src, src.confirmedSegmentIds)).toEqual(['Cherry']);
    expect(rows(src, src.segmentComments)).toEqual(['Bananas']);

    const tgt = applyRawTextEdit(project(), { targetText: 'Elma\nMuzlar\nKiraz' });
    expect(rows(tgt, tgt.confirmedSegmentIds)).toEqual(['Cherry']);
  });

  it('keeps confirmations when nothing changed', () => {
    const p = applyRawTextEdit(project(), { sourceText: SOURCE });
    expect(rows(p, p.confirmedSegmentIds)).toEqual(['Banana', 'Cherry']);
  });
});
