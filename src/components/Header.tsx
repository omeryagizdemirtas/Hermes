import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCheck2,
  FolderDown,
  PackageCheck,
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
  /** Format of the only file, or of the one selected among several. */
  importedFormat?: ImportedFileFormat;
  /** Number of files, when the project has several. */
  fileCount?: number;
  onExportAllFiles: () => void;
  /** Set when the project came from a Trados package. */
  onReturnPackage?: () => void;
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

/** Shows only the code while closed; the open list names the languages. */
function LanguageSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: LanguageCode;
  onChange: (lang: LanguageCode) => void;
}) {
  return (
    <span className="ui-transition relative inline-flex h-7 items-center gap-0.5 rounded-control px-1 text-ui font-medium text-fg hover:bg-subtle-hover has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-icon">
      <span aria-hidden="true">{value}</span>
      <ChevronDown className="h-3 w-3 text-fg-subtle" aria-hidden="true" />
      <select
        aria-label={label}
        title={LANGUAGE_OPTIONS.find((o) => o.code === value)?.label}
        value={value}
        onChange={(e) => onChange(e.target.value as LanguageCode)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {LANGUAGE_OPTIONS.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.label}
          </option>
        ))}
      </select>
    </span>
  );
}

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
  fileCount,
  onExportAllFiles,
  onReturnPackage,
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
    <header className="sticky top-0 z-30 h-[var(--hm-header-height)] border-b border-line-subtle bg-canvas">
      <div className="flex h-full items-center justify-between gap-3 pl-3.5 pr-2">
        <div className="flex h-full min-w-0 flex-1 items-center gap-4">
          <HermesLogo
            variant="horizontal"
            size={16}
            wordmarkAs="h1"
            className="shrink-0"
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

        <div className="flex shrink-0 items-center gap-1">
          {/* Active Language Pair Selector */}
          <div
            className="mr-1 inline-flex h-7 items-center"
            role="group"
            aria-label="Dil çifti seçici"
          >
            <LanguageSelect
              label="Kaynak dil"
              value={sourceLang}
              onChange={onSourceLangChange}
            />

            <button
              type="button"
              onClick={onSwapLanguages}
              aria-label="Kaynak ve hedef dili değiştir"
              title="Dil yönünü değiştir (Swap)"
              className="hm-btn hm-btn-icon hm-btn-sm"
            >
              <ArrowLeftRight aria-hidden="true" />
            </button>

            <LanguageSelect
              label="Hedef dil"
              value={targetLang}
              onChange={onTargetLangChange}
            />
          </div>

          {/* Active Project NDA / Local-Only Semantic Status Toggle */}
          {localOnlyPolicy && (
            <button
              type="button"
              onClick={onToggleLocalOnlyPolicy}
              title="Bu proje NDA / Yalnızca Yerel Modda kilitli — bulut AI istekleri ağ katmanında engellenir. Kilidi kapatmak için tıklayın."
              className="hm-btn bg-warning-soft text-warning-fg hover:bg-warning-soft-hover hover:text-warning-fg"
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
                className={`hm-btn hm-btn-plain ${
                  isCloudBlockedByNda
                    ? 'bg-warning-soft text-warning-fg hover:bg-warning-soft-hover hover:text-warning-fg'
                    : ''
                }`}
                title={buttonTitle}
              >
                <ProviderIcon aria-hidden="true" />
                <span className="hidden sm:inline">{buttonLabel}</span>
                {!isCloudBlockedByNda && isAiReady && (
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full border ${
                      isAiEnabled
                        ? 'border-accent-icon bg-accent-icon'
                        : 'border-line-strong'
                    }`}
                  />
                )}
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
              className="hm-btn"
            >
              <Download aria-hidden="true" />
              <span className="hidden sm:inline">Dışa Aktar</span>
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </button>

            {exportOpen && (
              <div
                role="menu"
                className="hm-menu absolute right-0 z-40 mt-1 w-72"
              >
                {onReturnPackage && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onReturnPackage();
                      setExportOpen(false);
                    }}
                    className="hm-menu-item font-semibold"
                  >
                    <PackageCheck aria-hidden="true" />
                    <span>Trados dönüş paketi oluştur (.sdlrpx)</span>
                  </button>
                )}
                {fileCount && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onExportAllFiles();
                      setExportOpen(false);
                    }}
                    className="hm-menu-item font-semibold"
                  >
                    <FolderDown aria-hidden="true" />
                    <span>Tüm dosyaları dışa aktar ({fileCount})</span>
                  </button>
                )}
                {fileCount && !importedFormat && <div className="hm-menu-sep" />}
                {importedFormat && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onDownloadOriginalFormat();
                        setExportOpen(false);
                      }}
                      className="hm-menu-item font-semibold"
                    >
                      <FileCheck2 aria-hidden="true" />
                      <span>
                        {fileCount
                          ? 'Seçili dosyayı dışa aktar'
                          : 'Orijinal Formatında Dışa Aktar'}{' '}
                        (
                        {FORMAT_EXT_LABEL[importedFormat]})
                      </span>
                    </button>
                    <div className="hm-menu-sep" />
                  </>
                )}

                <div className="hm-menu-label">Hedef çeviri</div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasTargetText}
                  onClick={() => void handleCopy()}
                  className="hm-menu-item"
                >
                  {copied ? (
                    <Check aria-hidden="true" />
                  ) : (
                    <Copy aria-hidden="true" />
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
                  className="hm-menu-item"
                >
                  <FileText aria-hidden="true" />
                  <span>Hedef Çeviriyi İndir (.txt)</span>
                </button>

                <div className="hm-menu-sep" />
                <div className="hm-menu-label">QA hata raporu</div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadMarkdown();
                    setExportOpen(false);
                  }}
                  className="hm-menu-item"
                >
                  <FileCode2 aria-hidden="true" />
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
                  className="hm-menu-item"
                >
                  <FileSpreadsheet aria-hidden="true" />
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
                  className="hm-menu-item"
                >
                  <FileType2 aria-hidden="true" />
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
                  className="hm-menu-item"
                >
                  <Award aria-hidden="true" />
                  <span>MQM QA Sertifikası (.html / PDF)</span>
                </button>
              </div>
            )}
          </div>

          {/* The one primary action in the shell */}
          <button
            type="button"
            onClick={onRunQa}
            disabled={isChecking || !hasContent}
            title={
              runQaShortcut
                ? `QA Denetimini çalıştır (${runQaShortcut})`
                : 'QA Denetimini çalıştır'
            }
            className="hm-btn hm-btn-primary ml-1 px-3"
          >
            {isChecking ? (
              <>
                <Loader2 className="animate-spin" aria-hidden="true" />
                <span>Denetleniyor...</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Denetle</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
