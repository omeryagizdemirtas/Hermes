import {
  ArrowRight,
  Award,
  Copy,
  Download,
  FileCheck2,
  FileCode2,
  FileInput,
  FileSpreadsheet,
  FileText,
  Languages,
  Trash2,
  Upload,
} from 'lucide-react';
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
  importedFile?: ImportedFileInfo;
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
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-subtle pb-4">
        <div>
          <h2 className="font-heading text-xl font-bold text-fg">
            İçe / Dışa Aktar ve Ham Metin Düzenleyici
          </h2>
          <p className="mt-1 text-[13px] text-fg-muted">
            Gerçek çeviri dosyalarını yükleyin, ham metin yapıştırın veya
            tamamlanan çeviri ve QA çıktılarını dışa aktarın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLoadSample}
            className="ui-transition inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-fg-secondary hover:bg-subtle hover:text-fg"
          >
            <FileText className="h-3.5 w-3.5 text-accent-icon" />
            Örnek Yükle (EN→TR)
          </button>

          {segmentCount > 0 && (
            <button
              type="button"
              onClick={onGoToEditor}
              className="ui-transition inline-flex items-center gap-1.5 rounded-control bg-accent px-3.5 py-1.5 text-[13px] font-semibold tabular-nums text-on-accent hover:bg-accent-hover"
            >
              <span>Editöre Geç ({segmentCount} segment)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* File Import Dropzone Band */}
      <section className="rounded-control border border-dashed border-line-strong bg-subtle/50 p-5">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <Upload className="mt-0.5 h-5 w-5 shrink-0 text-accent-icon" />
            <div>
              <h3 className="font-heading text-base font-semibold text-fg">
                Dosya içe aktar (veya pencereye sürükleyip bırakın)
              </h3>
              <p className="mt-1 text-[13px] text-fg-muted">
                Desteklenen formatlar:{' '}
                <span className="font-medium text-fg">
                  .docx, .xlsx, .pptx, .resx, .txt, .md, .srt, .json,
                  .yaml / .yml, .po / .pot, .xliff / .sdlxliff / .mqxliff
                </span>
                . Dosya yüklendiğinde otomatik olarak Editör sekmesine geçilir.
              </p>

              {/* Default TXT Import Mode Segmented Control */}
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-medium text-fg-secondary">
                  Varsayılan <code className="font-mono text-accent-fg">.txt</code> modu:
                </span>
                <div
                  className="inline-flex overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle text-xs"
                  role="group"
                  aria-label="Varsayılan TXT içe aktarma modu"
                >
                  <button
                    type="button"
                    aria-pressed={txtImportMode === 'paragraph'}
                    onClick={() => onTxtImportModeChange('paragraph')}
                    className={`ui-transition px-2.5 py-1 font-medium ${
                      txtImportMode === 'paragraph'
                        ? 'bg-accent-soft font-semibold text-accent-fg'
                        : 'text-fg-muted hover:bg-subtle hover:text-fg'
                    }`}
                  >
                    Paragraf bazlı
                  </button>
                  <button
                    type="button"
                    aria-pressed={txtImportMode === 'sentence'}
                    onClick={() => onTxtImportModeChange('sentence')}
                    className={`ui-transition px-2.5 py-1 font-medium ${
                      txtImportMode === 'sentence'
                        ? 'bg-accent-soft font-semibold text-accent-fg'
                        : 'text-fg-muted hover:bg-subtle hover:text-fg'
                    }`}
                  >
                    Cümle bazlı
                  </button>
                </div>
                <span className="text-xs text-fg-subtle">
                  (.txt seçildiğinde önizlemeli mod seçimi de açılır)
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onTriggerFileImport}
            className="ui-transition inline-flex shrink-0 items-center gap-2 rounded-control bg-accent px-4 py-2 text-[13px] font-semibold text-on-accent hover:bg-accent-hover"
          >
            <Upload className="h-4 w-4" />
            Dosya Seç
          </button>
        </div>
      </section>

      {/* Raw Text Paste / Edit Section — Hairline Divided */}
      <section className="border-y border-line-subtle py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <FileInput className="h-4 w-4 self-center text-accent-icon" />
            <h3 className="font-heading text-base font-semibold text-fg">
              Ham metin içe aktar / düzenle
            </h3>
            <span className="text-xs font-medium tabular-nums text-fg-muted">
              {segmentCount} segment
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!importedFile && (
              <div
                className="inline-flex overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle text-xs"
                role="group"
                aria-label="Segmentasyon modu"
              >
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('auto')}
                  className={`ui-transition px-2.5 py-1 font-medium ${
                    segmentationMode === 'auto'
                      ? 'bg-accent-soft font-semibold text-accent-fg'
                      : 'text-fg-muted hover:bg-subtle hover:text-fg'
                  }`}
                >
                  Satır + Cümle
                </button>
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('line')}
                  className={`ui-transition px-2.5 py-1 font-medium ${
                    segmentationMode === 'line'
                      ? 'bg-accent-soft font-semibold text-accent-fg'
                      : 'text-fg-muted hover:bg-subtle hover:text-fg'
                  }`}
                >
                  Sadece Satır
                </button>
              </div>
            )}

            {(sourceText.trim() || targetText.trim() || importedFile) && (
              <button
                type="button"
                onClick={onClearAll}
                className="ui-transition inline-flex items-center gap-1 rounded-control border border-danger-border bg-danger-soft px-2.5 py-1.5 text-xs font-medium text-danger-fg hover:bg-danger-soft-hover"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Aktif Projeyi Temizle
              </button>
            )}
          </div>
        </div>

        {importedFile ? (
          <div className="text-[13px] leading-relaxed text-fg-secondary">
            Bu proje yapılandırılmış{' '}
            <strong className="font-semibold text-fg">
              {importedFile.fileName}
            </strong>{' '}
            dosyasından oluşturulduğu için belge yapısı (stiller, zaman
            kodları ve anahtarlar) korunur. Segmentleri düzenlemek için{' '}
            <button
              type="button"
              onClick={onGoToEditor}
              className="font-semibold text-accent-fg underline underline-offset-2 hover:text-accent"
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
                  className="flex items-center gap-1.5 text-[13px] font-semibold text-fg-secondary"
                >
                  <Languages className="h-3.5 w-3.5 text-accent-icon" />
                  Kaynak metin (Source)
                </label>
                <span className="text-xs tabular-nums text-fg-subtle">
                  {sourceText.length} karakter
                </span>
              </div>
              <textarea
                id="source-textarea"
                value={sourceText}
                onChange={(e) => onSourceChange(e.target.value)}
                rows={9}
                placeholder="Kaynak metni buraya yazın veya yapıştırın..."
                className="w-full resize-y rounded-control border border-line bg-input p-3.5 text-[14.5px] font-normal leading-[var(--hm-editor-line-height)] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="target-textarea"
                  className="flex items-center gap-1.5 text-[13px] font-semibold text-fg-secondary"
                >
                  <Languages className="h-3.5 w-3.5 text-success-icon" />
                  Hedef metin (Target)
                </label>
                <span className="text-xs tabular-nums text-fg-subtle">
                  {targetText.length} karakter
                </span>
              </div>
              <textarea
                id="target-textarea"
                value={targetText}
                onChange={(e) => onTargetChange(e.target.value)}
                rows={9}
                placeholder="Hedef çeviriyi buraya yazın veya yapıştırın..."
                className="w-full resize-y rounded-control border border-line bg-input p-3.5 text-[14.5px] font-normal leading-[var(--hm-editor-line-height)] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              />
            </div>
          </div>
        )}
      </section>

      {/* Export Options — Clean Hairline Grid */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <Download className="h-4 w-4 text-accent-icon" />
          <h3 className="font-heading text-base font-semibold text-fg">
            Dışa aktarma seçenekleri
          </h3>
        </div>

        <div className="grid overflow-hidden rounded-control border border-line-subtle bg-surface sm:grid-cols-2 lg:grid-cols-3 divide-y divide-line-subtle">
          {importedFile && (
            <button
              type="button"
              onClick={onDownloadOriginalFormat}
              className="ui-transition flex items-start gap-3 bg-accent-soft/50 p-4 text-left hover:bg-accent-soft sm:border-r sm:border-line-subtle"
            >
              <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-accent-icon" />
              <div>
                <p className="text-[13px] font-semibold text-accent-fg">
                  Orijinal Formatında Dışa Aktar (.{importedFile.format})
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-fg-secondary">
                  Biçimlendirme, zaman kodları veya anahtarlar korunarak indirir.
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            disabled={!hasTargetText}
            onClick={() => void onCopyTarget()}
            className="ui-transition flex items-start gap-3 p-4 text-left hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40 sm:border-r sm:border-line-subtle"
          >
            <Copy className="mt-0.5 h-5 w-5 shrink-0 text-accent-icon" />
            <div>
              <p className="text-[13px] font-semibold text-fg">
                Hedef Çeviriyi Panoya Kopyala
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                Tüm çevrilmiş hedef metni tek tıkla panoya kopyalar.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasTargetText}
            onClick={onDownloadTxt}
            className="ui-transition flex items-start gap-3 p-4 text-left hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40 sm:border-r sm:border-line-subtle"
          >
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-fg-muted" />
            <div>
              <p className="text-[13px] font-semibold text-fg">
                Hedef Çeviriyi İndir (.txt)
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                Düz metin dosyası olarak kaydeder.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadMarkdown}
            className="ui-transition flex items-start gap-3 p-4 text-left hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40 sm:border-r sm:border-line-subtle"
          >
            <FileCode2 className="mt-0.5 h-5 w-5 shrink-0 text-fg-muted" />
            <div>
              <p className="text-[13px] font-semibold text-fg">
                QA Hata Raporunu İndir (.md)
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                Markdown tablo biçiminde kalite raporu.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadCsv}
            className="ui-transition flex items-start gap-3 p-4 text-left hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40 sm:border-r sm:border-line-subtle"
          >
            <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-fg-muted" />
            <div>
              <p className="text-[13px] font-semibold text-fg">
                QA Hata Raporunu İndir (.csv)
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                Excel uyumlu UTF-8 BOM tablo çıktısı.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadMqmHtml}
            className="ui-transition flex items-start gap-3 p-4 text-left hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Award className="mt-0.5 h-5 w-5 shrink-0 text-accent-icon" />
            <div>
              <p className="text-[13px] font-semibold text-fg">
                MQM QA Sertifikası (.html / PDF)
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                Yazdırılabilir kalite puanı sertifikası ve PDF raporu.
              </p>
            </div>
          </button>
        </div>
      </section>
    </div>
  );
}
