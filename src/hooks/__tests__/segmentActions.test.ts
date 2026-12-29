// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_QA_EDITOR_SETTINGS, type QaEditorSettings } from '../../types/qa';
import { useProjects } from '../useProjects';

let api: ReturnType<typeof useProjects>;
let root: Root;
const showToast = vi.fn();

async function mount(settings: Partial<QaEditorSettings> = {}) {
  const qaEditorSettings = { ...DEFAULT_QA_EDITOR_SETTINGS, ...settings };
  root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      createElement(() => {
        api = useProjects({ qaEditorSettings, showToast });
        return null;
      })
    )
  );
}
const ids = () => api.segments.map((s) => s.id);
const targets = () => api.segments.map((s) => s.target);
const statuses = () => api.segments.map((s) => s.status);

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  const project = {
    id: 'p',
    name: 'P',
    sourceText: 'Save\nOpen\nSave\nSave',
    targetText: '\n\n\nEski',
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: {},
    updatedAt: 1,
  };
  const store = new Map([['lingoguard_projects_v2', JSON.stringify([project])]]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  });
});
afterEach(() => act(async () => root.unmount()));

describe('confirming a segment', () => {
  const propagate = { autoPropagation: true, autoPropagationOverwriteConfirmed: false };

  it('fills identical sources, as drafts or confirmed depending on the setting', async () => {
    for (const autoPropagationConfirm of [false, true]) {
      await mount({ ...propagate, autoPropagationConfirm });
      const onConfirm = vi.fn();
      act(() => api.handleSegmentTargetChange(ids()[0], 'Kaydet'));
      act(() => api.confirmSegmentWithPropagation(ids()[0], onConfirm));
      expect(targets()).toEqual(['Kaydet', '', 'Kaydet', 'Kaydet']);
      const other = autoPropagationConfirm ? 'confirmed' : 'draft';
      expect(statuses()).toEqual(['confirmed', 'empty', other, other]);
      expect(onConfirm).toHaveBeenCalledExactlyOnceWith(ids()[0]);
      if (!autoPropagationConfirm) await act(async () => root.unmount());
    }
  });

  it('never overwrites locked or already confirmed segments', async () => {
    await mount({ ...propagate, autoPropagationConfirm: false });
    const [first, , locked, confirmed] = ids();
    act(() => api.handleToggleLockSegment(locked));
    act(() => api.confirmSegmentWithPropagation(confirmed));
    act(() => api.handleSegmentTargetChange(first, 'Kaydet'));
    act(() => api.confirmSegmentWithPropagation(first));
    expect(targets()).toEqual(['Kaydet', '', '', 'Eski']);
    expect(statuses()[3]).toBe('confirmed');
  });

  it('toggles back to a draft without touching the text', async () => {
    await mount({ autoPropagation: false });
    const id = ids()[3];
    act(() => api.toggleConfirmSegment(id));
    expect(statuses()[3]).toBe('confirmed');
    act(() => api.toggleConfirmSegment(id));
    expect(statuses()[3]).toBe('draft');
    expect(targets()[3]).toBe('Eski');
  });
});

describe('segment lock, note and limit', () => {
  it('locked segments ignore edits, bulk updates, AI and clearing', async () => {
    await mount();
    const id = ids()[3];
    act(() => api.handleToggleLockSegment(id));
    act(() => api.handleSegmentTargetChange(id, 'x'));
    act(() => api.handleBulkUpdateTargets({ [id]: 'x' }));
    act(() => api.applyAiTranslatedTarget('p', id, 'x'));
    act(() => api.clearUnlockedTargets(() => {}));
    expect(targets()[3]).toBe('Eski');
    act(() => api.handleToggleLockSegment(id));
    act(() => api.clearUnlockedTargets(() => {}));
    expect(targets()[3]).toBe('');
  });

  it('are stored on structured segments too and can be removed again', async () => {
    await mount();
    const id = ids()[0];
    act(() => api.handleSetSegmentComment(id, ' Not '));
    act(() => api.handleSetSegmentMaxChars(id, 12.7));
    act(() => api.updateActiveProject((p) => ({ ...p, structuredSegments: api.segments })));
    expect(api.segments[0]).toMatchObject({ comment: 'Not', maxChars: 12 });
    act(() => api.handleSetSegmentComment(id, ''));
    act(() => api.handleSetSegmentMaxChars(id, undefined));
    expect(api.segments[0].comment).toBeUndefined();
    expect(api.segments[0].maxChars).toBeUndefined();
  });
});
