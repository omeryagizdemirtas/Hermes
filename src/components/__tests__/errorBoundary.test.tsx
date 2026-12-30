// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tauri = vi.hoisted(() => ({
  onClose: null as null | (() => void),
  invoke: vi.fn(async () => null),
}));
vi.mock('../../services/tmService', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_name: string, cb: () => void) => {
    tauri.onClose = cb;
    return () => {};
  },
}));

import { ErrorBoundary } from '../ErrorBoundary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Broken(): never {
  throw new Error('segment listesi okunamadı');
}

describe('ErrorBoundary', () => {
  let host: HTMLElement;
  let root: Root;
  beforeEach(() => {
    tauri.onClose = null;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    host = document.createElement('div');
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
  });

  it('stays out of the way while nothing is wrong', async () => {
    await act(async () => root.render(<ErrorBoundary>Editör</ErrorBoundary>));
    expect(host.textContent).toBe('Editör');
    expect(tauri.onClose).toBeNull();
  });

  it('shows the error with a way back, and lets the window close', async () => {
    await act(async () =>
      root.render(
        <ErrorBoundary>
          <Broken />
        </ErrorBoundary>
      )
    );
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('segment listesi okunamadı');
    expect(alert?.querySelector('button')?.textContent).toBe('Yeniden Yükle');
    tauri.onClose?.();
    expect(tauri.invoke).toHaveBeenCalledWith('confirm_window_close');
  });
});
