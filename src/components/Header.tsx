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
import {
  LANGUAGE_OPTIONS,
  type AiProvider,
  type ImportedFileFormat,
  type LanguageCode,
} from '../types/qa';

interface HeaderProps {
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
    <header className="sticky top-0 z-30 h-[62px] border-b border-line-subtle bg-header backdrop-blur-md">
      <div className="flex h-full items-center justify-between gap-3 px-5">
        {/* Minimal Brand + Version */}
        <div className="flex items-center gap-2.5">
          <HermesLogo
            variant="horizontal"
            size={28}
            showBadge
            wordmarkAs="h1"
          />
          <span className="rounded-xs border border-line-subtle bg-subtle px-1.5 py-0.5 font-mono text-xs text-fg-muted">
            v{__APP_VERSION__}
          </span>
        </div>

        {/* Focused Top Bar Controls: Language Pair, Gemini AI Toggle, Export, Denetle */}
        <div className="flex items-center gap-2.5">
          {/* Active Language Pair Selector */}
          <div
            className="inline-flex items-center gap-1 rounded-control border border-line bg-surface px-1.5 py-1 shadow-xs"
            role="group"
            aria-label="Dil çifti seçici"
          >
            <select
              aria-label="Kaynak dil"
              value={sourceLang}
              onChange={(e) =>
                onSourceLangChange(e.target.value as LanguageCode)
              }
              className="cursor-pointer rounded-xs bg-transparent px-1.5 py-0.5 text-[13px] font-semibold text-accent-fg focus:bg-subtle focus:outline-none"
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
              className="rounded-xs p-1 text-fg-muted transition hover:bg-subtle-hover hover:text-accent-fg"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>

            <select
              aria-label="Hedef dil"
              value={targetLang}
              onChange={(e) =>
                onTargetLangChange(e.target.value as LanguageCode)
              }
              className="cursor-pointer rounded-xs bg-transparent px-1.5 py-0.5 text-[13px] font-semibold text-success-fg focus:bg-subtle focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-elevated text-fg">
                  {opt.code}
                </option>
              ))}
            </select>
          </div>

          {/* Active Project NDA / Local-Only Lock Badge */}
          {localOnlyPolicy && (
            <button
              type="button"
              onClick={onToggleLocalOnlyPolicy}
              title="Bu proje NDA / Yalnızca Yerel Modda kilitli — bulut AI istekleri ağ katmanında engellenir. Kilidi kapatmak için tıklayın."
              className="inline-flex items-center gap-1.5 rounded-control border border-warning-border bg-warning-soft px-2.5 py-2 text-xs font-semibold text-warning-fg transition hover:bg-warning-soft-hover"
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
                className={`inline-flex items-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-medium transition ${
                  isCloudBlockedByNda
                    ? 'border-warning-border bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
                    : isAiReady && isAiEnabled
                      ? 'border-success-border bg-success-soft text-success-fg hover:bg-success-soft-hover'
                      : isAiReady && !isAiEnabled
                        ? 'border-warning-border bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
                        : 'border-line bg-surface text-fg-secondary hover:border-line-strong hover:bg-subtle'
                }`}
                title={buttonTitle}
              >
                {!isCloudBlockedByNda && isAiReady && (
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isAiEnabled ? 'bg-success-icon' : 'bg-warning-icon'
                    }`}
                  />
                )}
                <ProviderIcon className="h-3.5 w-3.5" />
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
              className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-3 py-2 text-[13px] font-medium text-fg-secondary transition hover:border-line-strong hover:bg-subtle"
            >
              <Download className="h-3.5 w-3.5 text-success-icon" />
              <span className="hidden sm:inline">Dışa Aktar</span>
              <ChevronDown className="h-3.5 w-3.5 text-fg-muted" />
            </button>

            {exportOpen && (
              <div
                role="menu"
                className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-card border border-line bg-elevated p-1.5 shadow-popover"
              >
                {importedFormat && (
                  <>
                    <div className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-cyan-fg">
                      Orijinal Dosya Biçimi
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onDownloadOriginalFormat();
                        setExportOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-control bg-cyan-soft px-2.5 py-2 text-left text-[13px] font-semibold text-cyan-fg transition hover:bg-cyan-soft-hover"
                    >
                      <FileCheck2 className="h-3.5 w-3.5 text-cyan-icon" />
                      <span>
                        Orijinal Formatında Dışa Aktar (
                        {FORMAT_EXT_LABEL[importedFormat]})
                      </span>
                    </button>
                    <div className="my-1.5 border-t border-line-subtle" />
                  </>
                )}

                <div className="px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                  Hedef Çeviri
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasTargetText}
                  onClick={() => void handleCopy()}
                  className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[13px] text-fg-secondary transition hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-success-icon" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-accent-icon" />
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
                  className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[13px] text-fg-secondary transition hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileText className="h-3.5 w-3.5 text-success-icon" />
                  <span>Hedef Çeviriyi İndir (.txt)</span>
                </button>

                <div className="my-1.5 border-t border-line-subtle" />
                <div className="px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
                  QA Hata Raporu
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadMarkdown();
                    setExportOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[13px] text-fg-secondary transition hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-ai-icon" />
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
                  className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[13px] text-fg-secondary transition hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-warning-icon" />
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
                  className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[13px] text-fg-secondary transition hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileType2 className="h-3.5 w-3.5 text-cyan-icon" />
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
                  className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[13px] text-fg-secondary transition hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Award className="h-3.5 w-3.5 text-accent-icon" />
                  <span>MQM QA Sertifikası (.html / PDF)</span>
                </button>
              </div>
            )}
          </div>

          {/* Primary QA CTA */}
          <button
            type="button"
            onClick={onRunQa}
            disabled={isChecking || !hasContent}
            title={
              runQaShortcut
                ? `QA Denetimini çalıştır (${runQaShortcut})`
                : 'QA Denetimini çalıştır'
            }
            className="inline-flex items-center gap-2 rounded-control bg-gradient-to-r from-accent-from to-accent-to px-4 py-2 text-[13px] font-semibold text-on-accent shadow-xs transition hover:from-accent-hover hover:to-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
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
