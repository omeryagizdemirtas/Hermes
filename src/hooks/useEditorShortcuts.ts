import { useCallback, useEffect, type RefObject } from 'react';
import { EditorView } from '@codemirror/view';
import type { TargetEditorHandle } from '../components/editor/AtomicTargetEditor';
import type { Segment, TmMatch } from '../types/qa';
import { cleanLookupQuery, wordAt } from '../utils/webLookup';
import {
  resolveShortcutAction,
  TM_INSERT_ACTION_IDS,
  type ShortcutActionId,
  type ShortcutBindings,
} from '../utils/shortcutProfiles';

export type { ShortcutProfileId } from '../utils/shortcutProfiles';

export interface SelectedTextInfo {
  text: string;
  origin: 'source' | 'target' | 'other';
}

function isShortcutCaptureActive(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.body?.dataset?.shortcutCapture === 'true'
  );
}

function hasOpenModalDialog(): boolean {
  return (
    typeof document !== 'undefined' &&
    Boolean(
      document.querySelector(
        '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'
      )
    )
  );
}

function isTargetSegmentEditorElement(el: Element | null): boolean {
  if (!el) return false;
  if (el.hasAttribute('data-segment-target-id')) return true;
  return Boolean(el.closest('[data-segment-target-id]'));
}

