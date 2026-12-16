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
import type { NotifyFn } from './useAppSettings';
import { createProject } from './useProjects';

export interface PendingTxtImport {
  file: File;
  paragraphCount: number;
  sentenceCount: number;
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
  showToast,
}: UseFileImportOptions) {
  const [txtImportMode, setTxtImportMode] =
    useState<TxtSegmentationMode>('paragraph');
  const [pendingTxtImport, setPendingTxtImport] =
    useState<PendingTxtImport | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);

  const performTranslationFileImport = useCallback(
    async (file: File, chosenTxtMode?: TxtSegmentationMode) => {
      try {
        const payload = await importTranslationFile(file, {
          txtMode: chosenTxtMode ?? txtImportMode,
        });
        const currentIsEmpty =
          !activeProject.importedFile &&
          activeProject.sourceText.trim().length === 0 &&
          activeProject.targetText.trim().length === 0;

        if (currentIsEmpty) {
          updateActiveProject((p) => ({
            ...p,
            name: payload.projectName,
            sourceText: payload.sourceText,
            targetText: payload.targetText,
            importedFile: payload.importedFile,
            structuredSegments: payload.segments,
            confirmedSegmentIds: {},
            aiTranslatedSegmentIds: {},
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
      if (detectFileFormat(file.name) === 'txt') {
        try {
          if (file.size === 0) {
            showToast(
              `Yüklenen "${file.name}" dosyası boş (0 bayt). Lütfen geçerli içerik barındıran bir dosya seçin.`,
              'error'
            );
            return;
          }
          const raw = await file.text();
          const paragraphRes = parseTxtContent(raw, 'paragraph');
          const sentenceRes = parseTxtContent(raw, 'sentence');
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
      await performTranslationFileImport(file);
    },
    [performTranslationFileImport, showToast]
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
      setIsDraggingFile(true);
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
      setIsDraggingFile(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFile(false);

      const file = e.dataTransfer.files?.[0];
      if (file) {
        void handleImportTranslationFile(file);
      }
    },
    [handleImportTranslationFile]
  );

  const triggerFileImport = useCallback(() => {
    fileImportInputRef.current?.click();
  }, []);

  return {
    txtImportMode,
    setTxtImportMode,
    pendingTxtImport,
    cancelTxtImport,
    isDraggingFile,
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
