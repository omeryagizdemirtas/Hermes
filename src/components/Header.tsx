import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCheck2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType2,
  Loader2,
  Lock,
  Play,
  Server,
  Sparkles,
} from 'lucide-react';
import { HermesLogo } from './HermesLogo';
import { ProjectTabs } from './ProjectTabs';
import {
  LANGUAGE_OPTIONS,
  type AiProvider,
  type ImportedFileFormat,
  type LanguageCode,
  type Project,
} from '../types/qa';

interface HeaderProps {
  projects: Project[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onDeleteProject: (projectId: string) => void;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  onSourceLangChange: (lang: LanguageCode) => void;
  onTargetLangChange: (lang: LanguageCode) => void;
  onSwapLanguages: () => void;
  aiProvider: AiProvider;
  isAiReady: boolean;
  isAiEnabled: boolean;
  localOnlyPolicy: boolean;
  onToggleLocalOnlyPolicy: () => void;
  isChecking: boolean;
  hasContent: boolean;
  hasTargetText: boolean;
  hasQaReport: boolean;
  importedFormat?: ImportedFileFormat;
  runQaShortcut?: string;
  onRunQa: () => void;
  onGeminiButtonClick: () => void;
  onCopyTarget: () => Promise<void>;
  onDownloadOriginalFormat: () => void;
  onDownloadTxt: () => void;
  onDownloadMarkdown: () => void;
  onDownloadCsv: () => void;
  onDownloadXml: () => void;
  onDownloadMqmHtml: () => void;
}

const FORMAT_EXT_LABEL: Record<ImportedFileFormat, string> = {
  docx: '.docx',
  xlsx: '.xlsx',
  pptx: '.pptx',
  resx: '.resx',
  txt: '.txt',
  md: '.md',
  srt: '.srt',
  json: '.json',
  yaml: '.yaml',
  po: '.po',
  xliff: '.xliff',
  sdlxliff: '.sdlxliff',
  mqxliff: '.mqxliff',
};

export function Header({
  projects,
  activeProjectId,
  onSelectProject,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  sourceLang,
  targetLang,
  onSourceLangChange,
  onTargetLangChange,
  onSwapLanguages,
  aiProvider,
  isAiReady,
  isAiEnabled,
  localOnlyPolicy,
  onToggleLocalOnlyPolicy,
  isChecking,
  hasContent,
  hasTargetText,
  hasQaReport,
  importedFormat,
  runQaShortcut,
  onRunQa,
  onGeminiButtonClick,
  onCopyTarget,
  onDownloadOriginalFormat,
  onDownloadTxt,
  onDownloadMarkdown,
  onDownloadCsv,
  onDownloadXml,
  onDownloadMqmHtml,
}: HeaderProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [exportOpen]);

