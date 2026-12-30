import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './tmService';

export interface BackupInfo {
  path: string;
  /** Local time, `YYYYMMDD-HHMMSS` */
  stamp: string;
  kind: 'auto' | 'manual' | 'before_restore';
  version: string;
  projects: number;
  size: number;
}

export interface BackupOverview {
  enabled: boolean;
  folder: string;
  is_synced: boolean;
  needs_choice: boolean;
  last_success: string | null;
  backups: BackupInfo[];
}

/**
 * Settings that live in the WebView, not in the databases. A new key belongs either
 * here or in `NOT_BACKED_UP_KEYS`; a test checks that none is forgotten.
 */
export const BACKED_UP_KEYS = [
  'hermes_ai_settings_v1',
  'hermes_qa_editor_settings',
  'hermes_show_invisibles_v1',
  'hermes_compact_tags_v1',
  'hermes_qa_checklist_v1',
  'hermes_personal_dictionary_v1',
  'hermes_shortcut_config_v1',
  'hermes_srx_ruleset_v1',
  'hermes_web_lookup_v1',
  'hermes_cat_grid_presets_v1',
  'hermes_theme',
];

/** Stand-ins for the databases in the browser; the desktop app keeps these in SQLite */
export const NOT_BACKED_UP_KEYS = [
  'hermes_projects_v2',
  'hermes_active_project_id',
  'hermes_images',
  'hermes_livedocs_fallback_v1',
  'hermes_termbases_v1',
  'hermes_tm_fallback_v1',
  'hermes_tm_memories_v1',
];

export function collectSettings(): string {
  const settings: Record<string, string> = {};
  for (const key of BACKED_UP_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) settings[key] = value;
  }
  return JSON.stringify(settings);
}

/** Replaces the settings; one the backup does not have returns to its default. */
export function applySettings(json: string): void {
  const settings = JSON.parse(json) as Record<string, unknown>;
  for (const key of BACKED_UP_KEYS) {
    const value = settings[key];
    if (typeof value === 'string') localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  }
}

export function backupStamp(date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-` +
    `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  );
}

export function formatStamp(stamp: string): string {
  const [y, mo, d, h, mi] = [
    stamp.slice(0, 4),
    stamp.slice(4, 6),
    stamp.slice(6, 8),
    stamp.slice(9, 11),
    stamp.slice(11, 13),
  ].map(Number);
  return new Date(y, mo - 1, d, h, mi).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatSize(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return mb < 0.1
    ? '0,1 MB'
    : `${mb.toLocaleString('tr-TR', { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}

const snapshot = () => ({ stamp: backupStamp(), settings: collectSettings() });

export const getBackupOverview = () => invoke<BackupOverview>('backup_overview');
export const setBackupEnabled = (enabled: boolean) =>
  invoke<BackupOverview>('backup_set_enabled', { enabled });
export const chooseBackupFolder = (keepCurrent: boolean) =>
  invoke<BackupOverview | null>('backup_choose_folder', { keepCurrent });
export const backupNow = () => invoke<BackupInfo>('backup_now', snapshot());
export const backupIfDue = () =>
  invoke<BackupInfo | null>('backup_if_due', snapshot());
export const pickBackup = () => invoke<BackupInfo | null>('backup_pick');
export const restoreBackup = (path: string) =>
  invoke<void>('backup_restore', { path, ...snapshot() });

export interface RestoreNotice {
  ok: boolean;
  message: string;
}
let restoreNotice: RestoreNotice | null = null;

/** Result of the restore at this start, once. */
export function takeRestoreNotice(): RestoreNotice | null {
  const notice = restoreNotice;
  restoreNotice = null;
  return notice;
}

/** Runs before the app is loaded, because its parts read their settings only once. */
export async function finishRestore(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { settings, error } = await invoke<{
      settings: string | null;
      error: string | null;
    }>('backup_restore_outcome');
    if (error) restoreNotice = { ok: false, message: error };
    if (settings === null) return;
    restoreNotice = { ok: true, message: 'Yedek geri yüklendi.' };
    try {
      applySettings(settings);
    } catch {
      restoreNotice = {
        ok: false,
        message: 'Verileriniz geri yüklendi, ancak ayarlar yüklenemedi.',
      };
    }
    await invoke('backup_restore_finished');
  } catch {
    // The app must open whatever happens here
  }
}
