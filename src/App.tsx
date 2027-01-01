import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnalysisView } from './components/AnalysisView';
import { AppOverlays } from './components/AppOverlays';
import { ConfirmDialog } from './components/ConfirmDialog';
import { EmptySegmentsExportModal } from './components/EmptySegmentsExportModal';
import { GlossaryView } from './components/GlossaryView';
import { GuideView } from './components/GuideView';
import { Header } from './components/Header';
import { FileProblemsDialog, ImportChoiceDialog } from './components/ImportDialogs';
import { ImportExportView } from './components/ImportExportView';
import { StatusBar } from './components/layout/StatusBar';
import { PropagationChoiceModal } from './components/PropagationChoiceModal';
import { SettingsView } from './components/SettingsView';
import { Sidebar, type NavSection } from './components/Sidebar';
import { SideBySideEditor } from './components/SideBySideEditor';
import { LiveDocsView } from './components/livedocs/LiveDocsView';
import { TmManagerView } from './components/TmManagerView';
import { TxtImportModal } from './components/TxtImportModal';
import { XlsxImportModal } from './components/XlsxImportModal';
import { EditorContextPanel } from './components/editor/EditorContextPanel';
import type { RightPanelTab } from './components/editor/types';
import type { DictionaryScope } from './components/QaReportPanel';
import { useAppSettings } from './hooks/useAppSettings';
import { useGlobalEditorShortcuts } from './hooks/useEditorShortcuts';
import { useEventCallback } from './hooks/useEventCallback';
import { useExportWorkflow } from './hooks/useExportWorkflow';
import { useFileImport } from './hooks/useFileImport';
import { useProjects } from './hooks/useProjects';
import { getLangIso } from './utils/projectModel';
import { useBackup } from './hooks/useBackup';
import { useQaAndAi, useToast } from './hooks/useQaAndAi';
import { useGlossary } from './hooks/useGlossary';
import { useTermbases } from './hooks/useTermbases';
import { useTranslationMemory } from './hooks/useTranslationMemory';
import { mainMemoryId } from './utils/tmMemories';
import type { SegmentationMode, SettingsTab } from './types/qa';
import {
  buildContextRecordsFromSegments,
  type TmContextRecord,
} from './utils/analysisUtils';
import { fileLabels, projectFiles, summarizeFiles } from './utils/projectFiles';
import { applyRawTextEdit } from './utils/rawTextEdit';
import { WebLookupDialog } from './components/WebLookupDialog';
import { openWebLookup } from './services/webLookupService';
import {
  NDA_WEB_LOOKUP_MESSAGE,
  buildLookupUrl,
  cleanLookupQuery,
  usableSources,
  type WebSource,
} from './utils/webLookup';
import { useSegmentImages } from './hooks/useSegmentImages';
import { imagesOfSegment, segmentsOfImage } from './utils/segmentImages';
import { useLivePreview } from './hooks/useLivePreview';
import { useLiveDocs } from './hooks/useLiveDocs';
import { getWorkMode } from './utils/revision';
import { buildSegments } from './utils/segmenter';

const IMPORT_ACCEPT =
  '.docx,.xlsx,.pptx,.resx,.txt,.md,.markdown,.srt,.json,.yaml,.yml,.po,.pot,.xliff,.xlf,.sdlxliff,.mqxliff,.sdlppx';

