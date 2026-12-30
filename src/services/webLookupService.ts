import { invoke } from '@tauri-apps/api/core';
import { NDA_WEB_LOOKUP_MESSAGE } from '../utils/webLookup';
import { isTauriRuntime } from './tmService';

/**
 * Opens addresses in the system browser. This is the only way looked-up text
 * leaves the app, so the NDA rule is enforced here and again in Rust.
 */
export async function openWebLookup(
  urls: string[],
  localOnly: boolean
): Promise<void> {
  if (localOnly) throw new Error(NDA_WEB_LOOKUP_MESSAGE);
  if (urls.length === 0) return;
  if (isTauriRuntime()) {
    await invoke('open_web_lookup', { urls, localOnly });
    return;
  }
  for (const url of urls) window.open(url, '_blank', 'noopener,noreferrer');
}
