import { useEffect, useRef } from 'react';
import {
  history,
  historyKeymap,
  isolateHistory,
  standardKeymap,
} from '@codemirror/commands';
import {
  Compartment,
  EditorState,
  Prec,
  RangeSetBuilder,
  StateField,
  type Extension,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  placeholder as cmPlaceholder,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import {
  getAtomicTagChipClasses,
  parseAtomicTags,
  type AtomicTagToken,
} from '../../utils/atomicTags';
import type { CaretViewportCoords } from '../../utils/caretCoords';
import { textDir } from '../../utils/scripts';
import { ghostTextExtension, showGhostText } from './ghostText';

function languageAttributes(lang: string | undefined): Record<string, string> {
  return lang ? { lang, dir: textDir(lang) } : {};
}

export interface TargetEditorHandle {
  focus: (options?: { preventScroll?: boolean }) => void;
  setSelectionRange: (start: number, end: number) => void;
  getSelectionRange: () => { start: number; end: number };
  getValue: () => string;
  insertTextAtCursor: (
    text: string,
    replaceFrom?: number,
    replaceTo?: number
  ) => void;
  isFocused: () => boolean;
  isConnected: () => boolean;
  getCaretCoords: (pos?: number) => CaretViewportCoords | null;
  /** Shows a completion after the caret; null removes it. */
  setGhostText: (text: string | null) => void;
}

export interface AtomicTargetEditorProps {
  segmentId: string;
  value: string;
  sourceText: string;
  readOnly: boolean;
  spellCheck: boolean;
  lang?: string;
  placeholder: string;
  compactTags: boolean;
  showInvisibles: boolean;
  ariaLabel: string;
  ariaAutocomplete: 'list' | 'inline' | 'both' | 'none';
  surfaceClassName: string;
  autoFocus?: boolean;
  initialClickCoords?: { x: number; y: number } | null;
  initialSelection?: { start: number; end: number } | null;
  onChange: (nextValue: string, caretPos: number) => void;
  onSelectionChange?: (start: number, end: number) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent, view: EditorView) => boolean;
  onRegisterHandle: (handle: TargetEditorHandle | null) => void;
}

// ============================================================================
// CodeMirror 6 Widgets & Atomic Ranges
// ============================================================================

class AtomicTagWidget extends WidgetType {
  private readonly token: AtomicTagToken;
  private readonly compactTags: boolean;

  constructor(token: AtomicTagToken, compactTags: boolean) {
    super();
    this.token = token;
    this.compactTags = compactTags;
  }

