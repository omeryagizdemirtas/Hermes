import { useCallback, useEffect, useRef, useState } from 'react';
import {
  backupIfDue,
  backupNow,
  backupStamp,
  chooseBackupFolder,
  getBackupOverview,
  pickBackup,
  restoreBackup,
  setBackupEnabled,
  takeRestoreNotice,
  type BackupInfo,
  type BackupOverview,
} from '../services/backupService';
import { isTauriRuntime } from '../services/tmService';
import type { NotifyFn } from './useAppSettings';
import { useEventCallback } from './useEventCallback';

/** Leaves the start of the app alone */
const FIRST_CHECK_MS = 15_000;
/** Hermes may stay open for days; whether a backup is due is decided in Rust */
const CHECK_EVERY_MS = 60 * 60 * 1000;

export type BackupTask = 'backup' | 'folder' | 'pick' | 'restore' | null;
export type BackupApi = ReturnType<typeof useBackup>;

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

interface UseBackupOptions {
  /** Writes pending edits; false when some could not be saved */
  saveProjects: () => Promise<boolean>;
  onOpenSettings: () => void;
  showToast: NotifyFn;
}

export function useBackup({
  saveProjects,
  onOpenSettings,
  showToast,
}: UseBackupOptions) {
  const isAvailable = isTauriRuntime();
  const [overview, setOverview] = useState<BackupOverview | null>(null);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [task, setTask] = useState<BackupTask>(null);
  const taskRef = useRef<BackupTask>(null);
  const reportedDayRef = useRef('');
  const hasAskedForFolderRef = useRef(false);

  const openAction = { label: 'Yedeklemeyi aç', onClick: onOpenSettings };

  const refresh = useCallback(async () => {
    const next = await getBackupOverview();
    setOverview(next);
    return next;
  }, []);

  const checkDue = useEventCallback(async () => {
    if (taskRef.current) return;
    try {
      const before = await refresh();
      if (before.enabled && before.needs_choice) {
        if (!hasAskedForFolderRef.current) {
          hasAskedForFolderRef.current = true;
          showToast(
            'Otomatik yedekleme için bir klasör seçmeniz gerekiyor.',
            'info',
            openAction
          );
        }
        return;
      }
      const made = await backupIfDue();
      setAutoError(null);
      if (!made) return;
      await refresh();
      if (!before.last_success) {
        showToast(
          `İlk otomatik yedek alındı: ${before.folder}`,
          'info',
          openAction
        );
      }
    } catch (err) {
      setAutoError(messageOf(err));
      // It is tried again every hour, but reported once a day
      const today = backupStamp().slice(0, 8);
      if (reportedDayRef.current === today) return;
      reportedDayRef.current = today;
      showToast(
        `Otomatik yedek alınamadı. ${messageOf(err)}`,
        'error',
        openAction
      );
    }
  });

  useEffect(() => {
    if (!isAvailable) return;
    const notice = takeRestoreNotice();
    if (notice) showToast(notice.message, notice.ok ? 'success' : 'error');
    void refresh().catch(() => {});
    const first = setTimeout(() => void checkDue(), FIRST_CHECK_MS);
    const timer = setInterval(() => void checkDue(), CHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [isAvailable, refresh, checkDue, showToast]);

  /** One task at a time; errors are shown. */
  const run = async <T>(
    name: Exclude<BackupTask, null>,
    work: () => Promise<T>
  ): Promise<T | undefined> => {
    if (taskRef.current) return undefined;
    taskRef.current = name;
    setTask(name);
    try {
      return await work();
    } catch (err) {
      showToast(messageOf(err), 'error');
      return undefined;
    } finally {
      taskRef.current = null;
      setTask(null);
    }
  };

  const setEnabled = async (enabled: boolean) => {
    try {
      setOverview(await setBackupEnabled(enabled));
      if (!enabled) setAutoError(null);
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  };

  const chooseFolder = (keepCurrent: boolean) =>
    run('folder', async () => {
      const next = await chooseBackupFolder(keepCurrent);
      if (!next) return;
      setOverview(next);
      setAutoError(null);
    });

  const makeBackup = () =>
    run('backup', async () => {
      const isSaved = await saveProjects();
      await backupNow();
      setAutoError(null);
      await refresh();
      if (isSaved) showToast('Yedek alındı.');
      else
        showToast(
          'Yedek alındı, ancak kaydedilemeyen son değişiklikler içinde yok.',
          'error'
        );
    });

  const pick = () => run('pick', pickBackup);

  /** Ends with a restart; returns only when it failed. */
  const restore = (backup: BackupInfo) =>
    run('restore', async () => {
      if (!(await saveProjects())) {
        throw new Error(
          'Son değişiklikler kaydedilemediği için geri yükleme başlatılmadı.'
        );
      }
      await restoreBackup(backup.path);
      // The window stays covered until the app closes
      await new Promise(() => {});
    });

  return {
    isAvailable,
    overview,
    autoError,
    task,
    refresh,
    setEnabled,
    chooseFolder,
    makeBackup,
    pick,
    restore,
  };
}
