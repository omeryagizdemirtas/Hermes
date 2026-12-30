import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  FolderOpen,
  Loader2,
  Save,
} from 'lucide-react';
import type { BackupApi } from '../hooks/useBackup';
import {
  formatSize,
  formatStamp,
  type BackupInfo,
} from '../services/backupService';
import { ConfirmDialog } from './ConfirmDialog';

const KIND_LABELS: Record<BackupInfo['kind'], string> = {
  auto: 'Otomatik',
  manual: 'Elle alındı',
  before_restore: 'Geri yükleme öncesi',
};

export function BackupPanel({ backup }: { backup: BackupApi }) {
  const { isAvailable, overview, autoError, task, refresh } = backup;
  const [toRestore, setToRestore] = useState<BackupInfo | null>(null);

  useEffect(() => {
    if (isAvailable) void refresh().catch(() => {});
  }, [isAvailable, refresh]);

  if (!isAvailable) {
    return (
      <section className="py-5 first:pt-1">
        <div className="hm-note">
          <AlertCircle aria-hidden="true" />
          <span>Yedekleme yalnızca Hermes masaüstü uygulamasında çalışır.</span>
        </div>
      </section>
    );
  }
  if (!overview) return null;

  const isBusy = task !== null;
  const isBlocked = isBusy || overview.needs_choice;

  return (
    <>
      <section className="py-5 first:pt-1">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="hm-section-title">Otomatik yedekleme</h3>
            <p className="mt-1 text-ui text-fg-muted">
              Hermes'i açtığınız her gün bir yedek alınır. Son 7 günün ve ondan
              önceki 4 haftanın birer yedeği saklanır.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={overview.enabled}
            aria-label="Otomatik yedekleme"
            onClick={() => void backup.setEnabled(!overview.enabled)}
            className="hm-switch"
          >
            <span />
          </button>
        </div>

        {autoError && (
          <div role="alert" className="hm-note hm-note-danger mt-3">
            <AlertCircle aria-hidden="true" />
            <span>
              Son otomatik yedek alınamadı. {autoError} Hermes bir saat içinde
              yeniden dener.
            </span>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-ui">
            <span className="text-fg-muted">Son yedek: </span>
            {overview.last_success
              ? formatStamp(overview.last_success)
              : 'henüz alınmadı'}
          </p>
          <button
            type="button"
            disabled={isBlocked}
            onClick={() => void backup.makeBackup()}
            className="hm-btn hm-btn-tonal"
          >
            {task === 'backup' ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Save aria-hidden="true" />
            )}
            {task === 'backup' ? 'Yedek alınıyor…' : 'Şimdi yedekle'}
          </button>
        </div>
      </section>

      <section className="py-5">
        <h3 className="hm-section-title">Yedek klasörü</h3>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 break-all text-ui">{overview.folder}</p>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void backup.chooseFolder(false)}
            className="hm-btn hm-btn-tonal"
          >
            <FolderOpen aria-hidden="true" />
            {overview.needs_choice ? 'Başka klasör seç' : 'Değiştir'}
          </button>
        </div>
        {overview.needs_choice ? (
          <div className="hm-note hm-note-warning mt-3">
            <AlertTriangle aria-hidden="true" />
            <div className="space-y-2">
              <p>
                Belgeler klasörünüz bulutla eşitleniyor. Yedekler şifrelenmez;
                bu klasörü kullanırsanız gizli projelerin metinleri de buluta
                gider. Siz seçene kadar yedek alınmaz.
              </p>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void backup.chooseFolder(true)}
                className="hm-btn hm-btn-sm hm-btn-tonal"
              >
                Yine de bu klasörü kullan
              </button>
            </div>
          </div>
        ) : overview.is_synced ? (
          <div className="hm-note hm-note-warning mt-3">
            <AlertTriangle aria-hidden="true" />
            <span>
              Bu klasör bulutla eşitleniyor. Yedekler şifrelenmediği için gizli
              projelerin metinleri de buluta gider.
            </span>
          </div>
        ) : (
          <p className="mt-2 text-meta text-fg-muted">
            Yedekler şifrelenmez. Disk arızasına karşı USB veya ağ sürücüsü gibi
            başka bir yer seçin. API anahtarları yedeğe girmez.
          </p>
        )}
      </section>

      <section className="py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="hm-section-title">Geri yükleme</h3>
          <button
            type="button"
            disabled={isBlocked}
            onClick={() =>
              void backup.pick().then((picked) => {
                if (picked) setToRestore(picked);
              })
            }
            className="hm-btn"
          >
            <FolderOpen aria-hidden="true" />
            Başka bir yedek seç
          </button>
        </div>
        {overview.backups.length === 0 ? (
          <p className="mt-2 text-ui text-fg-muted">
            {overview.last_success
              ? 'Bu klasörde yedek bulunamadı. Klasör USB veya ağ sürücüsündeyse bağlı olduğundan emin olun.'
              : 'Bu klasörde henüz yedek yok.'}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-line-subtle">
            {overview.backups.map((b) => (
              <li
                key={b.path}
                className="flex items-center justify-between gap-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-ui">{formatStamp(b.stamp)}</p>
                  <p className="text-meta tabular-nums text-fg-muted">
                    {KIND_LABELS[b.kind]} · {b.projects} proje ·{' '}
                    {formatSize(b.size)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBlocked}
                  aria-label={`${formatStamp(b.stamp)} yedeğini geri yükle`}
                  onClick={() => setToRestore(b)}
                  className="hm-btn hm-btn-sm"
                >
                  Geri yükle
                </button>
              </li>
            ))}
          </ul>
        )}

        <ConfirmDialog
          isOpen={toRestore !== null}
          title="Bu yedek geri yüklensin mi?"
          description={
            toRestore && (
              <>
                {formatStamp(toRestore.stamp)} tarihli yedek ({toRestore.projects}{' '}
                proje) şu anki verilerin tamamının yerine geçer: projeler,
                bellekler, terimceler, LiveDocs ve ayarlar. Önce şu anki
                durumunuzun yedeği alınır, sonra Hermes yeniden başlar.
              </>
            )
          }
          confirmLabel="Geri yükle"
          onConfirm={() => {
            const chosen = toRestore;
            setToRestore(null);
            if (chosen) void backup.restore(chosen);
          }}
          onCancel={() => setToRestore(null)}
        />

        {task === 'restore' && (
          <div className="hm-scrim z-[60]">
            <div role="status" className="hm-dialog max-w-md">
              <div className="hm-dialog-head">
                <Loader2
                  className="mt-1.5 h-4 w-4 shrink-0 animate-spin"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 pb-4">
                  <p className="hm-dialog-title">Geri yükleme hazırlanıyor</p>
                  <p className="hm-dialog-desc">
                    Birazdan Hermes kapanıp yeniden açılacak.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
