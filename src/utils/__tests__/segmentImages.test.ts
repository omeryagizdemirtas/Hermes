import { describe, expect, it } from 'vitest';
import type { Project, SegmentImage } from '../../types/qa';
import { createProject } from '../projectModel';
import { applyRawTextEdit } from '../rawTextEdit';
import {
  attachImage,
  detachImage,
  formatSegmentRange,
  imagesOfSegment,
  moveSegmentImages,
  parseSegmentRange,
  segmentsOfImage,
  setImageSegments,
  sniffImageMime,
} from '../segmentImages';

const image = (id: string): SegmentImage => ({
  id,
  name: `${id}.png`,
  mime: 'image/png',
  size: 10,
});
const ids = (p: Project, seg: string) => imagesOfSegment(p, seg).map((i) => i.id);
const base = createProject('P');

describe('segment images', () => {
  it('attaches, shares and drops an image with its last segment', () => {
    let p = attachImage(base, image('a'), ['s1']);
    p = attachImage(p, image('b'), ['s1']);
    p = attachImage(p, image('a'), ['s1']);
    expect(ids(p, 's1')).toEqual(['a', 'b']);

    p = setImageSegments(p, 'a', ['s2', 's3']);
    expect(ids(p, 's1')).toEqual(['b']);
    expect(segmentsOfImage(p, 'a').sort()).toEqual(['s2', 's3']);

    p = detachImage(p, 'a', 's2');
    expect(p.images).toHaveProperty('a');
    p = detachImage(p, 'a', 's3');
    expect(p.images).not.toHaveProperty('a');
    expect(Object.keys(p.segmentImageIds!)).toEqual(['s1']);
  });

  it('keeps image bytes out of the project', () => {
    const p = attachImage(base, image('a'), ['s1']);
    expect(JSON.stringify(p).length - JSON.stringify(base).length).toBeLessThan(200);
  });

  it('undoing a removal brings the same image back', () => {
    const p = attachImage(base, image('a'), ['s1']);
    const removed = detachImage(p, 'a', 's1');
    expect(attachImage(removed, image('a'), ['s1'])).toEqual(p);
  });

  it('follows split, merge and their undo', () => {
    let p = attachImage(base, image('a'), ['s1']);
    p = attachImage(p, image('b'), ['s2']);
    const before = p.segmentImageIds!;
    const merged = moveSegmentImages(p, ['s1', 's2'], ['s1']);
    expect(ids(merged, 's1')).toEqual(['a', 'b']);
    expect(ids(merged, 's2')).toEqual([]);

    const plus = attachImage(merged, image('c'), ['s1']);
    const undone = moveSegmentImages(plus, ['s1'], ['s1', 's2'], before);
    expect(ids(undone, 's1')).toEqual(['a', 'c']);
    expect(ids(undone, 's2')).toEqual(['b']);

    // Removed for good while merged: undo must not name an image that is gone
    const without = detachImage(merged, 'b', 's1');
    expect(ids(moveSegmentImages(without, ['s1'], ['s1', 's2'], before), 's2')).toEqual([]);

    const split = moveSegmentImages(p, ['s1'], ['s1', 's1-b']);
    expect(ids(split, 's1-b')).toEqual(['a']);
  });

  it('moves with its sentence when lines are inserted in plain text', () => {
    const text = applyRawTextEdit(base, { sourceText: 'One.\nTwo.', targetText: '' });
    const second = applyRawTextEdit(attachImage(text, image('a'), ['seg-2']), {
      sourceText: 'Zero.\nOne.\nTwo.',
    });
    const [segmentId] = segmentsOfImage(second, 'a');
    expect(segmentId).toBe('seg-3');
    const gone = applyRawTextEdit(second, { sourceText: 'Zero.' });
    expect(gone.images).toEqual({});
  });
});

describe('image files and segment ranges', () => {
  it('recognises images by content', () => {
    const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    expect(sniffImageMime(bytes('\x89PNG\r\n\x1a\n...'))).toBe('image/png');
    expect(sniffImageMime(bytes('\xff\xd8\xff\xe0'))).toBe('image/jpeg');
    expect(sniffImageMime(bytes('RIFF0000WEBPVP8'))).toBe('image/webp');
    expect(sniffImageMime(bytes('RIFF0000WAVE'))).toBeNull();
    expect(sniffImageMime(bytes('<svg onload="x">'))).toBeNull();
    expect(sniffImageMime(new Uint8Array())).toBeNull();
  });

  it('reads and writes segment ranges', () => {
    expect(parseSegmentRange('3, 5-8 7', 10)).toEqual([3, 5, 6, 7, 8]);
    expect(formatSegmentRange([8, 3, 5, 6, 7])).toBe('3, 5-8');
    for (const bad of ['', 'a', '0', '11', '8-5', '1-', '1-99999999']) {
      expect(parseSegmentRange(bad, 10), bad).toBeNull();
    }
  });
});
