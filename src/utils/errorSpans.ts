import type { ErrorSpanAnnotation, MqmDimension } from '../types/qa';

export type SpanSeverity = ErrorSpanAnnotation['severity'];

export interface AnnotatedTextRun {
  text: string;
  start: number;
  end: number;
  span?: ErrorSpanAnnotation;
}

export const SPAN_SEVERITY_META: Record<
  SpanSeverity,
  {
    label: string;
    shortLabel: string;
    multiplier: number;
    symbol: string;
  }
> = {
  minor: {
    label: 'Küçük (Minor)',
    shortLabel: 'Minor',
    multiplier: 1,
    symbol: '•',
  },
  major: {
    label: 'Büyük (Major)',
    shortLabel: 'Major',
    multiplier: 5,
    symbol: '▲',
  },
  critical: {
    label: 'Kritik (Critical)',
    shortLabel: 'Critical',
    multiplier: 25,
    symbol: '!',
  },
};

const SEVERITY_PRIORITY: Record<SpanSeverity, number> = {
  critical: 3,
  major: 2,
  minor: 1,
};

/**
 * Resolves a stored span's [start, end] offsets against the current target text.
 * If the text was edited after annotation, falls back to finding `selectedText`
 * so the reviewer's highlight survives minor surrounding edits.
 */
export function resolveErrorSpanRange(
  span: ErrorSpanAnnotation,
  targetText: string
): { start: number; end: number } | null {
  if (!targetText) return null;

  const clampedStart = Math.max(0, Math.min(span.start, targetText.length));
  const clampedEnd = Math.max(clampedStart, Math.min(span.end, targetText.length));

  if (
    clampedEnd > clampedStart &&
    (!span.selectedText ||
      targetText.slice(clampedStart, clampedEnd) === span.selectedText)
  ) {
    return { start: clampedStart, end: clampedEnd };
  }

  if (span.selectedText) {
    const idx = targetText.indexOf(span.selectedText);
    if (idx !== -1) {
      return { start: idx, end: idx + span.selectedText.length };
    }
  }

  if (clampedEnd > clampedStart) {
    return { start: clampedStart, end: clampedEnd };
  }

  return null;
}

/**
 * Slices `targetText` into sequential non-overlapping text runs with optional
 * attached `ErrorSpanAnnotation`. When two spans overlap, the higher-severity
 * (or earlier) span wins cleanly without corrupting character offsets.
 */
export function buildAnnotatedTextRuns(
  targetText: string,
  spans: readonly ErrorSpanAnnotation[]
): AnnotatedTextRun[] {
  if (!targetText) return [];
  if (!spans || spans.length === 0) {
    return [{ text: targetText, start: 0, end: targetText.length }];
  }

  const resolved: Array<{
    start: number;
    end: number;
    span: ErrorSpanAnnotation;
  }> = [];

  for (const span of spans) {
    const range = resolveErrorSpanRange(span, targetText);
    if (range) {
      resolved.push({ ...range, span });
    }
  }

  if (resolved.length === 0) {
    return [{ text: targetText, start: 0, end: targetText.length }];
  }

  // Sort by start ascending; if same start, higher severity wins
  resolved.sort(
    (a, b) =>
      a.start - b.start ||
      SEVERITY_PRIORITY[b.span.severity] - SEVERITY_PRIORITY[a.span.severity] ||
      a.end - b.end
  );

  // Merge non-overlapping segments cleanly
  const accepted: typeof resolved = [];
  for (const item of resolved) {
    const prev = accepted[accepted.length - 1];
    if (!prev) {
      accepted.push(item);
      continue;
    }
    if (item.start >= prev.end) {
      accepted.push(item);
    } else if (
      SEVERITY_PRIORITY[item.span.severity] >
      SEVERITY_PRIORITY[prev.span.severity]
    ) {
      // Truncate previous overlap if new span has strictly higher severity
      if (item.start > prev.start) {
        accepted[accepted.length - 1] = { ...prev, end: item.start };
        accepted.push(item);
      } else {
        accepted[accepted.length - 1] = item;
      }
    }
  }

  const runs: AnnotatedTextRun[] = [];
  let cursor = 0;

  for (const item of accepted) {
    if (item.start > cursor) {
      runs.push({
        text: targetText.slice(cursor, item.start),
        start: cursor,
        end: item.start,
      });
    }
    if (item.end > item.start) {
      runs.push({
        text: targetText.slice(item.start, item.end),
        start: item.start,
        end: item.end,
        span: item.span,
      });
    }
    cursor = Math.max(cursor, item.end);
  }

  if (cursor < targetText.length) {
    runs.push({
      text: targetText.slice(cursor),
      start: cursor,
      end: targetText.length,
    });
  }

  return runs;
}