function isOtherEditableElement(el: Element | null): boolean {
  if (!el) return false;
  if (isTargetSegmentEditorElement(el)) {
    return false;
  }
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    return true;
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

export function getSelectedTextWithOrigin(): SelectedTextInfo {
  const activeEl = document.activeElement;
  if (
    activeEl instanceof HTMLTextAreaElement ||
    activeEl instanceof HTMLInputElement
  ) {
    const start = activeEl.selectionStart ?? 0;
    const end = activeEl.selectionEnd ?? 0;
    if (end > start) {
      const text = activeEl.value.slice(start, end).trim();
      if (text) {
        const isTarget = isTargetSegmentEditorElement(activeEl);
        return { text, origin: isTarget ? 'target' : 'other' };
      }
    }
  }

  const selection = window.getSelection();
  const selText = selection?.toString().trim() ?? '';
  if (selText) {
    const anchorNode = selection?.anchorNode ?? null;
    const anchorEl =
      anchorNode instanceof Element ? anchorNode : anchorNode?.parentElement;
    if (anchorEl?.closest('[data-segment-source-id]')) {
      return { text: selText, origin: 'source' };
    }
    if (anchorEl?.closest('[data-segment-target-id]')) {
      return { text: selText, origin: 'target' };
    }
    return { text: selText, origin: 'other' };
  }

  return { text: '', origin: 'other' };
}

/** What to look up on the web: the selection, or the word at the caret. */
export function getLookupQuery(): string {
  const { text } = getSelectedTextWithOrigin();
  if (text) return cleanLookupQuery(text);
  const activeEl = document.activeElement;
  if (
    activeEl instanceof HTMLTextAreaElement ||
    (activeEl instanceof HTMLInputElement && activeEl.type !== 'password')
  ) {
    return wordAt(activeEl.value, activeEl.selectionStart ?? 0);
  }
  const editor =
    activeEl instanceof HTMLElement ? EditorView.findFromDOM(activeEl) : null;
  return editor
    ? wordAt(editor.state.doc.toString(), editor.state.selection.main.head)
    : '';
}

const GLOBAL_WORKSPACE_ACTIONS: readonly ShortcutActionId[] = [
  'toggle_guide',
  'toggle_sidebar',
  'run_qa',
  'concordance',
  'web_lookup',
];

const EDITOR_MODAL_ACTIONS: readonly ShortcutActionId[] = [
  'find',
  'find_replace',
  'go_to_segment',
  'quick_add_term',
];

const SEGMENT_ACTIONS: readonly ShortcutActionId[] = [
  'confirm_next_unconfirmed',
  'confirm_next',
  'confirm_without_tm',
  'copy_source_to_target',
  'insert_next_tag',
  'toggle_lock',
  'split_segment',
  'merge_segment',
  'ai_translate',
];

/** Son Okuma: no bilingual tools, and nothing that needs the source column. */
const PROOFREADING_ACTIONS: readonly ShortcutActionId[] = [
  'confirm_next_unconfirmed',
  'confirm_next',
  'confirm_without_tm',
  'insert_next_tag',
  'toggle_lock',
  'peek_source',
];

export interface UseGlobalEditorShortcutsOptions {
  bindings: ShortcutBindings;
  isEditorActive: boolean;
  isModalBlocking: boolean;
  segmentCount: number;
  activeSegment: Segment | null;
  fuzzyMatches: TmMatch[];
  onToggleGuide: () => void;
  onToggleSidebar: () => void;
  onRunQa: () => void;
  onOpenConcordance: (selectedText: string) => void;
  onWebLookup: (query: string) => void;
  onApplyTmTarget: (targetText: string, label?: string) => void;
  onNotify?: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

/**
 * Registers workspace-wide profile-driven CAT shortcuts (Guide, Sidebar,
 * Run QA, Concordance, and Ctrl+1..Ctrl+9 TM match insertion).
 */
export function useGlobalEditorShortcuts({
  bindings,
  isEditorActive,
  isModalBlocking,
  segmentCount,
  activeSegment,
  fuzzyMatches,
  onToggleGuide,
  onToggleSidebar,
  onRunQa,
  onOpenConcordance,
  onWebLookup,
  onApplyTmTarget,
  onNotify,
}: UseGlobalEditorShortcutsOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        isShortcutCaptureActive() ||
        isModalBlocking ||
        hasOpenModalDialog()
      ) {
        return;
      }

      const globalAction = resolveShortcutAction(
        e,
        bindings,
        GLOBAL_WORKSPACE_ACTIONS
      );
      if (globalAction) {
        if (globalAction === 'toggle_guide') {
          e.preventDefault();
          onToggleGuide();
          return;
        }
        if (globalAction === 'toggle_sidebar') {
          e.preventDefault();
          onToggleSidebar();
          return;
        }
        if (globalAction === 'run_qa') {
          if (segmentCount > 0) {
            e.preventDefault();
            onRunQa();
          }
          return;
        }
        if (globalAction === 'concordance') {
          e.preventDefault();
          const { text } = getSelectedTextWithOrigin();
          onOpenConcordance(text);
          return;
        }
        if (globalAction === 'web_lookup') {
          e.preventDefault();
          onWebLookup(getLookupQuery());
          return;
        }
      }

      // Ctrl+1..Ctrl+9 (or custom TM insert shortcuts)
      if (
        isEditorActive &&
        activeSegment &&
        !isOtherEditableElement(document.activeElement)
      ) {
        const tmAction = resolveShortcutAction(
          e,
          bindings,
          TM_INSERT_ACTION_IDS
        );
        if (tmAction) {
          const matchIdx = TM_INSERT_ACTION_IDS.indexOf(tmAction);
          const match = matchIdx >= 0 ? fuzzyMatches[matchIdx] : undefined;
          const comboLabel = bindings[tmAction];
          if (match) {
            e.preventDefault();
            onApplyTmTarget(
              match.target_text,
              `%${match.score} TM (${comboLabel})`
            );
            requestAnimationFrame(() => {
              const targetRoot = document.querySelector<HTMLElement>(
                `[data-segment-target-id="${CSS.escape(activeSegment.id)}"]`
              );
              const cmContent =
                targetRoot?.querySelector<HTMLElement>('.cm-content') ??
                targetRoot;
              if (
                cmContent &&
                cmContent.getAttribute('aria-readonly') !== 'true'
              ) {
                cmContent.focus({ preventScroll: true });
              }
            });
          } else if (isTargetSegmentEditorElement(document.activeElement)) {
            e.preventDefault();
            onNotify?.(
              `${matchIdx + 1}. sırada uygulanacak TM eşleşmesi yok.`,
              'info'
            );
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    bindings,
    isEditorActive,
    isModalBlocking,
    segmentCount,
    activeSegment,
    fuzzyMatches,
    onToggleGuide,
    onToggleSidebar,
    onRunQa,
    onOpenConcordance,
    onWebLookup,
    onApplyTmTarget,
    onNotify,
  ]);
}

export interface UseSegmentEditorShortcutsOptions {
  bindings: ShortcutBindings;
  highlightedSegmentId: string | null;
  hasSegments: boolean;
  isModalBlocking: boolean;
  visibleSegmentsRef: RefObject<Segment[]>;
  confirmedSegmentIdsRef: RefObject<Record<string, boolean>>;
  segmentRefs: RefObject<Record<string, HTMLDivElement | null>>;
  editorHandlesRef: RefObject<Record<string, TargetEditorHandle | null>>;
  onOpenFind: (showReplace: boolean) => void;
  onOpenGoToSegment: () => void;
  onOpenQuickAddTerm: (prefill: { source: string; target: string }) => void;
  onRequestSplitSegment: (segmentId: string) => void;
  onRequestMergeWithNext: (segmentId: string) => void;
  onPreTranslateSegment: (segmentId: string) => void;
  onToggleLockSegment: (segmentId: string) => void;
  /** `onConfirmed` runs once the segment is confirmed, perhaps after a question. */
  onConfirmSegment: (segmentId: string, onConfirmed?: () => void) => void;
  onConfirmSegmentWithoutTm: (segmentId: string) => void;
  onCopySourceToTarget: (segmentId: string) => void;
  onInsertNextTag: (segmentId: string) => void;
  /** Reads sentence by sentence: confirming never skips one. */
  isProofreading: boolean;
  onTogglePeekSource: () => void;
  onSelectSegment: (segmentId: string) => void;
  onScrollAndFocusSegment?: (segmentId: string) => void;
  onNotify?: (msg: string) => void;
}

/**
 * Handles profile-driven editor shortcuts (Confirm & next unconfirmed,
 * Confirm & next, Confirm without TM, Copy source, Insert next tag, Lock,
 * Split/Merge, AI Translate, Quick Add Term, Go to Segment, Find/Replace)
 * with mouse-free focus progression.
 */
export function useSegmentEditorShortcuts({
  bindings,
  highlightedSegmentId,
  hasSegments,
  isModalBlocking,
  visibleSegmentsRef,
  confirmedSegmentIdsRef,
  segmentRefs,
  editorHandlesRef,
  onOpenFind,
  onOpenGoToSegment,
  onOpenQuickAddTerm,
  onRequestSplitSegment,
  onRequestMergeWithNext,
  onPreTranslateSegment,
  onToggleLockSegment,
  onConfirmSegment,
  onConfirmSegmentWithoutTm,
  onCopySourceToTarget,
  onInsertNextTag,
  isProofreading,
  onTogglePeekSource,
  onSelectSegment,
  onScrollAndFocusSegment,
  onNotify,
}: UseSegmentEditorShortcutsOptions) {
  const segmentActions = isProofreading ? PROOFREADING_ACTIONS : SEGMENT_ACTIONS;

  const focusSegmentById = useCallback(
    (segmentId: string) => {
      if (onScrollAndFocusSegment) {
        onScrollAndFocusSegment(segmentId);
        return;
      }
      onSelectSegment(segmentId);
      requestAnimationFrame(() => {
        const nextHandle = editorHandlesRef.current?.[segmentId];
        if (nextHandle) {
          nextHandle.focus({ preventScroll: true });
          const len = nextHandle.getValue().length;
          nextHandle.setSelectionRange(len, len);
        }
        const nextRow = segmentRefs.current?.[segmentId];
        if (nextRow) {
          nextRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    },
    [onScrollAndFocusSegment, onSelectSegment, segmentRefs, editorHandlesRef]
  );

  const advanceToNextUnconfirmed = useCallback(
    (currentSegmentId: string, currentVisibleIdx: number) => {
      const list = visibleSegmentsRef.current ?? [];
      if (list.length === 0) return;
      const confirmedMap = confirmedSegmentIdsRef.current ?? {};

      const isCandidate = (seg: Segment) =>
        seg.id !== currentSegmentId &&
        !seg.locked &&
        !confirmedMap[seg.id];

      let nextSeg: Segment | undefined;
      for (let i = currentVisibleIdx + 1; i < list.length; i++) {
        if (isCandidate(list[i])) {
          nextSeg = list[i];
          break;
        }
      }
      if (!nextSeg) {
        for (let i = 0; i < currentVisibleIdx; i++) {
          if (isCandidate(list[i])) {
            nextSeg = list[i];
            break;
          }
        }
      }

      if (nextSeg) {
        focusSegmentById(nextSeg.id);
      } else {
        onNotify?.('Tüm görünür segmentler onaylandı.');
      }
    },
    [visibleSegmentsRef, confirmedSegmentIdsRef, focusSegmentById, onNotify]
  );

  const advanceToImmediateNext = useCallback(
    (currentVisibleIdx: number) => {
      const list = visibleSegmentsRef.current ?? [];
      const nextSeg = list[currentVisibleIdx + 1];
      if (nextSeg) {
        focusSegmentById(nextSeg.id);
      }
    },
    [visibleSegmentsRef, focusSegmentById]
  );

  const triggerQuickAddTerm = useCallback(() => {
    const sel = getSelectedTextWithOrigin();
    if (sel.origin === 'target') {
      onOpenQuickAddTerm({ source: '', target: sel.text });
    } else {
      onOpenQuickAddTerm({ source: sel.text, target: '' });
    }
  }, [onOpenQuickAddTerm]);

  const executeSegmentAction = useCallback(
    (action: ShortcutActionId, segmentId: string, visibleIdx: number): boolean => {
      switch (action) {
        case 'confirm_next_unconfirmed':
          onConfirmSegment(segmentId, () =>
            isProofreading
              ? advanceToImmediateNext(visibleIdx)
              : advanceToNextUnconfirmed(segmentId, visibleIdx)
          );
          return true;
        case 'confirm_next':
          onConfirmSegment(segmentId, () => advanceToImmediateNext(visibleIdx));
          return true;
        case 'confirm_without_tm':
          onConfirmSegmentWithoutTm(segmentId);
          if (isProofreading) advanceToImmediateNext(visibleIdx);
          else advanceToNextUnconfirmed(segmentId, visibleIdx);
          return true;
        case 'copy_source_to_target':
          onCopySourceToTarget(segmentId);
          return true;
        case 'insert_next_tag':
          onInsertNextTag(segmentId);
          return true;
        case 'toggle_lock':
          onToggleLockSegment(segmentId);
          return true;
        case 'split_segment':
          onRequestSplitSegment(segmentId);
          return true;
        case 'merge_segment':
          onRequestMergeWithNext(segmentId);
          return true;
        case 'ai_translate':
          onPreTranslateSegment(segmentId);
          return true;
        case 'peek_source':
          onTogglePeekSource();
          return true;
        default:
          return false;
      }
    },
    [
      onConfirmSegment,
      onConfirmSegmentWithoutTm,
      onCopySourceToTarget,
      onInsertNextTag,
      onToggleLockSegment,
      onRequestSplitSegment,
      onRequestMergeWithNext,
      onPreTranslateSegment,
      isProofreading,
      onTogglePeekSource,
      advanceToNextUnconfirmed,
      advanceToImmediateNext,
    ]
  );

  const executeEditorModalAction = useCallback(
    (action: ShortcutActionId): boolean => {
      switch (action) {
        case 'find':
          onOpenFind(false);
          return true;
        case 'find_replace':
          onOpenFind(true);
          return true;
        case 'go_to_segment':
          if (!hasSegments) return false;
          onOpenGoToSegment();
          return true;
        case 'quick_add_term':
          triggerQuickAddTerm();
          return true;
        default:
          return false;
      }
    },
    [hasSegments, onOpenFind, onOpenGoToSegment, triggerQuickAddTerm]
  );

  // Window-level listener for editor shortcuts when focus is outside target textarea
  // (e.g., selecting text in source column or clicking a segment row)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        isShortcutCaptureActive() ||
        isModalBlocking ||
        hasOpenModalDialog()
      ) {
        return;
      }

      const otherEditable = isOtherEditableElement(document.activeElement);

      const modalAction = resolveShortcutAction(
        e,
        bindings,
        EDITOR_MODAL_ACTIONS
      );
      if (modalAction) {
        // Inside unrelated inputs (e.g. Find bar / Concordance), still allow Find / Replace
        if (
          otherEditable &&
          modalAction !== 'find' &&
          modalAction !== 'find_replace'
        ) {
          return;
        }
        if (executeEditorModalAction(modalAction)) {
          e.preventDefault();
          return;
        }
      }

      if (otherEditable || !highlightedSegmentId) return;

      const segAction = resolveShortcutAction(e, bindings, segmentActions);
      if (segAction) {
        const list = visibleSegmentsRef.current ?? [];
        const visIdx = list.findIndex((s) => s.id === highlightedSegmentId);
        if (visIdx === -1) return;
        e.preventDefault();
        executeSegmentAction(segAction, highlightedSegmentId, visIdx);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    bindings,
    highlightedSegmentId,
    isModalBlocking,
    visibleSegmentsRef,
    segmentActions,
    executeEditorModalAction,
    executeSegmentAction,
  ]);

  const handleSegmentKeyDown = useCallback(
    (
      nativeEvent: KeyboardEvent,
      segmentId: string,
      visibleIdx: number
    ): boolean => {
      if (isModalBlocking || isShortcutCaptureActive()) return false;

      const modalAction = resolveShortcutAction(
        nativeEvent,
        bindings,
        EDITOR_MODAL_ACTIONS
      );
      if (modalAction && executeEditorModalAction(modalAction)) {
        nativeEvent.preventDefault();
        nativeEvent.stopPropagation();
        return true;
      }

      const segAction = resolveShortcutAction(
        nativeEvent,
        bindings,
        segmentActions
      );
      if (segAction && executeSegmentAction(segAction, segmentId, visibleIdx)) {
        nativeEvent.preventDefault();
        nativeEvent.stopPropagation();
        return true;
      }

      return false;
    },
    [
      bindings,
      isModalBlocking,
      segmentActions,
      executeEditorModalAction,
      executeSegmentAction,
    ]
  );

  return { handleSegmentKeyDown, focusSegmentById };
}
