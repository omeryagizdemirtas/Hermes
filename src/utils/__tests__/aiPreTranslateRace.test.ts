// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_QA_EDITOR_SETTINGS,
} from '../../types/qa';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (val: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const preTranslateQueue: Array<{
  segmentId: string;
  signal?: AbortSignal;
  deferred: Deferred<{
    translation: string;
    tmMatchCount: number;
    glossaryTermCount: number;
    toneProfile: 'default';
  }>;
}> = [];

vi.mock('../../engine/geminiPreTranslate', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../engine/geminiPreTranslate')>();
  return {
    ...actual,
    preTranslateSegmentWithContext: vi.fn(
      (opts: {
        segments: Array<{ id: string }>;
        segmentIndexInList: number;
        signal?: AbortSignal;
      }) => {
        const seg = opts.segments[opts.segmentIndexInList];
        const deferred = createDeferred<{
          translation: string;
          tmMatchCount: number;
          glossaryTermCount: number;
          toneProfile: 'default';
        }>();
        preTranslateQueue.push({
          segmentId: seg?.id ?? 'unknown',
          signal: opts.signal,
          deferred,
        });
        return deferred.promise;
      }
    ),
  };
});

import { useProjects } from '../../hooks/useProjects';
import { createProject } from '../projectModel';
import { useQaAndAi } from '../../hooks/useQaAndAi';