/**
 * Creates a validated `ErrorSpanAnnotation` for a selected substring.
 */
export function createErrorSpan(params: {
  segmentId: string;
  targetText: string;
  start: number;
  end: number;
  severity: SpanSeverity;
  dimension?: MqmDimension;
  note?: string;
}): ErrorSpanAnnotation | null {
  const safeStart = Math.max(
    0,
    Math.min(params.start, params.targetText.length)
  );
  const safeEnd = Math.max(
    safeStart,
    Math.min(params.end, params.targetText.length)
  );
  if (safeEnd <= safeStart) return null;

  // Trim leading/trailing pure whitespace from selection while keeping exact offsets
  let trimStart = safeStart;
  let trimEnd = safeEnd;
  while (trimStart < trimEnd && /\s/.test(params.targetText[trimStart])) {
    trimStart++;
  }
  while (trimEnd > trimStart && /\s/.test(params.targetText[trimEnd - 1])) {
    trimEnd--;
  }
  if (trimEnd <= trimStart) return null;

  const selectedText = params.targetText.slice(trimStart, trimEnd);
  const cleanNote = params.note?.trim();

  return {
    id: `span-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    segmentId: params.segmentId,
    start: trimStart,
    end: trimEnd,
    selectedText,
    severity: params.severity,
    ...(params.dimension ? { dimension: params.dimension } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
    createdAt: Date.now(),
  };
}

/**
 * Computes UTF-16 [start, end] offsets inside an annotated text container whose
 * text runs carry `data-run-start` attributes (ignoring decorative badge/icon spans).
 */
export function getSelectionOffsetsFromRuns(
  container: HTMLElement
): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return null;

  const resolveEndpoint = (node: Node, offset: number): number | null => {
    let cur: Node | null = node;
    let runEl: HTMLElement | null = null;
    while (cur && cur !== container) {
      if (
        cur instanceof HTMLElement &&
        cur.hasAttribute('data-run-start')
      ) {
        runEl = cur;
        break;
      }
      cur = cur.parentNode;
    }
    if (!runEl) return null;

    const runStart = Number(runEl.getAttribute('data-run-start'));
    if (!Number.isFinite(runStart)) return null;

    // Count characters preceding (node, offset) inside the run's text nodes only
    const walker = document.createTreeWalker(runEl, NodeFilter.SHOW_TEXT);
    let localOffset = 0;
    let currentText: Node | null = walker.nextNode();
    while (currentText) {
      // Skip decorative aria-hidden badge symbols
      if (
        currentText.parentElement?.closest('[data-span-chrome="true"]')
      ) {
        currentText = walker.nextNode();
        continue;
      }
      if (currentText === node) {
        return runStart + localOffset + offset;
      }
      localOffset += currentText.textContent?.length ?? 0;
      currentText = walker.nextNode();
    }

    if (node === runEl) {
      return runStart + (offset > 0 ? localOffset : 0);
    }
    return runStart + localOffset;
  };

  const start = resolveEndpoint(range.startContainer, range.startOffset);
  const end = resolveEndpoint(range.endContainer, range.endOffset);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}
