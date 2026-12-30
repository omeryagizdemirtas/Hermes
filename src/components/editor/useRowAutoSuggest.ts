import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  computeAutoSuggestions,
  type ActiveToken,
  type AutoSuggestItem,
} from '../../utils/autoSuggest';
import type { CaretViewportCoords } from '../../utils/caretCoords';
import {
  buildPredictionIndex,
  predictCompletion,
} from '../../utils/predictiveTyping';
import { matchesShortcut } from '../../utils/shortcutProfiles';
import type { TargetEditorHandle } from './AtomicTargetEditor';
import { getGhostText } from './ghostText';
import type { SegmentRowProps } from './types';

interface UseRowAutoSuggestOptions
  extends Pick<
    SegmentRowProps,
    | 'segment'
    | 'visibleIdx'
    | 'isEditingActive'
    | 'autoSuggestEnabled'
    | 'autoSuggestGlossary'
    | 'predictiveTypingEnabled'
    | 'tmPhrases'
    | 'targetLangIso'
    | 'shortcutBindings'
    | 'pendingSuggestion'
    | 'onAcceptPendingSuggestion'
    | 'onDismissPendingSuggestion'
    | 'onSegmentTargetChange'
    | 'onRecordCursor'
    | 'onKeyDown'
    | 'registerEditorHandle'
  > {
  isLocked: boolean;
}

