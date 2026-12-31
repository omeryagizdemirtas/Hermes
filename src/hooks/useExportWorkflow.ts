import { useCallback, useMemo, useState } from 'react';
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
import { isTauriRuntime } from '../services/tmService';
import {
  chooseExportFolder,
  saveExportedFile,
  saveToExportFolder,
} from '../utils/downloadUtils';
import { fileLabels, fileView, projectFiles, segmentsOfFile } from '../utils/projectFiles';
import { buildReturnPackage, returnPackageState } from '../utils/tradosPackage';
import { downloadMqmHtmlReport } from '../utils/mqmUtils';
import { reconstructTargetText } from '../utils/segmenter';
import type { NotifyFn } from './useAppSettings';
import type { FileProblem } from './useFileImport';

const isXliffFormat = (format: string) =>
  format === 'xliff' || format === 'sdlxliff' || format === 'mqxliff';

export interface PendingEmptyExport {
  kind: 'original' | 'all' | 'txt';
  /** The file to export, when the project has several. */
  fileId?: string;
  emptyCount: number;
  totalCount: number;
  formatLabel: string;
  isXliff: boolean;
}

export interface UseExportWorkflowOptions {
  activeProject: Project;
  segments: Segment[];
  /** The segments of the selected file: what the QA panel lists and reports on. */
  viewSegments: Segment[];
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
  activeProject: project,
  segments,
  viewSegments,
  qaIssues,
  sourceLang,
  targetLang,
  showToast,
}: UseExportWorkflowOptions) {
  // With one file, however stored, the project is that file
  const activeProject = useMemo(() => {
    const files = projectFiles(project);
    return files.length === 1 ? fileView(project, files[0]) : project;
  }, [project]);
  const [exportProblems, setExportProblems] = useState<FileProblem[]>([]);
  const closeExportProblems = useCallback(() => setExportProblems([]), []);
  const [pendingEmptyExport, setPendingEmptyExport] =
    useState<PendingEmptyExport | null>(null);

  /** What is unfinished in the return package the user asked for. */
  const [pendingReturn, setPendingReturn] = useState<ReturnType<
    typeof returnPackageState
  > | null>(null);
  const cancelReturnPackage = useCallback(() => setPendingReturn(null), []);

  const createReturnPackage = useCallback(async () => {
    setPendingReturn(null);
    try {
      const result = await buildReturnPackage(project, segments);
      const res = await saveExportedFile(
        result.fileName,
        result.content,
        'application/octet-stream'
      );
      if (!res.saved) return;
      showToast(`Dönüş paketi kaydedildi (${result.fileCount} dosya).`);
      setExportProblems(
        result.warnings.map((message) => ({ fileName: result.fileName, message }))
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Dönüş paketi oluşturulamadı.',
        'error'
      );
    }
  }, [project, segments, showToast]);

  const handleReturnPackage = useCallback(async () => {
    const state = returnPackageState(project, segments);
    if (state.empty + state.unconfirmed + state.otherFiles > 0) setPendingReturn(state);
    else await createReturnPackage();
  }, [project, segments, createReturnPackage]);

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
    async (policy: EmptySegmentPolicy, fileId?: string) => {
      try {
        const file = projectFiles(activeProject).find((f) => f.id === fileId);
        const target = file ? fileView(activeProject, file) : activeProject;
        const own = file ? segmentsOfFile(segments, file.id) : segments;
        const res = await exportOriginalFormat(target, own, {
          emptySegmentPolicy: policy,
        });
        if (res.saved) {
          if (res.warnings && res.warnings.length > 0) {
            showToast(res.warnings[0], 'error');
          } else {
            showToast(
              `Orijinal formatında (.${target.importedFile?.format}) dışa aktarıldı.`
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

  /** Writes every file in its own format; one that fails does not stop the rest. */
  const executeExportAll = useCallback(
    async (policy: EmptySegmentPolicy) => {
      const files = projectFiles(activeProject);
      const labels = fileLabels(files);
      const inTauri = isTauriRuntime();
      const problems: FileProblem[] = [];
      let saved = 0;
      try {
        const folder = inTauri ? await chooseExportFolder() : '';
        if (folder === null) return;
        for (const file of files) {
          try {
            const res = await exportOriginalFormat(
              fileView(activeProject, file),
              segmentsOfFile(segments, file.id),
              {
                emptySegmentPolicy: policy,
                save: inTauri ? saveToExportFolder : undefined,
              }
            );
            if (res.saved) saved++;
            for (const message of res.warnings ?? []) {
              problems.push({ fileName: labels[file.id], message });
            }
          } catch (err) {
            problems.push({
              fileName: labels[file.id],
              message: err instanceof Error ? err.message : 'Dosya dışa aktarılamadı.',
            });
          }
        }
        if (saved > 0) {
          showToast(
            `${saved} / ${files.length} dosya ${folder ? `"${folder}" klasörüne ` : ''}kaydedildi.`
          );
        }
        setExportProblems(problems);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Dosyalar dışa aktarılamadı.',
          'error'
        );
      }
    },
    [activeProject, segments, showToast]
  );

  const handleDownloadOriginalFormat = useCallback(
    async (fileId?: string) => {
      const file = projectFiles(activeProject).find((f) => f.id === fileId);
      const fmt = (file?.info ?? activeProject.importedFile)?.format;
      const own = file ? segmentsOfFile(segments, file.id) : segments;
      const emptyCount = countUntranslatedSegments(own);
      if (emptyCount > 0 && fmt) {
        setPendingEmptyExport({
          kind: 'original',
          fileId,
          emptyCount,
          totalCount: own.length,
          formatLabel: `.${fmt}`,
          isXliff: isXliffFormat(fmt),
        });
        return;
      }
      await executeOriginalFormatExport('keep-empty', fileId);
    },
    [activeProject, segments, executeOriginalFormatExport]
  );

  const handleExportAllFiles = useCallback(async () => {
    const emptyCount = countUntranslatedSegments(segments);
    if (emptyCount > 0) {
      setPendingEmptyExport({
        kind: 'all',
        emptyCount,
        totalCount: segments.length,
        formatLabel: 'özgün',
        isXliff: projectFiles(activeProject).some((f) => isXliffFormat(f.info.format)),
      });
      return;
    }
    await executeExportAll('keep-empty');
  }, [activeProject, segments, executeExportAll]);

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
        void executeOriginalFormatExport(policy, pending.fileId);
      } else if (pending.kind === 'all') {
        void executeExportAll(policy);
      } else {
        void executeTxtExport(policy);
      }
    },
    [pendingEmptyExport, executeOriginalFormatExport, executeExportAll, executeTxtExport]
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
          // The panel sends its own list, which is about the file it shows
          customIssues ? viewSegments : segments,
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
    [activeProject, segments, viewSegments, qaIssues, sourceLang, targetLang, showToast]
  );

  return {
    pendingEmptyExport,
    exportProblems,
    closeExportProblems,
    pendingReturn,
    cancelReturnPackage,
    createReturnPackage,
    handleReturnPackage,
    handleExportAllFiles,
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
