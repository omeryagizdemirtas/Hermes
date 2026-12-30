// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_QA_EDITOR_SETTINGS, type QaEditorSettings } from '../../types/qa';
import { useProjects } from '../useProjects';

let api: ReturnType<typeof useProjects>;
let root: Root;

/** Segments 1, 3, 4 and 5 repeat; 2 does not. */
async function mount(settings: Partial<QaEditorSettings> = {}) {
  const qaEditorSettings = { ...DEFAULT_QA_EDITOR_SETTINGS, ...settings };
  root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      createElement(() => {
        api = useProjects({ qaEditorSettings, showToast: vi.fn() });
        return null;
      })
    )
  );
}
const id = (n: number) => api.segments[n - 1].id;
const targets = () => api.segments.map((s) => s.target);
const statuses = () => api.segments.map((s) => s.status);
const marked = () =>
  api.segments
    .filter((s) => api.activeProject.propagatedSegmentIds?.[s.id] === 'propagated')
    .map((s) => s.index);
const type = (n: number, text: string) =>
  act(() => api.handleSegmentTargetChange(id(n), text));
const confirm = (n: number, done?: () => void) =>
  act(() => api.confirmSegmentWithPropagation(id(n), done));
const choose = (choice: 'single' | 'all' | 'cancel') =>
  act(() => api.resolvePropagation(choice));

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  const project = {
    id: 'p',
    name: 'P',
    sourceText: 'Save\nOpen\nSave\nSave\nSave',
    targetText: '\n\n\n\n',
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: {},
    updatedAt: 1,
  };
  const store = new Map([['hermes_projects_v2', JSON.stringify([project])]]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  });
});
afterEach(() => act(async () => root.unmount()));

describe('first propagation', () => {
  it('fills the repeats without asking and marks them', async () => {
    await mount();
    type(1, 'Kaydet');
    confirm(1);
    expect(api.pendingPropagation).toBeNull();
    expect(targets()).toEqual(['Kaydet', '', 'Kaydet', 'Kaydet', 'Kaydet']);
    expect(marked()).toEqual([3, 4, 5]);
  });

  it('drops the mark once the translator edits or confirms the segment', async () => {
    await mount();
    type(1, 'Kaydet');
    confirm(1);
    confirm(3);
    type(4, 'Sakla');
    expect(marked()).toEqual([5]);
    act(() => api.clearUnlockedTargets(() => {}));
    expect(marked()).toEqual([]);
  });
});

describe('changing a repeated segment later', () => {
  async function propagated(settings: Partial<QaEditorSettings> = {}) {
    await mount(settings);
    type(1, 'Kaydet');
    confirm(1);
    act(() => api.handleToggleLockSegment(id(5)));
    type(3, 'Sakla');
  }

  it('asks first and changes nothing until the choice', async () => {
    await propagated();
    const done = vi.fn();
    confirm(3, done);
    expect(api.pendingPropagation).toMatchObject({
      segmentIndex: 3,
      translation: 'Sakla',
      repeatCount: 2,
      lockedCount: 1,
    });
    expect(targets()).toEqual(['Kaydet', '', 'Sakla', 'Kaydet', 'Kaydet']);
    expect(statuses()[2]).toBe('draft');
    expect(done).not.toHaveBeenCalled();

    choose('cancel');
    expect(api.pendingPropagation).toBeNull();
    expect(statuses()[2]).toBe('draft');
    expect(done).not.toHaveBeenCalled();
  });

  it('applies to this segment only', async () => {
    await propagated();
    const done = vi.fn();
    confirm(3, done);
    choose('single');
    expect(targets()).toEqual(['Kaydet', '', 'Sakla', 'Kaydet', 'Kaydet']);
    expect(statuses()).toEqual(['confirmed', 'empty', 'confirmed', 'draft', 'draft']);
    expect(done).toHaveBeenCalledExactlyOnceWith(id(3));
  });

  it('applies to every repeat except the locked one, confirmed ones included', async () => {
    await propagated();
    const done = vi.fn();
    confirm(3, done);
    choose('all');
    expect(targets()).toEqual(['Sakla', '', 'Sakla', 'Sakla', 'Kaydet']);
    expect(statuses()).toEqual(['draft', 'empty', 'confirmed', 'draft', 'draft']);
    expect(marked()).toEqual([1, 4, 5]);
    expect(done).toHaveBeenCalledExactlyOnceWith(id(3));
  });

  it('confirms the repeats as well when the setting says so', async () => {
    await propagated({ autoPropagationConfirm: true });
    confirm(3);
    choose('all');
    expect(statuses().filter((s) => s === 'confirmed')).toHaveLength(4);
    expect(targets()[4]).toBe('Kaydet');
  });

  it('asks again after an earlier choice and for the original segment', async () => {
    await propagated();
    confirm(3);
    choose('single');
    type(1, 'Kayıt et');
    confirm(1);
    expect(api.pendingPropagation?.segmentIndex).toBe(1);
  });

  it('does not ask again when stepping over a confirmed segment', async () => {
    await propagated();
    confirm(3);
    choose('single');
    const done = vi.fn();
    confirm(3, done);
    expect(api.pendingPropagation).toBeNull();
    expect(targets()).toEqual(['Kaydet', '', 'Sakla', 'Kaydet', 'Kaydet']);
    expect(done).toHaveBeenCalledOnce();
  });

  it('does not ask when there is nothing to choose', async () => {
    await propagated();
    type(3, 'Kaydet'); // Same as the others again
    confirm(3);
    expect(api.pendingPropagation).toBeNull();
    expect(statuses()[2]).toBe('confirmed');

    act(() => api.handleToggleLockSegment(id(1)));
    act(() => api.handleToggleLockSegment(id(4)));
    type(3, 'Sakla'); // Every other repeat is locked
    confirm(3);
    expect(api.pendingPropagation).toBeNull();
    expect(targets()).toEqual(['Kaydet', '', 'Sakla', 'Kaydet', 'Kaydet']);
  });
});

it('neither propagates nor asks when switched off', async () => {
  await mount({ autoPropagation: false });
  type(1, 'Kaydet');
  confirm(1);
  type(1, 'Sakla');
  confirm(1);
  expect(api.pendingPropagation).toBeNull();
  expect(targets()).toEqual(['Sakla', '', '', '', '']);
});

it('keeps marks on the right segments when the raw text is edited', async () => {
  await mount();
  type(1, 'Kaydet');
  confirm(1);
  const { applyRawTextEdit } = await import('../../utils/rawTextEdit');
  const edited = applyRawTextEdit(api.activeProject, {
    sourceText: `New\n${api.activeProject.sourceText}`,
    targetText: `Yeni\n${api.activeProject.targetText}`,
  });
  act(() => api.updateActiveProject(() => edited));
  expect(marked()).toEqual([4, 5, 6]);
});