/** Row-local AutoSuggest popover state and the target editor's keyboard handling. */
export function useRowAutoSuggest({
  segment,
  visibleIdx,
  isLocked,
  isEditingActive,
  autoSuggestEnabled,
  autoSuggestGlossary,
  predictiveTypingEnabled,
  tmPhrases,
  targetLangIso,
  shortcutBindings,
  pendingSuggestion,
  onAcceptPendingSuggestion,
  onDismissPendingSuggestion,
  onSegmentTargetChange,
  onRecordCursor,
  onKeyDown,
  registerEditorHandle,
}: UseRowAutoSuggestOptions) {
  // Row-local CodeMirror handle & AutoSuggest state (isolated to this active row)
  const localHandleRef = useRef<TargetEditorHandle | null>(null);
  const suggestDismissedRef = useRef(false);
  /** Text and caret after the last keystroke that may still get a completion. */
  const lastTypedRef = useRef<{ value: string; caret: number } | null>(null);
  const [suggestState, setSuggestState] = useState<{
    items: AutoSuggestItem[];
    token: ActiveToken;
    activeIndex: number;
    coords: CaretViewportCoords;
  } | null>(null);

  const isPredicting = predictiveTypingEnabled && isEditingActive && !isLocked;
  const predictionIndex = useMemo(
    () =>
      isPredicting
        ? buildPredictionIndex(
            segment.source,
            targetLangIso,
            autoSuggestGlossary,
            tmPhrases ?? []
          )
        : null,
    [isPredicting, segment.source, targetLangIso, autoSuggestGlossary, tmPhrases]
  );

  // While the list is open, the text after the caret previews its selected item
  useEffect(() => {
    if (!isPredicting || !suggestState) return;
    const item = suggestState.items[suggestState.activeIndex];
    const suffix = item?.text.slice(item.matchLength) ?? '';
    localHandleRef.current?.setGhostText(suffix || null);
    return () => localHandleRef.current?.setGhostText(null);
  }, [isPredicting, suggestState]);

  const closeSuggest = useCallback(() => {
    setSuggestState(null);
  }, []);

  useEffect(() => {
    if (isLocked || !autoSuggestEnabled || !isEditingActive) {
      setSuggestState(null);
    }
  }, [isLocked, autoSuggestEnabled, isEditingActive]);

  const handleRegisterLocalHandle = useCallback(
    (handle: TargetEditorHandle | null) => {
      localHandleRef.current = handle;
      registerEditorHandle(segment.id, handle);
    },
    [registerEditorHandle, segment.id]
  );

  const runAutoSuggest = useCallback(
    (targetValue: string, caretPos: number, manual: boolean): boolean => {
      if (isLocked || !autoSuggestEnabled) {
        setSuggestState(null);
        return false;
      }
      if (!manual && suggestDismissedRef.current) {
        return false;
      }
      const { items, token } = computeAutoSuggestions({
        source: segment.source,
        target: targetValue,
        caretPos,
        glossary: autoSuggestGlossary,
        manual,
      });
      if (items.length === 0) {
        setSuggestState(null);
        return false;
      }
      const coords = localHandleRef.current?.getCaretCoords(caretPos);
      if (!coords) {
        setSuggestState(null);
        return false;
      }
      setSuggestState({
        items,
        token,
        activeIndex: 0,
        coords,
      });
      return true;
    },
    [isLocked, autoSuggestEnabled, segment.source, autoSuggestGlossary]
  );

  const applySuggestion = useCallback(
    (item: AutoSuggestItem) => {
      if (isLocked || !suggestState) return;
      const { token } = suggestState;
      const currentVal = localHandleRef.current?.getValue() ?? segment.target;
      const safeStart = Math.max(0, Math.min(token.start, currentVal.length));
      const safeEnd = Math.max(
        safeStart,
        Math.min(token.end, currentVal.length)
      );
      const nextCaret = safeStart + item.text.length;

      suggestDismissedRef.current = false;
      setSuggestState(null);

      if (localHandleRef.current && localHandleRef.current.isConnected()) {
        localHandleRef.current.insertTextAtCursor(item.text, safeStart, safeEnd);
        onRecordCursor(segment.id, nextCaret, nextCaret);
      } else {
        const nextVal =
          currentVal.slice(0, safeStart) + item.text + currentVal.slice(safeEnd);
        onSegmentTargetChange(segment.id, nextVal);
        onRecordCursor(segment.id, nextCaret, nextCaret);
      }
    },
    [
      isLocked,
      suggestState,
      segment.id,
      segment.target,
      onRecordCursor,
      onSegmentTargetChange,
    ]
  );

  const handleCodeMirrorKeyDown = useCallback(
    (nativeEvent: KeyboardEvent, view: EditorView): boolean => {
      const isCtrlOrMeta = nativeEvent.ctrlKey || nativeEvent.metaKey;

      // 1. Manual AutoSuggest trigger (profile-driven, default Ctrl+Space)
      if (
        !isLocked &&
        autoSuggestEnabled &&
        shortcutBindings.auto_suggest &&
        matchesShortcut(nativeEvent, shortcutBindings.auto_suggest)
      ) {
        nativeEvent.preventDefault();
        nativeEvent.stopPropagation();
        suggestDismissedRef.current = false;
        const docText = view.state.doc.toString();
        const caretPos = view.state.selection.main.head;
        runAutoSuggest(docText, caretPos, true);
        return true;
      }

      // 2. Active AutoSuggest popover navigation
      if (suggestState && suggestState.items.length > 0) {
        if (!isCtrlOrMeta && !nativeEvent.altKey) {
          if (nativeEvent.key === 'ArrowDown') {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            setSuggestState((prev) =>
              prev
                ? {
                    ...prev,
                    activeIndex: (prev.activeIndex + 1) % prev.items.length,
                  }
                : null
            );
            return true;
          }
          if (nativeEvent.key === 'ArrowUp') {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            setSuggestState((prev) =>
              prev
                ? {
                    ...prev,
                    activeIndex:
                      (prev.activeIndex - 1 + prev.items.length) %
                      prev.items.length,
                  }
                : null
            );
            return true;
          }
          if (
            (nativeEvent.key === 'Tab' || nativeEvent.key === 'Enter') &&
            !nativeEvent.shiftKey
          ) {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            const chosen =
              suggestState.items[suggestState.activeIndex] ??
              suggestState.items[0];
            if (chosen) {
              applySuggestion(chosen);
            }
            return true;
          }
          if (nativeEvent.key === 'Escape') {
            nativeEvent.preventDefault();
            nativeEvent.stopPropagation();
            suggestDismissedRef.current = true;
            setSuggestState(null);
            return true;
          }
          if (
            nativeEvent.key === 'ArrowLeft' ||
            nativeEvent.key === 'ArrowRight' ||
            nativeEvent.key === 'Home' ||
            nativeEvent.key === 'End'
          ) {
            setSuggestState(null);
          }
        }

        if (isCtrlOrMeta || nativeEvent.altKey) {
          setSuggestState(null);
        }
      }

      // 3. Inline completion: Tab accepts, Esc dismisses; every other key stays as it is
      const ghost = suggestState ? null : getGhostText(view);
      if (
        ghost &&
        !isCtrlOrMeta &&
        !nativeEvent.altKey &&
        !nativeEvent.shiftKey &&
        (nativeEvent.key === 'Tab' || nativeEvent.key === 'Escape')
      ) {
        nativeEvent.preventDefault();
        nativeEvent.stopPropagation();
        if (nativeEvent.key === 'Tab') {
          localHandleRef.current?.insertTextAtCursor(ghost);
        } else {
          lastTypedRef.current = null;
          localHandleRef.current?.setGhostText(null);
        }
        return true;
      }

      // 4. Ghost AGT suggestion keyboard controls: Tab accepts (when target empty), Esc dismisses
      if (pendingSuggestion && !isLocked && !isCtrlOrMeta && !nativeEvent.altKey) {
        const currentText = view.state.doc.toString();
        if (
          nativeEvent.key === 'Tab' &&
          !nativeEvent.shiftKey &&
          currentText.trim().length === 0 &&
          onAcceptPendingSuggestion
        ) {
          nativeEvent.preventDefault();
          nativeEvent.stopPropagation();
          onAcceptPendingSuggestion(segment.id);
          return true;
        }
        if (nativeEvent.key === 'Escape' && onDismissPendingSuggestion) {
          nativeEvent.preventDefault();
          nativeEvent.stopPropagation();
          onDismissPendingSuggestion(segment.id);
          return true;
        }
      }

      // 5. Profile-driven CAT shortcuts (Hermes / Trados / memoQ)
      return onKeyDown(nativeEvent, segment.id, visibleIdx);
    },
    [
      isLocked,
      autoSuggestEnabled,
      shortcutBindings.auto_suggest,
      suggestState,
      pendingSuggestion,
      onAcceptPendingSuggestion,
      onDismissPendingSuggestion,
      onKeyDown,
      segment.id,
      visibleIdx,
      runAutoSuggest,
      applySuggestion,
    ]
  );

  /** Typing re-enables suggestions that were dismissed with Esc. */
  const handleTyped = (value: string, caretPos: number) => {
    suggestDismissedRef.current = false;
    lastTypedRef.current = null;
    if (runAutoSuggest(value, caretPos, false)) return;
    // Deleting must not offer back what was just removed
    const isDeleting = value.length < segment.target.length;
    if (!isDeleting) lastTypedRef.current = { value, caret: caretPos };
    const prediction = isDeleting
      ? null
      : predictCompletion(predictionIndex, value, caretPos);
    localHandleRef.current?.setGhostText(prediction?.suffix ?? null);
  };

  // The TM answers a moment after a segment opens; a fast typist is already writing
  useEffect(() => {
    const typed = lastTypedRef.current;
    const handle = localHandleRef.current;
    if (!typed || !handle?.isFocused() || handle.getValue() !== typed.value) return;
    const { start, end } = handle.getSelectionRange();
    if (start !== typed.caret || end !== typed.caret) return;
    const prediction = predictCompletion(predictionIndex, typed.value, typed.caret);
    handle.setGhostText(prediction?.suffix ?? null);
  }, [predictionIndex]);

  return {
    suggestState,
    setSuggestState,
    closeSuggest,
    applySuggestion,
    handleTyped,
    handleRegisterLocalHandle,
    handleCodeMirrorKeyDown,
  };
}
