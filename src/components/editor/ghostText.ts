import { StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';

class GhostWidget extends WidgetType {
  private readonly text: string;

  constructor(text: string) {
    super();
    this.text = text;
  }

  eq(other: GhostWidget): boolean {
    return other.text === this.text;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'hermes-cm-ghost';
    span.setAttribute('aria-hidden', 'true');
    span.setAttribute('data-testid', 'ghost-completion');
    // Drawn by CSS: text in the DOM would read as part of the translation
    span.dataset.ghost = this.text;
    return span;
  }
}

const setGhost = StateEffect.define<string | null>();

/**
 * The completion shown after the caret. It is a widget, never part of the
 * document, and any edit or caret move removes it: it cannot go stale.
 */
const ghostField = StateField.define<{ text: string; deco: DecorationSet } | null>({
  create: () => null,
  update: (value, tr) => {
    for (const effect of tr.effects) {
      if (!effect.is(setGhost)) continue;
      const { main } = tr.state.selection;
      if (!effect.value || !main.empty) return null;
      return {
        text: effect.value,
        deco: Decoration.set([
          Decoration.widget({
            widget: new GhostWidget(effect.value),
            side: 1,
          }).range(main.head),
        ]),
      };
    }
    return tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (v) => v?.deco ?? Decoration.none),
});

export const ghostTextExtension: Extension = ghostField;

export function getGhostText(view: EditorView): string | null {
  return view.state.field(ghostField, false)?.text ?? null;
}

export function showGhostText(view: EditorView, text: string | null): void {
  if (getGhostText(view) === text) return;
  // A widget next to the caret would break IME composition
  if (text && (view.composing || view.state.readOnly)) return;
  view.dispatch({ effects: setGhost.of(text) });
}
