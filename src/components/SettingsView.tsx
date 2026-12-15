import { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Palette,
  Repeat2,
  RotateCcw,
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
import { HermesLogo } from './HermesLogo';
import {
  DEFAULT_QA_EDITOR_SETTINGS,
  type GeminiSettings,
  type QaEditorSettings,
  type SettingsTab,
} from '../types/qa';

interface SettingsViewProps {
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  geminiSettings: GeminiSettings;
  qaEditorSettings: QaEditorSettings;
  onSaveGemini: (next: GeminiSettings) => void;
  onSaveQaEditor: (next: QaEditorSettings) => void;
  onNotify: (msg: string) => void;
}

export function SettingsView({
  activeTab,
  onTabChange,
  geminiSettings,
  qaEditorSettings,
  onSaveGemini,
  onSaveQaEditor,
  onNotify,
}: SettingsViewProps) {
  const { themePreference, resolvedTheme, setThemePreference } = useTheme();

  const [apiKey, setApiKey] = useState(geminiSettings.apiKey);
  const [model, setModel] = useState(geminiSettings.model);
  const [aiEnabled, setAiEnabled] = useState(geminiSettings.enabled);
  const [showKey, setShowKey] = useState(false);

  const [qaDraft, setQaDraft] = useState<QaEditorSettings>(qaEditorSettings);

  useEffect(() => {
    setApiKey(geminiSettings.apiKey);
    setModel(geminiSettings.model);
    setAiEnabled(geminiSettings.enabled);
  }, [geminiSettings]);

  useEffect(() => {
    setQaDraft(qaEditorSettings);
  }, [qaEditorSettings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = apiKey.trim();
    const nextEnabled =
      trimmedKey.length > 0
        ? !geminiSettings.apiKey.trim()
          ? true
          : aiEnabled
        : false;

    onSaveGemini({
      apiKey: trimmedKey,
      model,
      enabled: nextEnabled,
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

  const handleClearKey = () => {
    setApiKey('');
    setAiEnabled(false);
    onSaveGemini({ apiKey: '', model, enabled: false });
    onNotify('Gemini API anahtarı silindi.');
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
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-card bg-accent-soft text-accent-icon">
          {activeTab === 'qa-editor' ? (
            <SlidersHorizontal className="h-5 w-5" />
          ) : (
            <Sparkles className="h-5 w-5" />
          )}
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold text-fg">
            Uygulama Ayarları
          </h2>
          <p className="text-[13px] text-fg-muted">
            Hermes görünüm teması, deterministik QA eşikleri, editör tercihleri
            ve Gemini API yapılandırması
          </p>
        </div>
      </div>

      {/* Tabbed Container */}
      <div className="overflow-hidden rounded-modal border border-line-subtle bg-surface shadow-card">
        <div
          className="grid grid-cols-2 gap-1 border-b border-line-subtle bg-subtle p-1.5"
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
            {apiKey.trim() && (
              <span
                className={`h-2 w-2 rounded-full ${
                  aiEnabled ? 'bg-success-icon' : 'bg-warning-icon'
                }`}
              />
            )}
          </button>
        </div>

        <form onSubmit={handleSubmit}>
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
                          label: 'Terimce & Yasaklı Terim',
                        },
                        {
                          key: 'checkTags',
                          label: 'Etiket (Tag) Uyuşmazlığı',
                        },
                        {
                          key: 'checkInconsistency',
                          label: 'Tutarsızlık Kontrolü (Xbench)',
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
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3 rounded-card border border-line-subtle bg-subtle p-4">
                  <div>
                    <p className="text-[13px] font-semibold text-fg">
                      Gemini Yapay Zekâ Denetimi
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                      Anahtar kayıtlıyken üst çubuktaki Gemini AI butonundan da
                      doğrudan açıp kapatabilirsiniz.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiEnabled}
                    disabled={!apiKey.trim()}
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

                <div>
                  <label
                    htmlFor="gemini-api-key"
                    className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-fg"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-accent-icon" />
                    Gemini API Anahtarı
                  </label>
                  <div className="relative">
                    <input
                      id="gemini-api-key"
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(e) => {
                        const val = e.target.value;
                        setApiKey(val);
                        if (val.trim() && !apiKey.trim()) {
                          setAiEnabled(true);
                        }
                      }}
                      placeholder="AIzaSy..."
                      autoComplete="off"
                      className="w-full rounded-control border border-line bg-input py-2.5 pl-3 pr-10 font-mono text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-xs p-1 text-fg-muted hover:text-fg"
                      aria-label={showKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
                    >
                      {showKey ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-fg-muted">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-icon" />
                    <span>
                      API anahtarınız yalnızca yerel{' '}
                      <code className="text-fg">localStorage</code>{' '}
                      alanında saklanır ve doğrudan Google Gemini API&apos;sine
                      iletilir.
                    </span>
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="gemini-model"
                    className="mb-1.5 block text-[13px] font-medium text-fg"
                  >
                    Gemini Modeli
                  </label>
                  <select
                    id="gemini-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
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

          <div className="flex items-center justify-between border-t border-line-subtle bg-subtle px-5 py-3.5">
            {activeTab === 'ai-api' && geminiSettings.apiKey ? (
              <button
                type="button"
                onClick={handleClearKey}
                className="inline-flex items-center gap-1.5 rounded-control border border-danger-border bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger-fg transition hover:bg-danger-soft-hover"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Anahtarı Sil
              </button>
            ) : (
              <div />
            )}

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-control bg-accent px-4 py-2 text-[13px] font-semibold text-on-accent shadow-xs transition hover:bg-accent-hover"
            >
              <Check className="h-3.5 w-3.5" />
              Ayarları Kaydet
            </button>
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