// Suppress React act() environment notice in jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('useQaAndAi & useProjects — AI pre-translation race conditions', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    localStorage.clear();
    preTranslateQueue.length = 0;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('writes single pre-translate result to the originating project (not a newly selected tab) and preserves concurrent edits on other segments', async () => {
    const showToast = vi.fn();

    let latestProj!: ReturnType<typeof useProjects>;
    let latestQa!: ReturnType<typeof useQaAndAi>;

    function Harness() {
      const proj = useProjects({
        qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS,
        showToast,
      });
      const qa = useQaAndAi({
        activeProject: proj.activeProject,
        segments: proj.segments,
        glossaryTerms: proj.glossaryTerms,
        sourceLang: proj.sourceLang,
        targetLang: proj.targetLang,
        activeLocalOnly: proj.activeLocalOnly,
        aiSettings: {
          ...DEFAULT_AI_SETTINGS,
          provider: 'gemini',
          suggestionMode: 'direct',
        },
        geminiKeyStatus: { hasKey: true, maskedHint: '••••1234' },
        deeplKeyStatus: { hasKey: false, maskedHint: null },
        qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS,
        globalChecklistRules: [],
        onSaveAiSettings: vi.fn(),
        updateActiveProject: proj.updateActiveProject,
        applyAiTranslatedTarget: proj.applyAiTranslatedTarget,
        handleFocusSegment: proj.handleFocusSegment,
        openSettingsAtTab: vi.fn(),
        onOpenQaPanel: vi.fn(),
        showToast,
      });
      latestProj = proj;
      latestQa = qa;
      return null;
    }

    act(() => {
      root.render(createElement(Harness));
    });

    // Seed Project A (structured 2 segments) and Project B (distinct structured segment)
    act(() => {
      latestProj.updateActiveProject((p) => ({
        ...p,
        name: 'Project A',
        structuredSegments: [
          { id: 'a-1', index: 1, lineGroup: 0, source: 'Hello A1', target: '' },
          { id: 'a-2', index: 2, lineGroup: 1, source: 'Hello A2', target: '' },
        ],
        sourceText: 'Hello A1\nHello A2',
        targetText: '\n',
      }));
    });
    const projectAId = latestProj.activeProject.id;

    let projectBId = '';
    act(() => {
      const projB = {
        ...createProject('Project B'),
        structuredSegments: [
          {
            id: 'b-1',
            index: 1,
            lineGroup: 0,
            source: 'Confidential B1',
            target: ' Mevcut B1 Çevirisi ',
          },
        ],
        sourceText: 'Confidential B1',
        targetText: ' Mevcut B1 Çevirisi ',
      };
      projectBId = projB.id;
      latestProj.appendAndSelectProject(projB);
    });

    // Switch back to Project A and start AI pre-translate on `a-1`
    act(() => {
      latestProj.handleSelectProject(projectAId);
    });

    let translatePromise!: Promise<void>;
    act(() => {
      translatePromise = latestQa.handlePreTranslateSegment('a-1');
    });
    expect(preTranslateQueue).toHaveLength(1);

    // While `a-1` is in-flight:
    // 1) Translator manually edits `a-2` in Project A
    act(() => {
      latestProj.handleSegmentTargetChange('a-2', 'Kullanıcı A2 çevirisi');
    });

    // 2) Translator switches active tab to Project B!
    act(() => {
      latestProj.handleSelectProject(projectBId);
    });
    expect(latestProj.activeProject.id).toBe(projectBId);

    // 3) Resolve in-flight AI translation for Project A's `a-1`
    await act(async () => {
      preTranslateQueue[0].deferred.resolve({
        translation: 'Merhaba A1',
        tmMatchCount: 1,
        glossaryTermCount: 0,
        toneProfile: 'default',
      });
      await translatePromise;
    });

    const projA = latestProj.projects.find((p) => p.id === projectAId)!;
    const projB = latestProj.projects.find((p) => p.id === projectBId)!;

    // Project B MUST remain completely untouched!
    expect(projB.structuredSegments).toHaveLength(1);
    expect(projB.structuredSegments?.[0].id).toBe('b-1');
    expect(projB.structuredSegments?.[0].target).toBe(' Mevcut B1 Çevirisi ');

    // Project A MUST receive `a-1` translation AND keep user's concurrent `a-2` edit!
    expect(projA.structuredSegments?.[0].target).toBe('Merhaba A1');
    expect(projA.structuredSegments?.[1].target).toBe('Kullanıcı A2 çevirisi');
  });

  it('aborts running batch pre-translation immediately when switching to another project tab', async () => {
    const showToast = vi.fn();
    let latestProj!: ReturnType<typeof useProjects>;
    let latestQa!: ReturnType<typeof useQaAndAi>;

    function Harness() {
      const proj = useProjects({
        qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS,
        showToast,
      });
      const qa = useQaAndAi({
        activeProject: proj.activeProject,
        segments: proj.segments,
        glossaryTerms: proj.glossaryTerms,
        sourceLang: proj.sourceLang,
        targetLang: proj.targetLang,
        activeLocalOnly: proj.activeLocalOnly,
        aiSettings: {
          ...DEFAULT_AI_SETTINGS,
          provider: 'gemini',
          suggestionMode: 'direct',
        },
        geminiKeyStatus: { hasKey: true, maskedHint: '••••1234' },
        deeplKeyStatus: { hasKey: false, maskedHint: null },
        qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS,
        globalChecklistRules: [],
        onSaveAiSettings: vi.fn(),
        updateActiveProject: proj.updateActiveProject,
        applyAiTranslatedTarget: proj.applyAiTranslatedTarget,
        handleFocusSegment: proj.handleFocusSegment,
        openSettingsAtTab: vi.fn(),
        onOpenQaPanel: vi.fn(),
        showToast,
      });
      latestProj = proj;
      latestQa = qa;
      return null;
    }

    act(() => {
      root.render(createElement(Harness));
    });

    act(() => {
      latestProj.updateActiveProject((p) => ({
        ...p,
        structuredSegments: [
          { id: 's-1', index: 1, lineGroup: 0, source: 'First', target: '' },
          { id: 's-2', index: 2, lineGroup: 1, source: 'Second', target: '' },
        ],
        sourceText: 'First\nSecond',
        targetText: '\n',
      }));
    });

    let batchPromise!: Promise<void>;
    act(() => {
      batchPromise = latestQa.handlePreTranslateEmptySegments();
    });

    expect(preTranslateQueue).toHaveLength(1);
    const batchSignal = preTranslateQueue[0].signal;
    expect(batchSignal?.aborted).toBe(false);

    // Switch to a new project tab while batch is running
    act(() => {
      latestProj.handleCreateProject();
    });

    expect(batchSignal?.aborted).toBe(true);

    // Finish cleanup cleanly
    await act(async () => {
      preTranslateQueue[0].deferred.reject(
        new DOMException('İşlem iptal edildi.', 'AbortError')
      );
      await batchPromise;
    });
  });
});
