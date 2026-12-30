import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import type { ToEditor, ToPreview } from '../utils/previewSync';
import { isTauriRuntime } from './tmService';

/**
 * The line between the editor window (`main`) and the preview window: Tauri
 * events on the desktop, a BroadcastChannel between browser windows.
 */
type Role = 'editor' | 'preview';
type Incoming<R extends Role> = R extends 'editor' ? ToEditor : ToPreview;
type Outgoing<R extends Role> = R extends 'editor' ? ToPreview : ToEditor;

export interface PreviewChannel<R extends Role> {
  send: (message: Outgoing<R>) => void;
  close: () => void;
}

const eventFor = (receiver: Role) => `hermes://preview/to-${receiver}`;
const WINDOW_LABEL: Record<Role, string> = { editor: 'main', preview: 'preview' };

export async function connectPreviewChannel<R extends Role>(
  role: R,
  onMessage: (message: Incoming<R>) => void
): Promise<PreviewChannel<R>> {
  const other: Role = role === 'editor' ? 'preview' : 'editor';

  if (isTauriRuntime()) {
    const unlisten = await listen<Incoming<R>>(eventFor(role), (e) =>
      onMessage(e.payload)
    );
    return {
      send: (message) => {
        // The other window may be closed; that is not an error
        emitTo(WINDOW_LABEL[other], eventFor(other), message).catch(() => {});
      },
      close: unlisten,
    };
  }

  const incoming = new BroadcastChannel(eventFor(role));
  const outgoing = new BroadcastChannel(eventFor(other));
  incoming.onmessage = (e: MessageEvent<Incoming<R>>) => onMessage(e.data);
  return {
    send: (message) => outgoing.postMessage(message),
    close: () => {
      incoming.close();
      outgoing.close();
    },
  };
}

let popup: Window | null = null;

/** Opens the preview window, or brings it forward. Fails when a popup is blocked. */
export async function openPreviewWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('open_preview_window');
    return;
  }
  popup = window.open('?view=preview', 'hermes-preview', 'popup,width=820,height=960');
  if (!popup) {
    throw new Error(
      'Tarayıcı önizleme penceresini engelledi. Bu site için açılır pencerelere izin verin.'
    );
  }
}

export async function closePreviewWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('close_preview_window');
    return;
  }
  popup?.close();
  popup = null;
}
