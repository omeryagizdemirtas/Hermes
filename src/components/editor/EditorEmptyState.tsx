import { ArrowDownUp, FileText, Upload } from 'lucide-react';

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
        <p className="text-ui font-medium text-fg-secondary">
          Seçili filtreye uyan segment bulunamadı.
        </p>
        <button
          type="button"
          onClick={onResetFilter}
          className="hm-link mt-2"
        >
          Tüm segmentleri göster
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-6 px-6 pb-24 pt-[18vh] text-center">
      <div>
        <h2 className="text-page font-semibold text-fg">
          Bu projede henüz segment yok
        </h2>
        <p className="mt-1.5 max-w-lg text-ui leading-relaxed text-fg-muted">
          Çeviri dosyanızı pencereye sürükleyip bırakın, soldaki{' '}
          <strong className="font-medium text-fg">İçe / Dışa Aktar</strong>{' '}
          sekmesinden metin yapıştırın ya da hazır örneği yükleyin.
        </p>
        <p className="mx-auto mt-2 max-w-lg text-meta leading-relaxed text-fg-subtle">
          .docx, .xlsx, .pptx, .resx, .txt, .md, .srt, .json, .yaml / .yml, .po
          / .pot, .xliff / .sdlxliff / .mqxliff, .sdlppx
        </p>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onTriggerFileImport}
          className="hm-btn hm-btn-primary hm-btn-lg"
        >
          <Upload className="h-3.5 w-3.5" />
          Dosya İçe Aktar
        </button>
        <button
          type="button"
          onClick={onOpenImportView}
          className="hm-btn hm-btn-lg"
        >
          <ArrowDownUp className="h-3.5 w-3.5 text-fg-muted" />
          İçe / Dışa Aktar Sekmesine Git
        </button>
        <button
          type="button"
          onClick={onLoadSample}
          className="hm-btn hm-btn-lg"
        >
          <FileText className="h-3.5 w-3.5" />
          Örnek Yükle (EN→TR)
        </button>
      </div>
    </div>
  );
}
