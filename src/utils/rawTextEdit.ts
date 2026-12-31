import { resolveSegmentStatus, type Project, type Segment } from '../types/qa';
import { isFileProject } from './projectFiles';
import { carryRevisionState, getWorkMode } from './revision';
import { remapSegmentImages } from './segmentImages';
import { buildSegments } from './segmenter';

type RawTextPatch = Partial<
  Pick<Project, 'sourceText' | 'targetText' | 'segmentationMode'>
>;

/** For each new segment, finds the old segment it continues (or undefined). */
function alignSegments(
  oldSegs: Segment[],
  newSegs: Segment[]
): Array<Segment | undefined> {
  const result = new Array<Segment | undefined>(newSegs.length).fill(undefined);
  const shared = Math.min(oldSegs.length, newSegs.length);

  let head = 0;
  while (head < shared && oldSegs[head].source === newSegs[head].source) {
    result[head] = oldSegs[head];
    head++;
  }
  let tail = 0;
  while (
    tail < shared - head &&
    oldSegs[oldSegs.length - 1 - tail].source ===
      newSegs[newSegs.length - 1 - tail].source
  ) {
    result[newSegs.length - 1 - tail] = oldSegs[oldSegs.length - 1 - tail];
    tail++;
  }

  if (oldSegs.length === newSegs.length) {
    // Same row count: the rows in between were edited in place
    for (let i = head; i < newSegs.length - tail; i++) result[i] = oldSegs[i];
    return result;
  }

  const bySource = new Map<string, Segment[]>();
  for (const seg of oldSegs.slice(head, oldSegs.length - tail)) {
    const list = bySource.get(seg.source);
    if (list) list.push(seg);
    else bySource.set(seg.source, [seg]);
  }
  for (let i = head; i < newSegs.length - tail; i++) {
    result[i] = bySource.get(newSegs[i].source)?.shift();
  }
  return result;
}

/**
 * Applies a raw source / target / segmentation edit to a plain-text project.
 * Segment IDs are positional, so per-segment state is moved to the row it
 * belongs to; confirmations survive only where source AND target are unchanged.
 */
export function applyRawTextEdit(
  project: Project,
  patch: RawTextPatch
): Project {
  const next: Project = { ...project, ...patch };
  if (isFileProject(project)) return next;

  const oldSegs =
    project.structuredSegments ??
    buildSegments(
      project.sourceText,
      project.targetText,
      project.segmentationMode
    );
  const newSegs = buildSegments(
    next.sourceText,
    next.targetText,
    next.segmentationMode
  );
  const aligned = alignSegments(oldSegs, newSegs);

  const confirmedSegmentIds: Record<string, boolean> = {};
  const aiTranslatedSegmentIds: Record<string, boolean> = {};
  const propagatedSegmentIds: NonNullable<Project['propagatedSegmentIds']> = {};
  const lockedSegmentIds: Record<string, boolean> = {};
  const segmentComments: Record<string, string> = {};
  const maxCharsBySegmentId: Record<string, number> = {};
  const unchangedIds = new Map<string, string>();

  newSegs.forEach((seg, i) => {
    const old = aligned[i];
    if (!old) return;
    if (old.locked || project.lockedSegmentIds?.[old.id]) {
      lockedSegmentIds[seg.id] = true;
    }
    const comment = old.comment ?? project.segmentComments?.[old.id];
    if (comment) segmentComments[seg.id] = comment;
    const maxChars = old.maxChars ?? project.maxCharsBySegmentId?.[old.id];
    if (maxChars) maxCharsBySegmentId[seg.id] = maxChars;

    if (old.source !== seg.source || old.target !== seg.target) return;
    unchangedIds.set(old.id, seg.id);
    const mark = project.propagatedSegmentIds?.[old.id];
    if (mark) propagatedSegmentIds[seg.id] = mark;
    const status = resolveSegmentStatus(
      old,
      project.confirmedSegmentIds,
      project.aiTranslatedSegmentIds
    );
    if (status === 'confirmed') confirmedSegmentIds[seg.id] = true;
    if (status === 'machine_draft') aiTranslatedSegmentIds[seg.id] = true;
  });

  return {
    ...next,
    structuredSegments: undefined,
    confirmedSegmentIds,
    aiTranslatedSegmentIds,
    propagatedSegmentIds,
    ...carryRevisionState(
      project,
      getWorkMode(project),
      newSegs.map((seg, i) => ({ old: aligned[i], next: seg }))
    ),
    ...remapSegmentImages(
      project,
      newSegs.map((seg, i) => ({ oldId: aligned[i]?.id, newId: seg.id }))
    ),
    lockedSegmentIds,
    segmentComments,
    maxCharsBySegmentId,
    errorSpans: project.errorSpans?.flatMap((span) => {
      const segmentId = unchangedIds.get(span.segmentId);
      return segmentId ? [{ ...span, segmentId }] : [];
    }),
  };
}
