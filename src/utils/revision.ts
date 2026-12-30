import type {
  Project,
  RevisionBaseline,
  Segment,
  SegmentStatus,
  WorkMode,
} from '../types/qa';
import { applySegmentsToProject } from './projectModel';
import { buildSegments } from './segmenter';
import { normalizeNewlines } from './trackChanges';

/**
 * ISO 17100 revision state of a project.
 *
 * - `revisionBaselines[id]`: the target as it was before the first edit made in
 *   Revizyon or Son Okuma. Present = the segment has open tracked changes.
 * - `reviewedSegmentIds[id]`: the reviser approved the current text. Separate
 *   from `confirmedSegmentIds`, the translator's own approval.
 */
export type RevisionState = Required<
  Pick<Project, 'revisionBaselines' | 'reviewedSegmentIds'>
>;

export const WORK_MODES: { id: WorkMode; label: string; hint: string }[] = [
  { id: 'translation', label: 'Çeviri', hint: 'Kaynak ve hedef yan yana' },
  {
    id: 'revision',
    label: 'Revizyon',
    hint: 'Değişiklikler izlenir, kabul veya reddedilir',
  },
  {
    id: 'proofreading',
    label: 'Son Okuma',
    hint: 'Yalnızca hedef metin, kesintisiz belge olarak',
  },
];

export function getWorkMode(project: Project): WorkMode {
  return project.workMode ?? 'translation';
}

export function projectSegments(p: Project): Segment[] {
  return (
    p.structuredSegments ??
    buildSegments(p.sourceText, p.targetText, p.segmentationMode)
  );
}

export function sameText(a: string, b: string): boolean {
  return a === b || normalizeNewlines(a) === normalizeNewlines(b);
}

/**
 * Carries revision state from old segments to new ones. `pairs` says which old
 * segment each new one continues; one with another source starts afresh.
 */
export function carryRevisionState(
  before: Project,
  mode: WorkMode,
  pairs: Iterable<{ old: Segment | undefined; next: Segment }>
): RevisionState {
  const revisionBaselines: RevisionState['revisionBaselines'] = {};
  const reviewedSegmentIds: RevisionState['reviewedSegmentIds'] = {};
  for (const { old, next } of pairs) {
    if (!old || old.source !== next.source) continue;
    const unchanged = sameText(old.target, next.target);
    if (unchanged && before.reviewedSegmentIds?.[old.id]) {
      reviewedSegmentIds[next.id] = true;
    }
    const baseline =
      before.revisionBaselines?.[old.id] ??
      (unchanged || mode === 'translation'
        ? undefined
        : {
            target: old.target,
            confirmed: Boolean(before.confirmedSegmentIds[old.id]),
          });
    // Typing the original text back leaves nothing to accept or reject
    if (baseline && !sameText(baseline.target, next.target)) {
      revisionBaselines[next.id] = baseline;
    }
  }
  return { revisionBaselines, reviewedSegmentIds };
}

/**
 * Runs after every project update, so each way of changing a target (typing,
 * AGT, find & replace, QA fix, propagation, clearing) is tracked the same way.
 * An update that sets the revision fields itself is left alone.
 */
export function trackProjectUpdate(before: Project, after: Project): Project {
  if (
    after.revisionBaselines !== before.revisionBaselines ||
    after.reviewedSegmentIds !== before.reviewedSegmentIds
  ) {
    return after;
  }
  if (
    after.structuredSegments === before.structuredSegments &&
    after.sourceText === before.sourceText &&
    after.targetText === before.targetText &&
    after.segmentationMode === before.segmentationMode
  ) {
    return after;
  }
  const mode = getWorkMode(after);
  const hasState = [before.revisionBaselines, before.reviewedSegmentIds].some(
    (map) => map && Object.keys(map).length > 0
  );
  if (mode === 'translation' && !hasState) return after;

  const oldById = new Map(projectSegments(before).map((s) => [s.id, s]));
  return {
    ...after,
    ...carryRevisionState(
      before,
      mode,
      projectSegments(after).map((next) => ({ old: oldById.get(next.id), next }))
    ),
  };
}

function without<T>(
  map: Record<string, T> | undefined,
  ids: Iterable<string>
): Record<string, T> {
  const next = { ...map };
  for (const id of ids) delete next[id];
  return next;
}

/** Keeps the new text; the change is no longer marked. */
export function acceptChanges(p: Project, segmentIds: string[]): Project {
  return {
    ...p,
    revisionBaselines: without(p.revisionBaselines, segmentIds),
  };
}

/** Rejecting would change the text of a locked segment: those stay as they are. */
export function rejectableIds(p: Project, segmentIds: string[]): string[] {
  const wanted = new Set(segmentIds.filter((id) => p.revisionBaselines?.[id]));
  return projectSegments(p)
    .filter((s) => wanted.has(s.id) && !s.locked && !p.lockedSegmentIds?.[s.id])
    .map((s) => s.id);
}

/** Brings back the text, and the translator's approval, from before revision. */
export function rejectChanges(p: Project, segmentIds: string[]): Project {
  const ids = rejectableIds(p, segmentIds);
  if (ids.length === 0) return p;
  const baselines = p.revisionBaselines as Record<string, RevisionBaseline>;
  const wanted = new Set(ids);
  const confirmedSegmentIds = without(p.confirmedSegmentIds, ids);
  const segments = projectSegments(p).map((s): Segment => {
    if (!wanted.has(s.id)) return s;
    const { target, confirmed } = baselines[s.id];
    if (confirmed) confirmedSegmentIds[s.id] = true;
    const status: SegmentStatus = confirmed
      ? 'confirmed'
      : target.trim()
        ? 'draft'
        : 'empty';
    return { ...s, target, status };
  });
  return {
    ...applySegmentsToProject(p, segments),
    confirmedSegmentIds,
    aiTranslatedSegmentIds: without(p.aiTranslatedSegmentIds, ids),
    revisionBaselines: without(p.revisionBaselines, ids),
    reviewedSegmentIds: without(p.reviewedSegmentIds, ids),
  };
}

export function setReviewed(
  p: Project,
  segmentId: string,
  reviewed: boolean
): Project {
  const reviewedSegmentIds = without(p.reviewedSegmentIds, [segmentId]);
  if (reviewed) reviewedSegmentIds[segmentId] = true;
  return { ...p, reviewedSegmentIds };
}