  eq(other: AtomicTagWidget): boolean {
    return (
      other.token.raw === this.token.raw &&
      other.token.kind === this.token.kind &&
      other.token.compactLabel === this.token.compactLabel &&
      other.compactTags === this.compactTags
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    const displayLabel = this.compactTags
      ? this.token.compactLabel
      : this.token.raw;

    span.className = `hermes-cm-tag ${getAtomicTagChipClasses(this.token.kind)}`;
    span.setAttribute('contenteditable', 'false');
    span.setAttribute('data-atomic-tag', this.token.raw);
    span.setAttribute('data-atomic-kind', this.token.kind);
    span.title =
      this.compactTags && displayLabel !== this.token.raw
        ? `Ham etiket: ${this.token.raw}`
        : `Korumalı etiket: ${this.token.raw}`;
    span.textContent = displayLabel;
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

class InvisibleCharWidget extends WidgetType {
  private readonly symbol: string;
  private readonly tooltip: string;
  private readonly variant: 'nbsp' | 'tab' | 'zw' | 'eol';

  constructor(
    symbol: string,
    tooltip: string,
    variant: 'nbsp' | 'tab' | 'zw' | 'eol'
  ) {
    super();
    this.symbol = symbol;
    this.tooltip = tooltip;
    this.variant = variant;
  }

  eq(other: InvisibleCharWidget): boolean {
    return (
      other.symbol === this.symbol &&
      other.tooltip === this.tooltip &&
      other.variant === this.variant
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = `hermes-cm-inv-widget hermes-cm-inv-${this.variant}`;
    span.setAttribute('aria-hidden', 'true');
    span.title = this.tooltip;
    span.textContent = this.symbol;
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const ZERO_WIDTH_CODE_POINTS = new Set([
  '\u200B',
  '\u200C',
  '\u200D',
  '\uFEFF',
  '\u2060',
  '\u00AD',
]);

function buildAtomicTagExtension(
  compactTags: boolean,
  referenceSource: string
): Extension {
  const buildDecorations = (docText: string): DecorationSet => {
    const tokens = parseAtomicTags(docText, { referenceSource });
    if (tokens.length === 0) return Decoration.none;
    const builder = new RangeSetBuilder<Decoration>();
    for (const token of tokens) {
      builder.add(
        token.start,
        token.end,
        Decoration.replace({
          widget: new AtomicTagWidget(token, compactTags),
        })
      );
    }
    return builder.finish();
  };

  // Must be a StateField: CodeMirror throws when a ViewPlugin replaces a range that
  // contains a line break (multi-line ICU headers, tags with wrapped attributes).
  return StateField.define<DecorationSet>({
    create: (state) => buildDecorations(state.doc.toString()),
    update: (decorations, tr) =>
      tr.docChanged ? buildDecorations(tr.state.doc.toString()) : decorations,
    provide: (field) => [
      EditorView.decorations.from(field),
      EditorView.atomicRanges.of(
        (view) => view.state.field(field, false) ?? Decoration.none
      ),
    ],
  });
}

function buildInvisiblesExtension(
  enabled: boolean,
  referenceSource: string
): Extension {
  if (!enabled) return [];

  const spaceMark = Decoration.mark({ class: 'hermes-cm-inv-space' });
  const doubleSpaceMark = Decoration.mark({ class: 'hermes-cm-inv-dblspace' });

  const buildDecorations = (view: EditorView): DecorationSet => {
    const text = view.state.doc.toString();
    if (!text) return Decoration.none;

    const tagSpans = parseAtomicTags(text, { referenceSource });
    const isInsideTag = (pos: number): boolean => {
      for (const t of tagSpans) {
        if (pos >= t.start && pos < t.end) return true;
        if (t.start > pos) break;
      }
      return false;
    };

    const builder = new RangeSetBuilder<Decoration>();
    let i = 0;
    while (i < text.length) {
      if (isInsideTag(i)) {
        i++;
        continue;
      }

      const ch = text[i];
      if (ch === ' ') {
        // Detect double/multi consecutive spaces outside tags
        let runEnd = i + 1;
        while (runEnd < text.length && text[runEnd] === ' ' && !isInsideTag(runEnd)) {
          runEnd++;
        }
        if (runEnd - i >= 2) {
          builder.add(i, runEnd, doubleSpaceMark);
          for (let s = i; s < runEnd; s++) {
            builder.add(s, s + 1, spaceMark);
          }
          i = runEnd;
          continue;
        }
        builder.add(i, i + 1, spaceMark);
        i++;
        continue;
      }

      if (ch === '\u00A0') {
        builder.add(
          i,
          i + 1,
          Decoration.replace({
            widget: new InvisibleCharWidget(
              '°',
              'Bölünmez boşluk (NBSP U+00A0)',
              'nbsp'
            ),
          })
        );
        i++;
        continue;
      }

      if (ch === '\t') {
        builder.add(
          i,
          i + 1,
          Decoration.replace({
            widget: new InvisibleCharWidget('→', 'Sekme (Tab)', 'tab'),
          })
        );
        i++;
        continue;
      }

      if (ZERO_WIDTH_CODE_POINTS.has(ch)) {
        builder.add(
          i,
          i + 1,
          Decoration.replace({
            widget: new InvisibleCharWidget(
              'ZW',
              `Gizli sıfır genişlikli Unicode (U+${ch
                .charCodeAt(0)
                .toString(16)
                .toUpperCase()
                .padStart(4, '0')})`,
              'zw'
            ),
          })
        );
        i++;
        continue;
      }

      if (ch === '\n') {
        builder.add(
          i,
          i,
          Decoration.widget({
            widget: new InvisibleCharWidget('↵', 'Satır sonu (LF)', 'eol'),
            side: 1,
          })
        );
      }

      i++;
    }

    return builder.finish();
  };

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (v) => v.decorations }
  );
}

/**
 * CodeMirror 6 target segment editor with indivisible atomic tag chips
 * (`Decoration.replace` + `EditorView.atomicRanges`), ICU MessageFormat
 * protection, compact numbered tag chips, invisible char overlays, and
 * full undo/redo & cursor stability across React re-renders.
 *
 * Mounted ONLY on the single actively focused segment so 10,000+ passive
 * virtualized rows stay lightweight DOM.
 */
export function AtomicTargetEditor({
  segmentId,
  value,
  sourceText,
  readOnly,
  spellCheck,
  lang,
  placeholder,
  compactTags,
  showInvisibles,
  ariaLabel,
  ariaAutocomplete,
  surfaceClassName,
  autoFocus = true,
  initialClickCoords,
  initialSelection,
  onChange,
  onSelectionChange,
  onFocus,
  onBlur,
  onKeyDown,
  onRegisterHandle,
}: AtomicTargetEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);

  // Compartments allow live reconfiguration without resetting undo history or cursor
  const compartmentsRef = useRef({
    readOnly: new Compartment(),
    attrs: new Compartment(),
    placeholder: new Compartment(),
    atomicTags: new Compartment(),
    invisibles: new Compartment(),
  });

  // Always-fresh callback refs so EditorView is created once per mount
  const callbacksRef = useRef({
    onChange,
    onSelectionChange,
    onFocus,
    onBlur,
    onKeyDown,
    onRegisterHandle,
  });
  callbacksRef.current = {
    onChange,
    onSelectionChange,
    onFocus,
    onBlur,
    onKeyDown,
    onRegisterHandle,
  };

  const initialPropsRef = useRef({
    value,
    sourceText,
    readOnly,
    spellCheck,
    lang,
    placeholder,
    compactTags,
    showInvisibles,
    ariaLabel,
    ariaAutocomplete,
    autoFocus,
    initialClickCoords,
    initialSelection,
  });

  // Mount a single CodeMirror 6 EditorView when this segment becomes active
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const init = initialPropsRef.current;
    const comps = compartmentsRef.current;

    const state = EditorState.create({
      doc: init.value,
      extensions: [
        history(),
        keymap.of([...standardKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        ghostTextExtension,
        comps.readOnly.of([
          EditorState.readOnly.of(init.readOnly),
          EditorView.editable.of(!init.readOnly),
        ]),
        comps.attrs.of(
          EditorView.contentAttributes.of({
            'data-segment-target-id': segmentId,
            'aria-label': init.ariaLabel,
            'aria-readonly': init.readOnly ? 'true' : 'false',
            'aria-autocomplete': init.ariaAutocomplete,
            spellcheck: init.spellCheck ? 'true' : 'false',
            ...languageAttributes(init.lang),
          })
        ),
        comps.placeholder.of(
          init.placeholder ? cmPlaceholder(init.placeholder) : []
        ),
        comps.atomicTags.of(
          buildAtomicTagExtension(init.compactTags, init.sourceText)
        ),
        comps.invisibles.of(
          buildInvisiblesExtension(init.showInvisibles, init.sourceText)
        ),
        Prec.highest(
          EditorView.domEventHandlers({
            keydown: (event, view) => {
              const handled = callbacksRef.current.onKeyDown?.(event, view);
              return Boolean(handled || event.defaultPrevented);
            },
            focus: () => {
              callbacksRef.current.onFocus?.();
              return false;
            },
            blur: () => {
              callbacksRef.current.onBlur?.();
              return false;
            },
          })
        ),
        EditorView.updateListener.of((update) => {
          const sel = update.state.selection.main;
          const start = Math.min(sel.anchor, sel.head);
          const end = Math.max(sel.anchor, sel.head);

          if (update.docChanged) {
            const nextDoc = update.state.doc.toString();
            callbacksRef.current.onChange(nextDoc, sel.head);
            callbacksRef.current.onSelectionChange?.(start, end);
          } else if (update.selectionSet) {
            callbacksRef.current.onSelectionChange?.(start, end);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    const handle: TargetEditorHandle = {
      focus: (options) => {
        if (options?.preventScroll) {
          view.contentDOM.focus({ preventScroll: true });
        } else {
          view.focus();
        }
      },
      setSelectionRange: (start, end) => {
        const len = view.state.doc.length;
        const safeStart = Math.max(0, Math.min(start, len));
        const safeEnd = Math.max(safeStart, Math.min(end, len));
        view.dispatch({
          selection: { anchor: safeStart, head: safeEnd },
        });
      },
      getSelectionRange: () => {
        const sel = view.state.selection.main;
        return {
          start: Math.min(sel.anchor, sel.head),
          end: Math.max(sel.anchor, sel.head),
        };
      },
      getValue: () => view.state.doc.toString(),
      insertTextAtCursor: (text, replaceFrom, replaceTo) => {
        const len = view.state.doc.length;
        const sel = view.state.selection.main;
        const from =
          replaceFrom !== undefined
            ? Math.max(0, Math.min(replaceFrom, len))
            : Math.min(sel.anchor, sel.head);
        const to =
          replaceTo !== undefined
            ? Math.max(from, Math.min(replaceTo, len))
            : Math.max(sel.anchor, sel.head);
        const nextPos = from + text.length;
        view.dispatch({
          changes: { from, to, insert: text },
          selection: { anchor: nextPos, head: nextPos },
          userEvent: 'input',
          // Undo takes back the insertion alone, not the words typed before it
          annotations: isolateHistory.of('full'),
        });
        view.contentDOM.focus({ preventScroll: true });
      },
      isFocused: () => view.hasFocus,
      isConnected: () => view.dom.isConnected,
      setGhostText: (text) => showGhostText(view, text),
      getCaretCoords: (pos) => {
        const len = view.state.doc.length;
        const targetPos = Math.max(
          0,
          Math.min(pos ?? view.state.selection.main.head, len)
        );
        const rect = view.coordsAtPos(targetPos);
        if (!rect) return null;
        return {
          left: rect.left,
          top: rect.top,
          bottom: rect.bottom,
          lineHeight: Math.max(18, rect.bottom - rect.top),
        };
      },
    };

    callbacksRef.current.onRegisterHandle(handle);

    // Apply initial focus + exact click or selection range without scrolling virtualizer
    if (init.autoFocus) {
      view.contentDOM.focus({ preventScroll: true });
    }
    if (init.initialSelection) {
      handle.setSelectionRange(
        init.initialSelection.start,
        init.initialSelection.end
      );
    } else if (init.initialClickCoords) {
      const clickPos = view.posAtCoords(init.initialClickCoords);
      if (clickPos !== null) {
        view.dispatch({
          selection: { anchor: clickPos, head: clickPos },
        });
      }
    } else if (init.autoFocus) {
      const len = view.state.doc.length;
      view.dispatch({ selection: { anchor: len, head: len } });
    }

    return () => {
      callbacksRef.current.onRegisterHandle(null);
      view.destroy();
      viewRef.current = null;
    };
  }, [segmentId]);

  // Sync external value updates ONLY when document actually differs (preserves cursor & undo stack)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc === value) return;

    const prevSel = view.state.selection.main;
    const tokens = parseAtomicTags(value);
    const snapOutOfAtomicTag = (rawPos: number): number => {
      const clamped = Math.max(0, Math.min(rawPos, value.length));
      for (const token of tokens) {
        if (token.start < clamped && clamped < token.end) {
          return token.end;
        }
      }
      return clamped;
    };
    const nextAnchor = snapOutOfAtomicTag(prevSel.anchor);
    const nextHead = snapOutOfAtomicTag(prevSel.head);
    view.dispatch({
      changes: { from: 0, to: currentDoc.length, insert: value },
      selection: { anchor: nextAnchor, head: nextHead },
    });
  }, [value]);

  // Live-reconfigure compartments without destroying the EditorView
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.readOnly.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.attrs.reconfigure(
        EditorView.contentAttributes.of({
          'data-segment-target-id': segmentId,
          'aria-label': ariaLabel,
          'aria-readonly': readOnly ? 'true' : 'false',
          'aria-autocomplete': ariaAutocomplete,
          spellcheck: spellCheck ? 'true' : 'false',
          ...languageAttributes(lang),
        })
      ),
    });
  }, [segmentId, ariaLabel, readOnly, ariaAutocomplete, spellCheck, lang]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.placeholder.reconfigure(
        placeholder ? cmPlaceholder(placeholder) : []
      ),
    });
  }, [placeholder]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.atomicTags.reconfigure(
        buildAtomicTagExtension(compactTags, sourceText)
      ),
    });
  }, [compactTags, sourceText]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.invisibles.reconfigure(
        buildInvisiblesExtension(showInvisibles, sourceText)
      ),
    });
  }, [showInvisibles, sourceText]);

  return (
    <div
      ref={hostRef}
      data-segment-target-id={segmentId}
      className={`hermes-cm-root ui-transition w-full rounded-control border px-2.5 py-1 ${surfaceClassName}`}
    />
  );
}
