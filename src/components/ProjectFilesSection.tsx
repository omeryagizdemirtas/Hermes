import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FolderDown,
  PackageCheck,
  Plus,
  Trash2,
} from 'lucide-react';
import type { TradosPackage } from '../types/qa';
import type { FileSummary } from '../utils/projectFiles';
import { ConfirmDialog } from './ConfirmDialog';

export interface ProjectFilesSectionProps {
  files: FileSummary[];
  onAddFiles: () => void;
  onOpenFile: (fileId: string) => void;
  onMoveFile: (fileId: string, by: -1 | 1) => void;
  onRemoveFile: (fileId: string) => void;
  onExportFile: (fileId: string) => void;
  onExportAll: () => void;
  /** Set when the project came from a Trados package. */
  tradosPackage?: TradosPackage;
  onReturnPackage: () => void;
}

/** "çeviri belleği, terimce": what is in the package but not in the project. */
function unopenedParts(p: TradosPackage): string {
  return [
    p.memoryCount > 0 && `${p.memoryCount} çeviri belleği`,
    p.termbaseCount > 0 && `${p.termbaseCount} terimce`,
    p.referenceCount > 0 && `${p.referenceCount} başvuru dosyası`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The files of the project: order, progress, export and removal. */
export function ProjectFilesSection({
  files,
  onAddFiles,
  onOpenFile,
  onMoveFile,
  onRemoveFile,
  onExportFile,
  onExportAll,
  tradosPackage,
  onReturnPackage,
}: ProjectFilesSectionProps) {
  const [removing, setRemoving] = useState<FileSummary | null>(null);
  const isMulti = files.length > 1;
  const unopened = tradosPackage ? unopenedParts(tradosPackage) : '';

  return (
    <section aria-labelledby="project-files-title">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h3 id="project-files-title" className="hm-section-title">
            Proje dosyaları
          </h3>
          <span className="text-meta font-medium tabular-nums text-fg-muted">
            {files.length} dosya
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onAddFiles} className="hm-btn">
            <Plus aria-hidden="true" />
            Dosya ekle
          </button>
          {isMulti && (
            <button type="button" onClick={onExportAll} className="hm-btn hm-btn-tonal">
              <FolderDown aria-hidden="true" />
              Tümünü dışa aktar
            </button>
          )}
          {tradosPackage && (
            <button type="button" onClick={onReturnPackage} className="hm-btn hm-btn-primary">
              <PackageCheck aria-hidden="true" />
              Dönüş paketi oluştur
            </button>
          )}
        </div>
      </div>

      {tradosPackage && (
        <div className="mb-2 max-w-prose space-y-1 text-meta leading-relaxed text-fg-secondary">
          <p className="break-words">
            <strong className="font-medium text-fg">{tradosPackage.fileName}</strong>{' '}
            paketinden açıldı. Ajansa dönüş paketini (.sdlrpx) gönderin.
            {unopened && ` Pakette Hermes'in açmadığı içerik var: ${unopened}.`}
          </p>
          {tradosPackage.comment && (
            <p className="whitespace-pre-line break-words">
              Ajansın notu: {tradosPackage.comment}
            </p>
          )}
        </div>
      )}

      <ul className="divide-y divide-line-subtle">
        {files.map((file, i) => (
          <li key={file.id} className="flex items-center gap-3 py-1.5">
            <button
              type="button"
              onClick={() => onOpenFile(file.id)}
              title={file.label}
              className="hm-link min-w-0 flex-1 truncate text-left text-ui"
            >
              {file.label}
            </button>
            <span className="shrink-0 text-meta tabular-nums text-fg-muted">
              {file.segmentCount} segment · %{file.percent} onaylı
            </span>
            <span className="flex shrink-0 items-center">
              {isMulti && (
                <>
                  <button
                    type="button"
                    disabled={i === 0}
                    onClick={() => onMoveFile(file.id, -1)}
                    aria-label={`${file.label}: yukarı taşı`}
                    title="Yukarı taşı"
                    className="hm-btn hm-btn-icon"
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={i === files.length - 1}
                    onClick={() => onMoveFile(file.id, 1)}
                    aria-label={`${file.label}: aşağı taşı`}
                    title="Aşağı taşı"
                    className="hm-btn hm-btn-icon"
                  >
                    <ArrowDown aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => onExportFile(file.id)}
                aria-label={`${file.label}: dışa aktar`}
                title={`Dışa aktar (.${file.format})`}
                className="hm-btn hm-btn-icon"
              >
                <Download aria-hidden="true" />
              </button>
              {isMulti && (
                <button
                  type="button"
                  onClick={() => setRemoving(file)}
                  aria-label={`${file.label}: projeden çıkar`}
                  title="Projeden çıkar"
                  className="hm-btn hm-btn-danger hm-btn-icon"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>

      <ConfirmDialog
        isOpen={removing !== null}
        title="Dosya projeden çıkarılsın mı?"
        description={
          <>
            <strong className="break-words text-fg">{removing?.label}</strong> dosyasının{' '}
            {removing?.segmentCount} segmenti, çevirileri ve notlarıyla birlikte projeden
            silinecek. Belleğe kaydedilen çeviriler kalır. Bu işlem geri alınamaz.
          </>
        }
        confirmLabel="Projeden çıkar"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) onRemoveFile(removing.id);
          setRemoving(null);
        }}
      />
    </section>
  );
}
