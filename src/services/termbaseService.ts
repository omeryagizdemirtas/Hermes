import { invoke } from '@tauri-apps/api/core';
import type { Termbase } from '../types/qa';
import { isTauriRuntime } from './tmService';

const STORAGE_KEY = 'hermes_termbases_v1';

function loadLocal(): Termbase[] {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? (JSON.parse(raw) as Termbase[]) : [];
}

export async function listTermbases(): Promise<Termbase[]> {
  if (!isTauriRuntime()) return loadLocal();
  const rows = await invoke<string[]>('list_termbases');
  return rows.map((row) => JSON.parse(row) as Termbase);
}

export async function saveTermbase(termbase: Termbase): Promise<void> {
  if (isTauriRuntime()) {
    return invoke('save_termbase', {
      id: termbase.id,
      dataJson: JSON.stringify(termbase),
    });
  }
  const all = loadLocal();
  const isKnown = all.some((t) => t.id === termbase.id);
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(
      isKnown
        ? all.map((t) => (t.id === termbase.id ? termbase : t))
        : [...all, termbase]
    )
  );
}

export async function deleteTermbase(id: string): Promise<void> {
  if (isTauriRuntime()) return invoke('delete_termbase', { id });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(loadLocal().filter((t) => t.id !== id)));
}
