import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Keyboard,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Repeat2,
  RotateCcw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  useTheme,
  type ThemePreference,
} from '../context/ThemeContext';
import { AVAILABLE_GEMINI_MODELS } from '../engine/geminiQa';
import { invokeLlmTestConnection } from '../services/llmService';
import { isTauriRuntime } from '../services/tmService';
import { HermesLogo } from './HermesLogo';
import { QaChecklistEditor } from './QaChecklistEditor';
import { ShortcutSettingsPanel } from './ShortcutSettingsPanel';
import { SrxSettingsCard } from './SrxSettingsCard';
import {
  AI_TONE_PROFILES,
  DEFAULT_LOCAL_LLM_BASE_URL,
  DEFAULT_QA_EDITOR_SETTINGS,
  LM_STUDIO_BASE_URL,
  type AiProvider,
  type AiSettings,
  type AiSuggestionMode,
  type AiToneProfile,
  type ApiKeyStatus,
  type QaChecklistRule,
  type QaEditorSettings,
  type SettingsTab,
} from '../types/qa';
import type {
  ShortcutActionId,
  ShortcutBindings,
  ShortcutConfig,
  ShortcutConflict,
  ShortcutProfileId,
} from '../utils/shortcutProfiles';

interface SettingsViewProps {
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  aiSettings: AiSettings;
  geminiKeyStatus: ApiKeyStatus;
  localTokenStatus: ApiKeyStatus;
  activeProjectLocalOnly: boolean;
  activeProjectName: string;
  qaEditorSettings: QaEditorSettings;
  globalChecklistRules: QaChecklistRule[];
  projectChecklistRules: QaChecklistRule[];
  shortcutConfig: ShortcutConfig;
  shortcutBindings: ShortcutBindings;
  shortcutConflicts: ShortcutConflict[];
  hasCustomShortcuts: boolean;
  onSaveAiSettings: (next: AiSettings) => void;
  onSaveApiKey: (provider: AiProvider, key: string) => Promise<boolean>;
  onDeleteApiKey: (provider: AiProvider) => Promise<void>;
  onSaveQaEditor: (next: QaEditorSettings) => void;
  onSaveGlobalChecklistRules: (rules: QaChecklistRule[]) => void;
  onSaveProjectChecklistRules: (rules: QaChecklistRule[]) => void;
  onSelectShortcutProfile: (profileId: ShortcutProfileId) => void;
  onUpdateShortcutOverride: (actionId: ShortcutActionId, combo: string) => void;
  onResetShortcuts: () => void;
  onImportShortcutConfig: (config: ShortcutConfig) => void;
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

export function SettingsView({
  activeTab,
  onTabChange,
  aiSettings,
  geminiKeyStatus,
  localTokenStatus,
  activeProjectLocalOnly,
  activeProjectName,
  qaEditorSettings,
  globalChecklistRules,
  projectChecklistRules,
  shortcutConfig,
  shortcutBindings,
  shortcutConflicts,
  hasCustomShortcuts,
  onSaveAiSettings,
  onSaveApiKey,
  onDeleteApiKey,
  onSaveQaEditor,
  onSaveGlobalChecklistRules,
  onSaveProjectChecklistRules,
  onSelectShortcutProfile,
  onUpdateShortcutOverride,
  onResetShortcuts,
  onImportShortcutConfig,
  onNotify,
}: SettingsViewProps) {
  const { themePreference, resolvedTheme, setThemePreference } = useTheme();
  const isDesktop = isTauriRuntime();

  const [provider, setProvider] = useState<AiProvider>(aiSettings.provider);
  const [aiEnabled, setAiEnabled] = useState(aiSettings.enabled);
  const [geminiModel, setGeminiModel] = useState(aiSettings.geminiModel);
  const [localBaseUrl, setLocalBaseUrl] = useState(aiSettings.localBaseUrl);
  const [localModel, setLocalModel] = useState(aiSettings.localModel);
  const [toneProfile, setToneProfile] = useState<AiToneProfile>(
    aiSettings.toneProfile
  );
  const [suggestionMode, setSuggestionMode] = useState<AiSuggestionMode>(
    aiSettings.suggestionMode
  );

  // Transient key entry inputs (cleared immediately once written to OS Keychain)
  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');
  const [isEditingGeminiKey, setIsEditingGeminiKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [isSavingGeminiKey, setIsSavingGeminiKey] = useState(false);

  const [localTokenDraft, setLocalTokenDraft] = useState('');
  const [isEditingLocalToken, setIsEditingLocalToken] = useState(false);
  const [showLocalToken, setShowLocalToken] = useState(false);
  const [isSavingLocalToken, setIsSavingLocalToken] = useState(false);

  // Connection test & discovered local models state
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionResult, setConnectionResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);

  const [qaDraft, setQaDraft] = useState<QaEditorSettings>(qaEditorSettings);

  useEffect(() => {
    setProvider(aiSettings.provider);
    setAiEnabled(aiSettings.enabled);
    setGeminiModel(aiSettings.geminiModel);
    setLocalBaseUrl(aiSettings.localBaseUrl);
    setLocalModel(aiSettings.localModel);
    setToneProfile(aiSettings.toneProfile);
    setSuggestionMode(aiSettings.suggestionMode);
  }, [aiSettings]);

  useEffect(() => {
    setQaDraft(qaEditorSettings);
  }, [qaEditorSettings]);

  const isSelectedProviderReady =
    provider === 'local'
      ? localModel.trim().length > 0
      : geminiKeyStatus.hasKey || geminiKeyDraft.trim().length > 0;

  const handleSaveGeminiKeyNow = async () => {
    const trimmed = geminiKeyDraft.trim();
    if (!trimmed) {
      onNotify('Kaydetmek için geçerli bir Gemini API anahtarı girin.', 'error');
      return;
    }
    setIsSavingGeminiKey(true);
    try {
      const ok = await onSaveApiKey('gemini', trimmed);
      if (ok) {
        setGeminiKeyDraft('');
        setShowGeminiKey(false);
        setIsEditingGeminiKey(false);
        if (!aiEnabled) {
          setAiEnabled(true);
          onSaveAiSettings({
            provider,
            enabled: true,
            geminiModel,
            localBaseUrl: localBaseUrl.trim() || DEFAULT_LOCAL_LLM_BASE_URL,
            localModel: localModel.trim(),
            toneProfile,
            suggestionMode,
          });
        }
      }
    } finally {
      setIsSavingGeminiKey(false);
    }
  };

  const handleDeleteGeminiKeyNow = async () => {
    setIsSavingGeminiKey(true);
    try {
      await onDeleteApiKey('gemini');
      setGeminiKeyDraft('');
      setIsEditingGeminiKey(false);
      if (provider === 'gemini') {
        setAiEnabled(false);
        onSaveAiSettings({
          provider,
          enabled: false,
          geminiModel,
          localBaseUrl: localBaseUrl.trim() || DEFAULT_LOCAL_LLM_BASE_URL,
          localModel: localModel.trim(),
          toneProfile,
          suggestionMode,
        });
      }
    } finally {
      setIsSavingGeminiKey(false);
    }
  };

  const handleSaveLocalTokenNow = async () => {
    const trimmed = localTokenDraft.trim();
    if (!trimmed) {
      onNotify('Kaydetmek için yerel erişim token değeri girin.', 'error');
      return;
    }
    setIsSavingLocalToken(true);
    try {
      const ok = await onSaveApiKey('local', trimmed);
      if (ok) {
        setLocalTokenDraft('');
        setShowLocalToken(false);
        setIsEditingLocalToken(false);
      }
    } finally {
      setIsSavingLocalToken(false);
    }
  };

  const handleDeleteLocalTokenNow = async () => {
    setIsSavingLocalToken(true);
    try {
      await onDeleteApiKey('local');
      setLocalTokenDraft('');
      setIsEditingLocalToken(false);
    } finally {
      setIsSavingLocalToken(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTestingConnection(true);
    setConnectionResult(null);
    try {
      const res = await invokeLlmTestConnection({
        provider,
        model: provider === 'gemini' ? geminiModel : localModel.trim(),
        localBaseUrl:
          provider === 'local'
            ? localBaseUrl.trim() || DEFAULT_LOCAL_LLM_BASE_URL
            : undefined,
        localOnly: activeProjectLocalOnly,
      });
      setConnectionResult({ ok: res.ok, message: res.message });
      if (provider === 'local' && res.models.length > 0) {
        setDiscoveredModels(res.models);
        if (!localModel.trim()) {
          setLocalModel(res.models[0]);
        }
      }
    } catch (err) {
      setConnectionResult({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Bağlantı testi sırasında beklenmeyen bir hata oluştu.',
      });
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    let hasGeminiKeyAfterSave = geminiKeyStatus.hasKey;
    if (geminiKeyDraft.trim()) {
      const saved = await onSaveApiKey('gemini', geminiKeyDraft.trim());
      if (saved) {
        setGeminiKeyDraft('');
        setShowGeminiKey(false);
        setIsEditingGeminiKey(false);
        hasGeminiKeyAfterSave = true;
      }
    }
    if (localTokenDraft.trim()) {
      const saved = await onSaveApiKey('local', localTokenDraft.trim());
      if (saved) {
        setLocalTokenDraft('');
        setShowLocalToken(false);
        setIsEditingLocalToken(false);
      }
    }

    const cleanBaseUrl = localBaseUrl.trim() || DEFAULT_LOCAL_LLM_BASE_URL;
    const cleanLocalModel = localModel.trim();
    const canEnable =
      provider === 'local' ? cleanLocalModel.length > 0 : hasGeminiKeyAfterSave;

    onSaveAiSettings({
      provider,
      enabled: canEnable ? aiEnabled : false,
      geminiModel,
      localBaseUrl: cleanBaseUrl,
      localModel: cleanLocalModel,
      toneProfile,
      suggestionMode,
    });
    onSaveQaEditor({
      ...qaDraft,
      minLengthRatioPct: Math.max(10, Math.min(95, qaDraft.minLengthRatioPct)),
      maxLengthRatioPct: Math.max(110, Math.min(500, qaDraft.maxLengthRatioPct)),
      maxSubtitleCps: Math.max(5, Math.min(50, qaDraft.maxSubtitleCps)),
      maxSubtitleLineLength: Math.max(
        20,
        Math.min(100, qaDraft.maxSubtitleLineLength)
      ),
    });
    onNotify('Ayarlar kaydedildi.');
  };

  const themeOptions: Array<{
    id: ThemePreference;
    label: string;
    description: string;
    icon: typeof Sun;
  }> = [
    {
      id: 'light',
      label: 'Açık',
      description: 'Ferah, sade beyaz arayüz',
      icon: Sun,
    },
    {
      id: 'dark',
      label: 'Koyu',
      description: 'Klasik siyah / koyu arayüz',
      icon: Moon,
    },
    {
      id: 'system',
      label: 'Sistem',
      description: `İşletim sistemi (${resolvedTheme === 'dark' ? 'şu an Koyu' : 'şu an Açık'})`,
      icon: Monitor,
    },
  ];

  return (
    <div
      className={`mx-auto space-y-5 ${
        activeTab === 'shortcuts' ? 'max-w-4xl' : 'max-w-3xl'
      }`}
    >
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-card bg-accent-soft text-accent-icon">
          {activeTab === 'qa-editor' ? (
            <SlidersHorizontal className="h-5 w-5" />
          ) : activeTab === 'shortcuts' ? (
            <Keyboard className="h-5 w-5" />
          ) : (
            <Sparkles className="h-5 w-5" />
          )}
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold text-fg">
            Uygulama Ayarları
          </h2>
          <p className="text-[13px] text-fg-muted">
            Hermes görünüm teması, QA eşikleri, Trados/memoQ klavye kısayol
            profilleri ve AI yapılandırması
          </p>
        </div>
      </div>

      {/* Tabbed Container */}
      <div className="overflow-hidden rounded-modal border border-line-subtle bg-surface shadow-card">
        <div
          className="grid grid-cols-3 gap-1 border-b border-line-subtle bg-subtle p-1.5"
          role="tablist"
          aria-label="Ayar sekmeleri"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'qa-editor'}
            onClick={() => onTabChange('qa-editor')}
            className={`flex items-center justify-center gap-2 rounded-control px-3 py-2.5 text-[13px] font-semibold transition ${
              activeTab === 'qa-editor'
                ? 'bg-surface text-fg shadow-xs ring-1 ring-line'
                : 'text-fg-muted hover:text-fg'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-accent-icon" />
            <span>QA &amp; Editör</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'shortcuts'}
            onClick={() => onTabChange('shortcuts')}
            className={`flex items-center justify-center gap-2 rounded-control px-3 py-2.5 text-[13px] font-semibold transition ${
              activeTab === 'shortcuts'
                ? 'bg-surface text-fg shadow-xs ring-1 ring-line'
                : 'text-fg-muted hover:text-fg'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5 text-accent-icon" />
            <span>Klavye Kısayolları</span>
            {shortcutConflicts.length > 0 && (
              <span
                className="h-2 w-2 rounded-full bg-danger-icon"
                title={`${shortcutConflicts.length} kısayol çakışması`}
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ai-api'}
            onClick={() => onTabChange('ai-api')}
            className={`flex items-center justify-center gap-2 rounded-control px-3 py-2.5 text-[13px] font-semibold transition ${
              activeTab === 'ai-api'
                ? 'bg-surface text-fg shadow-xs ring-1 ring-line'
                : 'text-fg-muted hover:text-fg'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-success-icon" />
            <span>AI &amp; API</span>
            {isSelectedProviderReady && (
              <span
                className={`h-2 w-2 rounded-full ${
                  aiEnabled ? 'bg-success-icon' : 'bg-warning-icon'
                }`}
              />
            )}
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-4 p-5">
            {activeTab === 'qa-editor' ? (
              <>
                {/* Appearance / Theme Selector (applies immediately) */}
                <div className="rounded-card border border-line-subtle bg-subtle p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Palette className="h-4 w-4 text-accent-icon" />
                      <span className="font-heading text-sm font-semibold text-fg">
                        Görünüm / Tema
                      </span>
                    </div>
                    <span className="text-xs text-fg-subtle">
                      Anında uygulanır ve otomatik kaydedilir
                    </span>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Görünüm teması"
                    className="grid gap-2.5 sm:grid-cols-3"
                  >
                    {themeOptions.map((opt) => {
                      const Icon = opt.icon;
                      const isSelected = themePreference === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => setThemePreference(opt.id)}
                          className={`flex items-start justify-between gap-2 rounded-control border p-3 text-left transition ${
                            isSelected
                              ? 'border-accent bg-accent-soft text-fg ring-1 ring-accent-border'
                              : 'border-line-subtle bg-surface text-fg-secondary hover:border-line hover:bg-subtle-hover'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <span
                              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-badge border ${
                                isSelected
                                  ? 'border-accent-border bg-surface text-accent-icon'
                                  : 'border-line-subtle bg-subtle text-fg-muted'
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                            <div>
                              <span className="block text-[13px] font-semibold text-fg">
                                {opt.label}
                              </span>
                              <span className="mt-0.5 block text-xs leading-snug text-fg-muted">
                                {opt.description}
                              </span>
                            </div>
                          </div>
                          {isSelected && (
                            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-xs bg-accent text-on-accent">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-card border border-line-subtle bg-subtle p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="font-heading text-sm font-semibold text-fg">
                      Kural Tabanlı (Deterministik) QA Kontrolleri
                    </span>
                    <button
                      type="button"
                      onClick={() => setQaDraft(DEFAULT_QA_EDITOR_SETTINGS)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-fg-muted transition hover:text-accent-fg"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Varsayılanlara Sıfırla
                    </button>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(
                      [
                        {
                          key: 'checkNumbersAndDates',
                          label: 'Sayı ve Tarih Uyuşmazlığı',
                        },
                        {
                          key: 'checkLengthAnomaly',
                          label: 'Uzunluk Anomalisi',
                        },
                        {
                          key: 'checkGlossary',
                          label: 'Terimce (TR Kök/Ek) & Yasaklı Terim',
                        },
                        {
                          key: 'checkTags',
                          label: 'Etiket (Tag) & Yer Tutucu Uyuşmazlığı',
                        },
                        {
                          key: 'checkInconsistency',
                          label: 'Çift Yönlü Tutarsızlık (Xbench)',
                        },
                        {
                          key: 'checkUrlsAndEmails',
                          label: 'URL ve E-posta Uyuşmazlığı',
                        },
                        {
                          key: 'checkAlphanumericCodes',
                          label: 'Alfasayısal Kodlar (ERR-404, SKU92A)',
                        },
                        {
                          key: 'checkUnpairedBrackets',
                          label: 'Eşleşmemiş Parantezler ((), [], {})',
                        },
                        {
                          key: 'checkUnpairedQuotes',
                          label: 'Eşleşmemiş Tırnaklar ("", \'\', «»)',
                        },
                        {
                          key: 'checkRepeatedWords',
                          label: 'Ardışık Tekrarlanan Kelimeler (ve ve)',
                        },
                        {
                          key: 'checkWhitespaceAndUnicode',
                          label: 'Çift Boşluk / Baş-Son Boşluk / Gizli Unicode',
                        },
                        {
                          key: 'checkChecklist',
                          label: 'Özel Kontrol Listesi (Genel + Proje)',
                        },
                        {
                          key: 'checkIdenticalSourceTarget',
                          label: 'Kaynakla Birebir Aynı Hedef (opsiyonel)',
                        },
                        {
                          key: 'checkCamelCase',
                          label: 'Karşılıksız CamelCase Sözcükler (opsiyonel)',
                        },
                        {
                          key: 'checkAllCaps',
                          label: 'Karşılıksız TÜMÜ BÜYÜK HARF (opsiyonel)',
                        },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-center gap-2.5 rounded-control border border-line-subtle bg-surface px-3 py-2.5 text-[13px] text-fg transition hover:border-line"
                      >
                        <input
                          type="checkbox"
                          checked={qaDraft[item.key]}
                          onChange={(e) =>
                            setQaDraft((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 rounded-xs border-line bg-input accent-accent"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* v1.5.0 — Personal & Project Custom QA Checklist (Xbench #17) */}
                <QaChecklistEditor
                  globalRules={globalChecklistRules}
                  projectRules={projectChecklistRules}
                  activeProjectName={activeProjectName}
                  onSaveGlobalRules={onSaveGlobalChecklistRules}
                  onSaveProjectRules={onSaveProjectChecklistRules}
                  onNotify={onNotify}
                />

                <div className="grid gap-3.5 rounded-card border border-line-subtle bg-subtle p-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="setting-min-len"
                      className="mb-1 block text-xs font-medium text-fg-secondary"
                    >
                      Uzunluk Alt Sınırı (%)
                    </label>
                    <input
                      id="setting-min-len"
                      type="number"
                      min={10}
                      max={95}
                      value={qaDraft.minLengthRatioPct}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          minLengthRatioPct: Number(e.target.value) || 45,
                        }))
                      }
                      className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-len"
                      className="mb-1 block text-xs font-medium text-fg-secondary"
                    >
                      Uzunluk Üst Sınırı (%)
                    </label>
                    <input
                      id="setting-max-len"
                      type="number"
                      min={110}
                      max={500}
                      value={qaDraft.maxLengthRatioPct}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          maxLengthRatioPct: Number(e.target.value) || 185,
                        }))
                      }
                      className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-cps"
                      className="mb-1 block text-xs font-medium text-fg-secondary"
                    >
                      Altyazı Maks. Okuma Hızı (CPS)
                    </label>
                    <input
                      id="setting-max-cps"
                      type="number"
                      min={5}
                      max={50}
                      value={qaDraft.maxSubtitleCps}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          maxSubtitleCps: Number(e.target.value) || 20,
                        }))
                      }
                      className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-line"
                      className="mb-1 block text-xs font-medium text-fg-secondary"
                    >
                      Altyazı Maks. Satır Uzunluğu (krk)
                    </label>
                    <input
                      id="setting-max-line"
                      type="number"
                      min={20}
                      max={100}
                      value={qaDraft.maxSubtitleLineLength}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          maxSubtitleLineLength: Number(e.target.value) || 42,
                        }))
                      }
                      className="w-full rounded-control border border-line bg-input px-3 py-2 text-[13px] tabular-nums text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                    />
                  </div>
                </div>

                <div className="rounded-card border border-line-subtle bg-subtle p-4">
                  <label className="flex cursor-pointer items-center justify-between gap-3 text-[13px] text-fg">
                    <div>
                      <span className="font-semibold">
                        Onaylanan segmentleri otomatik TM&apos;ye kaydet
                      </span>
                      <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                        Segment <code>Ctrl+Enter</code> veya onay butonuyla
                        onaylandığında yerel Çeviri Belleğine otomatik kaydedilir.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={qaDraft.autoSaveToTmOnConfirm}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          autoSaveToTmOnConfirm: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 shrink-0 rounded-xs border-line bg-input accent-success-solid"
                    />
                  </label>
                </div>

                {/* v1.1.0 — Auto-Propagation */}
                <div className="rounded-card border border-line-subtle bg-subtle p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Repeat2 className="h-4 w-4 text-accent-icon" />
                    <span className="font-heading text-sm font-semibold text-fg">
                      Tekrar Eden Segmentler
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {(
                      [
                        {
                          key: 'autoPropagation',
                          label: 'Otomatik Yayılım (Auto-Propagation)',
                          description:
                            'Bir segment onaylandığında, birebir aynı kaynak metne sahip kilitsiz tekrarların hedefi bu çeviriyle otomatik doldurulur.',
                          dependsOnMain: false,
                        },
                        {
                          key: 'autoPropagationOverwriteConfirmed',
                          label: 'Onaylı segmentlerin üzerine yaz',
                          description:
                            'Kapalıyken yalnızca boş veya taslak (onaylanmamış) tekrarlara yayılır; onaylı tekrarlar korunur.',
                          dependsOnMain: true,
                        },
                        {
                          key: 'autoPropagationConfirm',
                          label: 'Yayılan segmentleri de onayla',
                          description:
                            'Kapalıyken yayılan tekrarlar inceleme için Taslak olarak işaretlenir; açıkken doğrudan Onaylandı durumuna alınır.',
                          dependsOnMain: true,
                        },
                      ] as const
                    ).map((item) => {
                      const disabled =
                        item.dependsOnMain && !qaDraft.autoPropagation;
                      const checked = qaDraft[item.key];
                      return (
                        <div
                          key={item.key}
                          className={`flex items-center justify-between gap-3 rounded-control border border-line-subtle bg-surface px-3.5 py-2.5 transition ${
                            item.dependsOnMain ? 'ml-4' : ''
                          } ${disabled ? 'opacity-45' : ''}`}
                        >
                          <div>
                            <span className="text-[13px] font-semibold text-fg">
                              {item.label}
                            </span>
                            <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                              {item.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={checked}
                            aria-label={item.label}
                            disabled={disabled}
                            onClick={() =>
                              setQaDraft((prev) => ({
                                ...prev,
                                [item.key]: !prev[item.key],
                              }))
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-control border transition disabled:cursor-not-allowed ${
                              checked
                                ? 'border-accent bg-accent'
                                : 'border-line bg-muted'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-xs bg-on-accent shadow-xs transition ${
                                checked ? 'translate-x-5.5' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* v1.1.0 Faz 2 — AutoSuggest */}
                <div className="rounded-card border border-line-subtle bg-subtle p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[13px] font-semibold text-fg">
                        Otomatik Tamamlama (AutoSuggest)
                      </span>
                      <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                        Yazarken terimce karşılıklarını, kaynak etiketlerini ve
                        sayı/bağlantı yer tutucularını imleç altında önerir (
                        <code>Ctrl+Space</code> ile manuel açılabilir,{' '}
                        <code>Tab</code> / <code>Enter</code> ile eklenir).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={qaDraft.autoSuggestEnabled}
                      aria-label="Otomatik Tamamlama (AutoSuggest)"
                      onClick={() =>
                        setQaDraft((prev) => ({
                          ...prev,
                          autoSuggestEnabled: !prev.autoSuggestEnabled,
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-control border transition ${
                        qaDraft.autoSuggestEnabled
                          ? 'border-accent bg-accent'
                          : 'border-line bg-muted'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-xs bg-on-accent shadow-xs transition ${
                          qaDraft.autoSuggestEnabled
                            ? 'translate-x-5.5'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* v1.2 — Browser Spellcheck (default OFF) */}
                <div className="rounded-card border border-line-subtle bg-subtle p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-fg">
                          Tarayıcı Yazım Denetimi (Spellcheck)
                        </span>
                        <span className="text-xs text-fg-subtle">
                          Anında uygulanır
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                        Varsayılan olarak kapalıdır (yabancı hedef dillerde
                        yanlış kırmızı alt çizgileri önler). Açıldığında hedef
                        dil koduyla birlikte etkinleşir.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={qaDraft.spellCheckEnabled}
                      aria-label="Tarayıcı Yazım Denetimi (Spellcheck)"
                      onClick={() => {
                        const next = !qaDraft.spellCheckEnabled;
                        const updated: QaEditorSettings = {
                          ...qaDraft,
                          spellCheckEnabled: next,
                        };
                        setQaDraft(updated);
                        onSaveQaEditor(updated);
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-control border transition ${
                        qaDraft.spellCheckEnabled
                          ? 'border-accent bg-accent'
                          : 'border-line bg-muted'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-xs bg-on-accent shadow-xs transition ${
                          qaDraft.spellCheckEnabled
                            ? 'translate-x-5.5'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* v1.6.0 Faz 4B — SRX 2.0 Segmentation Engine */}
                <SrxSettingsCard onNotify={onNotify} />
              </>
            ) : activeTab === 'shortcuts' ? (
              <ShortcutSettingsPanel
                config={shortcutConfig}
                bindings={shortcutBindings}
                conflicts={shortcutConflicts}
                hasCustomOverrides={hasCustomShortcuts}
                onSelectProfile={onSelectShortcutProfile}
                onUpdateOverride={onUpdateShortcutOverride}
                onResetOverrides={onResetShortcuts}
                onImportConfig={onImportShortcutConfig}
                onNotify={onNotify}
              />
            ) : (
              <>
                {!isDesktop && (
                  <div className="flex items-start gap-2.5 rounded-card border border-warning-border bg-warning-soft p-3.5 text-xs leading-relaxed text-warning-fg">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning-icon" />
                    <span>
                      Tarayıcı önizleme modundasınız. OS anahtar kasası ve Rust
                      üzerinden yürütülen Gemini / Yerel LLM çağrıları yalnızca{' '}
                      <strong>Hermes masaüstü (Tauri)</strong> uygulamasında
                      etkindir.
                    </span>
                  </div>
                )}

                {/* AI Provider Selector: Gemini (Cloud) vs Local LLM (Ollama / LM Studio) */}
                <div className="rounded-card border border-line-subtle bg-subtle p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-heading text-sm font-semibold text-fg">
                      AI Sağlayıcı
                    </span>
                    {activeProjectLocalOnly && (
                      <span className="inline-flex items-center gap-1 rounded-badge border border-warning-border bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-fg">
                        <Lock className="h-3 w-3 text-warning-icon" />
                        Aktif proje NDA / Yerel Modda
                      </span>
                    )}
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="AI sağlayıcı seçimi"
                    className="grid gap-2.5 sm:grid-cols-2"
                  >
                    {(
                      [
                        {
                          id: 'gemini' as const,
                          label: 'Gemini (Bulut)',
                          description:
                            'Google Gemini API — anahtar OS kasasında saklanır, bulut bağlantısı gerekir.',
                          icon: Cloud,
                        },
                        {
                          id: 'local' as const,
                          label: 'Yerel LLM (Ollama / LM Studio)',
                          description:
                            '%100 çevrimdışı, NDA uyumlu OpenAI-uyumlu yerel sunucu (localhost).',
                          icon: Server,
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const isSelected = provider === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => {
                            setProvider(opt.id);
                            setConnectionResult(null);
                          }}
                          className={`flex items-start justify-between gap-2 rounded-control border p-3 text-left transition ${
                            isSelected
                              ? 'border-accent bg-accent-soft text-fg ring-1 ring-accent-border'
                              : 'border-line-subtle bg-surface text-fg-secondary hover:border-line hover:bg-subtle-hover'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <span
                              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-badge border ${
                                isSelected
                                  ? 'border-accent-border bg-surface text-accent-icon'
                                  : 'border-line-subtle bg-subtle text-fg-muted'
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                            <div>
                              <span className="block text-[13px] font-semibold text-fg">
                                {opt.label}
                              </span>
                              <span className="mt-0.5 block text-xs leading-snug text-fg-muted">
                                {opt.description}
                              </span>
                            </div>
                          </div>
                          {isSelected && (
                            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-xs bg-accent text-on-accent">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Semantic AI Enable Switch */}
                <div className="flex items-center justify-between gap-3 rounded-card border border-line-subtle bg-subtle p-4">
                  <div>
                    <p className="text-[13px] font-semibold text-fg">
                      {provider === 'local'
                        ? 'Yerel LLM Semantik Denetimi'
                        : 'Gemini Yapay Zekâ Denetimi'}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                      Sağlayıcı hazır olduğunda üst çubuktaki AI butonundan da
                      doğrudan açıp kapatabilirsiniz.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiEnabled}
                    disabled={!isSelectedProviderReady}
                    onClick={() => setAiEnabled((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-control border transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      aiEnabled
                        ? 'border-success-solid bg-success-solid'
                        : 'border-line bg-muted'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-xs bg-on-accent shadow-xs transition ${
                        aiEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                {provider === 'gemini' ? (
                  <>
                    {/* Gemini OS Keychain Secret Management */}
                    <div className="rounded-card border border-line-subtle bg-subtle p-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="gemini-api-key"
                          className="flex items-center gap-1.5 text-[13px] font-semibold text-fg"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-accent-icon" />
                          Gemini API Anahtarı (OS Kasası)
                        </label>
                        {geminiKeyStatus.hasKey && (
                          <span className="inline-flex items-center gap-1 rounded-badge border border-success-border bg-success-soft px-2 py-0.5 text-xs font-semibold text-success-fg">
                            <ShieldCheck className="h-3.5 w-3.5 text-success-icon" />
                            OS Kasasında Kayıtlı
                            {geminiKeyStatus.maskedHint && (
                              <span className="ml-0.5 font-mono text-[11px] opacity-85">
                                ({geminiKeyStatus.maskedHint})
                              </span>
                            )}
                          </span>
                        )}
                      </div>

                      {geminiKeyStatus.hasKey && !isEditingGeminiKey ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line-subtle bg-surface px-3 py-2.5">
                          <span className="text-xs text-fg-secondary">
                            Anahtar işletim sistemi kasasında şifreli tutulur;
                            önyüzde düz metin olarak gösterilmez.
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingGeminiKey}
                              onClick={() => {
                                setIsEditingGeminiKey(true);
                                setGeminiKeyDraft('');
                              }}
                              className="rounded-control border border-line bg-subtle px-2.5 py-1.5 text-xs font-medium text-fg transition hover:border-accent-border hover:bg-accent-soft hover:text-accent-fg"
                            >
                              Değiştir
                            </button>
                            <button
                              type="button"
                              disabled={isSavingGeminiKey}
                              onClick={() => void handleDeleteGeminiKeyNow()}
                              className="inline-flex items-center gap-1 rounded-control border border-danger-border bg-danger-soft px-2.5 py-1.5 text-xs font-medium text-danger-fg transition hover:bg-danger-soft-hover"
                            >
                              <Trash2 className="h-3 w-3" />
                              Sil
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex-1">
                              <input
                                id="gemini-api-key"
                                type={showGeminiKey ? 'text' : 'password'}
                                value={geminiKeyDraft}
                                onChange={(e) =>
                                  setGeminiKeyDraft(e.target.value)
                                }
                                placeholder="AIzaSy..."
                                autoComplete="off"
                                className="w-full rounded-control border border-line bg-input py-2 pl-3 pr-10 font-mono text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                              />
                              <button
                                type="button"
                                onClick={() => setShowGeminiKey((v) => !v)}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-xs p-1 text-fg-muted hover:text-fg"
                                aria-label={
                                  showGeminiKey
                                    ? 'Anahtarı gizle'
                                    : 'Anahtarı göster'
                                }
                              >
                                {showGeminiKey ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={
                                isSavingGeminiKey || !geminiKeyDraft.trim()
                              }
                              onClick={() => void handleSaveGeminiKeyNow()}
                              className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3 py-2 text-xs font-semibold text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {isSavingGeminiKey ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Lock className="h-3.5 w-3.5" />
                              )}
                              Kasaya Kaydet
                            </button>
                            {isEditingGeminiKey && (
                              <button
                                type="button"
                                onClick={() => {
                                  setIsEditingGeminiKey(false);
                                  setGeminiKeyDraft('');
                                }}
                                className="rounded-control border border-line bg-surface px-2.5 py-2 text-xs font-medium text-fg-secondary transition hover:bg-subtle-hover"
                              >
                                İptal
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <p className="mt-2.5 flex items-start gap-1.5 text-xs leading-relaxed text-fg-muted">
                        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-icon" />
                        <span>
                          API anahtarınız işletim sistemi anahtar kasasında
                          (Windows Credential Manager / macOS Keychain / Linux
                          Secret Service) saklanır ve yalnızca Rust arka ucundan
                          Google Gemini API&apos;sine iletilir.
                        </span>
                      </p>
                    </div>

                    {/* Gemini Model & Connection Test */}
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                      <div>
                        <label
                          htmlFor="gemini-model"
                          className="mb-1.5 block text-[13px] font-medium text-fg"
                        >
                          Gemini Modeli
                        </label>
                        <select
                          id="gemini-model"
                          value={geminiModel}
                          onChange={(e) => setGeminiModel(e.target.value)}
                          className="w-full rounded-control border border-line bg-input px-3 py-2.5 text-[13px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                        >
                          {AVAILABLE_GEMINI_MODELS.map((m) => (
                            <option
                              key={m.id}
                              value={m.id}
                              className="bg-elevated text-fg"
                            >
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={isTestingConnection || !geminiKeyStatus.hasKey}
                        onClick={() => void handleTestConnection()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-control border border-line bg-surface px-3.5 py-2.5 text-[13px] font-medium text-fg transition hover:border-accent-border hover:bg-accent-soft hover:text-accent-fg disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {isTestingConnection ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Bağlantıyı Test Et
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Local LLM (Ollama / LM Studio / OpenAI-compatible) Configuration */}
                    <div className="space-y-3.5 rounded-card border border-line-subtle bg-subtle p-4">
                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="local-llm-url"
                            className="text-[13px] font-semibold text-fg"
                          >
                            Sunucu Adresi (OpenAI-Uyumlu Base URL)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setLocalBaseUrl(DEFAULT_LOCAL_LLM_BASE_URL)
                              }
                              className={`rounded-badge border px-2 py-0.5 text-xs font-medium transition ${
                                localBaseUrl.trim() ===
                                DEFAULT_LOCAL_LLM_BASE_URL
                                  ? 'border-accent-border bg-accent-soft text-accent-fg'
                                  : 'border-line bg-surface text-fg-muted hover:text-fg'
                              }`}
                            >
                              Ollama (11434)
                            </button>
                            <button
                              type="button"
                              onClick={() => setLocalBaseUrl(LM_STUDIO_BASE_URL)}
                              className={`rounded-badge border px-2 py-0.5 text-xs font-medium transition ${
                                localBaseUrl.trim() === LM_STUDIO_BASE_URL
                                  ? 'border-accent-border bg-accent-soft text-accent-fg'
                                  : 'border-line bg-surface text-fg-muted hover:text-fg'
                              }`}
                            >
                              LM Studio (1234)
                            </button>
                          </div>
                        </div>
                        <input
                          id="local-llm-url"
                          type="url"
                          value={localBaseUrl}
                          onChange={(e) => setLocalBaseUrl(e.target.value)}
                          placeholder="http://localhost:11434/v1"
                          className="w-full rounded-control border border-line bg-input px-3 py-2 font-mono text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="local-llm-model"
                          className="mb-1.5 block text-[13px] font-semibold text-fg"
                        >
                          Model Adı
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            id="local-llm-model"
                            type="text"
                            value={localModel}
                            onChange={(e) => setLocalModel(e.target.value)}
                            placeholder="qwen3:14b, gemma3:12b..."
                            className="min-w-[200px] flex-1 rounded-control border border-line bg-input px-3 py-2 font-mono text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                          />
                          <button
                            type="button"
                            disabled={isTestingConnection}
                            onClick={() => void handleTestConnection()}
                            className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-3 py-2 text-xs font-semibold text-accent-fg transition hover:bg-accent-soft-hover disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {isTestingConnection ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            Modelleri Getir / Bağlantıyı Test Et
                          </button>
                        </div>

                        {discoveredModels.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span className="text-xs text-fg-muted">
                              Bulunan modeller:
                            </span>
                            {discoveredModels.map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setLocalModel(m)}
                                className={`rounded-badge border px-2 py-0.5 font-mono text-xs transition ${
                                  localModel.trim() === m
                                    ? 'border-accent bg-accent text-on-accent'
                                    : 'border-line bg-surface text-fg-secondary hover:border-accent-border hover:bg-accent-soft hover:text-accent-fg'
                                }`}
                              >
                                {m}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Optional Local Bearer Token (OS Keychain) */}
                      <div className="border-t border-line-subtle pt-3">
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="local-llm-token"
                            className="flex items-center gap-1.5 text-xs font-semibold text-fg-secondary"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-fg-muted" />
                            İsteğe Bağlı Yerel Erişim Token&apos;ı (OS Kasası)
                          </label>
                          {localTokenStatus.hasKey && (
                            <span className="inline-flex items-center gap-1 rounded-badge border border-success-border bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success-fg">
                              <ShieldCheck className="h-3 w-3 text-success-icon" />
                              Kayıtlı{' '}
                              {localTokenStatus.maskedHint
                                ? `(${localTokenStatus.maskedHint})`
                                : ''}
                            </span>
                          )}
                        </div>

                        {localTokenStatus.hasKey && !isEditingLocalToken ? (
                          <div className="flex items-center justify-between gap-2 rounded-control border border-line-subtle bg-surface px-3 py-2 text-xs text-fg-muted">
                            <span>Yerel Bearer token OS kasasında saklanıyor.</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isSavingLocalToken}
                                onClick={() => setIsEditingLocalToken(true)}
                                className="rounded-xs border border-line bg-subtle px-2 py-1 text-xs font-medium text-fg hover:bg-subtle-hover"
                              >
                                Değiştir
                              </button>
                              <button
                                type="button"
                                disabled={isSavingLocalToken}
                                onClick={() => void handleDeleteLocalTokenNow()}
                                className="rounded-xs border border-danger-border bg-danger-soft px-2 py-1 text-xs font-medium text-danger-fg hover:bg-danger-soft-hover"
                              >
                                Sil
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex-1">
                              <input
                                id="local-llm-token"
                                type={showLocalToken ? 'text' : 'password'}
                                value={localTokenDraft}
                                onChange={(e) =>
                                  setLocalTokenDraft(e.target.value)
                                }
                                placeholder="Ollama / LM Studio için genelde boş bırakılır"
                                autoComplete="off"
                                className="w-full rounded-control border border-line bg-input py-1.5 pl-3 pr-9 font-mono text-xs text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                              />
                              <button
                                type="button"
                                onClick={() => setShowLocalToken((v) => !v)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-fg-muted hover:text-fg"
                                aria-label={
                                  showLocalToken
                                    ? 'Token gizle'
                                    : 'Token göster'
                                }
                              >
                                {showLocalToken ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                            {localTokenDraft.trim() && (
                              <button
                                type="button"
                                disabled={isSavingLocalToken}
                                onClick={() => void handleSaveLocalTokenNow()}
                                className="rounded-control bg-accent px-2.5 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                              >
                                Kaydet
                              </button>
                            )}
                            {isEditingLocalToken && (
                              <button
                                type="button"
                                onClick={() => {
                                  setIsEditingLocalToken(false);
                                  setLocalTokenDraft('');
                                }}
                                className="rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs text-fg-secondary hover:bg-subtle-hover"
                              >
                                İptal
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* v1.5.0 — AGT Tone Profile & Ghost-Text Suggestion Mode */}
                <div className="space-y-3.5 rounded-card border border-line-subtle bg-subtle p-4">
                  <div>
                    <span className="font-heading text-sm font-semibold text-fg">
                      AGT Ön Çeviri Üslubu ve Öneri Sunumu
                    </span>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      Her AI ön çeviri isteği otomatik olarak en yakın 5 TM
                      eşleşmesini, aktif sözlükçe terimlerini, komşu segmentleri
                      ve seçili ton profilini enjekte eder.
                    </p>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    {AI_TONE_PROFILES.map((opt) => {
                      const isSelected = toneProfile === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setToneProfile(opt.id)}
                          className={`rounded-control border p-2.5 text-left transition ${
                            isSelected
                              ? 'border-accent bg-accent-soft ring-1 ring-accent-border'
                              : 'border-line-subtle bg-surface hover:border-line'
                          }`}
                        >
                          <div className="text-xs font-semibold text-fg">
                            {opt.label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-fg-muted">
                            {opt.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-control border border-line-subtle bg-surface p-3">
                    <div>
                      <span className="text-[13px] font-semibold text-fg">
                        Öneriyi Yan Panelde / Hayalet Metin Olarak Göster
                      </span>
                      <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                        Dilsel önyüklemeyi (MT-speak) azaltmak için hedef
                        kutusuna doğrudan yazmak yerine öneriyi hayalet metin ve
                        yan panel kartı olarak gösterir; <code>Tab</code> veya
                        tek tıkla Makine Taslağı olarak kabul edebilirsiniz.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={suggestionMode === 'ghost'}
                      aria-label="Öneriyi Yan Panelde / Hayalet Metin Olarak Göster"
                      onClick={() =>
                        setSuggestionMode((prev) =>
                          prev === 'ghost' ? 'direct' : 'ghost'
                        )
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-control border transition ${
                        suggestionMode === 'ghost'
                          ? 'border-accent bg-accent'
                          : 'border-line bg-muted'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-xs bg-on-accent shadow-xs transition ${
                          suggestionMode === 'ghost'
                            ? 'translate-x-5.5'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Connection Test Feedback Banner */}
                {connectionResult && (
                  <div
                    className={`flex items-start gap-2 rounded-control border p-3 text-xs leading-relaxed ${
                      connectionResult.ok
                        ? 'border-success-border bg-success-soft text-success-fg'
                        : 'border-danger-border bg-danger-soft text-danger-fg'
                    }`}
                  >
                    {connectionResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-icon" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-icon" />
                    )}
                    <span>{connectionResult.message}</span>
                  </div>
                )}

                <div className="rounded-control border border-line-subtle bg-subtle p-3.5 text-xs text-fg-muted">
                  <p className="font-medium text-fg">
                    Yapay Zekâ QA hangi başlıkları kontrol eder?
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    <li>
                      •{' '}
                      <span className="font-medium text-danger-fg">
                        Anlam Kayması (Mistranslation)
                      </span>
                    </li>
                    <li>
                      •{' '}
                      <span className="font-medium text-warning-fg">
                        Üslup / Register Tutarsızlığı
                      </span>
                    </li>
                    <li>
                      •{' '}
                      <span className="font-medium text-info-fg">
                        Çeviri Kokusu (Unnatural Phrasing)
                      </span>
                    </li>
                  </ul>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-end border-t border-line-subtle bg-subtle px-5 py-3.5">
            {activeTab === 'shortcuts' ? (
              <span className="text-xs text-fg-muted">
                Kısayol değişiklikleri anında uygulanır ve otomatik kaydedilir.
              </span>
            ) : (
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-control bg-accent px-4 py-2 text-[13px] font-semibold text-on-accent shadow-xs transition hover:bg-accent-hover"
              >
                <Check className="h-3.5 w-3.5" />
                Ayarları Kaydet
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Brand & Version Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line-subtle bg-surface px-4 py-3 shadow-xs">
        <HermesLogo variant="horizontal" size={22} showBadge />
        <span className="font-mono text-xs text-fg-muted">
          v{__APP_VERSION__}
        </span>
      </div>
    </div>
  );
}
