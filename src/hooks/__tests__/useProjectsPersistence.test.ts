// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  calls: [] as Array<{ cmd: string; args: Record<string, unknown> }>,
  beforeClose: null as null | (() => Promise<void>),
  holdSave: null as null | Promise<void>,
}));

vi.mock('../../services/tmService', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_name: string, cb: () => Promise<void>) => {
    mocks.beforeClose = cb;
    return () => {};
  },
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    mocks.calls.push({ cmd, args });
    if (cmd === 'save_project' && mocks.holdSave) await mocks.holdSave;
    mocks.calls.push({ cmd: `${cmd}:done`, args });
    if (cmd !== 'load_all_projects') return null;
    const make = (id: string) =>
      JSON.stringify({
        id,
        name: id,
        sourceText: 'one two\nthree',
        targetText: 'bir iki\nüç',
        glossaryText: '',
        segmentationMode: 'line',
        confirmedSegmentIds: {},
        updatedAt: 1,
      });
    return { projects_json: [make('p1'), make('p2')], active_project_id: 'p1' };
  },
}));

import { DEFAULT_QA_EDITOR_SETTINGS } from '../../types/qa';
import { useProjects } from '../useProjects';

type Api = ReturnType<typeof useProjects>;
let api: Api;
let root: Root;
const showToast = vi.fn();

function Harness() {
  api = useProjects({ qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS, showToast });
  return null;
}

const idle = (ms = 500) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const savedJson = () =>
  mocks.calls
    .filter((c) => c.cmd === 'save_project')
    .map((c) => String(c.args.dataJson));

describe('useProjects persistence & split undo', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    mocks.calls.length = 0;
    mocks.holdSave = null;
    showToast.mockClear();
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness)));
    await idle(); // an idle autosave pass with nothing to save
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
  });

  it('keeps autosaving after an idle pass', async () => {
    const id = api.segments[0].id;
    act(() => api.handleSegmentTargetChange(id, 'FIRST'));
    await idle();
    act(() => api.handleSegmentTargetChange(id, 'SECOND'));
    await idle();
    expect(savedJson()).toHaveLength(2);
    expect(savedJson()[1]).toContain('SECOND');
  });

  it('flushes edits still waiting for the debounce when the window closes', async () => {
    act(() => api.handleSegmentTargetChange(api.segments[0].id, 'LAST'));
    await act(async () => mocks.beforeClose?.());
    expect(savedJson().at(-1)).toContain('LAST');
    expect(mocks.calls.at(-1)?.cmd).toBe('confirm_window_close:done');
  });

  it('deletes a project only after its in-flight save has finished', async () => {
    let release = () => {};
    mocks.holdSave = new Promise((r) => (release = r));
    act(() => api.handleSegmentTargetChange(api.segments[0].id, 'X'));
    await idle();
    act(() => api.handleDeleteProject('p1'));
    await idle(0);
    expect(mocks.calls.some((c) => c.cmd === 'delete_project')).toBe(false);
    release();
    await idle();
    const names = mocks.calls.map((c) => c.cmd);
    expect(names.indexOf('delete_project')).toBeGreaterThan(
      names.lastIndexOf('save_project:done')
    );
  });

  it('undoing a split keeps later edits in other segments', async () => {
    act(() =>
      api.splitSegment(api.segments[0].id, 3, 3, {}, () => {}, () => {})
    );
    const undo = showToast.mock.calls.at(-1)?.[2] as { onClick: () => void };
    act(() => api.handleSegmentTargetChange(api.segments[2].id, 'LATER'));
    act(() => undo.onClick());
    expect(api.segments.map((s) => s.target)).toEqual(['bir iki', 'LATER']);
  });

  const confirm = (id: string) =>
    act(() =>
      api.updateActiveProject((p) => ({
        ...p,
        confirmedSegmentIds: { ...p.confirmedSegmentIds, [id]: true },
        structuredSegments: p.structuredSegments?.map((s) =>
          s.id === id ? { ...s, status: 'confirmed' as const } : s
        ),
      }))
    );

  it.each([
    ['edited', 'changed', 'draft'],
    ['emptied', '', 'empty'],
  ])('reopens a confirmed segment when it is %s', (_n, value, status) => {
    const id = api.segments[0].id;
    confirm(id);
    act(() => api.handleSegmentTargetChange(id, api.segments[0].target));
    expect(api.segments[0].status).toBe('confirmed'); // text did not change
    act(() => api.handleSegmentTargetChange(id, value));
    expect(api.segments[0].status).toBe(status);
    expect(api.activeProject.confirmedSegmentIds[id]).toBeUndefined();
  });

  it('bulk updates reopen only the confirmed segments they change', () => {
    const [a, b] = api.segments;
    confirm(a.id);
    confirm(b.id);
    act(() => api.handleBulkUpdateTargets({ [a.id]: 'changed', [b.id]: b.target }));
    expect(api.segments.map((s) => s.status)).toEqual(['draft', 'confirmed']);
  });
});
