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
    <div className="space-y-5">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-fg">
            İçe / Dışa Aktar &amp; Ham Metin Düzenleyici
          </h2>
          <p className="text-[13px] text-fg-muted">
            Gerçek çeviri dosyalarını yükleyin, ham metin yapıştırın veya
            tamamlanan çeviri/QA çıktılarını dışa aktarın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLoadSample}
            className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-3 py-2 text-[13px] font-semibold text-accent-fg transition hover:bg-accent-soft-hover"
          >
            <FileText className="h-3.5 w-3.5" />
            Örnek Yükle (EN→TR)
          </button>

          {segmentCount > 0 && (
            <button
              type="button"
              onClick={onGoToEditor}
              className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3.5 py-2 text-[13px] font-semibold text-on-accent transition hover:bg-accent-hover"
            >
              <span>Editöre Geç ({segmentCount} segment)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* File Import Dropzone Card */}
      <section className="rounded-card border border-dashed border-cyan-border bg-cyan-soft p-6 transition hover:border-cyan-solid">
        <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-card bg-surface text-cyan-icon shadow-xs">
              <Upload className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-heading text-[15px] font-semibold text-fg">
                Dosya İçe Aktar (veya pencereye sürükleyip bırakın)
              </h3>
              <p className="mt-1 text-[13px] text-fg-muted">
                Desteklenen formatlar:{' '}
                <span className="font-mono text-xs font-medium text-cyan-fg">.docx</span>,{' '}
                <span className="font-mono text-xs font-medium text-success-fg">.xlsx</span>,{' '}
                <span className="font-mono text-xs font-medium text-accent-fg">.txt</span>,{' '}
                <span className="font-mono text-xs font-medium text-accent-fg">.md</span>,{' '}
                <span className="font-mono text-xs font-medium text-fuchsia-fg">.srt</span>,{' '}
                <span className="font-mono text-xs font-medium text-warning-fg">.json</span>,{' '}
                <span className="font-mono text-xs font-medium text-warning-fg">.yaml / .yml</span>,{' '}
                <span className="font-mono text-xs font-medium text-info-fg">.po / .pot</span>,{' '}
                <span className="font-mono text-xs font-medium text-success-fg">
                  .xliff / .sdlxliff / .mqxliff
                </span>
                . Dosya yüklendiğinde otomatik olarak Editör sekmesine geçilir.
              </p>

              {/* Default TXT Import Mode Selector */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-fg-secondary">
                  Varsayılan <code className="font-mono text-accent-fg">.txt</code> modu:
                </span>
                <div
                  className="inline-flex rounded-control border border-line bg-surface p-0.5 text-xs"
                  role="group"
                  aria-label="Varsayılan TXT içe aktarma modu"
                >
                  <button
                    type="button"
                    aria-pressed={txtImportMode === 'paragraph'}
                    onClick={() => onTxtImportModeChange('paragraph')}
                    className={`rounded-badge px-2.5 py-1 font-medium transition ${
                      txtImportMode === 'paragraph'
                        ? 'bg-accent-soft text-accent-fg ring-1 ring-inset ring-accent-border'
                        : 'text-fg-muted hover:text-fg'
                    }`}
                  >
                    Paragraf bazlı
                  </button>
                  <button
                    type="button"
                    aria-pressed={txtImportMode === 'sentence'}
                    onClick={() => onTxtImportModeChange('sentence')}
                    className={`rounded-badge px-2.5 py-1 font-medium transition ${
                      txtImportMode === 'sentence'
                        ? 'bg-accent-soft text-accent-fg ring-1 ring-inset ring-accent-border'
                        : 'text-fg-muted hover:text-fg'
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
            className="inline-flex shrink-0 items-center gap-2 rounded-control bg-cyan-solid px-4 py-2.5 text-[13px] font-semibold text-cyan-on-solid shadow-xs transition hover:bg-cyan-solid-hover"
          >
            <Upload className="h-4 w-4" />
            Dosya Seç
          </button>
        </div>
      </section>

      {/* Raw Text Paste / Edit Section */}
      <section className="overflow-hidden rounded-card border border-line-subtle bg-surface shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FileInput className="h-4 w-4 text-accent-icon" />
            <h3 className="font-heading text-[15px] font-semibold text-fg">
              Ham Metin İçe Aktar / Düzenle
            </h3>
            <span className="rounded-badge border border-line-subtle bg-subtle px-2 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
              {segmentCount} segment
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!importedFile && (
              <div
                className="inline-flex rounded-control border border-line-subtle bg-subtle p-0.5 text-xs"
                role="group"
                aria-label="Segmentasyon modu"
              >
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('auto')}
                  className={`rounded-badge px-2.5 py-1 font-medium transition ${
                    segmentationMode === 'auto'
                      ? 'bg-accent-soft text-accent-fg'
                      : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  Satır + Cümle
                </button>
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('line')}
                  className={`rounded-badge px-2.5 py-1 font-medium transition ${
                    segmentationMode === 'line'
                      ? 'bg-accent-soft text-accent-fg'
                      : 'text-fg-muted hover:text-fg'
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
                className="inline-flex items-center gap-1 rounded-control border border-danger-border bg-danger-soft px-2.5 py-1.5 text-xs font-medium text-danger-fg transition hover:bg-danger-soft-hover"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Aktif Projeyi Temizle
              </button>
            )}
          </div>
        </div>

        {importedFile ? (
          <div className="p-5 text-[13px] leading-relaxed text-fg-secondary">
            Bu proje yapılandırılmış{' '}
            <strong className="font-mono text-xs text-cyan-fg">
              {importedFile.fileName}
            </strong>{' '}
            dosyasından oluşturulduğu için belge yapısı (stiller/zaman
            kodları/anahtarlar) korunur. Segmentleri düzenlemek için{' '}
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
          <div className="grid gap-5 p-5 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="source-textarea"
                  className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-secondary"
                >
                  <Languages className="h-3.5 w-3.5 text-accent-icon" />
                  Kaynak Metin (Source)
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
                className="w-full resize-y rounded-control border border-line bg-input p-3.5 text-[15px] font-normal leading-[1.6] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="target-textarea"
                  className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-secondary"
                >
                  <Languages className="h-3.5 w-3.5 text-success-icon" />
                  Hedef Metin (Target)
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
                className="w-full resize-y rounded-control border border-line bg-input p-3.5 text-[15px] font-normal leading-[1.6] text-fg placeholder:text-fg-subtle focus:border-success-solid focus:outline-none focus:ring-2 focus:ring-success-ring"
              />
            </div>
          </div>
        )}
      </section>

      {/* Export Options Grid */}
      <section className="rounded-card border border-line-subtle bg-surface p-5 shadow-card">
        <div className="mb-3.5 flex items-center gap-2">
          <Download className="h-4 w-4 text-success-icon" />
          <h3 className="font-heading text-[15px] font-semibold text-fg">
            Dışa Aktarma Seçenekleri
          </h3>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {importedFile && (
            <button
              type="button"
              onClick={onDownloadOriginalFormat}
              className="flex items-start gap-3 rounded-card border border-cyan-border bg-cyan-soft p-4 text-left transition hover:bg-cyan-soft-hover"
            >
              <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-cyan-icon" />
              <div>
                <p className="text-[13px] font-semibold text-cyan-fg">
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
            className="flex items-start gap-3 rounded-card border border-line-subtle bg-subtle p-4 text-left transition hover:border-accent-border hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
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
            className="flex items-start gap-3 rounded-card border border-line-subtle bg-subtle p-4 text-left transition hover:border-success-border hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-success-icon" />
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
            className="flex items-start gap-3 rounded-card border border-line-subtle bg-subtle p-4 text-left transition hover:border-ai-border hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileCode2 className="mt-0.5 h-5 w-5 shrink-0 text-ai-icon" />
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
            className="flex items-start gap-3 rounded-card border border-line-subtle bg-subtle p-4 text-left transition hover:border-warning-border hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-warning-icon" />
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
            className="flex items-start gap-3 rounded-card border border-line-subtle bg-subtle p-4 text-left transition hover:border-accent-border hover:bg-subtle-hover disabled:cursor-not-allowed disabled:opacity-40"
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
