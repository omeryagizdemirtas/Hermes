import type { Project, Segment } from '../types/qa';

/**
 * Segments that took part in a propagation. `propagated`: the text came from a
 * repeat and nobody has reviewed it. `own`: edited or confirmed since, or the
 * segment the text came from.
 */
export type PropagationMarks = NonNullable<Project['propagatedSegmentIds']>;

export interface PropagationRequest {
  segmentId: string;
  segmentIndex: number;
  source: string;
  translation: string;
  /** Other unlocked segments with the same source. */
  repeatCount: number;
  /** Locked ones, which are never changed. */
  lockedCount: number;
}

export type PropagationChoice = 'single' | 'all' | 'cancel';

/** Other segments with exactly the same source text (ignoring outer spaces). */
export function findRepeats(segments: Segment[], segment: Segment): Segment[] {
  const key = segment.source.trim();
  if (!key) return [];
  return segments.filter((s) => s.id !== segment.id && s.source.trim() === key);
}

/** Marks the text of these segments as the translator's own. */
export function markAsOwn(
  marks: PropagationMarks | undefined,
  segmentIds: Iterable<string>
): PropagationMarks | undefined {
  let next = marks;
  for (const id of segmentIds) {
    if (next?.[id] === 'propagated') next = { ...next, [id]: 'own' };
  }
  return next;
}

/**
 * The first translation fills its repeats silently. Once a group has been
 * propagated, a different translation in it needs a decision.
 */
export function requestPropagation(
  segment: Segment,
  repeats: Segment[],
  marks: PropagationMarks | undefined
): PropagationRequest | null {
  if (!marks || !segment.target.trim()) return null;
  if (![segment, ...repeats].some((s) => marks[s.id])) return null;
  const unlocked = repeats.filter((s) => !s.locked);
  if (unlocked.every((s) => s.target === segment.target)) return null;
  return {
    segmentId: segment.id,
    segmentIndex: segment.index,
    source: segment.source,
    translation: segment.target,
    repeatCount: unlocked.length,
    lockedCount: repeats.length - unlocked.length,
  };
}
