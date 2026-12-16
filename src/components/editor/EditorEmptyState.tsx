import { ArrowDownUp, FileText, Layers, Upload } from 'lucide-react';

interface EditorEmptyStateProps {
  mode: 'no-segments' | 'no-filter-matches';
  onTriggerFileImport: () => void;
  onOpenImportView: () => void;
  onLoadSample: () => void;
  onResetFilter: () => void;
}

/**
 * Empty workspace onboarding state and empty filter fallback for SideBySideEditor.
 */
export function EditorEmptyState({
  mode,
  onTriggerFileImport,
  onOpenImportView,
  onLoadSample,
  onResetFilter,
}: EditorEmptyStateProps) {
  if (mode === 'no-filter-matches') {
    return (
      <div className="px-6 py-12 text-center">
        <p className="text-[13px] font-medium text-fg-secondary">
          Seçili filtreye uyan segment bulunamadı.
        </p>
        <button
          type="button"
          onClick={onResetFilter}
          className="mt-2 text-[13px] font-semibold text-accent-fg underline underline-offset-2 hover:text-accent"
        >
          Tüm segmentleri göster
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-3.5 px-6 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-card border border-line-subtle bg-subtle text-fg-subtle">
        <Layers className="h-5 w-5" />
      </div>
      <div>
        <p className="font-heading text-[15px] font-semibold text-fg">
          Bu projede henüz segment yok
        </p>
        <p className="mt-1 max-w-lg text-[13px] leading-relaxed text-fg-muted">
          Bir <strong className="font-semibold text-fg">.docx</strong>,{' '}
          <strong className="font-semibold text-fg">.txt</strong>,{' '}
          <strong className="font-semibold text-fg">.srt</strong>,{' '}
          <strong className="font-semibold text-fg">.json</strong> veya{' '}
          <strong className="font-semibold text-fg">.xliff</strong> dosyasını
          pencereye sürükleyip bırakın, soldaki{' '}
          <strong className="font-semibold text-fg">İçe / Dışa Aktar</strong>{' '}
          sekmesinden metin yapıştırın ya da hazır örneği yükleyin.
        </p>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onTriggerFileImport}
          className="inline-flex items-center gap-1.5 rounded-control border border-cyan-border bg-cyan-soft px-3.5 py-2 text-[13px] font-semibold text-cyan-fg transition hover:bg-cyan-soft-hover"
        >
          <Upload className="h-3.5 w-3.5" />
          Dosya İçe Aktar
        </button>
        <button
          type="button"
          onClick={onOpenImportView}
          className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-3.5 py-2 text-[13px] font-semibold text-accent-fg transition hover:bg-accent-soft-hover"
        >
          <ArrowDownUp className="h-3.5 w-3.5" />
          İçe / Dışa Aktar Sekmesine Git
        </button>
        <button
          type="button"
          onClick={onLoadSample}
          className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-fg-secondary transition hover:bg-subtle"
        >
          <FileText className="h-3.5 w-3.5 text-accent-icon" />
          Örnek Yükle (EN→TR)
        </button>
      </div>
    </div>
  );
}
