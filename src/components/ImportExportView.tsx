import {
  ArrowRight,
  Award,
  Copy,
  FileCheck2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Trash2,
  Upload,
} from 'lucide-react';
import { ProjectFilesSection, type ProjectFilesSectionProps } from './ProjectFilesSection';
import type {
  ImportedFileInfo,
  SegmentationMode,
  TxtSegmentationMode,
} from '../types/qa';

interface ImportExportViewProps {
  sourceText: string;
  targetText: string;
  onSourceChange: (val: string) => void;
  onTargetChange: (val: string) => void;
  segmentationMode: SegmentationMode;
  onSegmentationModeChange: (mode: SegmentationMode) => void;
  txtImportMode: TxtSegmentationMode;
  onTxtImportModeChange: (mode: TxtSegmentationMode) => void;
  /** Name and format of the only file; undefined with several. */
  importedFile?: ImportedFileInfo;
  /** Set when the project came from files. */
  projectFiles?: ProjectFilesSectionProps;
  segmentCount: number;
  hasTargetText: boolean;
  hasQaReport: boolean;
  onTriggerFileImport: () => void;
  onLoadSample: () => void;
  onClearAll: () => void;
  onGoToEditor: () => void;
  onCopyTarget: () => Promise<void>;
  onDownloadOriginalFormat: () => void;
  onDownloadTxt: () => void;
  onDownloadMarkdown: () => void;
  onDownloadCsv: () => void;
  onDownloadMqmHtml: () => void;
}