  const handleCopy = async () => {
    await onCopyTarget();
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
      setExportOpen(false);
    }, 900);
  };

  return (
    <header className="sticky top-0 z-30 h-[var(--lg-header-height)] border-b border-line-subtle bg-header">
      <div className="flex h-full items-center justify-between gap-2.5 px-3">
        {/* Left: Hermes Brand Lockup + Compact Inline Project Tabs */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex shrink-0 items-baseline gap-1.5">
            <HermesLogo
              variant="horizontal"
              size={18}
              wordmarkAs="h1"
            />
            <span className="hidden text-micro font-normal tabular-nums text-fg-subtle xl:inline">
              v{__APP_VERSION__}
            </span>
          </div>

          <span
            aria-hidden="true"
            className="h-4 w-px shrink-0 bg-line-subtle"
          />

          <ProjectTabs
            projects={projects}
            activeProjectId={activeProjectId}
            onSelectProject={onSelectProject}
            onCreateProject={onCreateProject}
            onRenameProject={onRenameProject}
            onDeleteProject={onDeleteProject}
          />
        </div>

        {/* Center/Right: Language Pair + AI + Export + Primary QA Action */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Active Language Pair Selector */}
          <div
            className="inline-flex h-7 items-center gap-0.5 rounded-control border border-line bg-surface px-1"
            role="group"
            aria-label="Dil çifti seçici"
          >
            <select
              aria-label="Kaynak dil"
              value={sourceLang}
              onChange={(e) =>
                onSourceLangChange(e.target.value as LanguageCode)
              }
              className="cursor-pointer rounded-xs bg-transparent px-1.5 py-0.5 text-ui font-semibold text-fg focus:bg-subtle focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-elevated text-fg">
                  {opt.code}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onSwapLanguages}
              aria-label="Kaynak ve hedef dili değiştir"
              title="Dil yönünü değiştir (Swap)"
              className="ui-transition rounded-xs p-1 text-fg-muted hover:bg-subtle-hover hover:text-accent-fg"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>

            <select
              aria-label="Hedef dil"
              value={targetLang}
              onChange={(e) =>
                onTargetLangChange(e.target.value as LanguageCode)
              }
              className="cursor-pointer rounded-xs bg-transparent px-1.5 py-0.5 text-ui font-semibold text-fg focus:bg-subtle focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-elevated text-fg">
                  {opt.code}
                </option>
              ))}
            </select>
          </div>

          {/* Active Project NDA / Local-Only Semantic Status Toggle */}
          {localOnlyPolicy && (
            <button
              type="button"
              onClick={onToggleLocalOnlyPolicy}
              title="Bu proje NDA / Yalnızca Yerel Modda kilitli — bulut AI istekleri ağ katmanında engellenir. Kilidi kapatmak için tıklayın."
              className="ui-transition inline-flex h-7 items-center gap-1.5 rounded-control border border-warning-border bg-warning-soft px-2 text-ui font-semibold text-warning-fg hover:bg-warning-soft-hover"
            >
              <Lock className="h-3.5 w-3.5 text-warning-icon" />
              <span className="hidden md:inline">NDA: Yalnızca Yerel</span>
              <span className="md:hidden">NDA</span>
            </button>
          )}

          {/* AI Provider Toggle Button (Cloud Gemini or Local LLM) */}
          {(() => {
            const isCloudBlockedByNda =
              localOnlyPolicy && aiProvider === 'gemini';
            const isLocal = aiProvider === 'local';
            const ProviderIcon = isLocal ? Server : Sparkles;
            const buttonLabel = isCloudBlockedByNda
              ? 'Bulut Kilitli (NDA)'
              : isLocal
                ? isAiEnabled
                  ? 'Yerel LLM: Açık'
                  : 'Yerel LLM: Kapalı'
                : !isAiReady
                  ? 'Gemini AI'
                  : isAiEnabled
                    ? 'Gemini AI: Açık'
                    : 'Gemini AI: Kapalı';
            const buttonTitle = isCloudBlockedByNda
              ? 'NDA modu açıkken bulut AI kullanılamaz. Yerel LLM seçmek için tıklayın (AI & API)'
              : isLocal
                ? isAiEnabled
                  ? 'Yerel LLM semantik denetimi açık — kapatmak için tıklayın'
                  : 'Yerel LLM semantik denetimi kapalı — açmak için tıklayın'
                : !isAiReady
                  ? 'OS anahtar kasasına Gemini API anahtarı eklemek için tıklayın (AI & API)'
                  : isAiEnabled
                    ? 'Gemini AI denetimi açık — kapatmak için tıklayın'
                    : 'Gemini AI denetimi kapalı — açmak için tıklayın';

            return (
              <button
                type="button"
                onClick={onGeminiButtonClick}
                aria-pressed={
                  !isCloudBlockedByNda && isAiReady ? isAiEnabled : undefined
                }
                className={`ui-transition inline-flex h-7 items-center gap-1.5 rounded-control border px-2.5 text-ui font-medium whitespace-nowrap ${
                  isCloudBlockedByNda
                    ? 'border-warning-border bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
                    : isAiReady && isAiEnabled
                      ? 'border-success-border bg-success-soft text-success-fg hover:bg-success-soft-hover'
                      : isAiReady && !isAiEnabled
                        ? 'border-warning-border bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
                        : 'border-line bg-surface text-fg-secondary hover:border-line-strong hover:bg-subtle hover:text-fg'
                }`}
                title={buttonTitle}
              >
                {!isCloudBlockedByNda && isAiReady && (
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-xs ${
                      isAiEnabled ? 'bg-success-icon' : 'bg-warning-icon'
                    }`}
                  />
                )}
                <ProviderIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{buttonLabel}</span>
              </button>
            );
          })()}

          {/* Quick Export Dropdown */}
          <div className="relative" ref={exportRef}>
            <button
              type="button"
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              className="ui-transition inline-flex h-7 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-ui font-medium whitespace-nowrap text-fg-secondary hover:border-line-strong hover:bg-subtle hover:text-fg"
            >
              <Download className="h-3.5 w-3.5 text-fg-muted" />
              <span className="hidden sm:inline">Dışa Aktar</span>
              <ChevronDown className="h-3.5 w-3.5 text-fg-muted" />
            </button>

            {exportOpen && (
              <div
                role="menu"
                className="absolute right-0 z-40 mt-1 w-72 overflow-hidden rounded-card border border-line bg-elevated p-1 shadow-popover"
              >
                {importedFormat && (
                  <>
                    <div className="px-2 py-1 text-micro font-semibold tracking-[0.02em] text-fg-muted">
                      Orijinal dosya biçimi
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onDownloadOriginalFormat();
                        setExportOpen(false);
                      }}
                      className="ui-transition flex h-7 w-full items-center gap-2 rounded-control bg-accent-soft px-2 text-left text-ui font-semibold text-accent-fg hover:bg-accent-soft-hover"
                    >
                      <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-accent-icon" />
                      <span>
                        Orijinal Formatında Dışa Aktar (
                        {FORMAT_EXT_LABEL[importedFormat]})
                      </span>
                    </button>
                    <div className="my-1 border-t border-line-subtle" />
                  </>
                )}

                <div className="px-2 py-1 text-micro font-semibold tracking-[0.02em] text-fg-muted">
                  Hedef çeviri
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasTargetText}
                  onClick={() => void handleCopy()}
                  className="ui-transition flex h-7 w-full items-center gap-2 rounded-control px-2 text-left text-ui text-fg-secondary hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-success-icon" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-fg-muted" />
                  )}
                  <span>
                    {copied
                      ? 'Panoya Kopyalandı!'
                      : 'Hedef Çeviriyi Panoya Kopyala'}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasTargetText}
                  onClick={() => {
                    onDownloadTxt();
                    setExportOpen(false);
                  }}
                  className="ui-transition flex h-7 w-full items-center gap-2 rounded-control px-2 text-left text-ui text-fg-secondary hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileText className="h-3.5 w-3.5 text-fg-muted" />
                  <span>Hedef Çeviriyi İndir (.txt)</span>
                </button>

                <div className="my-1 border-t border-line-subtle" />
                <div className="px-2 py-1 text-micro font-semibold tracking-[0.02em] text-fg-muted">
                  QA hata raporu
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadMarkdown();
                    setExportOpen(false);
                  }}
                  className="ui-transition flex h-7 w-full items-center gap-2 rounded-control px-2 text-left text-ui text-fg-secondary hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-fg-muted" />
                  <span>QA Raporunu İndir (.md)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadCsv();
                    setExportOpen(false);
                  }}
                  className="ui-transition flex h-7 w-full items-center gap-2 rounded-control px-2 text-left text-ui text-fg-secondary hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-fg-muted" />
                  <span>QA Raporunu İndir (.csv)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadXml();
                    setExportOpen(false);
                  }}
                  className="ui-transition flex h-7 w-full items-center gap-2 rounded-control px-2 text-left text-ui text-fg-secondary hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileType2 className="h-3.5 w-3.5 text-fg-muted" />
                  <span>QA Raporunu İndir (.xml)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadMqmHtml();
                    setExportOpen(false);
                  }}
                  className="ui-transition flex h-7 w-full items-center gap-2 rounded-control px-2 text-left text-ui text-fg-secondary hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Award className="h-3.5 w-3.5 text-accent-icon" />
                  <span>MQM QA Sertifikası (.html / PDF)</span>
                </button>
              </div>
            )}
          </div>

          {/* Primary Deliberate Cobalt CTA */}
          <button
            type="button"
            onClick={onRunQa}
            disabled={isChecking || !hasContent}
            title={
              runQaShortcut
                ? `QA Denetimini çalıştır (${runQaShortcut})`
                : 'QA Denetimini çalıştır'
            }
            className="ui-transition inline-flex h-7 items-center gap-1.5 rounded-control bg-accent px-3 text-ui font-semibold whitespace-nowrap text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isChecking ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Denetleniyor...</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Denetle</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
