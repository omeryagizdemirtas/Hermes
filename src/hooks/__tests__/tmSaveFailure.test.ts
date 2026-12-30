// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DEFAULT_QA_EDITOR_SETTINGS, type Segment } from '../../types/qa';
import { useTmAndGlossary } from '../useTmAndGlossary';

it('reports when a confirmed segment cannot be saved to the memory', async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    },
  });
  const segment: Segment = {
    id: 's1',
    index: 4,
    lineGroup: 0,
    source: 'Hello',
    target: 'Merhaba',
  };
  const showToast = vi.fn();
  let api!: ReturnType<typeof useTmAndGlossary>;
  const options = {
    projects: [],
    activeProject: { id: 'p', name: 'P' },
    segments: [segment],
    activeSegment: segment,
    sourceLang: 'EN',
    targetLang: 'TR',
    qaEditorSettings: { ...DEFAULT_QA_EDITOR_SETTINGS, autoSaveToTmOnConfirm: true },
    glossaryTerms: [],
    onSegmentTargetChange: vi.fn(),
    updateActiveProject: vi.fn(),
    showToast,
  } as unknown as Parameters<typeof useTmAndGlossary>[0];
  const root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      createElement(() => {
        api = useTmAndGlossary(options);
        return null;
      })
    )
  );
  await act(async () => api.saveSegmentToTm('s1'));
  expect(showToast).toHaveBeenCalledWith(
    expect.stringMatching(/Segment #4 .*kaydedilemedi/),
    'error'
  );
  await act(async () => root.unmount());
});
