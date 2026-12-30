import { Component, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { isTauriRuntime } from '../services/tmService';

interface ErrorBoundaryState {
  error: Error | null;
}

/** Last resort at the root: says what happened instead of leaving a blank window. */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch() {
    if (!isTauriRuntime()) return;
    // The editor that answers close requests is gone, so the window must not wait
    // for it. This screen stays until a reload, which also drops the listener.
    void listen('hermes://flush-before-close', () => {
      void invoke('confirm_window_close').catch(() => {});
    }).catch(() => {});
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="flex min-h-screen items-center justify-center bg-surface p-6 text-fg">
        <div role="alert" className="w-full max-w-md">
          <h1 className="flex items-center gap-2 text-page font-semibold">
            <TriangleAlert
              className="h-4 w-4 shrink-0 text-danger-icon"
              aria-hidden="true"
            />
            Beklenmeyen bir hata oluştu
          </h1>
          <p className="mt-2 text-ui text-fg-secondary">
            Hermes bu ekranı gösteremiyor. Yeniden yüklediğinizde son kaydedilen
            çalışmanız açılır.
          </p>
          <pre className="mt-4 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-control bg-muted px-3 py-2 font-mono text-meta text-fg-secondary">
            {error.message || error.name}
          </pre>
          <button
            type="button"
            autoFocus
            onClick={() => window.location.reload()}
            className="hm-btn hm-btn-lg hm-btn-primary mt-4"
          >
            <RotateCw aria-hidden="true" />
            Yeniden Yükle
          </button>
        </div>
      </main>
    );
  }
}
