// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  calls: [] as Array<{ cmd: string; args?: Record<string, unknown> }>,
  overview: {} as Record<string, unknown>,
  due: null as unknown,
  error: {} as Record<string, string | undefined>,
}));
vi.mock('../../services/tmService', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => {
    mocks.calls.push({ cmd, args });
    // Rust commands reject with plain strings
    const error = mocks.error[cmd];
    if (error) throw error;
    if (cmd === 'backup_if_due') return mocks.due;
    if (cmd === 'backup_overview') return { ...mocks.overview };
    return null;
  },
}));

import { BackupPanel } from '../../components/BackupPanel';
import { useBackup, type BackupApi } from '../useBackup';

const BACKUP = {
  path: 'D:\\Yedek\\hermes-yedek-20261229-090000',
  stamp: '20261229-090000',
  kind: 'auto' as const,
  version: '2.0.0',
  projects: 3,
  size: 1_700_000,
};

let api: BackupApi;
let root: Root;
let host: HTMLElement;
const showToast = vi.fn();
const saveProjects = vi.fn(async () => true);
const onOpenSettings = vi.fn();

function Harness() {
  api = useBackup({ saveProjects, onOpenSettings, showToast });
  return createElement(BackupPanel, { backup: api });
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const count = (cmd: string) => mocks.calls.filter((c) => c.cmd === cmd).length;
const toasts = () => showToast.mock.calls.map((c) => String(c[0]));
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) =>
    (b.getAttribute('aria-label') ?? b.textContent)?.includes(name)
  ) as HTMLButtonElement;
const click = (name: string) =>
  act(async () => {
    button(name).click();
    await vi.advanceTimersByTimeAsync(0);
  });

describe('automatic backup', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 30, 10));
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    mocks.calls.length = 0;
    mocks.error = {};
    mocks.due = null;
    mocks.overview = {
      enabled: true,
      folder: 'D:\\Yedek',
      is_synced: false,
      needs_choice: false,
      last_success: BACKUP.stamp,
      backups: [BACKUP],
    };
    vi.clearAllMocks();
    saveProjects.mockResolvedValue(true);
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root.render(createElement(Harness)));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  it('checks shortly after the start and every hour, quietly', async () => {
    expect(count('backup_if_due')).toBe(0);
    await pass(15_000);
    expect(count('backup_if_due')).toBe(1);
    mocks.due = BACKUP;
    await pass(3_600_000);
    expect(count('backup_if_due')).toBe(2);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('says where the very first backup went', async () => {
    mocks.overview.last_success = null;
    mocks.due = BACKUP;
    await pass(15_000);
    expect(toasts()).toEqual(['İlk otomatik yedek alındı: D:\\Yedek']);
  });

  it('asks once for a folder and writes nothing until there is one', async () => {
    mocks.overview.needs_choice = true;
    await pass(15_000 + 2 * 3_600_000);
    expect(count('backup_if_due')).toBe(0);
    expect(toasts()).toHaveLength(1);
    expect(button('Şimdi yedekle').disabled).toBe(true);
    await click('Yine de bu klasörü kullan');
    expect(mocks.calls.at(-1)).toEqual({
      cmd: 'backup_choose_folder',
      args: { keepCurrent: true },
    });
  });

  it('reports a failure once a day, shows it, and clears it after a success', async () => {
    mocks.error.backup_if_due = 'Yedek klasörüne ulaşılamadı';
    await pass(15_000 + 3 * 3_600_000);
    expect(count('backup_if_due')).toBeGreaterThanOrEqual(3);
    expect(toasts()).toEqual([
      'Otomatik yedek alınamadı. Yedek klasörüne ulaşılamadı',
    ]);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('ulaşılamadı');
    await pass(24 * 3_600_000);
    expect(toasts()).toHaveLength(2);
    mocks.error = {};
    await pass(3_600_000);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });

  it('saves pending edits before a backup and says when that failed', async () => {
    await click('Şimdi yedekle');
    expect(saveProjects).toHaveBeenCalledTimes(1);
    expect(mocks.calls.find((c) => c.cmd === 'backup_now')?.args?.stamp).toBe(
      '20261230-100000'
    );
    expect(toasts()).toEqual(['Yedek alındı.']);
    saveProjects.mockResolvedValue(false);
    await click('Şimdi yedekle');
    expect(toasts()[1]).toContain('kaydedilemeyen');
  });

  it('restores only after confirmation and never over unsaved edits', async () => {
    await click('yedeğini geri yükle');
    const dialog = () => document.querySelector('[role=alertdialog]');
    expect(dialog()?.textContent).toContain('tamamının yerine geçer');
    await click('Vazgeç');
    expect(count('backup_restore')).toBe(0);

    const confirm = async () => {
      await click('yedeğini geri yükle');
      await act(async () => {
        const all = dialog()!.querySelectorAll('button');
        all[all.length - 1].click();
        await vi.advanceTimersByTimeAsync(0);
      });
    };
    saveProjects.mockResolvedValue(false);
    await confirm();
    expect(count('backup_restore')).toBe(0);
    expect(toasts()[0]).toContain('başlatılmadı');

    saveProjects.mockResolvedValue(true);
    mocks.error.backup_restore = 'Yedekteki veritabanı bozuk';
    await confirm();
    expect(toasts()[1]).toBe('Yedekteki veritabanı bozuk');
    expect(host.querySelector('[role=status]')).toBeNull();

    mocks.error = {};
    await confirm();
    expect(mocks.calls.at(-1)?.args?.path).toBe(BACKUP.path);
    expect(host.querySelector('[role=status]')?.textContent).toContain('hazırlanıyor');
    await pass(3_600_000);
    expect(count('backup_if_due')).toBe(0);
  });
});
