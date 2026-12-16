import { useCallback, useState } from 'react';
import type { LanguageCode, Project, QaIssue, Segment } from '../types/qa';
import {
  copyTargetToClipboard,
  downloadQaReportAsCsv,
  downloadQaReportAsMarkdown,
  downloadQaReportAsXml,
  downloadTargetAsTxt,
} from '../utils/exportUtils';
import {
  buildTxtExportContent,
  countUntranslatedSegments,
  exportOriginalFormat,
  type EmptySegmentPolicy,
} from '../utils/fileFormats';
import { downloadMqmHtmlReport } from '../utils/mqmUtils';
import { reconstructTargetText } from '../utils/segmenter';
import type { NotifyFn } from './useAppSettings';

export interface PendingEmptyExport {
  kind: 'original' | 'txt';
  emptyCount: number;
  totalCount: number;
  formatLabel: string;
  isXliff: boolean;
}

export interface UseExportWorkflowOptions {
  activeProject: Project;
  segments: Segment[];
  qaIssues: QaIssue[];
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  showToast: NotifyFn;
}

/**
 * Manages original-format (.docx/.txt/.srt/.json/.xliff), plain .txt, clipboard,
 * Markdown/CSV QA reports, and MQM HTML certificate exports — including
 * pre-export untranslated segment detection and confirmation modal state.
 */
