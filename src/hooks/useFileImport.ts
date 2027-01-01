import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type {
  LanguageCode,
  Project,
  TxtSegmentationMode,
} from '../types/qa';
import {
  detectFileFormat,
  importTranslationFile,
  parseTxtContent,
  type ImportedProjectPayload,
} from '../utils/fileFormats';
import {
  inspectXlsxFile,
  type XlsxImportOptions,
  type XlsxWorkbookPreview,
} from '../utils/formats/xlsxFormat';
import {
  isTradosPackage,
  openTradosPackage,
  type TradosPackageProject,
} from '../utils/tradosPackage';
import {
  describeFileLanguages,
  describePair,
  isOtherPair,
  pairForFiles,
  type LanguagePair,
} from '../utils/fileLanguages';
import { importPackagedMemories, isTauriRuntime } from '../services/tmService';
import type { NotifyFn } from './useAppSettings';
import { addFilesToProject, createFileIds, isFileProject } from '../utils/projectFiles';
import { createProject, NO_SEGMENT_STATE } from '../utils/projectModel';
import { useEventCallback } from './useEventCallback';

/** `remaining`: files of the same type still waiting for the same question. */
export interface PendingTxtImport {
  file: File;
  paragraphCount: number;
  sentenceCount: number;
  remaining: number;
}

export interface PendingXlsxImport {
  file: File;
  preview: XlsxWorkbookPreview;
  remaining: number;
}

/** `together`: one project. `separate`: one each. `add`: into the open project. */
export type ImportMode = 'together' | 'separate' | 'add';

export interface FileProblem {
  fileName: string;
  message: string;
}

/** Files in other languages than the project they are about to go into. */
export interface PendingLanguages {
  /** The project's pair; undefined when every file gets a project of its own. */
  pair?: string;
  files: { fileName: string; languages: string }[];
}

/** Answers that also hold for the other files of the same type. */
interface SharedAnswers {
  txt?: TxtSegmentationMode;
  xlsx?: XlsxImportOptions;
}

const byName = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
const baseName = (fileName: string) => fileName.replace(/\.[^.]+$/, '');

export interface UseFileImportOptions {
  activeProject: Project;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  updateActiveProject: (updater: (proj: Project) => Project) => void;
  appendAndSelectProject: (newProj: Project) => void;
  onResetActiveQa: () => void;
  onHighlightSegment: (segmentId: string | null) => void;
  onSwitchToEditor: () => void;
  onAddFiles: (projectId: string, payloads: ImportedProjectPayload[]) => void;
  /** Images are screenshots for the segment they were dropped on. */
  onImagesDropped: (files: File[], dropTarget: Element) => void;
  /** A package brought a translation memory. */
  onMemoriesChanged: () => void;
  showToast: NotifyFn;
}

/**
 * Handles the file pickers and window drag-and-drop: one or several files, the
 * questions `.txt` and `.xlsx` files need, and where the files end up.
 */
