// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_QA_EDITOR_SETTINGS } from '../../types/qa';
import { useProjects } from '../useProjects';

let api: ReturnType<typeof useProjects>;
let root: Root;

const id = (n: number) => api.segments[n - 1].id;
const target = (n: number) => api.segments[n - 1].target;
const status = (n: number) => api.segments[n - 1].status;
const baseline = (n: number) => api.activeProject.revisionBaselines?.[id(n)];
const reviewed = (n: number) => Boolean(api.activeProject.reviewedSegmentIds?.[id(n)]);
const type = (n: number, text: string) =>
  act(() => api.handleSegmentTargetChange(id(n), text));
const mode = (m: 'translation' | 'revision' | 'proofreading') =>
  act(() => api.handleSetWorkMode(m));

beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  const project = {
    id: 'p',
    name: 'P',
    sourceText: 'Save\nOpen\nClose',
    targetText: 'Kaydet\nAç\nKapat',
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: { 'seg-1': true },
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
  root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      createElement(() => {
        api = useProjects({
          qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS,
          showToast: vi.fn(),
        });
        return null;
      })
    )
  );
});
afterEach(() => act(async () => root.unmount()));

describe('Son Okuma', () => {
  it('writes an edit to the project segment and confirms only that one', () => {
    type(2, 'Kaydet');
    mode('proofreading');
    type(1, 'Sakla');
    expect(status(1)).toBe('draft');
    act(() => api.confirmSegmentOnly(id(1)));
    expect([target(1), status(1)]).toEqual(['Sakla', 'confirmed']);
    expect(status(2)).not.toBe('confirmed');
    mode('translation');
    expect(target(1)).toBe('Sakla');
    expect(api.activeProject.targetText.split('\n')[0]).toBe('Sakla');
  });
});

describe('tracking', () => {
  it('does not track while translating', () => {
    type(1, 'Sakla');
    expect(baseline(1)).toBeUndefined();
  });

  it('keeps the text from before the first edit', () => {
    mode('revision');
    type(1, 'Sak');
    type(1, 'Sakla');
    expect(baseline(1)).toEqual({ target: 'Kaydet', confirmed: true });
    expect(status(1)).toBe('draft');
    type(1, 'Kaydet');
    expect(baseline(1)).toBeUndefined();
  });

  it('also tracks AGT, bulk replace and proofreading edits', () => {
    mode('revision');
    act(() => api.applyAiTranslatedTarget('p', id(1), 'Koru'));
    act(() => api.handleBulkUpdateTargets({ [id(2)]: 'Göster' }));
    mode('proofreading');
    type(3, 'Bitir');
    expect([baseline(1)?.target, baseline(2)?.target, baseline(3)?.target]).toEqual([
      'Kaydet',
      'Aç',
      'Kapat',
    ]);
  });

  it('keeps open changes when going back to translation', () => {
    mode('revision');
    type(1, 'Sakla');
    mode('translation');
    type(1, 'Koru');
    expect(baseline(1)?.target).toBe('Kaydet');
  });
});

describe('accept and reject', () => {
  it('accept keeps the text, reject restores text and confirmation', () => {
    mode('revision');
    type(1, 'Sakla');
    type(2, 'Göster');
    act(() => api.handleAcceptChanges([id(2)]));
    expect([target(2), baseline(2)]).toEqual(['Göster', undefined]);

    let rejected: string[] = [];
    act(() => void (rejected = api.handleRejectChanges([id(1), id(2)])));
    expect(rejected).toEqual([id(1)]);
    expect([target(1), status(1), baseline(1)]).toEqual(['Kaydet', 'confirmed', undefined]);
    expect(target(2)).toBe('Göster');
  });

  it('handles all segments at once but leaves locked ones alone', () => {
    mode('revision');
    type(1, 'Sakla');
    type(2, 'Göster');
    type(3, 'Bitir');
    act(() => api.handleToggleLockSegment(id(3)));
    act(() => void api.handleRejectChanges(api.segments.map((s) => s.id)));
    expect([target(1), target(2), target(3)]).toEqual(['Kaydet', 'Aç', 'Bitir']);
    expect(baseline(3)?.target).toBe('Kapat');
    act(() => api.handleAcceptChanges(api.segments.map((s) => s.id)));
    expect(api.activeProject.revisionBaselines).toEqual({});
  });
});

describe('reviewed', () => {
  it('is separate from confirmation and lapses when the text changes', () => {
    mode('revision');
    expect([status(1), reviewed(1)]).toEqual(['confirmed', false]);
    act(() => api.handleSetReviewed(id(1), true));
    act(() => api.handleSetReviewed(id(2), true));
    expect([status(2), reviewed(2)]).toEqual(['draft', true]);
    type(1, 'Sakla');
    expect([reviewed(1), reviewed(2)]).toEqual([false, true]);
  });

  it('is dropped with the tracked change when a segment is merged', () => {
    mode('revision');
    type(1, 'Sakla');
    act(() => api.handleSetReviewed(id(1), true));
    act(() => api.mergeSegmentWithNext(id(1), null, () => {}, () => {}));
    expect(api.segments).toHaveLength(2);
    expect([baseline(1), reviewed(1)]).toEqual([undefined, false]);
  });
});
