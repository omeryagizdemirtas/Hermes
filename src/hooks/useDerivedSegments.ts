import { useMemo, useRef } from 'react';
import {
  resolveSegmentStatus,
  type Project,
  type Segment,
} from '../types/qa';
import { buildSegments } from '../utils/segmenter';

/** Segments of a project with their resolved status, locks, comments and limits. */
export function useDerivedSegments(activeProject: Project): Segment[] {
  // Structural-sharing cache for derived (plain-text) segments so unchanged rows keep identity
  const derivedSegmentCacheRef = useRef<Map<string, Segment>>(new Map());

  return useMemo(() => {
    const confirmed = activeProject.confirmedSegmentIds ?? {};
    const aiDrafts = activeProject.aiTranslatedSegmentIds ?? {};
    if (Array.isArray(activeProject.structuredSegments)) {
      return activeProject.structuredSegments.map((seg) => {
        const status = resolveSegmentStatus(seg, confirmed, aiDrafts);
        return seg.status === status ? seg : { ...seg, status };
      });
    }
    const built = buildSegments(
      activeProject.sourceText,
      activeProject.targetText,
      activeProject.segmentationMode
    );
    const locks = activeProject.lockedSegmentIds ?? {};
    const comments = activeProject.segmentComments ?? {};
    const maxCharsMap = activeProject.maxCharsBySegmentId ?? {};
    const prevCache = derivedSegmentCacheRef.current;
    const nextCache = new Map<string, Segment>();

    const result = built.map((seg) => {
      const locked = locks[seg.id] ? true : undefined;
      const comment = comments[seg.id] ? comments[seg.id] : undefined;
      const maxChars =
        maxCharsMap[seg.id] && maxCharsMap[seg.id] > 0
          ? maxCharsMap[seg.id]
          : undefined;
      const status = resolveSegmentStatus(seg, confirmed, aiDrafts);
      const prev = prevCache.get(seg.id);
      const reusable =
        prev !== undefined &&
        prev.index === seg.index &&
        prev.lineGroup === seg.lineGroup &&
        prev.source === seg.source &&
        prev.target === seg.target &&
        prev.locked === locked &&
        prev.comment === comment &&
        prev.maxChars === maxChars &&
        prev.status === status;
      const finalSeg: Segment = reusable
        ? prev
        : {
            ...seg,
            status,
            ...(locked ? { locked } : {}),
            ...(comment ? { comment } : {}),
            ...(maxChars !== undefined ? { maxChars } : {}),
          };
      nextCache.set(seg.id, finalSeg);
      return finalSeg;
    });

    derivedSegmentCacheRef.current = nextCache;
    return result;
  }, [
    activeProject.importedFile,
    activeProject.structuredSegments,
    activeProject.sourceText,
    activeProject.targetText,
    activeProject.segmentationMode,
    activeProject.confirmedSegmentIds,
    activeProject.aiTranslatedSegmentIds,
    activeProject.lockedSegmentIds,
    activeProject.segmentComments,
    activeProject.maxCharsBySegmentId,
  ]);
}
