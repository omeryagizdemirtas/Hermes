import { useCallback, useEffect, type RefObject } from 'react';
import type { Segment, TmMatch } from '../types/qa';

export type ShortcutProfileId = 'hermes' | 'trados' | 'memoq';

function getSelectedTextAnywhere(): string {
  const activeEl = document.activeElement;
  if (
    activeEl instanceof HTMLTextAreaElement ||
    activeEl instanceof HTMLInputElement
  ) {
    const start = activeEl.selectionStart ?? 0;
    const end = activeEl.selectionEnd ?? 0;
    if (end > start) {
      return activeEl.value.slice(start, end).trim();
    }
  }
  return window.getSelection()?.toString().trim() ?? '';
}

export interface UseGlobalEditorShortcutsOptions {
  profile?: ShortcutProfileId;
  segmentCount: number;
  activeSegment: Segment | null;
  fuzzyMatches: TmMatch[];
  onToggleGuide: () => void;
  onToggleSidebar: () => void;
  onRunQa: () => void;
  onOpenConcordance: (selectedText: string) => void;
  onApplyTmTarget: (targetText: string, label?: string) => void;
}

/**
 * Registers workspace-wide CAT shortcuts (`F1` Guide, `Ctrl+B` Sidebar,
 * `Ctrl+Shift+Enter` Run QA, `F3` Concordance, `Ctrl+1/2/3` Apply TM).
 * Structured for future Trados / memoQ shortcut profile overrides.
 */
export function useGlobalEditorShortcuts({
  segmentCount,
  activeSegment,
  fuzzyMatches,
  onToggleGuide,
  onToggleSidebar,
  onRunQa,
  onOpenConcordance,
  onApplyTmTarget,
}: UseGlobalEditorShortcutsOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'F1' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        onToggleGuide();
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'b'
      ) {
        e.preventDefault();
        onToggleSidebar();
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key === 'Enter' &&
        segmentCount > 0
      ) {
        e.preventDefault();
        onRunQa();
        return;
      }

      if (e.key === 'F3') {
        e.preventDefault();
        const selected = getSelectedTextAnywhere();
        onOpenConcordance(selected);
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key === '1' || e.key === '2' || e.key === '3')
      ) {
        const matchIdx = Number(e.key) - 1;
        const match = fuzzyMatches[matchIdx];
        if (activeSegment && match) {
          e.preventDefault();
          onApplyTmTarget(
            match.target_text,
            `%${match.score} TM (Ctrl+${e.key})`
          );
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    segmentCount,
    activeSegment,
    fuzzyMatches,
    onToggleGuide,
    onToggleSidebar,
    onRunQa,
    onOpenConcordance,
    onApplyTmTarget,
  ]);
}

export interface UseSegmentEditorShortcutsOptions {
  profile?: ShortcutProfileId;
  highlightedSegmentId: string | null;
  isModalBlocking: boolean;
  visibleSegmentsRef: RefObject<Segment[]>;
  segmentRefs: RefObject<Record<string, HTMLDivElement | null>>;
  textareaRefs: RefObject<Record<string, HTMLTextAreaElement | null>>;
  onOpenFind: (showReplace: boolean) => void;
  onRequestSplitSegment: (segmentId: string) => void;
  onRequestMergeWithNext: (segmentId: string) => void;
  onPreTranslateSegment: (segmentId: string) => void;
  onToggleLockSegment: (segmentId: string) => void;
  onConfirmSegment: (segmentId: string) => void;
  onSelectSegment: (segmentId: string) => void;
}

/**
 * Handles editor-scoped keyboard shortcuts (`Ctrl+F`, `Ctrl+H`, `Alt+Shift+S`,
 * `Alt+Shift+M`, `Alt+T`, `Ctrl+L`, `Ctrl+Enter`) and smooth focus progression
 * between segments. Never uses `Ctrl+Alt` (AltGr on Turkish Q keyboards).
 */
export function useSegmentEditorShortcuts({
  highlightedSegmentId,
  isModalBlocking,
  visibleSegmentsRef,
  segmentRefs,
  textareaRefs,
  onOpenFind,
  onRequestSplitSegment,
  onRequestMergeWithNext,
  onPreTranslateSegment,
  onToggleLockSegment,
  onConfirmSegment,
  onSelectSegment,
}: UseSegmentEditorShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'f') {
          e.preventDefault();
          onOpenFind(false);
          return;
        }
        if (key === 'h') {
          e.preventDefault();
          onOpenFind(true);
          return;
        }
      }

      if (
        highlightedSegmentId &&
        !isModalBlocking &&
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.getModifierState?.('AltGraph')
      ) {
        const lowerKey = e.key.toLowerCase();
        if (e.code === 'KeyS' || lowerKey === 's') {
          e.preventDefault();
          onRequestSplitSegment(highlightedSegmentId);
        } else if (e.code === 'KeyM' || lowerKey === 'm') {
          e.preventDefault();
          onRequestMergeWithNext(highlightedSegmentId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    highlightedSegmentId,
    isModalBlocking,
    onOpenFind,
    onRequestSplitSegment,
    onRequestMergeWithNext,
  ]);

  const handleSegmentKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLTextAreaElement>,
      segmentId: string,
      visibleIdx: number
    ) => {
      // Alt+Shift+S (Split) & Alt+Shift+M (Merge with next) — Turkish Q / AltGr safe
      if (
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.nativeEvent.getModifierState?.('AltGraph')
      ) {
        const lowerKey = e.key.toLowerCase();
        if (e.code === 'KeyS' || lowerKey === 's') {
          e.preventDefault();
          e.stopPropagation();
          onRequestSplitSegment(segmentId);
          return;
        }
        if (e.code === 'KeyM' || lowerKey === 'm') {
          e.preventDefault();
          e.stopPropagation();
          onRequestMergeWithNext(segmentId);
          return;
        }
      }

      // Alt+T -> Context-Aware AI Translate this segment
      if (
        e.altKey &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.key.toLowerCase() === 't'
      ) {
        e.preventDefault();
        e.stopPropagation();
        onPreTranslateSegment(segmentId);
        return;
      }

      // Ctrl+L -> Lock / Unlock this segment
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'l'
      ) {
        e.preventDefault();
        e.stopPropagation();
        onToggleLockSegment(segmentId);
        return;
      }

      // Ctrl+Enter -> Confirm segment & advance focus to next visible segment
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        onConfirmSegment(segmentId);

        const nextSegment = visibleSegmentsRef.current?.[visibleIdx + 1];
        if (nextSegment) {
          onSelectSegment(nextSegment.id);
          requestAnimationFrame(() => {
            const nextTextarea = textareaRefs.current?.[nextSegment.id];
            if (nextTextarea) {
              nextTextarea.focus();
              const len = nextTextarea.value.length;
              nextTextarea.setSelectionRange(len, len);
            }
            const nextRow = segmentRefs.current?.[nextSegment.id];
            if (nextRow) {
              nextRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          });
        }
      }
    },
    [
      visibleSegmentsRef,
      segmentRefs,
      textareaRefs,
      onRequestSplitSegment,
      onRequestMergeWithNext,
      onPreTranslateSegment,
      onToggleLockSegment,
      onConfirmSegment,
      onSelectSegment,
    ]
  );

  return { handleSegmentKeyDown };
}