export default function App() {
  // Navigation & layout shell state
  const [activeSection, setActiveSection] = useState<NavSection>('editor');
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(false);
  const [isRightPanelCollapsed, setIsRightPanelCollapsed] = useState(false);
  const [rightTab, setRightTab] = useState<RightPanelTab>('context');
  const [annotationMode, setAnnotationMode] = useState(false);
  const [pendingReset, setPendingReset] = useState<'sample' | 'clear' | null>(
    null
  );

  const [lookupQuery, setLookupQuery] = useState<string | null>(null);

  const { toastState, showToast, dismissToast } = useToast();
  const settings = useAppSettings({ showToast });
  const termbases = useTermbases(showToast);
  const proj = useProjects({
    termbases: termbases.termbases,
    qaEditorSettings: settings.qaEditorSettings,
    showToast,
  });

  const handleSelectNavSection = useCallback(
    (section: NavSection) => {
      if (section === 'settings') settings.setSettingsTab('qa-editor');
      setActiveSection(section);
    },
    [settings.setSettingsTab]
  );

  const openSettingsAtTab = useCallback(
    (tab: SettingsTab) => {
      settings.setSettingsTab(tab);
      setActiveSection('settings');
    },
    [settings.setSettingsTab]
  );

  const openBackupSettings = useCallback(
    () => openSettingsAtTab('backup'),
    [openSettingsAtTab]
  );
  const backup = useBackup({
    saveProjects: proj.saveNow,
    onOpenSettings: openBackupSettings,
    showToast,
  });

  const openQaPanel = useCallback(() => {
    setActiveSection('editor');
    setRightTab('qa');
    setIsRightPanelCollapsed(false);
  }, []);

  const qa = useQaAndAi({
    activeProject: proj.activeProject,
    segments: proj.segments,
    viewSegments: proj.viewSegments,
    glossaryTerms: proj.glossaryTerms,
    sourceLang: proj.sourceLang,
    targetLang: proj.targetLang,
    activeLocalOnly: proj.activeLocalOnly,
    aiSettings: settings.aiSettings,
    geminiKeyStatus: settings.geminiKeyStatus,
    deeplKeyStatus: settings.deeplKeyStatus,
    qaEditorSettings: settings.qaEditorSettings,
    globalChecklistRules: settings.globalChecklistRules,
    personalDictionary: settings.personalDictionary,
    onSaveAiSettings: settings.handleSaveAiSettings,
    updateActiveProject: proj.updateActiveProject,
    applyAiTranslatedTarget: proj.applyAiTranslatedTarget,
    handleFocusSegment: proj.handleFocusSegment,
    openSettingsAtTab,
    onOpenQaPanel: openQaPanel,
    showToast,
  });

  const glossary = useGlossary({
    projects: proj.projects,
    activeProject: proj.activeProject,
    projectTerms: proj.projectTerms,
    updateProjectTerms: proj.updateProjectTerms,
    updateActiveProject: proj.updateActiveProject,
    termbasesApi: termbases,
    sourceLang: proj.sourceLang,
    targetLang: proj.targetLang,
    showToast,
  });

  const tm = useTranslationMemory({
    projects: proj.projects,
    activeProject: proj.activeProject,
    updateActiveProject: proj.updateActiveProject,
    segments: proj.segments,
    activeSegment: proj.activeSegment,
    sourceLang: proj.sourceLang,
    targetLang: proj.targetLang,
    qaEditorSettings: settings.qaEditorSettings,
    onSegmentTargetChange: proj.handleSegmentTargetChange,
    onFocusSegment: proj.handleFocusSegment,
    showToast,
  });

  const segmentImages = useSegmentImages({
    project: proj.activeProject,
    updateActiveProject: proj.updateActiveProject,
    showToast,
  });

  const imageSegmentId = proj.activeSegment?.id ?? proj.segments[0]?.id;

  const handleImagesDropped = useEventCallback(
    (files: File[], dropTarget: Element) => {
      const row = dropTarget.closest<HTMLElement>(
        '[data-segment-row], [data-segment-target-id]'
      );
      const segmentId =
        row?.dataset.segmentRow ?? row?.dataset.segmentTargetId ?? imageSegmentId;
      if (activeSection !== 'editor' || !segmentId) {
        showToast(
          'Ekran görüntüsü eklemek için editörde bir segmentin üzerine bırakın.',
          'info'
        );
        return;
      }
      proj.setHighlightedSegmentId(segmentId);
      void segmentImages.attachFiles(files, segmentId);
    }
  );

  const handlePaste = useEventCallback((e: ClipboardEvent) => {
    const data = e.clipboardData;
    const files = [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    // Office copies text together with a picture of it: the text is meant then
    if (files.length === 0 || data?.types.includes('text/plain')) return;
    if (activeSection !== 'editor' || !imageSegmentId) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    e.preventDefault();
    e.stopPropagation();
    void segmentImages.attachFiles(files, imageSegmentId);
  });

  useEffect(() => {
    // Capture phase: the text editor would replace the selection with nothing
    window.addEventListener('paste', handlePaste, true);
    return () => window.removeEventListener('paste', handlePaste, true);
  }, [handlePaste]);

  const fileImport = useFileImport({
    activeProject: proj.activeProject,
    sourceLang: proj.sourceLang,
    targetLang: proj.targetLang,
    updateActiveProject: proj.updateActiveProject,
    appendAndSelectProject: proj.appendAndSelectProject,
    onResetActiveQa: qa.resetActiveQa,
    onHighlightSegment: proj.setHighlightedSegmentId,
    onSwitchToEditor: () => setActiveSection('editor'),
    onAddFiles: (projectId, payloads) =>
      proj.addFiles(projectId, payloads, qa.syncQaAfterStructuralChange),
    onImagesDropped: handleImagesDropped,
    onMemoriesChanged: tm.bumpTmVersion,
    showToast,
  });

  const exportFlow = useExportWorkflow({
    activeProject: proj.activeProject,
    segments: proj.segments,
    viewSegments: proj.viewSegments,
    qaIssues: qa.activeQa.issues,
    sourceLang: proj.sourceLang,
    targetLang: proj.targetLang,
    showToast,
  });

  // Thin cross-domain adapters keeping per-row callbacks referentially stable
  const handleDeleteProject = useCallback(
    (projectId: string) => proj.handleDeleteProject(projectId, qa.clearProjectQa),
    [proj.handleDeleteProject, qa.clearProjectQa]
  );

  const liveDocs = useLiveDocs({
    activeSegment: proj.activeSegment ?? proj.segments[0] ?? null,
    concordanceQuery: tm.concordanceQuery,
    memoryIds: tm.tmMemories.memoryIds,
    sourceLang: proj.sourceLang,
    targetLang: proj.targetLang,
    showToast,
  });

  const preview = useLivePreview({
    project: proj.activeProject,
    segments: proj.segments,
    activeSegmentId: proj.highlightedSegmentId,
    lang: getLangIso(proj.targetLang),
    theme: settings.resolvedTheme,
    showToast,
  });

  // Kept between edits, so the editor and the analysis do not start over
  const files = useMemo(
    () => projectFiles(proj.activeProject),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [proj.activeProject.importedFile, proj.activeProject.files]
  );
  const labels = useMemo(() => fileLabels(files), [files]);
  const fileSummaries = useMemo(
    () => summarizeFiles(proj.activeProject, proj.segments),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [files, proj.segments, proj.activeProject.confirmedSegmentIds]
  );
  const isMultiFile = files.length > 1;
  const viewErrorSpans = useMemo(() => {
    const spans = proj.activeProject.errorSpans ?? [];
    if (!proj.activeFileId) return spans;
    const shown = new Set(proj.viewSegments.map((s) => s.id));
    return spans.filter((s) => shown.has(s.segmentId));
  }, [proj.activeProject.errorSpans, proj.activeFileId, proj.viewSegments]);

  const workMode = getWorkMode(proj.activeProject);
  const isRevision = workMode === 'revision';

  const handleConfirmSegment = useEventCallback(
    (segmentId: string, onConfirmed?: () => void) => {
      if (workMode === 'proofreading') {
        handleCommitProofread(segmentId);
        onConfirmed?.();
        return;
      }
      const segment = proj.segments.find((s) => s.id === segmentId);
      if (isRevision && !segment?.target.trim()) {
        showToast(
          `Segment #${segment?.index} boş. Çevirisi olmayan segmentin revizyonu onaylanamaz.`,
          'info'
        );
        return;
      }
      proj.confirmSegmentWithPropagation(segmentId, (id) => {
        tm.saveSegmentToTm(id);
        if (isRevision) proj.handleSetReviewed(id, true);
        onConfirmed?.();
      });
    }
  );

  const handleConfirmSegmentWithoutTm = useEventCallback((segmentId: string) => {
    proj.confirmSegmentWithoutTm(segmentId);
    if (isRevision) proj.handleSetReviewed(segmentId, true);
  });

  const handleToggleConfirmSegment = useEventCallback((segmentId: string) => {
    if (!isRevision) {
      proj.toggleConfirmSegment(segmentId, (id) => tm.saveSegmentToTm(id));
    } else if (proj.activeProject.reviewedSegmentIds?.[segmentId]) {
      proj.handleSetReviewed(segmentId, false);
    } else {
      handleConfirmSegment(segmentId);
    }
  });

  /** A sentence corrected while proofreading is final: confirm it and update the TM. */
  const handleCommitProofread = useEventCallback(
    (segmentId: string, projectId = proj.activeProject.id) => {
      if (projectId !== proj.activeProject.id) return;
      const segment = proj.segments.find((s) => s.id === segmentId);
      if (!segment?.target.trim()) return;
      if (proj.activeProject.confirmedSegmentIds[segmentId]) return;
      proj.confirmSegmentOnly(segmentId);
      tm.saveSegmentToTm(segmentId);
    }
  );

  const handleRejectChanges = useEventCallback((segmentIds: string[]) => {
    const baselines = proj.activeProject.revisionBaselines ?? {};
    for (const id of proj.handleRejectChanges(segmentIds)) {
      // The rejected text may have reached the TM through a review
      if (baselines[id].confirmed) tm.saveSegmentToTm(id, baselines[id].target);
    }
  });

  const handleAddToDictionary = useEventCallback(
    (word: string, scope: DictionaryScope) => {
      const isProject = scope === 'project';
      const words = isProject
        ? (proj.activeProject.customDictionary ?? [])
        : settings.personalDictionary;
      const save = isProject
        ? proj.handleSaveCustomDictionary
        : settings.handleSavePersonalDictionary;
      if (!words.includes(word)) save([...words, word]);
      showToast(
        `"${word}" ${isProject ? 'proje sözlüğüne' : 'kişisel sözlüğe'} eklendi.`
      );
    }
  );

  const handleToggleSpelling = useEventCallback(() => {
    settings.handleSaveQaEditorSettings({
      ...settings.qaEditorSettings,
      checkSpelling: !settings.qaEditorSettings.checkSpelling,
    });
  });

  const handleSplitSegment = useEventCallback(
    (segmentId: string, sourceSplitPos: number, targetSplitPos?: number) => {
      proj.splitSegment(
        segmentId,
        sourceSplitPos,
        targetSplitPos,
        qa.activeQa,
        qa.syncQaAfterStructuralChange,
        qa.setProjectQa
      );
    }
  );

  const handleMergeSegmentWithNext = useEventCallback((segmentId: string) => {
    proj.mergeSegmentWithNext(
      segmentId,
      qa.activeQa,
      qa.syncQaAfterStructuralChange,
      qa.setProjectQa
    );
  });

  const handleClearTargets = useEventCallback(() => {
    proj.clearUnlockedTargets(qa.resetActiveQa);
  });

  const hasContent =
    proj.segments.length > 0 ||
    proj.activeProject.sourceText.trim().length > 0 ||
    proj.activeProject.targetText.trim().length > 0;

  const loadSampleNow = () =>
    proj.loadSampleProject(qa.resetActiveQa, () => setActiveSection('editor'));

  // Overwrites the active project's texts and termbase, so ask first
  const handleLoadSample = useEventCallback(() => {
    if (hasContent || proj.projectTerms.length > 0) setPendingReset('sample');
    else loadSampleNow();
  });

  // The editor toolbar has its own confirmation; the import / export page does not
  const handleRequestClearAll = useEventCallback(() => {
    if (hasContent) setPendingReset('clear');
    else handleClearAll();
  });

  const closePendingReset = useCallback(() => setPendingReset(null), []);

  const handleClearAll = useCallback(() => {
    proj.resetActiveProject(qa.resetActiveQa);
  }, [proj.resetActiveProject, qa.resetActiveQa]);

  const handleOpenConcordance = useCallback(
    (selectedText: string) => {
      setActiveSection('editor');
      setRightTab('context');
      setIsRightPanelCollapsed(false);
      if (selectedText) tm.setConcordanceQuery(selectedText);
      requestAnimationFrame(() => {
        tm.tmSearchInputRef.current?.focus();
        if (!selectedText) tm.tmSearchInputRef.current?.select();
      });
    },
    [tm.setConcordanceQuery, tm.tmSearchInputRef]
  );

  const lookupPair = { source: proj.sourceLang, target: proj.targetLang };

  const openLookupSources = useEventCallback(
    (sources: WebSource[], query: string) => {
      const urls = sources.flatMap((s) => buildLookupUrl(s, query, lookupPair) ?? []);
      setLookupQuery(null);
      openWebLookup(urls, proj.activeLocalOnly).catch((err: unknown) =>
        showToast(err instanceof Error ? err.message : String(err), 'error')
      );
    }
  );

  const handleWebLookup = useEventCallback((query: string) => {
    if (proj.activeLocalOnly) {
      showToast(NDA_WEB_LOOKUP_MESSAGE, 'error');
      return;
    }
    const usable = usableSources(settings.webLookup, lookupPair);
    if (settings.webLookup.openAllDirectly && cleanLookupQuery(query) && usable.length > 0) {
      openLookupSources(usable, query);
    } else {
      setLookupQuery(query);
    }
  });

  useGlobalEditorShortcuts({
    bindings: settings.shortcutBindings,
    isEditorActive: activeSection === 'editor',
    isModalBlocking:
      pendingReset !== null ||
      proj.pendingPropagation !== null ||
      Boolean(fileImport.pendingTxtImport) ||
      Boolean(fileImport.pendingXlsxImport) ||
      Boolean(fileImport.pendingChoice) ||
      Boolean(fileImport.pendingLanguages) ||
      fileImport.problems.length > 0 ||
      exportFlow.exportProblems.length > 0 ||
      Boolean(exportFlow.pendingReturn) ||
      Boolean(exportFlow.pendingEmptyExport),
    segmentCount: proj.segments.length,
    activeSegment: proj.activeSegment,
    fuzzyMatches: tm.fuzzyMatches,
    onToggleGuide: useCallback(
      () => setActiveSection((prev) => (prev === 'guide' ? 'editor' : 'guide')),
      []
    ),
    onToggleSidebar: useCallback(
      () => setIsSidebarExpanded((prev) => !prev),
      []
    ),
    onRunQa: useCallback(() => {
      void qa.handleRunQa();
    }, [qa.handleRunQa]),
    onOpenConcordance: handleOpenConcordance,
    onWebLookup: handleWebLookup,
    onApplyTmTarget: tm.handleApplyTmTarget,
    onNotify: showToast,
  });

  const hasTargetText =
    proj.activeProject.targetText.trim().length > 0 ||
    proj.segments.some((s) => s.target.trim().length > 0);

  // Build context/key reference records from sibling workspace projects for CAT Grid %103 & %101–102 matching
  const linkedMemoryIds = tm.tmMemories.memoryIds;
  const siblingContextRecords = useMemo<TmContextRecord[]>(() => {
    if (activeSection !== 'analysis') return [];
    const records: TmContextRecord[] = [];
    for (const p of proj.projects) {
      if (p.id === proj.activeProject.id) continue;
      const samePair =
        (p.sourceLang ?? 'EN') === proj.sourceLang &&
        (p.targetLang ?? 'TR') === proj.targetLang;
      if (!samePair) continue;
      // A project of another client is no more visible than its memory
      if (!linkedMemoryIds.includes(mainMemoryId(p))) continue;
      const segs = Array.isArray(p.structuredSegments)
        ? p.structuredSegments
        : buildSegments(p.sourceText, p.targetText, p.segmentationMode);
      records.push(...buildContextRecordsFromSegments(segs));
    }
    return records;
  }, [
    activeSection,
    proj.projects,
    proj.activeProject.id,
    linkedMemoryIds,
    proj.sourceLang,
    proj.targetLang,
  ]);

  return (
    <div
      className="relative min-h-screen bg-canvas text-fg"
      onDragEnter={fileImport.handleDragEnter}
      onDragOver={fileImport.handleDragOver}
      onDragLeave={fileImport.handleDragLeave}
      onDropCapture={fileImport.handleDrop}
    >
      <input
        ref={fileImport.fileImportInputRef}
        type="file"
        multiple
        accept={IMPORT_ACCEPT}
        onChange={fileImport.handleFileInputChange}
        className="hidden"
        aria-label="Çeviri dosyası içe aktar"
      />

      <Header
        projects={proj.projects}
        activeProjectId={proj.activeProject.id}
        onSelectProject={proj.handleSelectProject}
        onCreateProject={proj.handleCreateProject}
        onRenameProject={proj.handleRenameProject}
        onDeleteProject={handleDeleteProject}
        sourceLang={proj.sourceLang}
        targetLang={proj.targetLang}
        onSourceLangChange={proj.handleSourceLangChange}
        onTargetLangChange={proj.handleTargetLangChange}
        onSwapLanguages={proj.handleSwapLanguages}
        aiProvider={settings.aiSettings.provider}
        isAiReady={qa.isActiveProviderReady}
        isAiEnabled={settings.aiSettings.enabled}
        localOnlyPolicy={proj.activeLocalOnly}
        onToggleLocalOnlyPolicy={proj.handleToggleLocalOnlyPolicy}
        isChecking={qa.isAiLoading}
        hasContent={hasContent}
        hasTargetText={hasTargetText}
        hasQaReport={qa.activeQa.hasRunQa}
        importedFormat={
          (isMultiFile ? files.find((f) => f.id === proj.activeFileId) : files[0])?.info.format
        }
        fileCount={isMultiFile ? files.length : undefined}
        onExportAllFiles={() => void exportFlow.handleExportAllFiles()}
        onReturnPackage={
          proj.activeProject.tradosPackage
            ? () => void exportFlow.handleReturnPackage()
            : undefined
        }
        runQaShortcut={settings.shortcutBindings.run_qa}
        onRunQa={() => void qa.handleRunQa()}
        onGeminiButtonClick={qa.handleGeminiButtonClick}
        onCopyTarget={exportFlow.handleCopyTarget}
        onDownloadOriginalFormat={() =>
          void exportFlow.handleDownloadOriginalFormat(proj.activeFileId ?? undefined)
        }
        onDownloadTxt={() => void exportFlow.handleDownloadTxt()}
        onDownloadMarkdown={() => void exportFlow.handleDownloadMarkdown()}
        onDownloadCsv={() => void exportFlow.handleDownloadCsv()}
        onDownloadXml={() => void exportFlow.handleDownloadXml()}
        onDownloadMqmHtml={() => void exportFlow.handleExportMqmHtml()}
      />

      <div className="flex min-h-[calc(100vh-var(--hm-shell-offset))]">
        <Sidebar
          activeSection={activeSection}
          onSelectSection={handleSelectNavSection}
          isExpanded={isSidebarExpanded}
          onToggleExpand={() => setIsSidebarExpanded((prev) => !prev)}
          glossaryCount={proj.glossaryTerms.length}
          tmCount={tm.tmTotalCount}
          liveDocCount={liveDocs.documents.length}
          segmentCount={proj.segments.length}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <main
            className={
              activeSection === 'editor'
                ? 'w-full flex-1 bg-surface'
                : 'w-full flex-1 bg-surface px-6 pb-10 pt-6'
            }
          >
            {activeSection === 'editor' && (
              <div
                className={`grid items-stretch ${
                  isRightPanelCollapsed
                    ? 'grid-cols-1'
                    : 'lg:grid-cols-[minmax(0,1fr)_356px] xl:grid-cols-[minmax(0,1fr)_396px]'
                }`}
              >
                <div className="min-w-0">
                  <SideBySideEditor
                    key={proj.activeProject.id}
                    workMode={workMode}
                    tmPhrases={tm.tmPhrases}
                    segmentImageIds={proj.activeProject.segmentImageIds}
                    onWorkModeChange={proj.handleSetWorkMode}
                    isPreviewOpen={preview.isOpen}
                    onTogglePreview={preview.toggle}
                    files={files}
                    fileSummaries={isMultiFile ? fileSummaries : undefined}
                    activeFileId={proj.activeFileId}
                    onSelectFile={proj.handleSelectFile}
                    onAddFiles={fileImport.triggerAddFiles}
                    allSegments={proj.segments}
                    onFocusSegment={proj.handleFocusSegment}
                    revisionBaselines={proj.activeProject.revisionBaselines}
                    reviewedSegmentIds={proj.activeProject.reviewedSegmentIds}
                    onAcceptChanges={proj.handleAcceptChanges}
                    onRejectChanges={handleRejectChanges}
                    onCommitProofread={(segmentId) =>
                      handleCommitProofread(segmentId, proj.activeProject.id)
                    }
                    segmentationMode={proj.activeProject.segmentationMode}
                    qaEditorSettings={settings.qaEditorSettings}
                    shortcutBindings={settings.shortcutBindings}
                    showInvisibles={settings.showInvisibles}
                    onToggleShowInvisibles={settings.handleToggleShowInvisibles}
                    compactTags={settings.compactTags}
                    onToggleCompactTags={settings.handleToggleCompactTags}
                    defaultMaxChars={proj.activeProject.defaultMaxChars}
                    onSetProjectDefaultMaxChars={
                      proj.handleSetProjectDefaultMaxChars
                    }
                    onSetSegmentMaxChars={proj.handleSetSegmentMaxChars}
                    toneProfile={qa.effectiveToneProfile}
                    onToneProfileChange={proj.handleSetProjectToneProfile}
                    pendingSuggestions={qa.pendingSuggestions}
                    onAcceptPendingSuggestion={qa.handleAcceptPendingSuggestion}
                    onDismissPendingSuggestion={qa.handleDismissPendingSuggestion}
                    annotationMode={annotationMode}
                    onToggleAnnotationMode={() =>
                      setAnnotationMode((prev) => !prev)
                    }
                    errorSpans={viewErrorSpans}
                    onAddErrorSpan={proj.handleAddErrorSpan}
                    onDeleteErrorSpan={proj.handleDeleteErrorSpan}
                    sourceLang={proj.sourceLang}
                    targetLang={proj.targetLang}
                    targetLangIso={getLangIso(proj.targetLang)}
                    segments={proj.viewSegments}
                    glossaryTerms={proj.glossaryTerms}
                    confirmedSegmentIds={proj.activeProject.confirmedSegmentIds}
                    aiTranslatedSegmentIds={
                      proj.activeProject.aiTranslatedSegmentIds ?? {}
                    }
                    propagatedSegmentIds={
                      proj.activeProject.propagatedSegmentIds
                    }
                    translatingSegmentId={qa.translatingSegmentId}
                    batchProgress={qa.batchProgress}
                    onPreTranslateSegment={qa.handlePreTranslateSegmentStable}
                    onPreTranslateEmptySegments={() =>
                      void qa.handlePreTranslateEmptySegments()
                    }
                    onCancelBatchPreTranslate={qa.handleCancelBatchPreTranslate}
                    onToggleConfirmSegment={handleToggleConfirmSegment}
                    onConfirmSegment={handleConfirmSegment}
                    onConfirmSegmentWithoutTm={handleConfirmSegmentWithoutTm}
                    termLists={glossary.editableLists}
                    onAddGlossaryTerm={glossary.addTerm}
                    onSegmentTargetChange={proj.handleSegmentTargetChange}
                    onBulkUpdateTargets={proj.handleBulkUpdateTargets}
                    onToggleLockSegment={proj.handleToggleLockSegment}
                    onSetSegmentComment={proj.handleSetSegmentComment}
                    onSplitSegment={handleSplitSegment}
                    onMergeSegmentWithNext={handleMergeSegmentWithNext}
                    onClearTargets={handleClearTargets}
                    onResetProject={handleClearAll}
                    issues={qa.activeQa.issues}
                    hasRunQa={qa.activeQa.hasRunQa}
                    highlightedSegmentId={proj.highlightedSegmentId}
                    highlightToken={proj.highlightToken}
                    isRightPanelCollapsed={isRightPanelCollapsed}
                    onToggleRightPanel={() =>
                      setIsRightPanelCollapsed((prev) => !prev)
                    }
                    rightPanelBadgeCount={
                      qa.activeQa.hasRunQa
                        ? qa.openQaCount
                        : tm.fuzzyMatches.length > 0
                          ? tm.fuzzyMatches.length
                          : tm.tmCount
                    }
                    layoutEpoch={
                      (isRightPanelCollapsed ? 1 : 0) +
                      (isSidebarExpanded ? 2 : 0)
                    }
                    onSelectSegment={proj.setHighlightedSegmentId}
                    onLoadSample={handleLoadSample}
                    onTriggerFileImport={fileImport.triggerFileImport}
                    onOpenImportView={() => setActiveSection('import-export')}
                    onNotify={showToast}
                  />
                </div>

                {!isRightPanelCollapsed && (
                  <EditorContextPanel
                    activeTab={rightTab}
                    onTabChange={setRightTab}
                    onCollapse={() => setIsRightPanelCollapsed(true)}
                    segments={proj.viewSegments}
                    qaIssues={qa.viewIssues}
                    mqmConfig={proj.activeProject.mqmConfig}
                    onUpdateMqmConfig={proj.handleUpdateMqmConfig}
                    errorSpans={viewErrorSpans}
                    onDeleteErrorSpan={proj.handleDeleteErrorSpan}
                    hasRunQa={qa.activeQa.hasRunQa}
                    openQaCount={qa.openQaCount}
                    isAiLoading={qa.isAiLoading}
                    aiError={qa.activeQa.aiError}
                    aiProvider={settings.aiSettings.provider}
                    localOnlyPolicy={proj.activeLocalOnly}
                    isAiReady={qa.isActiveProviderReady}
                    preTranslate={{
                      isReady: qa.isPreTranslateReady,
                      isBlockedByNda: qa.isPreTranslateBlockedByNda,
                      usesDeepl: qa.usesDeepl,
                    }}
                    isAiEnabled={settings.aiSettings.enabled}
                    highlightedSegmentId={proj.highlightedSegmentId}
                    onSelectIssue={qa.handleSelectIssue}
                    onFocusSegment={proj.handleFocusSegment}
                    onApplyFix={qa.handleApplyFix}
                    onToggleIgnoreIssue={proj.handleToggleIgnoreQaFingerprint}
                    isSpellingEnabled={settings.qaEditorSettings.checkSpelling}
                    onToggleSpelling={handleToggleSpelling}
                    onAddToDictionary={handleAddToDictionary}
                    onExportMqmHtml={(list) =>
                      void exportFlow.handleExportMqmHtml(list)
                    }
                    onExportCsv={(list) =>
                      void exportFlow.handleDownloadCsv(list)
                    }
                    onExportXml={(list) =>
                      void exportFlow.handleDownloadXml(list)
                    }
                    glossaryTerms={proj.glossaryTerms}
                    translatingSegmentId={qa.translatingSegmentId}
                    onPreTranslateSegment={qa.handlePreTranslateSegmentStable}
                    activePendingSuggestion={
                      proj.activeSegment
                        ? (qa.pendingSuggestions[proj.activeSegment.id] ?? null)
                        : null
                    }
                    onAcceptPendingSuggestion={qa.handleAcceptPendingSuggestion}
                    onDismissPendingSuggestion={qa.handleDismissPendingSuggestion}
                    onOpenAiSettings={() => openSettingsAtTab('ai-api')}
                    onEnableAi={() => {
                      settings.handleSaveAiSettings({
                        ...settings.aiSettings,
                        enabled: true,
                      });
                      showToast(
                        settings.aiSettings.provider === 'local'
                          ? 'Yerel LLM denetimi açıldı.'
                          : 'Gemini AI denetimi açıldı.'
                      );
                    }}
                    tmCount={tm.tmCount}
                    tmMemories={{
                      memories: tm.tmMemories.memories,
                      linkedIds: tm.tmMemories.memoryIds,
                      onLink: tm.tmMemories.linkMemories,
                    }}
                    activeSegment={proj.activeSegment}
                    sourceLang={proj.sourceLang}
                    targetLang={proj.targetLang}
                    shortcutBindings={settings.shortcutBindings}
                    fuzzyMatches={tm.fuzzyMatches}
                    isSearchingFuzzy={tm.isSearchingFuzzy}
                    concordanceQuery={tm.concordanceQuery}
                    onConcordanceQueryChange={tm.setConcordanceQuery}
                    concordanceResults={tm.concordanceResults}
                    isSearchingConcordance={tm.isSearchingConcordance}
                    onApplyTmTarget={tm.handleApplyTmTarget}
                    onDeleteTmEntry={(id) => void tm.handleDeleteTmEntry(id)}
                    onImportTmxFile={(file) => void tm.handleImportTmxFile(file)}
                    onExportTmx={() => void tm.handleExportTmx()}
                    segmentImages={
                      imageSegmentId
                        ? {
                            images: imagesOfSegment(proj.activeProject, imageSegmentId),
                            segmentNumbersOf: (imageId) => {
                              const shown = new Set(segmentsOfImage(proj.activeProject, imageId));
                              return proj.segments.filter((s) => shown.has(s.id)).map((s) => s.index);
                            },
                            onAttach: (files) =>
                              void segmentImages.attachFiles(files, imageSegmentId),
                            onDetach: (image) => segmentImages.detach(image, imageSegmentId),
                            onSetSegments: (imageId, numbers) =>
                              segmentImages.setSegments(
                                imageId,
                                numbers.map((n) => proj.segments[n - 1].id)
                              ),
                          }
                        : undefined
                    }
                    liveDocs={liveDocs.hasVisible ? liveDocs : undefined}
                    tmSearchInputRef={tm.tmSearchInputRef}
                  />
                )}
              </div>
            )}

            {activeSection === 'import-export' && (
              <ImportExportView
                sourceText={proj.activeProject.sourceText}
                targetText={proj.activeProject.targetText}
                onSourceChange={(val) =>
                  proj.updateActiveProject((p) => applyRawTextEdit(p, { sourceText: val }))
                }
                onTargetChange={(val) =>
                  proj.updateActiveProject((p) => applyRawTextEdit(p, { targetText: val }))
                }
                segmentationMode={proj.activeProject.segmentationMode}
                onSegmentationModeChange={(mode: SegmentationMode) =>
                  proj.updateActiveProject((p) => applyRawTextEdit(p, { segmentationMode: mode }))
                }
                txtImportMode={fileImport.txtImportMode}
                onTxtImportModeChange={fileImport.setTxtImportMode}
                importedFile={isMultiFile ? undefined : files[0]?.info}
                projectFiles={
                  files.length > 0
                    ? {
                        files: fileSummaries,
                        onAddFiles: fileImport.triggerAddFiles,
                        onOpenFile: (fileId) => {
                          proj.handleSelectFile(isMultiFile ? fileId : null);
                          setActiveSection('editor');
                        },
                        onMoveFile: (fileId, by) =>
                          proj.moveFile(fileId, by, qa.syncQaAfterStructuralChange),
                        onRemoveFile: (fileId) =>
                          proj.removeFile(fileId, qa.syncQaAfterStructuralChange),
                        onExportFile: (fileId) =>
                          void exportFlow.handleDownloadOriginalFormat(fileId),
                        onExportAll: () => void exportFlow.handleExportAllFiles(),
                        tradosPackage: proj.activeProject.tradosPackage,
                        onReturnPackage: () => void exportFlow.handleReturnPackage(),
                      }
                    : undefined
                }
                segmentCount={proj.segments.length}
                hasTargetText={hasTargetText}
                hasQaReport={qa.activeQa.hasRunQa}
                onTriggerFileImport={fileImport.triggerFileImport}
                onLoadSample={handleLoadSample}
                onClearAll={handleRequestClearAll}
                onGoToEditor={() => setActiveSection('editor')}
                onCopyTarget={exportFlow.handleCopyTarget}
                onDownloadOriginalFormat={() =>
                  void exportFlow.handleDownloadOriginalFormat()
                }
                onDownloadTxt={() => void exportFlow.handleDownloadTxt()}
                onDownloadMarkdown={() =>
                  void exportFlow.handleDownloadMarkdown()
                }
                onDownloadCsv={() => void exportFlow.handleDownloadCsv()}
                onDownloadMqmHtml={() => void exportFlow.handleExportMqmHtml()}
              />
            )}

            {activeSection === 'glossary' && (
              <GlossaryView
                key={proj.activeProject.id}
                glossary={glossary}
                sourceLang={proj.sourceLang}
                targetLang={proj.targetLang}
              />
            )}

            {activeSection === 'tm' && (
              <TmManagerView
                tmMemories={tm.tmMemories}
                tmVersion={tm.tmVersion}
                onDeleteTmEntry={(id) => void tm.handleDeleteTmEntry(id)}
                onImportTmxFile={(file, id) => void tm.handleImportTmxFile(file, id)}
                onExportTmx={(id) => void tm.handleExportTmx(id)}
              />
            )}

            {activeSection === 'livedocs' && (
              <LiveDocsView
                liveDocs={liveDocs}
                tmMemories={tm.tmMemories}
                sourceLang={proj.sourceLang}
                targetLang={proj.targetLang}
              />
            )}

            {activeSection === 'analysis' && (
              <AnalysisView
                memoryIds={tm.tmMemories.memoryIds}
                projectName={proj.activeProject.name}
                sourceLang={proj.sourceLang}
                targetLang={proj.targetLang}
                segments={proj.segments}
                tmVersion={tm.tmVersion}
                siblingContextRecords={siblingContextRecords}
                fileLabels={labels}
                onNotify={showToast}
              />
            )}

            {activeSection === 'guide' && (
              <GuideView
                hasActiveSegments={proj.segments.length > 0}
                onBackToEditor={() => setActiveSection('editor')}
                shortcutProfileId={settings.shortcutConfig.profileId}
                shortcutBindings={settings.shortcutBindings}
                hasCustomShortcuts={settings.hasCustomShortcuts}
                onOpenShortcutSettings={() => openSettingsAtTab('shortcuts')}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                backup={backup}
                webLookup={settings.webLookup}
                onSaveWebLookup={settings.handleSaveWebLookup}
                activeTab={settings.settingsTab}
                onTabChange={settings.setSettingsTab}
                aiSettings={settings.aiSettings}
                geminiKeyStatus={settings.geminiKeyStatus}
                localTokenStatus={settings.localTokenStatus}
                deeplKeyStatus={settings.deeplKeyStatus}
                activeProjectLocalOnly={proj.activeLocalOnly}
                activeProjectName={proj.activeProject.name}
                qaEditorSettings={settings.qaEditorSettings}
                globalChecklistRules={settings.globalChecklistRules}
                projectChecklistRules={proj.activeProject.qaChecklistRules ?? []}
                personalDictionary={settings.personalDictionary}
                projectDictionary={proj.activeProject.customDictionary ?? []}
                shortcutConfig={settings.shortcutConfig}
                shortcutBindings={settings.shortcutBindings}
                shortcutConflicts={settings.shortcutConflicts}
                hasCustomShortcuts={settings.hasCustomShortcuts}
                onSaveAiSettings={settings.handleSaveAiSettings}
                onSaveApiKey={settings.handleSaveApiKey}
                onDeleteApiKey={settings.handleDeleteApiKey}
                onSaveQaEditor={settings.handleSaveQaEditorSettings}
                onSaveGlobalChecklistRules={settings.handleSaveGlobalChecklistRules}
                onSaveProjectChecklistRules={proj.handleSaveProjectChecklistRules}
                onSavePersonalDictionary={settings.handleSavePersonalDictionary}
                onSaveProjectDictionary={proj.handleSaveCustomDictionary}
                onSelectShortcutProfile={settings.handleSelectShortcutProfile}
                onUpdateShortcutOverride={settings.handleUpdateShortcutOverride}
                onResetShortcuts={settings.handleResetShortcuts}
                onImportShortcutConfig={settings.handleImportShortcutConfig}
                onNotify={showToast}
              />
            )}
          </main>
        </div>
      </div>

      <StatusBar
        segments={proj.segments}
        confirmedSegmentIds={proj.activeProject.confirmedSegmentIds}
        reviewedSegmentIds={
          isRevision ? (proj.activeProject.reviewedSegmentIds ?? {}) : undefined
        }
        activeSegment={proj.activeSegment}
        defaultMaxChars={proj.activeProject.defaultMaxChars}
        localOnlyPolicy={proj.activeLocalOnly}
        onToggleLocalOnlyPolicy={proj.handleToggleLocalOnlyPolicy}
        shortcutProfileId={settings.shortcutConfig.profileId}
        hasCustomShortcuts={settings.hasCustomShortcuts}
        hasShortcutConflicts={settings.shortcutConflicts.length > 0}
        onOpenShortcutSettings={() => openSettingsAtTab('shortcuts')}
      />

      {fileImport.pendingTxtImport && (
        <TxtImportModal
          fileName={fileImport.pendingTxtImport.file.name}
          paragraphCount={fileImport.pendingTxtImport.paragraphCount}
          sentenceCount={fileImport.pendingTxtImport.sentenceCount}
          initialMode={fileImport.txtImportMode}
          remaining={fileImport.pendingTxtImport.remaining}
          onConfirm={fileImport.handleConfirmTxtImport}
          onCancel={fileImport.cancelTxtImport}
        />
      )}

      {fileImport.pendingXlsxImport && (
        <XlsxImportModal
          key={fileImport.pendingXlsxImport.file.name}
          preview={fileImport.pendingXlsxImport.preview}
          remaining={fileImport.pendingXlsxImport.remaining}
          onConfirm={fileImport.handleConfirmXlsxImport}
          onCancel={fileImport.cancelXlsxImport}
        />
      )}

      {fileImport.pendingChoice && (
        <ImportChoiceDialog
          files={fileImport.pendingChoice}
          onChoose={fileImport.chooseImportMode}
        />
      )}

      <ConfirmDialog
        isOpen={fileImport.pendingLanguages !== null}
        variant="warning"
        title={
          fileImport.pendingLanguages?.pair
            ? 'Dosyanın dili projeden farklı'
            : 'Dosyanın dili desteklenmiyor'
        }
        description={
          <>
            {fileImport.pendingLanguages?.pair && (
              <p>Proje {fileImport.pendingLanguages.pair} dilinde.</p>
            )}
            <ul className="mt-1 list-disc space-y-1 pl-4">
              {fileImport.pendingLanguages?.files.map((f, i) => (
                <li key={i}>
                  {f.fileName}: {f.languages}
                </li>
              ))}
            </ul>
            <p className="mt-1">
              Devam ederseniz çeviriler belleğe projenin dilleriyle kaydedilir; denetim ve AI
              da bu dillere göre çalışır.
            </p>
          </>
        }
        confirmLabel="Yine de devam et"
        onConfirm={() => fileImport.answerLanguages(true)}
        onCancel={() => fileImport.answerLanguages(false)}
      />

      {fileImport.problems.length > 0 && (
        <FileProblemsDialog
          title={`${fileImport.problems.length} dosya açılamadı`}
          problems={fileImport.problems}
          onClose={fileImport.closeProblems}
        />
      )}

      {exportFlow.exportProblems.length > 0 && (
        <FileProblemsDialog
          title="Dışa aktarmada dikkat edilecekler"
          problems={exportFlow.exportProblems}
          onClose={exportFlow.closeExportProblems}
        />
      )}

      <ConfirmDialog
        isOpen={exportFlow.pendingReturn !== null}
        variant="warning"
        title="Dönüş paketi yine de oluşturulsun mu?"
        description={
          <ul className="list-disc space-y-1 pl-4">
            {Boolean(exportFlow.pendingReturn?.empty) && (
              <li>{exportFlow.pendingReturn?.empty} segment çevrilmedi; boş gider.</li>
            )}
            {Boolean(exportFlow.pendingReturn?.unconfirmed) && (
              <li>
                {exportFlow.pendingReturn?.unconfirmed} segment onaylanmadı; Trados’ta
                taslak görünür.
              </li>
            )}
            {Boolean(exportFlow.pendingReturn?.otherFiles) && (
              <li>
                Projeye sonradan eklenen {exportFlow.pendingReturn?.otherFiles} dosya pakete
                girmez.
              </li>
            )}
          </ul>
        }
        confirmLabel="Dönüş paketi oluştur"
        onConfirm={() => void exportFlow.createReturnPackage()}
        onCancel={exportFlow.cancelReturnPackage}
      />

      <PropagationChoiceModal
        request={proj.pendingPropagation}
        confirmsRepeats={settings.qaEditorSettings.autoPropagationConfirm}
        onChoose={proj.resolvePropagation}
      />

      <EmptySegmentsExportModal
        isOpen={Boolean(exportFlow.pendingEmptyExport)}
        emptyCount={exportFlow.pendingEmptyExport?.emptyCount ?? 0}
        totalCount={exportFlow.pendingEmptyExport?.totalCount ?? 0}
        formatLabel={exportFlow.pendingEmptyExport?.formatLabel ?? ''}
        isXliff={exportFlow.pendingEmptyExport?.isXliff ?? false}
        onChoose={exportFlow.handleConfirmEmptyExport}
        onCancel={exportFlow.cancelEmptyExport}
      />

      <ConfirmDialog
        isOpen={pendingReset !== null}
        title={
          pendingReset === 'sample'
            ? 'Örnek proje yüklensin mi?'
            : 'Aktif proje temizlensin mi?'
        }
        description={
          <>
            <strong className="text-fg">{proj.activeProject.name}</strong>{' '}
            {pendingReset === 'sample'
              ? 'projesindeki metinler, çeviriler ve terimce örnek verilerle değiştirilecek.'
              : 'projesindeki tüm kaynak metinler, çeviriler, onaylar ve notlar silinecek.'}{' '}
            Bu işlem geri alınamaz.
          </>
        }
        confirmLabel={pendingReset === 'sample' ? 'Örneği Yükle' : 'Temizle'}
        onCancel={closePendingReset}
        onConfirm={() => {
          const action = pendingReset;
          setPendingReset(null);
          if (action === 'sample') loadSampleNow();
          else if (action === 'clear') handleClearAll();
        }}
      />

      {lookupQuery !== null && (
        <WebLookupDialog
          initialQuery={lookupQuery}
          settings={settings.webLookup}
          pair={lookupPair}
          localOnly={proj.activeLocalOnly}
          onOpen={openLookupSources}
          onOpenSettings={() => {
            setLookupQuery(null);
            openSettingsAtTab('qa-editor');
          }}
          onClose={() => setLookupQuery(null)}
        />
      )}

      <AppOverlays
        dragging={fileImport.dragging}
        toastState={toastState}
        onDismissToast={dismissToast}
      />
    </div>
  );
}
