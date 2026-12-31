import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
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
import type { BackupApi } from '../hooks/useBackup';
import { BackupPanel } from './BackupPanel';
import { HermesLogo } from './HermesLogo';
import { PreTranslateEngineSection } from './PreTranslateEngineSection';
import { QaChecklistEditor } from './QaChecklistEditor';
import { ShortcutSettingsPanel } from './ShortcutSettingsPanel';
import { SpellDictionaryEditor } from './SpellDictionaryEditor';
import { SrxSettingsCard } from './SrxSettingsCard';
import { WebSourcesEditor } from './WebSourcesEditor';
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
  type KeyOwner,
  type PreTranslateEngine,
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

import type { WebLookupSettings } from '../utils/webLookup';

interface SettingsViewProps {
  backup: BackupApi;
  webLookup: WebLookupSettings;
  onSaveWebLookup: (next: WebLookupSettings) => void;
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  aiSettings: AiSettings;
  geminiKeyStatus: ApiKeyStatus;
  localTokenStatus: ApiKeyStatus;
  deeplKeyStatus: ApiKeyStatus;
  activeProjectLocalOnly: boolean;
  activeProjectName: string;
  qaEditorSettings: QaEditorSettings;
  globalChecklistRules: QaChecklistRule[];
  projectChecklistRules: QaChecklistRule[];
  personalDictionary: string[];
  projectDictionary: string[];
  shortcutConfig: ShortcutConfig;
  shortcutBindings: ShortcutBindings;
  shortcutConflicts: ShortcutConflict[];
  hasCustomShortcuts: boolean;
  onSaveAiSettings: (next: AiSettings) => void;
  onSaveApiKey: (provider: KeyOwner, key: string) => Promise<boolean>;
  onDeleteApiKey: (provider: KeyOwner) => Promise<void>;
  onSaveQaEditor: (next: QaEditorSettings) => void;
  onSaveGlobalChecklistRules: (rules: QaChecklistRule[]) => void;
  onSaveProjectChecklistRules: (rules: QaChecklistRule[]) => void;
  onSavePersonalDictionary: (words: string[]) => void;
  onSaveProjectDictionary: (words: string[]) => void;
  onSelectShortcutProfile: (profileId: ShortcutProfileId) => void;
  onUpdateShortcutOverride: (actionId: ShortcutActionId, combo: string) => void;
  onResetShortcuts: () => void;
  onImportShortcutConfig: (config: ShortcutConfig) => void;
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

export function SettingsView({
  backup,
  webLookup,
  onSaveWebLookup,
  activeTab,
  onTabChange,
  aiSettings,
  geminiKeyStatus,
  localTokenStatus,
  deeplKeyStatus,
  activeProjectLocalOnly,
  activeProjectName,
  qaEditorSettings,
  globalChecklistRules,
  projectChecklistRules,
  personalDictionary,
  projectDictionary,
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
  onSavePersonalDictionary,
  onSaveProjectDictionary,
  onSelectShortcutProfile,
  onUpdateShortcutOverride,
  onResetShortcuts,
  onImportShortcutConfig,
  onNotify,
}: SettingsViewProps) {
  const { themePreference, resolvedTheme, setThemePreference } = useTheme();
  const isDesktop = isTauriRuntime();

  const [provider, setProvider] = useState<AiProvider>(aiSettings.provider);
  const [preTranslateEngine, setPreTranslateEngine] = useState<PreTranslateEngine>(
    aiSettings.preTranslateEngine
  );
  const [deeplKeyDraft, setDeeplKeyDraft] = useState('');
  const [aiEnabled, setAiEnabled] = useState(aiSettings.enabled);
  const [geminiModel, setGeminiModel] = useState(aiSettings.geminiModel);
  const [localBaseUrl, setLocalBaseUrl] = useState(aiSettings.localBaseUrl);
  const [localModel, setLocalModel] = useState(aiSettings.localModel);
  const [toneProfile, setToneProfile] = useState<AiToneProfile>(
    aiSettings.toneProfile
  );
  const [useLiveDocs, setUseLiveDocs] = useState(aiSettings.useLiveDocs);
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
    setPreTranslateEngine(aiSettings.preTranslateEngine);
    setAiEnabled(aiSettings.enabled);
    setGeminiModel(aiSettings.geminiModel);
    setLocalBaseUrl(aiSettings.localBaseUrl);
    setLocalModel(aiSettings.localModel);
    setToneProfile(aiSettings.toneProfile);
    setSuggestionMode(aiSettings.suggestionMode);
    setUseLiveDocs(aiSettings.useLiveDocs);
  }, [aiSettings]);

  useEffect(() => {
    setQaDraft(qaEditorSettings);
  }, [qaEditorSettings]);

  const isSelectedProviderReady =
    provider === 'local'
      ? localModel.trim().length > 0
      : geminiKeyStatus.hasKey || geminiKeyDraft.trim().length > 0;

  const handleSaveDeeplKey = async () => {
    const ok = await onSaveApiKey('deepl', deeplKeyDraft.trim());
    if (ok) setDeeplKeyDraft('');
    return ok;
  };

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
            preTranslateEngine,
            enabled: true,
            geminiModel,
            localBaseUrl: localBaseUrl.trim() || DEFAULT_LOCAL_LLM_BASE_URL,
            localModel: localModel.trim(),
            toneProfile,
            suggestionMode,
            useLiveDocs,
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
          preTranslateEngine,
          enabled: false,
          geminiModel,
          localBaseUrl: localBaseUrl.trim() || DEFAULT_LOCAL_LLM_BASE_URL,
          localModel: localModel.trim(),
          toneProfile,
          suggestionMode,
          useLiveDocs,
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
    if (deeplKeyDraft.trim()) await handleSaveDeeplKey();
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
      preTranslateEngine,
      enabled: canEnable ? aiEnabled : false,
      geminiModel,
      localBaseUrl: cleanBaseUrl,
      localModel: cleanLocalModel,
      toneProfile,
      suggestionMode,
      useLiveDocs,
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
      description: 'Kâğıt beyazı yüzey, mürekkep metin',
      icon: Sun,
    },
    {
      id: 'dark',
      label: 'Koyu',
      description: 'Kömür yüzey, yumuşak beyaz metin',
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
      className={`mx-auto space-y-6 ${
        activeTab === 'shortcuts' ? 'max-w-4xl' : 'max-w-3xl'
      }`}
    >
      {/* Editorial Page Header */}
      <div>
        <h2 className="hm-page-title">
          Ayarlar
        </h2>
        <p className="hm-page-desc">
          Görünüm, QA eşikleri, klavye kısayolları, yapay zekâ bağlantısı ve
          yedekleme.
        </p>

        {/* Clean Underline Tab Bar */}
        <div
          className="mt-3 flex h-9 items-stretch gap-6 border-b border-line-subtle"
          role="tablist"
          aria-label="Ayar sekmeleri"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'qa-editor'}
            onClick={() => onTabChange('qa-editor')}
            className="hm-tab"
          >
            <span>QA &amp; Editör</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'shortcuts'}
            onClick={() => onTabChange('shortcuts')}
            className="hm-tab"
          >
            <span>Klavye Kısayolları</span>
            {shortcutConflicts.length > 0 && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-danger-icon"
                title={`${shortcutConflicts.length} kısayol çakışması`}
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ai-api'}
            onClick={() => onTabChange('ai-api')}
            className="hm-tab"
          >
            <span>AI &amp; API</span>
            {isSelectedProviderReady && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  aiEnabled ? 'bg-accent-icon' : 'bg-fg-subtle'
                }`}
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'backup'}
            onClick={() => onTabChange('backup')}
            className="hm-tab"
          >
            <span>Yedekleme</span>
            {(backup.autoError ||
              (backup.overview?.enabled && backup.overview.needs_choice)) && (
              <span
                role="img"
                className="h-1.5 w-1.5 rounded-full bg-danger-icon"
                aria-label="İlgilenmeniz gerekiyor"
                title={
                  backup.autoError
                    ? 'Son otomatik yedek alınamadı'
                    : 'Yedek klasörü seçilmedi'
                }
              />
            )}
          </button>
        </div>
      </div>

      {/* Hairline-Separated Settings Surface (Zero Card-in-Card) */}
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="divide-y divide-line-subtle">
          {activeTab === 'backup' ? (
            <BackupPanel backup={backup} />
          ) : activeTab === 'qa-editor' ? (
            <>
              {/* Appearance / Theme Selector — Connected 3-Segment Radiogroup */}
              <section className="py-5 first:pt-1">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="hm-section-title">
                      Görünüm ve tema
                    </h3>
                  </div>
                  <span className="text-meta text-fg-muted">
                    Anında uygulanır ve otomatik kaydedilir
                  </span>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Görünüm teması"
                  className="hm-choices sm:grid-cols-3"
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
                        className="hm-choice justify-between"
                      >
                        <div className="flex items-start gap-2.5">
                          <Icon
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              isSelected ? 'text-accent-icon' : 'text-fg-muted'
                            }`}
                          />
                          <div>
                            <span className="block text-ui font-semibold text-fg">
                              {opt.label}
                            </span>
                            <span className="mt-0.5 block text-meta leading-snug text-fg-muted">
                              {opt.description}
                            </span>
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-icon" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Deterministic QA Checks */}
              <section className="py-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="hm-section-title">
                    Kural tabanlı (deterministik) QA kontrolleri
                  </h3>
                  <button
                    type="button"
                    onClick={() => setQaDraft(DEFAULT_QA_EDITOR_SETTINGS)}
                    className="hm-btn hm-btn-sm"
                  >
                    <RotateCcw aria-hidden="true" />
                    Varsayılanlara sıfırla
                  </button>
                </div>

                <div className="grid -mx-2 gap-x-6 sm:grid-cols-2">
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
                        label: 'Sözlükçe (TR Kök/Ek) & Yasaklı Terim',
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
                        key: 'checkSpelling',
                        label: 'Yazım Denetimi (TR / EN, çevrimdışı)',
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
                      className="ui-transition flex cursor-pointer items-center gap-2.5 rounded-control px-2 py-1.5 text-ui text-fg hover:bg-subtle-hover"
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
                        className="hm-check"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </section>

              <section className="py-5">
                <SpellDictionaryEditor
                  personalWords={personalDictionary}
                  projectWords={projectDictionary}
                  activeProjectName={activeProjectName}
                  onSavePersonalWords={onSavePersonalDictionary}
                  onSaveProjectWords={onSaveProjectDictionary}
                />
              </section>

              <section className="py-5">
                <WebSourcesEditor
                  settings={webLookup}
                  shortcut={shortcutBindings.web_lookup}
                  onSave={onSaveWebLookup}
                />
              </section>

              {/* Personal & Project Custom QA Checklist */}
              <section className="py-5">
                <QaChecklistEditor
                  globalRules={globalChecklistRules}
                  projectRules={projectChecklistRules}
                  activeProjectName={activeProjectName}
                  onSaveGlobalRules={onSaveGlobalChecklistRules}
                  onSaveProjectRules={onSaveProjectChecklistRules}
                  onNotify={onNotify}
                />
              </section>

              {/* Thresholds */}
              <section className="py-5">
                <h3 className="mb-3 hm-section-title">
                  Uzunluk ve altyazı eşikleri
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="setting-min-len"
                      className="hm-label"
                    >
                      Uzunluk alt sınırı (%)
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
                      className="hm-field w-full tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-len"
                      className="hm-label"
                    >
                      Uzunluk üst sınırı (%)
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
                      className="hm-field w-full tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-cps"
                      className="hm-label"
                    >
                      Altyazı maks. okuma hızı (CPS)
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
                      className="hm-field w-full tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-line"
                      className="hm-label"
                    >
                      Altyazı maks. satır uzunluğu (krk)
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
                      className="hm-field w-full tabular-nums"
                    />
                  </div>
                </div>
              </section>

              {/* Auto-Save TM */}
              <section className="py-5">
                <label className="flex cursor-pointer items-center justify-between gap-4 text-ui text-fg">
                  <div>
                    <span className="font-semibold">
                      Onaylanan segmentleri otomatik TM&apos;ye kaydet
                    </span>
                    <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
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
                    className="hm-check"
                  />
                </label>
              </section>

              {/* Auto-Propagation */}
              <section className="py-5">
                <div className="mb-3 flex items-center gap-2">
                  <h3 className="hm-section-title">
                    Tekrar eden segmentler
                  </h3>
                </div>

                <div className="divide-y divide-line-subtle">
                  {(
                    [
                      {
                        key: 'autoPropagation',
                        label: 'Otomatik Yayılım (Auto-Propagation)',
                        description:
                          'Bir segment onaylandığında aynı kaynak metne sahip kilitsiz tekrarlar bu çeviriyle doldurulur ve işaretlenir. Yayılmış bir çeviriyi sonradan değiştirirseniz nereye uygulanacağı sorulur.',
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
                        className={`ui-transition flex items-center justify-between gap-4 py-3 first:pt-1 last:pb-0 ${
                          item.dependsOnMain ? 'pl-5' : ''
                        } ${disabled ? 'opacity-45' : ''}`}
                      >
                        <div>
                          <span className="text-ui font-semibold text-fg">
                            {item.label}
                          </span>
                          <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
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
                          className="hm-switch"
                        >
                          <span />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* AutoSuggest */}
              <section className="py-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <span className="text-ui font-semibold text-fg">
                      Otomatik Tamamlama (AutoSuggest)
                    </span>
                    <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                      Yazarken sözlükçe karşılıklarını, kaynak etiketlerini ve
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
                    className="hm-switch"
                  >
                    <span />
                  </button>
                </div>
              </section>

              {/* Predictive typing */}
              <section className="py-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <span className="text-ui font-semibold text-fg">
                      Öngörülü yazım
                    </span>
                    <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                      Yazdığınız öbeğin devamını sözlükçeden, çeviri belleğindeki
                      benzer cümlelerden ve kaynaktaki sayılardan bulup imlecin
                      sağında soluk gösterir. <code>Tab</code> ekler,{' '}
                      <code>Esc</code> kapatır.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={qaDraft.predictiveTypingEnabled}
                    aria-label="Öngörülü yazım"
                    onClick={() =>
                      setQaDraft((prev) => ({
                        ...prev,
                        predictiveTypingEnabled: !prev.predictiveTypingEnabled,
                      }))
                    }
                    className="hm-switch shrink-0"
                  >
                    <span />
                  </button>
                </div>
              </section>

              {/* Browser Spellcheck */}
              <section className="py-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-ui font-semibold text-fg">
                        Tarayıcı Yazım Denetimi (Spellcheck)
                      </span>
                      <span className="text-meta text-fg-subtle">
                        Anında uygulanır
                      </span>
                    </div>
                    <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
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
                    className="hm-switch"
                  >
                    <span />
                  </button>
                </div>
              </section>

              {/* SRX 2.0 Segmentation Engine */}
              <section className="py-5">
                <SrxSettingsCard onNotify={onNotify} />
              </section>
            </>
          ) : activeTab === 'shortcuts' ? (
            <div className="py-2">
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
            </div>
          ) : (
            <>
              {!isDesktop && (
                <div className="py-4">
                  <div className="hm-note">
                    <AlertCircle aria-hidden="true" />
                    <span>
                      Tarayıcı önizleme modundasınız. OS anahtar kasası ve Rust
                      üzerinden yürütülen Gemini / Yerel LLM çağrıları yalnızca{' '}
                      <strong>Hermes masaüstü (Tauri)</strong> uygulamasında
                      etkindir.
                    </span>
                  </div>
                </div>
              )}

              {/* AI Provider Selector — Connected 2-Segment Radiogroup */}
              <section className="py-5 first:pt-1">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="hm-section-title">
                    AI sağlayıcı
                  </h3>
                  {activeProjectLocalOnly && (
                    <span className="inline-flex items-center gap-1.5 text-meta font-semibold text-warning-fg">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Aktif proje NDA / Yerel Modda
                    </span>
                  )}
                </div>

                <div
                  role="radiogroup"
                  aria-label="AI sağlayıcı seçimi"
                  className="hm-choices sm:grid-cols-2"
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
                        className="hm-choice justify-between"
                      >
                        <div className="flex items-start gap-2.5">
                          <Icon
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              isSelected ? 'text-accent-icon' : 'text-fg-muted'
                            }`}
                          />
                          <div>
                            <span className="block text-ui font-semibold text-fg">
                              {opt.label}
                            </span>
                            <span className="mt-0.5 block text-meta leading-snug text-fg-muted">
                              {opt.description}
                            </span>
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-icon" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Semantic AI Enable Switch */}
              <section className="flex items-center justify-between gap-4 py-5">
                <div>
                  <p className="text-ui font-semibold text-fg">
                    {provider === 'local'
                      ? 'Yerel LLM Semantik Denetimi'
                      : 'Gemini Yapay Zekâ Denetimi'}
                  </p>
                  <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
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
                  className="hm-switch"
                >
                  <span />
                </button>
              </section>

              {provider === 'gemini' ? (
                <section className="space-y-4 py-5">
                  <div>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="gemini-api-key"
                        className="text-meta font-medium text-fg-secondary"
                      >
                        Gemini API Anahtarı (OS Kasası)
                      </label>
                      {geminiKeyStatus.hasKey && (
                        <span className="inline-flex items-center gap-1 text-meta font-medium text-fg-secondary">
                          <ShieldCheck className="h-3.5 w-3.5 text-fg-muted" />
                          OS Kasasında Kayıtlı
                          {geminiKeyStatus.maskedHint && (
                            <span className="ml-0.5 font-mono text-meta">
                              ({geminiKeyStatus.maskedHint})
                            </span>
                          )}
                        </span>
                      )}
                    </div>

                    {geminiKeyStatus.hasKey && !isEditingGeminiKey ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-muted px-3 py-2">
                        <span className="text-meta text-fg-secondary">
                          Anahtar işletim sistemi kasasında şifreli tutulur;
                          önyüzde düz metin olarak gösterilmez.
                        </span>
                        <div className="inline-flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            disabled={isSavingGeminiKey}
                            onClick={() => {
                              setIsEditingGeminiKey(true);
                              setGeminiKeyDraft('');
                            }}
                            className="hm-btn hm-btn-sm"
                          >
                            Değiştir
                          </button>
                          <button
                            type="button"
                            disabled={isSavingGeminiKey}
                            onClick={() => void handleDeleteGeminiKeyNow()}
                            className="hm-btn hm-btn-danger hm-btn-sm"
                          >
                            <Trash2 aria-hidden="true" />
                            Sil
                          </button>
                        </div>
                      </div>
                    ) : (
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
                            className="hm-field w-full pl-3 pr-10 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowGeminiKey((v) => !v)}
                            className="hm-btn hm-btn-icon hm-btn-sm absolute right-1 top-1/2 -translate-y-1/2"
                            aria-label={
                              showGeminiKey
                                ? 'Anahtarı gizle'
                                : 'Anahtarı göster'
                            }
                          >
                            {showGeminiKey ? (
                              <EyeOff aria-hidden="true" />
                            ) : (
                              <Eye aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={
                            isSavingGeminiKey || !geminiKeyDraft.trim()
                          }
                          onClick={() => void handleSaveGeminiKeyNow()}
                          className="hm-btn hm-btn-tonal"
                        >
                          {isSavingGeminiKey ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <Lock aria-hidden="true" />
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
                            className="hm-btn"
                          >
                            İptal
                          </button>
                        )}
                      </div>
                    )}

                    <p className="mt-2 flex items-start gap-1.5 text-meta leading-relaxed text-fg-muted">
                      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-muted" />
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
                        className="hm-label"
                      >
                        Gemini modeli
                      </label>
                      <select
                        id="gemini-model"
                        value={geminiModel}
                        onChange={(e) => setGeminiModel(e.target.value)}
                        className="hm-field w-full"
                      >
                        {AVAILABLE_GEMINI_MODELS.map((m) => (
                          <option
                            key={m.id}
                            value={m.id}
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
                      className="hm-btn hm-btn-tonal"
                    >
                      {isTestingConnection ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <RefreshCw aria-hidden="true" />
                      )}
                      Bağlantıyı Test Et
                    </button>
                  </div>
                </section>
              ) : (
                <section className="space-y-4 py-5">
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="local-llm-url"
                        className="text-meta font-medium text-fg-secondary"
                      >
                        Sunucu adresi (OpenAI-uyumlu Base URL)
                      </label>
                      <div className="hm-seg">
                        <button
                          type="button"
                          onClick={() =>
                            setLocalBaseUrl(DEFAULT_LOCAL_LLM_BASE_URL)
                          }
                          aria-pressed={localBaseUrl.trim() ===
                            DEFAULT_LOCAL_LLM_BASE_URL}
                        >
                          Ollama (11434)
                        </button>
                        <button
                          type="button"
                          onClick={() => setLocalBaseUrl(LM_STUDIO_BASE_URL)}
                          aria-pressed={localBaseUrl.trim() === LM_STUDIO_BASE_URL}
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
                      className="hm-field w-full font-mono"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="local-llm-model"
                      className="hm-label"
                    >
                      Model adı
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="local-llm-model"
                        type="text"
                        value={localModel}
                        onChange={(e) => setLocalModel(e.target.value)}
                        placeholder="qwen3:14b, gemma3:12b..."
                        className="hm-field min-w-[200px] flex-1 font-mono"
                      />
                      <button
                        type="button"
                        disabled={isTestingConnection}
                        onClick={() => void handleTestConnection()}
                        className="hm-btn hm-btn-tonal"
                      >
                        {isTestingConnection ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <RefreshCw aria-hidden="true" />
                        )}
                        Modelleri Getir / Bağlantıyı Test Et
                      </button>
                    </div>

                    {discoveredModels.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <span className="text-meta text-fg-muted">
                          Bulunan modeller:
                        </span>
                        {discoveredModels.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setLocalModel(m)}
                            aria-pressed={localModel.trim() === m}
                            className="hm-btn hm-btn-tonal hm-btn-sm font-mono"
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Optional Local Bearer Token */}
                  <div className="border-t border-line-subtle pt-4">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="local-llm-token"
                        className="text-meta font-medium text-fg-secondary"
                      >
                        İsteğe bağlı yerel erişim token&apos;ı (OS Kasası)
                      </label>
                      {localTokenStatus.hasKey && (
                        <span className="inline-flex items-center gap-1 text-meta font-medium text-fg-secondary">
                          <ShieldCheck className="h-3.5 w-3.5 text-fg-muted" />
                          Kayıtlı{' '}
                          {localTokenStatus.maskedHint
                            ? `(${localTokenStatus.maskedHint})`
                            : ''}
                        </span>
                      )}
                    </div>

                    {localTokenStatus.hasKey && !isEditingLocalToken ? (
                      <div className="flex items-center justify-between gap-2 rounded-control bg-muted px-3 py-2 text-meta text-fg-secondary">
                        <span>Yerel Bearer token OS kasasında saklanıyor.</span>
                        <div className="inline-flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            disabled={isSavingLocalToken}
                            onClick={() => setIsEditingLocalToken(true)}
                            className="hm-btn hm-btn-sm"
                          >
                            Değiştir
                          </button>
                          <button
                            type="button"
                            disabled={isSavingLocalToken}
                            onClick={() => void handleDeleteLocalTokenNow()}
                            className="hm-btn hm-btn-danger hm-btn-sm"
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
                            className="hm-field w-full pl-3 pr-9 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLocalToken((v) => !v)}
                            className="hm-btn hm-btn-icon hm-btn-sm absolute right-1 top-1/2 -translate-y-1/2"
                            aria-label={
                              showLocalToken
                                ? 'Token gizle'
                                : 'Token göster'
                            }
                          >
                            {showLocalToken ? (
                              <EyeOff aria-hidden="true" />
                            ) : (
                              <Eye aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        {localTokenDraft.trim() && (
                          <button
                            type="button"
                            disabled={isSavingLocalToken}
                            onClick={() => void handleSaveLocalTokenNow()}
                            className="hm-btn hm-btn-tonal"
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
                            className="hm-btn"
                          >
                            İptal
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              )}

              <PreTranslateEngineSection
                engine={preTranslateEngine}
                onEngineChange={setPreTranslateEngine}
                keyStatus={deeplKeyStatus}
                keyDraft={deeplKeyDraft}
                onKeyDraftChange={setDeeplKeyDraft}
                onSaveKey={handleSaveDeeplKey}
                onDeleteKey={() => onDeleteApiKey('deepl')}
              />

              {/* AGT Tone Profile & Ghost-Text Suggestion Mode */}
              <section className="space-y-4 py-5">
                <div>
                  <h3 className="hm-section-title">
                    AGT ön çeviri üslubu ve öneri sunumu
                  </h3>
                  <p className="mt-0.5 text-meta text-fg-muted">
                    AI ile ön çeviride istek otomatik olarak en yakın 5 TM
                    eşleşmesini, aktif sözlükçe terimlerini, komşu segmentleri
                    ve seçili ton profilini enjekte eder.
                  </p>
                </div>

                <div className="hm-choices sm:grid-cols-2">
                  {AI_TONE_PROFILES.map((opt) => {
                    const isSelected = toneProfile === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setToneProfile(opt.id)}
                        aria-pressed={isSelected}
                        className="hm-choice flex-col !gap-0"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-ui font-semibold text-fg">
                            {opt.label}
                          </span>
                          {isSelected && (
                            <Check className="h-4 w-4 shrink-0 text-accent-icon" />
                          )}
                        </div>
                        <div className="mt-0.5 text-meta text-fg-muted">
                          {opt.description}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-4 pt-1">
                  <div>
                    <span className="text-ui font-semibold text-fg">
                      Öneriyi yan panelde / hayalet metin olarak göster
                    </span>
                    <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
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
                    className="hm-switch"
                  >
                    <span />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4 pt-1">
                  <div>
                    <span className="text-ui font-semibold text-fg">
                      LiveDocs referanslarını AI bağlamına ekle
                    </span>
                    <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
                      Referans belgelerinizdeki en benzer 3 cümle, çevirisiyle
                      birlikte ön çeviri isteğine eklenir ve seçtiğiniz AI
                      sağlayıcısına gönderilir. NDA modundaki projelerde bulut
                      sağlayıcılar kullanılmaz.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={useLiveDocs}
                    aria-label="LiveDocs referanslarını AI bağlamına ekle"
                    onClick={() => setUseLiveDocs((prev) => !prev)}
                    className="hm-switch"
                  >
                    <span />
                  </button>
                </div>
              </section>

              {/* Connection Test Feedback Banner */}
              {connectionResult && (
                <div className="py-4">
                  <div
                    className={`hm-note ${
                      connectionResult.ok ? 'hm-note-success' : 'hm-note-danger'
                    }`}
                  >
                    {connectionResult.ok ? (
                      <CheckCircle2 aria-hidden="true" />
                    ) : (
                      <AlertCircle aria-hidden="true" />
                    )}
                    <span>{connectionResult.message}</span>
                  </div>
                </div>
              )}

              <section className="py-5 text-meta text-fg-muted">
                <p className="font-semibold text-fg">
                  Yapay Zekâ QA hangi başlıkları kontrol eder?
                </p>
                <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                  <li>
                    Anlam Kayması (Mistranslation)
                  </li>
                  <li>
                    Üslup / Register Tutarsızlığı
                  </li>
                  <li>
                    Çeviri Kokusu (Unnatural Phrasing)
                  </li>
                </ul>
              </section>
            </>
          )}
        </div>

        <div className="mt-2 flex items-center justify-end border-t border-line-subtle pt-4">
          {activeTab === 'shortcuts' || activeTab === 'backup' ? (
            <span className="text-meta text-fg-muted">
              {activeTab === 'shortcuts' ? 'Kısayol değişiklikleri' : 'Değişiklikler'}{' '}
              anında uygulanır ve otomatik kaydedilir.
            </span>
          ) : (
            <button
              type="submit"
              className="hm-btn hm-btn-primary"
            >
              <Check aria-hidden="true" />
              Ayarları Kaydet
            </button>
          )}
        </div>
      </form>

      {/* Quiet Hairline Brand & Version Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-4">
        <HermesLogo variant="horizontal" size={20} />
        <span className="text-meta tabular-nums text-fg-muted">
          v{__APP_VERSION__}
        </span>
      </div>
    </div>
  );
}