export function useExportWorkflow({
  activeProject,
  segments,
  qaIssues,
  sourceLang,
  targetLang,
  showToast,
}: UseExportWorkflowOptions) {
  const [pendingEmptyExport, setPendingEmptyExport] =
    useState<PendingEmptyExport | null>(null);

  const handleCopyTarget = useCallback(async () => {
    try {
      const textToCopy =
        activeProject.importedFile?.format === 'txt'
          ? buildTxtExportContent(activeProject, segments)
          : activeProject.targetText;
      await copyTargetToClipboard(textToCopy);
      showToast('Hedef çeviri panoya kopyalandı.');
    } catch {
      showToast('Panoya kopyalama başarısız oldu.', 'error');
    }
  }, [activeProject, segments, showToast]);

  const executeOriginalFormatExport = useCallback(
    async (policy: EmptySegmentPolicy) => {
      try {
        const res = await exportOriginalFormat(activeProject, segments, {
          emptySegmentPolicy: policy,
        });
        if (res.saved) {
          if (res.warnings && res.warnings.length > 0) {
            showToast(res.warnings[0], 'error');
          } else {
            showToast(
              `Orijinal formatında (.${activeProject.importedFile?.format}) dışa aktarıldı.`
            );
          }
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Orijinal formatta dışa aktarma başarısız oldu.',
          'error'
        );
      }
    },
    [activeProject, segments, showToast]
  );

  const executeTxtExport = useCallback(
    async (policy: EmptySegmentPolicy) => {
      try {
        let res;
        if (activeProject.importedFile?.format === 'txt') {
          res = await exportOriginalFormat(activeProject, segments, {
            emptySegmentPolicy: policy,
          });
        } else {
          const textToExport =
            segments.length > 0
              ? policy === 'fallback-source'
                ? reconstructTargetText(
                    segments.map((s) =>
                      s.target.trim().length > 0 ? s : { ...s, target: s.source }
                    )
                  )
                : reconstructTargetText(segments)
              : activeProject.targetText;
          res = await downloadTargetAsTxt(activeProject.name, textToExport);
        }
        if (res.saved) {
          showToast('Hedef çeviri (.txt) kaydedildi.');
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Metin (.txt) dışa aktarma başarısız oldu.',
          'error'
        );
      }
    },
    [activeProject, segments, showToast]
  );

  const handleDownloadOriginalFormat = useCallback(async () => {
    const fmt = activeProject.importedFile?.format;
    const emptyCount = countUntranslatedSegments(segments);
    if (emptyCount > 0 && fmt) {
      setPendingEmptyExport({
        kind: 'original',
        emptyCount,
        totalCount: segments.length,
        formatLabel: `.${fmt}`,
        isXliff: fmt === 'xliff' || fmt === 'sdlxliff' || fmt === 'mqxliff',
      });
      return;
    }
    await executeOriginalFormatExport('keep-empty');
  }, [
    activeProject.importedFile?.format,
    segments,
    executeOriginalFormatExport,
  ]);

  const handleDownloadTxt = useCallback(async () => {
    const emptyCount = countUntranslatedSegments(segments);
    if (emptyCount > 0) {
      setPendingEmptyExport({
        kind: 'txt',
        emptyCount,
        totalCount: segments.length,
        formatLabel: '.txt',
        isXliff: false,
      });
      return;
    }
    await executeTxtExport('keep-empty');
  }, [segments, executeTxtExport]);

  const handleConfirmEmptyExport = useCallback(
    (policy: EmptySegmentPolicy) => {
      const pending = pendingEmptyExport;
      setPendingEmptyExport(null);
      if (!pending) return;
      if (pending.kind === 'original') {
        void executeOriginalFormatExport(policy);
      } else {
        void executeTxtExport(policy);
      }
    },
    [pendingEmptyExport, executeOriginalFormatExport, executeTxtExport]
  );

  const cancelEmptyExport = useCallback(() => {
    setPendingEmptyExport(null);
  }, []);

  const handleDownloadMarkdown = useCallback(async () => {
    try {
      const res = await downloadQaReportAsMarkdown(
        activeProject,
        segments,
        qaIssues
      );
      if (res.saved) {
        showToast('QA raporu (.md) kaydedildi.');
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'QA raporu (.md) dışa aktarılamadı.',
        'error'
      );
    }
  }, [activeProject, segments, qaIssues, showToast]);

  const handleDownloadCsv = useCallback(
    async (customIssues?: QaIssue[]) => {
      try {
        const list =
          customIssues ?? qaIssues.filter((i) => !i.ignored);
        const res = await downloadQaReportAsCsv(
          activeProject.name,
          list,
          segments
        );
        if (res.saved) {
          showToast('QA raporu (.csv) kaydedildi.');
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'QA raporu (.csv) dışa aktarılamadı.',
          'error'
        );
      }
    },
    [activeProject.name, qaIssues, segments, showToast]
  );

  const handleDownloadXml = useCallback(
    async (customIssues?: QaIssue[]) => {
      try {
        const list =
          customIssues ?? qaIssues.filter((i) => !i.ignored);
        const res = await downloadQaReportAsXml(
          activeProject,
          segments,
          list,
          sourceLang,
          targetLang
        );
        if (res.saved) {
          showToast('QA raporu (.xml) kaydedildi.');
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'QA raporu (.xml) dışa aktarılamadı.',
          'error'
        );
      }
    },
    [activeProject, segments, qaIssues, sourceLang, targetLang, showToast]
  );

  const handleExportMqmHtml = useCallback(
    async (customIssues?: QaIssue[]) => {
      try {
        const list =
          customIssues ?? qaIssues.filter((i) => !i.ignored);
        const res = await downloadMqmHtmlReport(
          activeProject,
          segments,
          list,
          sourceLang,
          targetLang
        );
        if (res.saved) {
          showToast(
            'Filtrelenebilir MQM QA Sertifikası (.html) kaydedildi — açıp PDF olarak yazdırabilirsiniz.'
          );
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'MQM QA Sertifikası dışa aktarılamadı.',
          'error'
        );
      }
    },
    [activeProject, segments, qaIssues, sourceLang, targetLang, showToast]
  );

  return {
    pendingEmptyExport,
    handleCopyTarget,
    handleDownloadOriginalFormat,
    handleDownloadTxt,
    handleConfirmEmptyExport,
    cancelEmptyExport,
    handleDownloadMarkdown,
    handleDownloadCsv,
    handleDownloadXml,
    handleExportMqmHtml,
  };
}
