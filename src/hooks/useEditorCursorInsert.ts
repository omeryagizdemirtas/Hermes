import { useCallback, useRef, type RefObject } from 'react';
import type { TargetEditorHandle } from '../components/editor/AtomicTargetEditor';
import type { Segment, SegmentationMode } from '../types/qa';

export interface UseEditorCursorInsertOptions {
  isStructuredFile: boolean;
  segmentationMode: SegmentationMode;
  segmentsByIdRef: RefObject<Map<string, Segment>>;
  editorHandlesRef: RefObject<Record<string, TargetEditorHandle | null>>;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onActivateAndFocusSegment?: (
    segmentId: string,
    selectionRange?: { start: number; end: number }
  ) => void;
  onNotify: (msg: string) => void;
}

/**
 * Tracks per-segment target cursor offsets (CodeMirror 6 or passive rows) and
 * handles click-to-insert for source glossary terms and atomic inline tags.
 */
export function useEditorCursorInsert({
  isStructuredFile,
  segmentationMode,
  segmentsByIdRef,
  editorHandlesRef,
  onSegmentTargetChange,
  onActivateAndFocusSegment,
  onNotify,
}: UseEditorCursorInsertOptions) {
  const cursorPositionsRef = useRef<
    Record<string, { start: number; end: number }>
  >({});

  const recordCursor = useCallback(
    (segmentId: string, start: number, end: number) => {
      cursorPositionsRef.current[segmentId] = { start, end };
    },
    []
  );

  const getInsertionRange = useCallback(
    (segment: Segment) => {
      const handle = editorHandlesRef.current?.[segment.id];
      const currentVal = segment.target;

      if (handle && handle.isConnected()) {
        const range = handle.getSelectionRange();
        return {
          start: Math.min(range.start, currentVal.length),
          end: Math.min(range.end, currentVal.length),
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
    [editorHandlesRef]
  );

  const commitInsertion = useCallback(
    (
      segmentId: string,
      insertedText: string,
      replaceFrom: number,
      replaceTo: number,
      fallbackFullValue: string
    ) => {
      const nextCaret = replaceFrom + insertedText.length;
      cursorPositionsRef.current[segmentId] = {
        start: nextCaret,
        end: nextCaret,
      };

      const activeHandle = editorHandlesRef.current?.[segmentId];
      if (activeHandle && activeHandle.isConnected()) {
        // Dispatch directly into CodeMirror 6 so atomicRanges & Ctrl+Z history stay intact
        activeHandle.insertTextAtCursor(insertedText, replaceFrom, replaceTo);
        return;
      }

      // Passive row: update value and mount/focus CodeMirror right at the inserted caret
      onSegmentTargetChange(segmentId, fallbackFullValue);
      onActivateAndFocusSegment?.(segmentId, {
        start: nextCaret,
        end: nextCaret,
      });
    },
    [editorHandlesRef, onSegmentTargetChange, onActivateAndFocusSegment]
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
        insertion,
        start,
        end,
        before + insertion + after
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
      commitInsertion(segmentId, tag, start, end, before + tag + after);
    },
    [segmentsByIdRef, getInsertionRange, commitInsertion, onNotify]
  );

  return {
    recordCursor,
    handleInsertGlossaryTerm,
    handleInsertTag,
  };
}
