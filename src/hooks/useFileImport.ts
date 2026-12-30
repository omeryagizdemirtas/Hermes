import { useCallback, useRef, useState } from 'react';
import type {
  GlossaryTerm,
  LanguageCode,
  Project,
  TxtSegmentationMode,
} from '../types/qa';
import {
  detectFileFormat,
  importTranslationFile,
  parseTxtContent,
} from '../utils/fileFormats';
import {
  inspectXlsxFile,
  type XlsxImportOptions,
  type XlsxWorkbookPreview,
} from '../utils/formats/xlsxFormat';
import type { NotifyFn } from './useAppSettings';
import { createProject } from '../utils/projectModel';

export interface PendingTxtImport {
  file: File;
  paragraphCount: number;
  sentenceCount: number;
}

export interface PendingXlsxImport {
  file: File;
  preview: XlsxWorkbookPreview;
}

export interface UseFileImportOptions {
  activeProject: Project;
  glossaryTerms: GlossaryTerm[];
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  updateActiveProject: (updater: (proj: Project) => Project) => void;
  appendAndSelectProject: (newProj: Project) => void;
  onResetActiveQa: () => void;
  onHighlightSegment: (segmentId: string | null) => void;
  onSwitchToEditor: () => void;
  /** Images are screenshots for the segment they were dropped on. */
  onImagesDropped: (files: File[], dropTarget: Element) => void;
  showToast: NotifyFn;
}

/**
 * Handles file picker, window drag-and-drop, `.txt` paragraph/sentence import
 * modal state, and `.docx / .txt / .srt / .json / .xliff` file imports.
 */
