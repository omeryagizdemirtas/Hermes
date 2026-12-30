// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToPreview } from '../../utils/previewSync';
import { createProject } from '../../utils/projectModel';
import { useLivePreview } from '../useLivePreview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Synchronous stand-in that also counts the channels still open. */
class FakeChannel {
  static open = new Set<FakeChannel>();
  onmessage: ((e: { data: unknown }) => void) | null = null;
  name: string;
  constructor(name: string) {
    this.name = name;
    FakeChannel.open.add(this);
  }
  postMessage(data: unknown) {
    for (const c of FakeChannel.open) {
      if (c !== this && c.name === this.name) c.onmessage?.({ data });
    }
  }
  close() {
    FakeChannel.open.delete(this);
  }
}

const project = createProject('Proje');
const segment = (target: string) => ({ id: 's1', index: 1, lineGroup: 1, source: 'A', target });
let api: ReturnType<typeof useLivePreview>;
let root: Root;

function Host({ target }: { target: string }) {
  api = useLivePreview({
    project,
    segments: [segment(target)],
    activeSegmentId: 's1',
    lang: 'tr-TR',
    theme: 'light',
    showToast: vi.fn(),
  });
  return null;
}

const render = (target: string) =>
  act(async () => root.render(<Host target={target} />));

describe('useLivePreview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    FakeChannel.open.clear();
  });

  it('sends nothing until a preview asks, then only changes, and stops after it closes', async () => {
    const received: ToPreview[] = [];
    const inbox = new FakeChannel('hermes://preview/to-preview');
    inbox.onmessage = (e) => received.push(e.data as ToPreview);
    const outbox = new FakeChannel('hermes://preview/to-editor');

    await render('bir');
    await render('iki');
    act(() => void vi.advanceTimersByTime(200));
    expect(received.map((m) => m.type)).toEqual(['hello']);

    act(() => outbox.postMessage({ type: 'ready' }));
    expect(api.isOpen).toBe(true);
    await render('üç');
    await render('dört');
    act(() => void vi.advanceTimersByTime(200));
    expect(received.slice(1)).toMatchObject([
      { type: 'snapshot', doc: { segments: [{ target: 'iki' }] } },
      { type: 'patch', targets: { s1: 'dört' } },
    ]);

    act(() => outbox.postMessage({ type: 'closed' }));
    expect(api.isOpen).toBe(false);
    await render('beş');
    act(() => void vi.advanceTimersByTime(200));
    expect(received).toHaveLength(3);

    window.dispatchEvent(new Event('pagehide'));
    expect(received.at(-1)).toEqual({ type: 'bye' });
    await act(async () => root.unmount());
    inbox.close();
    outbox.close();
    expect(FakeChannel.open.size).toBe(0);
  });
});