export function ImportExportView({
  sourceText,
  targetText,
  onSourceChange,
  onTargetChange,
  segmentationMode,
  onSegmentationModeChange,
  txtImportMode,
  onTxtImportModeChange,
  importedFile,
  projectFiles,
  segmentCount,
  hasTargetText,
  hasQaReport,
  onTriggerFileImport,
  onLoadSample,
  onClearAll,
  onGoToEditor,
  onCopyTarget,
  onDownloadOriginalFormat,
  onDownloadTxt,
  onDownloadMarkdown,
  onDownloadCsv,
  onDownloadMqmHtml,
}: ImportExportViewProps) {
  return (
    <div className="hm-page space-y-8">
      {/* Page Title */}
      <div className="hm-page-head">
        <div>
          <h2 className="hm-page-title">
            İçe / Dışa Aktar
          </h2>
          <p className="hm-page-desc">
            Çeviri dosyası açın, ham metin yapıştırın veya tamamlanan işi
            kaydedin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLoadSample}
            className="hm-btn"
          >
            <FileText aria-hidden="true" />
            Örnek Yükle (EN→TR)
          </button>

          {segmentCount > 0 && (
            <button
              type="button"
              onClick={onGoToEditor}
              className="hm-btn hm-btn-tonal tabular-nums"
            >
              <span>Editöre Geç ({segmentCount} segment)</span>
              <ArrowRight aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* File Import Dropzone Band */}
      <section className="rounded-card border border-dashed border-line bg-subtle p-5">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <div>
              <h3 className="hm-section-title">
                Dosya içe aktar (veya pencereye sürükleyip bırakın)
              </h3>
              <p className="hm-page-desc">
                Desteklenen formatlar:{' '}
                <span className="font-medium text-fg">
                  .docx, .xlsx, .pptx, .resx, .txt, .md, .srt, .json,
                  .yaml / .yml, .po / .pot, .xliff / .sdlxliff / .mqxliff,
                  .sdlppx (Trados paketi)
                </span>
                . Birden çok dosyayı birlikte seçip tek projede toplayabilirsiniz.
              </p>

              {/* Default TXT Import Mode Segmented Control */}
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <span className="text-meta font-medium text-fg-secondary">
                  Varsayılan <code className="font-mono">.txt</code> modu:
                </span>
                <div
                  className="hm-seg"
                  role="group"
                  aria-label="Varsayılan TXT içe aktarma modu"
                >
                  <button
                    type="button"
                    aria-pressed={txtImportMode === 'paragraph'}
                    onClick={() => onTxtImportModeChange('paragraph')}
                  >
                    Paragraf bazlı
                  </button>
                  <button
                    type="button"
                    aria-pressed={txtImportMode === 'sentence'}
                    onClick={() => onTxtImportModeChange('sentence')}
                  >
                    Cümle bazlı
                  </button>
                </div>
                <span className="text-meta text-fg-subtle">
                  (.txt seçildiğinde önizlemeli mod seçimi de açılır)
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onTriggerFileImport}
            className="hm-btn hm-btn-primary hm-btn-lg shrink-0"
          >
            <Upload aria-hidden="true" />
            Dosya Seç
          </button>
        </div>
      </section>

      {projectFiles && <ProjectFilesSection {...projectFiles} />}

      {/* Raw Text Paste / Edit Section — Hairline Divided */}
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h3 className="hm-section-title">
              Ham metin içe aktar / düzenle
            </h3>
            <span className="text-meta font-medium tabular-nums text-fg-muted">
              {segmentCount} segment
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!projectFiles && (
              <div
                className="hm-seg"
                role="group"
                aria-label="Segmentasyon modu"
              >
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('auto')}
                  aria-pressed={segmentationMode === 'auto'}
                >
                  Satır + Cümle
                </button>
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('line')}
                  aria-pressed={segmentationMode === 'line'}
                >
                  Sadece Satır
                </button>
              </div>
            )}

            {(sourceText.trim() || targetText.trim() || projectFiles) && (
              <button
                type="button"
                onClick={onClearAll}
                className="hm-btn hm-btn-danger hm-btn-sm"
              >
                <Trash2 aria-hidden="true" />
                Aktif Projeyi Temizle
              </button>
            )}
          </div>
        </div>

        {projectFiles && !importedFile ? (
          <p className="text-ui leading-relaxed text-fg-secondary">
            Bu projenin metni dosyalarından gelir; belge yapıları korunur. Segmentleri{' '}
            <button type="button" onClick={onGoToEditor} className="hm-link">
              Editör
            </button>{' '}
            sekmesinde düzenleyin.
          </p>
        ) : importedFile ? (
          <div className="text-ui leading-relaxed text-fg-secondary">
            Bu proje yapılandırılmış{' '}
            <strong className="font-semibold text-fg">
              {importedFile.fileName}
            </strong>{' '}
            dosyasından oluşturulduğu için belge yapısı (stiller, zaman
            kodları ve anahtarlar) korunur. Segmentleri düzenlemek için{' '}
            <button
              type="button"
              onClick={onGoToEditor}
              className="hm-link"
            >
              Editör
            </button>{' '}
            sekmesine geçebilir veya yeni bir dosya yükleyebilirsiniz.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="source-textarea"
                  className="text-meta font-medium text-fg-secondary"
                >
                  Kaynak metin (Source)
                </label>
                <span className="text-meta tabular-nums text-fg-subtle">
                  {sourceText.length} karakter
                </span>
              </div>
              <textarea
                id="source-textarea"
                value={sourceText}
                onChange={(e) => onSourceChange(e.target.value)}
                rows={9}
                placeholder="Kaynak metni buraya yazın veya yapıştırın..."
                className="hm-field w-full resize-y text-body"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="target-textarea"
                  className="text-meta font-medium text-fg-secondary"
                >
                  Hedef metin (Target)
                </label>
                <span className="text-meta tabular-nums text-fg-subtle">
                  {targetText.length} karakter
                </span>
              </div>
              <textarea
                id="target-textarea"
                value={targetText}
                onChange={(e) => onTargetChange(e.target.value)}
                rows={9}
                placeholder="Hedef çeviriyi buraya yazın veya yapıştırın..."
                className="hm-field w-full resize-y text-body"
              />
            </div>
          </div>
        )}
      </section>

      {/* Export Options — Clean Hairline Grid */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <h3 className="hm-section-title">
            Dışa aktarma seçenekleri
          </h3>
        </div>

        <div className="-mx-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {importedFile && (
            <button
              type="button"
              onClick={onDownloadOriginalFormat}
              className="ui-transition flex items-start gap-3 rounded-card p-3 text-left hover:bg-subtle-hover"
            >
              <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
              <div>
                <p className="text-ui font-semibold text-fg">
                  Orijinal Formatında Dışa Aktar (.{importedFile.format})
                </p>
                <p className="mt-0.5 text-meta leading-relaxed text-fg-secondary">
                  Biçimlendirme, zaman kodları veya anahtarlar korunarak indirir.
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            disabled={!hasTargetText}
            onClick={() => void onCopyTarget()}
            className="ui-transition flex items-start gap-3 rounded-card p-3 text-left hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Copy className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div>
              <p className="text-ui font-semibold text-fg">
                Hedef Çeviriyi Panoya Kopyala
              </p>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Tüm çevrilmiş hedef metni tek tıkla panoya kopyalar.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasTargetText}
            onClick={onDownloadTxt}
            className="ui-transition flex items-start gap-3 rounded-card p-3 text-left hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div>
              <p className="text-ui font-semibold text-fg">
                Hedef Çeviriyi İndir (.txt)
              </p>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Düz metin dosyası olarak kaydeder.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadMarkdown}
            className="ui-transition flex items-start gap-3 rounded-card p-3 text-left hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div>
              <p className="text-ui font-semibold text-fg">
                QA Hata Raporunu İndir (.md)
              </p>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Markdown tablo biçiminde kalite raporu.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadCsv}
            className="ui-transition flex items-start gap-3 rounded-card p-3 text-left hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div>
              <p className="text-ui font-semibold text-fg">
                QA Hata Raporunu İndir (.csv)
              </p>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Excel uyumlu UTF-8 BOM tablo çıktısı.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadMqmHtml}
            className="ui-transition flex items-start gap-3 rounded-card p-3 text-left hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Award className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
            <div>
              <p className="text-ui font-semibold text-fg">
                MQM QA Sertifikası (.html / PDF)
              </p>
              <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                Yazdırılabilir kalite puanı sertifikası ve PDF raporu.
              </p>
            </div>
          </button>
        </div>
      </section>
    </div>
  );
}
