// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { getGhostText, ghostTextExtension, showGhostText } from '../editor/ghostText';

let view: EditorView;

function open(doc: string, readOnly = false) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [ghostTextExtension, EditorState.readOnly.of(readOnly)],
    }),
  });
}

describe('ghost completion', () => {
  afterEach(() => view.destroy());

  it('is drawn after the caret without touching the document', () => {
    open('güç ');
    showGhostText(view, 'kaynağı');
    const ghost = view.dom.querySelector<HTMLElement>('.hermes-cm-ghost');
    expect(ghost?.dataset.ghost).toBe('kaynağı');
    // Whoever reads the editor's text sees only the translation
    expect(view.contentDOM.textContent).toBe('güç ');
    expect(view.state.doc.toString()).toBe('güç ');
    showGhostText(view, null);
    expect(view.dom.querySelector('.hermes-cm-ghost')).toBeNull();
  });

  it('disappears on any edit or caret move', () => {
    open('güç ');
    showGhostText(view, 'kaynağı');
    view.dispatch({ changes: { from: 4, insert: 'x' } });
    expect(getGhostText(view)).toBeNull();
    showGhostText(view, 'kaynağı');
    view.dispatch({ selection: { anchor: 0 } });
    expect(getGhostText(view)).toBeNull();
  });

  it('is not offered in a locked segment', () => {
    open('güç ', true);
    showGhostText(view, 'kaynağı');
    expect(getGhostText(view)).toBeNull();
  });
});