export function useFileImport({
  activeProject,
  sourceLang,
  targetLang,
  updateActiveProject,
  appendAndSelectProject,
  onResetActiveQa,
  onHighlightSegment,
  onSwitchToEditor,
  onAddFiles,
  onImagesDropped,
  onMemoriesChanged,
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

  const [pendingChoice, setPendingChoice] = useState<File[] | null>(null);
  const [pendingLanguages, setPendingLanguages] = useState<PendingLanguages | null>(null);
  const answerLanguagesRef = useRef<(goOn: boolean) => void>(() => {});
  const [problems, setProblems] = useState<FileProblem[]>([]);
  /** Whether the file picker was opened to add to the project. */
  const isAddingRef = useRef(false);
  const isReadingRef = useRef(false);
  const answerTxtRef = useRef<(a: { mode: TxtSegmentationMode; forAll: boolean } | null) => void>(
    () => {}
  );
  const answerXlsxRef = useRef<(a: { options: XlsxImportOptions; forAll: boolean } | null) => void>(
    () => {}
  );

  const askTxt = async (file: File, remaining: number) => {
    const raw = await file.text();
    const count = (mode: TxtSegmentationMode) =>
      parseTxtContent(raw, mode, sourceLang).segments.length;
    setPendingTxtImport({
      file,
      paragraphCount: count('paragraph'),
      sentenceCount: count('sentence'),
      remaining,
    });
    return new Promise<{ mode: TxtSegmentationMode; forAll: boolean } | null>(
      (resolve) => {
        answerTxtRef.current = resolve;
      }
    ).finally(() => setPendingTxtImport(null));
  };

  const askXlsx = async (file: File, remaining: number) => {
    setPendingXlsxImport({ file, preview: await inspectXlsxFile(file), remaining });
    return new Promise<{ options: XlsxImportOptions; forAll: boolean } | null>(
      (resolve) => {
        answerXlsxRef.current = resolve;
      }
    ).finally(() => setPendingXlsxImport(null));
  };

  /** Reads one file, asking how when its type needs it. Null: the user cancelled. */
  const readFile = async (
    file: File,
    waiting: readonly File[],
    shared: SharedAnswers
  ): Promise<ImportedProjectPayload | null> => {
    const format = detectFileFormat(file.name);
    const remaining = waiting.filter((f) => detectFileFormat(f.name) === format).length;
    let txtMode = shared.txt;
    let xlsxOptions = shared.xlsx;
    // An empty file is refused below, with a clearer message
    if (format === 'txt' && !txtMode && file.size > 0) {
      const answer = await askTxt(file, remaining);
      if (!answer) return null;
      txtMode = answer.mode;
      setTxtImportMode(answer.mode);
      if (answer.forAll) shared.txt = answer.mode;
    }
    if (format === 'xlsx' && !xlsxOptions && file.size > 0) {
      const answer = await askXlsx(file, remaining);
      if (!answer) return null;
      xlsxOptions = answer.options;
      // Sheets are chosen by their place in one workbook; the others give all of theirs
      if (answer.forAll) {
        shared.xlsx = { ...answer.options, selectedSheetPaths: undefined };
      }
    }
    return importTranslationFile(file, {
      txtMode: txtMode ?? txtImportMode,
      sourceLang,
      xlsxOptions,
    });
  };

  /** Asks before files go into a project in other languages. False: the user cancelled. */
  const confirmLanguages = async (
    payloads: ImportedProjectPayload[],
    mode: ImportMode,
    current: LanguagePair
  ): Promise<boolean> => {
    const pair = mode === 'add' ? current : pairForFiles(payloads, current);
    const others = payloads.filter((p) =>
      isOtherPair(p, mode === 'separate' ? pairForFiles([p], current) : pair)
    );
    if (others.length === 0) return true;
    setPendingLanguages({
      pair: mode === 'separate' ? undefined : describePair(pair),
      files: others.map((p) => ({
        fileName: p.projectName,
        languages: describeFileLanguages(p.languages!),
      })),
    });
    return new Promise<boolean>((resolve) => {
      answerLanguagesRef.current = resolve;
    }).finally(() => setPendingLanguages(null));
  };

  /** Puts read files into the open project if it is empty, else into a new one. */
  const openAsProject = useEventCallback((
    payloads: ImportedProjectPayload[],
    pair: LanguagePair,
    fromPackage?: TradosPackageProject,
    packageMemoryId?: number
  ) => {
    const [first] = payloads;
    const ids = createFileIds(payloads.length);
    const fillFiles = (p: Project): Project =>
      payloads.length > 1
        ? {
            ...addFilesToProject(p, payloads, ids),
            name: `${baseName(first.projectName)} (+${payloads.length - 1})`,
          }
        : {
            ...p,
            name: first.projectName,
            sourceText: first.sourceText,
            targetText: first.targetText,
            importedFile: first.importedFile,
            structuredSegments: first.segments,
            confirmedSegmentIds: first.confirmedSegmentIds ?? {},
          };
    const fill = (p: Project): Project => {
      const filled = { ...fillFiles(p), ...pair };
      if (!fromPackage) return filled;
      const { name, tradosPackage } = fromPackage;
      return {
        ...filled,
        name,
        tradosPackage,
        // Only read: what the translator confirms goes to their own memory
        tmReferenceIds: packageMemoryId
          ? [...(filled.tmReferenceIds ?? []), packageMemoryId]
          : filled.tmReferenceIds,
      };
    };
    const isEmpty =
      !isFileProject(activeProject) &&
      activeProject.sourceText.trim().length === 0 &&
      activeProject.targetText.trim().length === 0;
    if (isEmpty) {
      updateActiveProject((p) => fill({ ...p, ...NO_SEGMENT_STATE }));
      onResetActiveQa();
    } else {
      // Another client's terms must not follow into this project
      appendAndSelectProject(fill(createProject('', '', [])));
    }
    onHighlightSegment(first.segments[0]?.id ?? null);
  });

  /**
   * Takes the memories of a package in, and answers the new memory's ID. What could not
   * be read stays counted in the project, as it does in the browser, which cannot read any.
   */
  const takeMemories = async (project: TradosPackageProject, failed: FileProblem[]) => {
    if (project.memories.length === 0 || !isTauriRuntime()) return undefined;
    showToast('Paketteki çeviri belleği okunuyor…', 'info');
    try {
      const result = await importPackagedMemories(
        `${project.name} (ajans)`,
        project.memories,
        project.sourceLang,
        project.targetLang
      );
      failed.push(...result.failed);
      project.tradosPackage.memoryCount = result.failed.length;
      if (result.memory) onMemoriesChanged();
      return result.memory ?? undefined;
    } catch (err) {
      failed.push({
        fileName: project.memories.map((m) => m.fileName).join(', '),
        message: err instanceof Error ? err.message : String(err),
      });
      return undefined;
    }
  };

  /** Every target language of a package becomes a project of its own. */
  const openPackages = useEventCallback(async (packages: File[]) => {
    if (isReadingRef.current) {
      showToast('Önceki dosyalar hâlâ okunuyor.', 'info');
      return;
    }
    isReadingRef.current = true;
    const failed: FileProblem[] = [];
    let opened = 0;
    try {
      for (const file of packages) {
        try {
          const { projects, problems: skipped } = await openTradosPackage(file);
          failed.push(...skipped);
          for (const project of projects) {
            const { sourceLang, targetLang } = project;
            const memory = await takeMemories(project, failed);
            openSeparately(project.payloads, { sourceLang, targetLang }, project, memory?.id);
            const count = project.payloads.reduce((n, p) => n + p.segments.length, 0);
            showToast(
              `"${project.name}" paketi açıldı: ${project.payloads.length} dosya, ${count} segment${
                memory ? `, ajans belleğinden ${memory.entry_count} kayıt` : ''
              }.`
            );
            opened++;
          }
        } catch (err) {
          failed.push({
            fileName: file.name,
            message: err instanceof Error ? err.message : 'Paket açılamadı.',
          });
        }
      }
    } finally {
      isReadingRef.current = false;
    }
    if (opened > 0) onSwitchToEditor();
    setProblems(failed);
  });

  const importFiles = useEventCallback(async (all: File[], mode: ImportMode) => {
    const packages = all.filter((f) => isTradosPackage(f.name));
    // A package has its own languages and goes back on its own
    if (packages.length > 0) await openPackages(packages);
    const picked = all.filter((f) => !isTradosPackage(f.name));
    if (picked.length === 0) return;
    if (isReadingRef.current) {
      showToast('Önceki dosyalar hâlâ okunuyor.', 'info');
      return;
    }
    isReadingRef.current = true;
    const files = [...picked].sort((a, b) => byName.compare(a.name, b.name));
    const targetId = activeProject.id;
    const current: LanguagePair = { sourceLang, targetLang };
    const payloads: ImportedProjectPayload[] = [];
    const failed: FileProblem[] = [];
    const shared: SharedAnswers = {};
    try {
      if (files.length > 3) showToast(`${files.length} dosya okunuyor…`, 'info');
      for (const [i, file] of files.entries()) {
        try {
          const payload = await readFile(file, files.slice(i + 1), shared);
          if (!payload) return;
          payloads.push(payload);
        } catch (err) {
          failed.push({
            fileName: file.name,
            message: err instanceof Error ? err.message : 'Dosya içe aktarılamadı.',
          });
        }
      }
      if (!(await confirmLanguages(payloads, mode, current))) return;
    } finally {
      isReadingRef.current = false;
    }

    if (payloads.length > 0) {
      const count = payloads.reduce((sum, p) => sum + p.segments.length, 0);
      if (mode === 'add') onAddFiles(targetId, payloads);
      else if (mode === 'together') openAsProject(payloads, pairForFiles(payloads, current));
      else {
        for (const payload of payloads) {
          openSeparately([payload], pairForFiles([payload], current));
        }
      }
      onSwitchToEditor();
      const pair = pairForFiles(payloads, current);
      // Said only when the file changed the languages, so it does not go unnoticed
      const change =
        mode === 'together' && describePair(pair) !== describePair(current)
          ? `, ${describePair(pair)}`
          : '';
      showToast(
        payloads.length === 1
          ? `"${payloads[0].projectName}" içe aktarıldı (${count} segment${change}).`
          : `${payloads.length} dosya içe aktarıldı (${count} segment${change}).`
      );
    }
    if (failed.length === 1 && files.length === 1) showToast(failed[0].message, 'error');
    else setProblems(failed);
  });

  /** Lets the page take in one project before the next looks for an empty one. */
  const openSeparately = (
    payloads: ImportedProjectPayload[],
    pair: LanguagePair,
    fromPackage?: TradosPackageProject,
    packageMemoryId?: number
  ) => {
    // Without a finished render the next file would still see the empty project and
    // take its place
    flushSync(() => openAsProject(payloads, pair, fromPackage, packageMemoryId));
  };

  const handlePickedFiles = useEventCallback((files: File[]) => {
    const loose = files.filter((f) => !isTradosPackage(f.name));
    if (loose.length > 1) {
      const packages = files.filter((f) => isTradosPackage(f.name));
      if (packages.length > 0) void openPackages(packages);
      setPendingChoice(loose);
    }
    else void importFiles(files, 'together');
  });

  const chooseImportMode = useEventCallback((mode: ImportMode | null) => {
    const files = pendingChoice;
    setPendingChoice(null);
    if (files && mode) void importFiles(files, mode);
  });

  const handleConfirmTxtImport = useCallback(
    (mode: TxtSegmentationMode, forAll = false) => answerTxtRef.current({ mode, forAll }),
    []
  );
  const cancelTxtImport = useCallback(() => answerTxtRef.current(null), []);
  const handleConfirmXlsxImport = useCallback(
    (options: XlsxImportOptions, forAll = false) =>
      answerXlsxRef.current({ options, forAll }),
    []
  );
  const cancelXlsxImport = useCallback(() => answerXlsxRef.current(null), []);
  const answerLanguages = useCallback((goOn: boolean) => answerLanguagesRef.current(goOn), []);
  const closeProblems = useCallback(() => setProblems([]), []);

  const handleFileInputChange = useEventCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = [...(e.target.files ?? [])];
      if (isAddingRef.current) void importFiles(files, 'add');
      else handlePickedFiles(files);
      isAddingRef.current = false;
      e.target.value = '';
    }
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
        handlePickedFiles(files);
      }
    },
    [handlePickedFiles, onImagesDropped]
  );

  const triggerAddFiles = useCallback(() => {
    isAddingRef.current = true;
    fileImportInputRef.current?.click();
  }, []);

  const triggerFileImport = useCallback(() => {
    isAddingRef.current = false;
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
    pendingChoice,
    chooseImportMode,
    pendingLanguages,
    answerLanguages,
    problems,
    closeProblems,
    triggerAddFiles,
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
