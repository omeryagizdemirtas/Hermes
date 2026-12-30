import type { SegmentFilter, SegmentIssueCounts } from '../components/editor/types';
import type { Segment } from '../types/qa';

export interface VirtualFilterContext {
  activeFilter: SegmentFilter;
  confirmedSegmentIds: Record<string, boolean>;
  aiTranslatedSegmentIds: Record<string, boolean>;
  issuesBySegment: Map<string, SegmentIssueCounts>;
  /** Revision state: open tracked changes and reviser approvals. */
  revisionBaselines?: Record<string, unknown>;
  reviewedSegmentIds?: Record<string, boolean>;
}

/**
 * Pure, O(N) segment filter shared between the virtualized editor and unit tests.
 */
export function filterSegmentsForView(
  segments: readonly Segment[],
  ctx: VirtualFilterContext
): Segment[] {
  const {
    activeFilter,
    confirmedSegmentIds,
    aiTranslatedSegmentIds,
    issuesBySegment,
  } = ctx;

  switch (activeFilter) {
    case 'unconfirmed':
      return segments.filter((s) => !confirmedSegmentIds[s.id]);
    case 'changed':
      return segments.filter((s) => ctx.revisionBaselines?.[s.id]);
    case 'unreviewed':
      return segments.filter((s) => !ctx.reviewedSegmentIds?.[s.id]);
    case 'empty':
      return segments.filter(
        (s) => s.source.trim().length > 0 && s.target.trim().length === 0
      );
    case 'qa_errors':
      return segments.filter((s) => {
        const c = issuesBySegment.get(s.id);
        return Boolean(c && c.critical + c.warning + c.suggestion > 0);
      });
    case 'ai_translated':
      return segments.filter(
        (s) => aiTranslatedSegmentIds[s.id] && !confirmedSegmentIds[s.id]
      );
    case 'locked':
      return segments.filter((s) => Boolean(s.locked));
    case 'commented':
      return segments.filter((s) => Boolean(s.comment?.trim()));
    case 'all':
    default:
      return segments as Segment[];
  }
}

/**
 * Builds an O(1) lookup map from segment ID to its index inside a list
 * (either full `segments` or filtered `visibleSegments`).
 */
export function buildSegmentIndexMap(
  segments: readonly Segment[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < segments.length; i++) {
    map.set(segments[i].id, i);
  }
  return map;
}

/**
 * Resolves a 1-based segment display index (`#1..#N`) to its segment ID and
 * current visible row index inside the virtualized list.
 */
export function resolveJumpTarget(
  allSegments: readonly Segment[],
  visibleIndexById: ReadonlyMap<string, number>,
  targetSegmentIndex: number
): {
  segment: Segment | null;
  visibleIndex: number | null;
  requiresFilterReset: boolean;
} {
  if (
    !Number.isFinite(targetSegmentIndex) ||
    targetSegmentIndex < 1 ||
    allSegments.length === 0
  ) {
    return { segment: null, visibleIndex: null, requiresFilterReset: false };
  }

  // Fast O(1) check when segment.index aligns with array position (standard case)
  const direct = allSegments[targetSegmentIndex - 1];
  const segment =
    direct && direct.index === targetSegmentIndex
      ? direct
      : (allSegments.find((s) => s.index === targetSegmentIndex) ?? null);

  if (!segment) {
    return { segment: null, visibleIndex: null, requiresFilterReset: false };
  }

  const visIdx = visibleIndexById.get(segment.id);
  if (visIdx === undefined) {
    return { segment, visibleIndex: null, requiresFilterReset: true };
  }

  return { segment, visibleIndex: visIdx, requiresFilterReset: false };
}

/**
 * Fast O(1) initial row height estimator for `@tanstack/react-virtual`.
 * Reduces scrollbar drift before ResizeObserver measures exact row heights.
 */
export function estimateSegmentRowHeight(
  segment: Segment | undefined,
  options?: { isSubtitleMode?: boolean; hasDefaultMaxChars?: boolean }
): number {
  if (!segment) return 60;

  const maxLen = Math.max(segment.source.length, segment.target.length);
  const srcLines = segment.source ? segment.source.split('\n').length : 1;
  const tgtLines = segment.target ? segment.target.split('\n').length : 1;
  const approxWrappedLines = Math.max(
    srcLines,
    tgtLines,
    Math.ceil(maxLen / 56),
    1
  );

  let height = 34 + approxWrappedLines * 24;
  if (options?.isSubtitleMode && segment.meta?.durationSec !== undefined) {
    height += 36;
  }
  if (segment.meta?.keyPath || segment.meta?.unitId) {
    height += 24;
  }
  if (segment.maxChars || options?.hasDefaultMaxChars) {
    height += 22;
  }
  if (segment.comment?.trim()) {
    height += 32;
  }
  return Math.max(58, height);
}
