// @vitest-environment jsdom
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AtomicTargetEditor } from '../editor/AtomicTargetEditor';

let root: Root;
let host: HTMLDivElement;
const render = (el: ReactElement) => act(async () => root.render(el));

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('AtomicTargetEditor', () => {
  it.each([
    ['{count, plural,\n  one {# dosya}\n  other {# dosya}\n}', 5],
    ['<a\n href="x">y</a>', 2],
  ])('renders tags containing line breaks: %j', async (value, chips) => {
    await render(
      createElement(AtomicTargetEditor, {
        segmentId: 's1',
        value,
        sourceText: value,
        readOnly: false,
        spellCheck: false,
        placeholder: '',
        compactTags: false,
        showInvisibles: true,
        ariaLabel: 'target',
        ariaAutocomplete: 'none',
        surfaceClassName: '',
        autoFocus: false,
        onChange: () => {},
        onRegisterHandle: () => {},
      })
    );
    expect(host.querySelectorAll('.hermes-cm-tag')).toHaveLength(chips);
  });
});
