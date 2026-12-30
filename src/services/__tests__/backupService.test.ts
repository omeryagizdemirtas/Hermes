// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  outcome: { settings: null as string | null, error: null as string | null },
  calls: [] as string[],
  fail: false,
}));
vi.mock('../tmService', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string) => {
    mocks.calls.push(cmd);
    if (mocks.fail) throw new Error('no backend');
    return cmd === 'backup_restore_outcome' ? mocks.outcome : null;
  },
}));

import {
  applySettings,
  BACKED_UP_KEYS,
  backupStamp,
  collectSettings,
  finishRestore,
  formatSize,
  formatStamp,
  NOT_BACKED_UP_KEYS,
  takeRestoreNotice,
} from '../backupService';

const sources = import.meta.glob<string>(
  ['../../**/*.{ts,tsx}', '!../../**/__tests__/**', '!../backupService.ts'],
  { query: '?raw', import: 'default', eager: true }
);

describe('backup settings', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.calls.length = 0;
    mocks.outcome = { settings: null, error: null };
    mocks.fail = false;
    takeRestoreNotice();
  });

  it('knows every key the app stores', () => {
    const used = new Set<string>();
    for (const text of Object.values(sources)) {
      for (const m of text.matchAll(/['"`](hermes_\w+)['"`]/g)) {
        used.add(m[1]);
      }
    }
    expect([...used].sort()).toEqual(
      [...BACKED_UP_KEYS, ...NOT_BACKED_UP_KEYS].sort()
    );
  });

  it('collects only settings and replaces all of them', () => {
    localStorage.setItem('hermes_theme', 'dark');
    localStorage.setItem('hermes_projects_v2', '[]');
    localStorage.setItem('someone_else', 'x');
    const saved = collectSettings();
    expect(JSON.parse(saved)).toEqual({ hermes_theme: 'dark' });

    localStorage.setItem('hermes_theme', 'light');
    localStorage.setItem('hermes_compact_tags_v1', 'false');
    applySettings(saved);
    expect(localStorage.getItem('hermes_theme')).toBe('dark');
    expect(localStorage.getItem('hermes_compact_tags_v1')).toBeNull();
    expect(localStorage.getItem('someone_else')).toBe('x');
  });

  it('writes local times and shows them', () => {
    const stamp = backupStamp(new Date(2026, 0, 5, 9, 7, 3));
    expect(stamp).toBe('20260105-090703');
    expect(formatStamp(stamp)).toMatch(/^5 Ocak 2026.*09[:.]07$/);
    expect(formatSize(1_700_000)).toBe('1,6 MB');
    expect(formatSize(10)).toBe('0,1 MB');
  });

  it('applies restored settings before confirming them', async () => {
    mocks.outcome = { settings: '{"hermes_theme":"dark"}', error: null };
    await finishRestore();
    expect(localStorage.getItem('hermes_theme')).toBe('dark');
    expect(mocks.calls).toEqual(['backup_restore_outcome', 'backup_restore_finished']);
    expect(takeRestoreNotice()?.ok).toBe(true);
    expect(takeRestoreNotice()).toBeNull();
  });

  it('keeps the settings when nothing was restored, it failed or no one answers', async () => {
    localStorage.setItem('hermes_theme', 'dark');
    await finishRestore();
    expect(takeRestoreNotice()).toBeNull();
    mocks.outcome = { settings: null, error: 'Yedek bozuk' };
    await finishRestore();
    expect(takeRestoreNotice()).toEqual({ ok: false, message: 'Yedek bozuk' });
    mocks.fail = true;
    await finishRestore();
    expect(localStorage.getItem('hermes_theme')).toBe('dark');
    expect(mocks.calls).not.toContain('backup_restore_finished');
  });
});