export function useFileImport({
  activeProject,
  glossaryTerms,
  sourceLang,
  targetLang,
  updateActiveProject,
  appendAndSelectProject,
  onResetActiveQa,
  onHighlightSegment,
  onSwitchToEditor,
  onImagesDropped,
  showToast,
}: UseFileImportOptions) {
  const [txtImportMode, setTxtImportMode] =
    useState<TxtSegmentationMode>('paragraph');
  const [pendingTxtImport, setPendingTxtImport] =
    useState<PendingTxtImport | null>(null);
  const [pendingXlsxImport, setPendingXlsxImport] =
    useState<PendingXlsxImport | null>(null);
  const [dragging, setDragging] = useState<'file' | 'image' | null>(null);
  const dragDepthRef = useRef(0);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);

  const performTranslationFileImport = useCallback(
    async (
      file: File,
      chosenTxtMode?: TxtSegmentationMode,
      xlsxOptions?: XlsxImportOptions
    ) => {
      try {
        const payload = await importTranslationFile(file, {
          txtMode: chosenTxtMode ?? txtImportMode,
          sourceLang,
          xlsxOptions,
        });
        const currentIsEmpty =
          !activeProject.importedFile &&
          activeProject.sourceText.trim().length === 0 &&
          activeProject.targetText.trim().length === 0;
        const importedConfirmed = payload.confirmedSegmentIds ?? {};

        if (currentIsEmpty) {
          updateActiveProject((p) => ({
            ...p,
            name: payload.projectName,
            sourceText: payload.sourceText,
            targetText: payload.targetText,
            importedFile: payload.importedFile,
            structuredSegments: payload.segments,
            confirmedSegmentIds: importedConfirmed,
            aiTranslatedSegmentIds: {},
            propagatedSegmentIds: {},
            workMode: undefined,
            revisionBaselines: {},
            reviewedSegmentIds: {},
            images: {},
            segmentImageIds: {},
            lockedSegmentIds: {},
            segmentComments: {},
          }));
          onResetActiveQa();
        } else {
          const newProj: Project = {
            ...createProject(
              payload.projectName,
              activeProject.glossaryText,
              glossaryTerms,
              sourceLang,
              targetLang
            ),
            sourceText: payload.sourceText,
            targetText: payload.targetText,
            importedFile: payload.importedFile,
            structuredSegments: payload.segments,
            confirmedSegmentIds: importedConfirmed,
          };
          appendAndSelectProject(newProj);
        }

        onHighlightSegment(payload.segments[0]?.id ?? null);
        onSwitchToEditor();
        showToast(
          `"${payload.projectName}" içe aktarıldı (${payload.segments.length} segment).`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Dosya içe aktarılamadı.',
          'error'
        );
      }
    },
    [
      txtImportMode,
      activeProject.importedFile,
      activeProject.sourceText,
      activeProject.targetText,
      activeProject.glossaryText,
      glossaryTerms,
      sourceLang,
      targetLang,
      updateActiveProject,
      appendAndSelectProject,
      onResetActiveQa,
      onHighlightSegment,
      onSwitchToEditor,
      showToast,
    ]
  );

  const handleImportTranslationFile = useCallback(
    async (file: File) => {
      const detected = detectFileFormat(file.name);
      if (detected === 'txt') {
        try {
          if (file.size === 0) {
            showToast(
              `Yüklenen "${file.name}" dosyası boş (0 bayt). Lütfen geçerli içerik barındıran bir dosya seçin.`,
              'error'
            );
            return;
          }
          const raw = await file.text();
          const paragraphRes = parseTxtContent(raw, 'paragraph', sourceLang);
          const sentenceRes = parseTxtContent(raw, 'sentence', sourceLang);
          setPendingTxtImport({
            file,
            paragraphCount: paragraphRes.segments.length,
            sentenceCount: sentenceRes.segments.length,
          });
        } catch (err) {
          showToast(
            err instanceof Error
              ? err.message
              : 'Düz metin (.txt) dosyası okunamadı.',
            'error'
          );
        }
        return;
      }
      if (detected === 'xlsx') {
        try {
          if (file.size === 0) {
            showToast(
              `Yüklenen "${file.name}" dosyası boş (0 bayt).`,
              'error'
            );
            return;
          }
          const preview = await inspectXlsxFile(file);
          setPendingXlsxImport({ file, preview });
        } catch (err) {
          showToast(
            err instanceof Error
              ? err.message
              : 'Excel (.xlsx) dosyası incelenemedi.',
            'error'
          );
        }
        return;
      }
      await performTranslationFileImport(file);
    },
    [performTranslationFileImport, sourceLang, showToast]
  );

  const handleConfirmTxtImport = useCallback(
    (mode: TxtSegmentationMode) => {
      const pending = pendingTxtImport;
      setPendingTxtImport(null);
      setTxtImportMode(mode);
      if (pending) {
        void performTranslationFileImport(pending.file, mode);
      }
    },
    [pendingTxtImport, performTranslationFileImport]
  );

  const cancelTxtImport = useCallback(() => {
    setPendingTxtImport(null);
  }, []);

  const handleConfirmXlsxImport = useCallback(
    (options: XlsxImportOptions) => {
      const pending = pendingXlsxImport;
      setPendingXlsxImport(null);
      if (pending) {
        void performTranslationFileImport(pending.file, undefined, options);
      }
    },
    [pendingXlsxImport, performTranslationFileImport]
  );

  const cancelXlsxImport = useCallback(() => {
    setPendingXlsxImport(null);
  }, []);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        void handleImportTranslationFile(file);
      }
      e.target.value = '';
    },
    [handleImportTranslationFile]
  );

  const handleDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      dragDepthRef.current++;
      const items = [...e.dataTransfer.items];
      const isImage =
        items.length > 0 && items.every((i) => i.type.startsWith('image/'));
      setDragging(isImage ? 'image' : 'file');
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      e.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragging(null);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      dragDepthRef.current = 0;
      setDragging(null);
      const files = [...e.dataTransfer.files];
      if (files.length === 0) return;
      // Runs in the capture phase: the text editor would insert the file's content
      e.preventDefault();
      e.stopPropagation();

      if (files.every((f) => f.type.startsWith('image/'))) {
        onImagesDropped(files, e.target as Element);
      } else {
        void handleImportTranslationFile(files[0]);
      }
    },
    [handleImportTranslationFile, onImagesDropped]
  );

  const triggerFileImport = useCallback(() => {
    fileImportInputRef.current?.click();
  }, []);

  return {
    txtImportMode,
    setTxtImportMode,
    pendingTxtImport,
    cancelTxtImport,
    pendingXlsxImport,
    handleConfirmXlsxImport,
    cancelXlsxImport,
    dragging,
    fileImportInputRef,
    triggerFileImport,
    handleConfirmTxtImport,
    handleFileInputChange,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
