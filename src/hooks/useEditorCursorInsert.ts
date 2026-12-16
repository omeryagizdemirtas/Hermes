import { useCallback, useRef, type RefObject } from 'react';
import type { Segment, SegmentationMode } from '../types/qa';

export interface UseEditorCursorInsertOptions {
  isStructuredFile: boolean;
  segmentationMode: SegmentationMode;
  segmentsByIdRef: RefObject<Map<string, Segment>>;
  textareaRefs: RefObject<Record<string, HTMLTextAreaElement | null>>;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onNotify: (msg: string) => void;
}

/**
 * Tracks per-segment textarea cursor offsets and handles click-to-insert for
 * source glossary terms (with smart punctuation/spacing) and inline tags.
 */
export function useEditorCursorInsert({
  isStructuredFile,
  segmentationMode,
  segmentsByIdRef,
  textareaRefs,
  onSegmentTargetChange,
  onNotify,
}: UseEditorCursorInsertOptions) {
  const cursorPositionsRef = useRef<
    Record<string, { start: number; end: number }>
  >({});

  const recordCursor = useCallback(
    (segmentId: string, el: HTMLTextAreaElement) => {
      cursorPositionsRef.current[segmentId] = {
        start: el.selectionStart ?? el.value.length,
        end: el.selectionEnd ?? el.value.length,
      };
    },
    []
  );

  const getInsertionRange = useCallback(
    (segment: Segment) => {
      const textarea = textareaRefs.current?.[segment.id];
      const currentVal = segment.target;

      if (textarea && document.activeElement === textarea) {
        return {
          start: textarea.selectionStart ?? currentVal.length,
          end: textarea.selectionEnd ?? currentVal.length,
        };
      }
      if (cursorPositionsRef.current[segment.id]) {
        return {
          start: Math.min(
            cursorPositionsRef.current[segment.id].start,
            currentVal.length
          ),
          end: Math.min(
            cursorPositionsRef.current[segment.id].end,
            currentVal.length
          ),
        };
      }
      return { start: currentVal.length, end: currentVal.length };
    },
    [textareaRefs]
  );

  const commitInsertion = useCallback(
    (segmentId: string, nextValue: string, nextCaret: number) => {
      onSegmentTargetChange(segmentId, nextValue);
      cursorPositionsRef.current[segmentId] = {
        start: nextCaret,
        end: nextCaret,
      };
      requestAnimationFrame(() => {
        const el = textareaRefs.current?.[segmentId];
        if (el) {
          el.focus();
          el.setSelectionRange(nextCaret, nextCaret);
        }
      });
    },
    [onSegmentTargetChange, textareaRefs]
  );

  const handleInsertGlossaryTerm = useCallback(
    (segmentId: string, targetTerm: string) => {
      const segment = segmentsByIdRef.current?.get(segmentId);
      if (!segment) return;
      if (segment.locked) {
        onNotify(`Segment #${segment.index} kilitli — terim eklenmedi.`);
        return;
      }
      const currentVal = segment.target;
      let { start, end } = getInsertionRange(segment);

      if (
        !isStructuredFile &&
        segmentationMode === 'auto' &&
        start === end &&
        start === currentVal.length &&
        /[.!?]$/.test(currentVal)
      ) {
        start = currentVal.length - 1;
        end = currentVal.length - 1;
      }

      const before = currentVal.slice(0, start);
      const after = currentVal.slice(end);
      const needsLeadingSpace =
        before.length > 0 && !/[\s([{'"“‘>-]$/.test(before);
      const needsTrailingSpace =
        after.length > 0 && !/^[\s.,!?;:)\]}'"”’<-]/.test(after);
      const insertion = `${needsLeadingSpace ? ' ' : ''}${targetTerm}${
        needsTrailingSpace ? ' ' : ''
      }`;
      commitInsertion(
        segmentId,
        before + insertion + after,
        before.length + insertion.length
      );
    },
    [
      isStructuredFile,
      segmentationMode,
      segmentsByIdRef,
      getInsertionRange,
      commitInsertion,
      onNotify,
    ]
  );

  const handleInsertTag = useCallback(
    (segmentId: string, tag: string) => {
      const segment = segmentsByIdRef.current?.get(segmentId);
      if (!segment) return;
      if (segment.locked) {
        onNotify(`Segment #${segment.index} kilitli — etiket eklenmedi.`);
        return;
      }
      const currentVal = segment.target;
      const { start, end } = getInsertionRange(segment);
      const before = currentVal.slice(0, start);
      const after = currentVal.slice(end);
      commitInsertion(
        segmentId,
        before + tag + after,
        before.length + tag.length
      );
    },
    [segmentsByIdRef, getInsertionRange, commitInsertion, onNotify]
  );

  return {
    recordCursor,
    handleInsertGlossaryTerm,
    handleInsertTag,
  };
}
