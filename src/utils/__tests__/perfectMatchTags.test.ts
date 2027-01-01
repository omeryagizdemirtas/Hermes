import { describe, expect, it } from 'vitest';
import { runDeterministicQa } from '../../engine/deterministicQa';
import type { Segment } from '../../types/qa';
import { getMissingSourceTagIndices, matchTags, parseAtomicTags } from '../atomicTags';

const PM_A = '<g id="pm7d570a0a-da72-4656-843c-3be1cc0da5d4">';
const PM_B = '<g id="pmb2a405fd-0a7f-4e42-ba62-3e0232df189c">';
const SOURCE = 'Keep it <g id="5">dry</g>, and <g id="8">cool</g><x id="9"/>.';

const tagIssues = (target: string) => {
  const segment = { id: 's', index: 1, lineGroup: 0, source: SOURCE, target } as Segment;
  return runDeterministicQa([segment], []).filter((i) => i.category === 'tag_mismatch');
};

describe('tags renamed by Trados PerfectMatch', () => {
  it('stand for the source tags and show their numbers', () => {
    const target = `Es ${PM_A}trocken</g> und ${PM_B}kühl</g> halten<x id="9"/>.`;
    expect(getMissingSourceTagIndices(SOURCE, target).size).toBe(0);
    expect(tagIssues(target)).toEqual([]);
    expect(
      parseAtomicTags(target, { referenceSource: SOURCE }).map((t) => t.compactLabel)
    ).toEqual(['5', '/5', '8', '/8', '9/']);
  });

  it('only take what the other tags leave', () => {
    const target = `${PM_A}Kühl</g> und <g id="5">trocken</g> halten<x id="9"/>.`;
    expect(tagIssues(target)).toEqual([]);
    expect(
      parseAtomicTags(target, { referenceSource: SOURCE }).map((t) => t.compactLabel)
    ).toEqual(['8', '/8', '5', '/5', '9/']);
  });

  it('do not hide a tag that is really missing, too many or of another kind', () => {
    expect([...getMissingSourceTagIndices(SOURCE, `${PM_A}trocken</g><x id="9"/>`)]).toEqual([
      2, 3,
    ]);
    expect(matchTags(['<g id="5">'], [PM_A, PM_B]).extra).toEqual([1]);
    expect(matchTags(['<x id="5"/>'], [PM_A])).toMatchObject({ missing: [0], extra: [0] });
  });

  it('leave any other wrong number an error', () => {
    const target = 'Es <g id="6">trocken</g> und <g id="8">kühl</g> halten<x id="9"/>.';
    expect([...getMissingSourceTagIndices(SOURCE, target)]).toEqual([0]);
    expect(tagIssues(target)).toHaveLength(1);
  });
});
