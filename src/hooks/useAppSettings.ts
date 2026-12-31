import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import {
  deleteApiKey,
  getApiKeyStatus,
  saveApiKey,
} from '../services/llmService';
import { isTauriRuntime } from '../services/tmService';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_LOCAL_LLM_BASE_URL,
  DEFAULT_QA_EDITOR_SETTINGS,
  type KeyOwner,
  type AiSettings,
  type AiSuggestionMode,
  type AiToneProfile,
  type ApiKeyStatus,
  type QaChecklistRule,
  type QaEditorSettings,
  type SettingsTab,
} from '../types/qa';
import {
  detectShortcutConflicts,
  getEffectiveBindings,
  loadShortcutConfig,
  pruneRedundantOverrides,
  saveShortcutConfig,
  type ShortcutActionId,
  type ShortcutConfig,
  type ShortcutProfileId,
} from '../utils/shortcutProfiles';

import {
  loadWebLookupSettings,
  saveWebLookupSettings,
  type WebLookupSettings,
} from '../utils/webLookup';

export type NotifyFn = (
  msg: string,
  variant?: 'success' | 'error' | 'info',
  action?: { label: string; onClick: () => void }
) => void;

const STORAGE_KEYS = {
  aiSettings: 'hermes_ai_settings_v1',
  qaEditorSettings: 'hermes_qa_editor_settings',
  showInvisibles: 'hermes_show_invisibles_v1',
  compactTags: 'hermes_compact_tags_v1',
  globalChecklist: 'hermes_qa_checklist_v1',
  personalDictionary: 'hermes_personal_dictionary_v1',
};

function normalizeToneProfile(raw: unknown): AiToneProfile {
  return raw === 'formal' || raw === 'casual' || raw === 'technical'
    ? raw
    : 'default';
}

function normalizeSuggestionMode(raw: unknown): AiSuggestionMode {
  return raw === 'ghost' ? 'ghost' : 'direct';
}

function loadInitialGlobalChecklist(): QaChecklistRule[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.globalChecklist);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is QaChecklistRule =>
        Boolean(r) &&
        typeof r.id === 'string' &&
        typeof r.name === 'string' &&
        typeof r.targetPattern === 'string'
    );
  } catch {
    return [];
  }
}

function loadInitialPersonalDictionary(): string[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEYS.personalDictionary) ?? '[]'
    );
    return Array.isArray(parsed)
      ? parsed.filter((w): w is string => typeof w === 'string')
      : [];
  } catch {
    return [];
  }
}

function loadInitialShowInvisibles(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.showInvisibles) === 'true';
  } catch {
    return false;
  }
}

function loadInitialCompactTags(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.compactTags);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function loadInitialAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.aiSettings);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiSettings>;
      return {
        provider: parsed.provider === 'local' ? 'local' : 'gemini',
        preTranslateEngine: parsed.preTranslateEngine === 'deepl' ? 'deepl' : 'ai',
        enabled: Boolean(parsed.enabled),
        geminiModel:
          typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()
            ? parsed.geminiModel
            : DEFAULT_AI_SETTINGS.geminiModel,
        localBaseUrl:
          typeof parsed.localBaseUrl === 'string' && parsed.localBaseUrl.trim()
            ? parsed.localBaseUrl
            : DEFAULT_LOCAL_LLM_BASE_URL,
        localModel:
          typeof parsed.localModel === 'string' ? parsed.localModel : '',
        toneProfile: normalizeToneProfile(parsed.toneProfile),
        suggestionMode: normalizeSuggestionMode(parsed.suggestionMode),
        useLiveDocs: parsed.useLiveDocs === true,
      };
    }

    return DEFAULT_AI_SETTINGS;
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}

function loadInitialQaEditorSettings(): QaEditorSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.qaEditorSettings);
    if (!raw) return DEFAULT_QA_EDITOR_SETTINGS;
    return {
      ...DEFAULT_QA_EDITOR_SETTINGS,
      ...(JSON.parse(raw) as Partial<QaEditorSettings>),
    };
  } catch {
    return DEFAULT_QA_EDITOR_SETTINGS;
  }
}

export interface UseAppSettingsOptions {
  showToast: NotifyFn;
}

/**
 * Manages application-wide theme access, AI provider settings, OS Keychain
 * status hydration, and QA/Editor user preferences.
 */
export function useAppSettings({ showToast }: UseAppSettingsOptions) {
  const { themePreference, resolvedTheme, setThemePreference } = useTheme();

  const [aiSettings, setAiSettings] = useState<AiSettings>(
    loadInitialAiSettings
  );
  const [geminiKeyStatus, setGeminiKeyStatus] = useState<ApiKeyStatus>({
    hasKey: false,
    maskedHint: null,
  });
  const [deeplKeyStatus, setDeeplKeyStatus] = useState<ApiKeyStatus>({
    hasKey: false,
    maskedHint: null,
  });
  const [localTokenStatus, setLocalTokenStatus] = useState<ApiKeyStatus>({
    hasKey: false,
    maskedHint: null,
  });
  const [qaEditorSettings, setQaEditorSettings] = useState<QaEditorSettings>(
    loadInitialQaEditorSettings
  );
  const [shortcutConfig, setShortcutConfig] = useState<ShortcutConfig>(
    loadShortcutConfig
  );
  const [showInvisibles, setShowInvisibles] = useState<boolean>(
    loadInitialShowInvisibles
  );
  const [compactTags, setCompactTags] = useState<boolean>(
    loadInitialCompactTags
  );
  const [globalChecklistRules, setGlobalChecklistRules] = useState<
    QaChecklistRule[]
  >(loadInitialGlobalChecklist);
  const [personalDictionary, setPersonalDictionary] = useState<string[]>(
    loadInitialPersonalDictionary
  );
  const [webLookup, setWebLookup] = useState<WebLookupSettings>(
    loadWebLookupSettings
  );
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('qa-editor');

  const shortcutBindings = useMemo(
    () => getEffectiveBindings(shortcutConfig),
    [shortcutConfig]
  );
  const shortcutConflicts = useMemo(
    () => detectShortcutConflicts(shortcutBindings),
    [shortcutBindings]
  );
  const hasCustomShortcuts = useMemo(
    () => Object.keys(shortcutConfig.overrides).length > 0,
    [shortcutConfig.overrides]
  );

  // Hydrates OS Keychain status (never loads raw secrets into JS memory).
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;

    const initKeychain = async () => {
      try {
        const status = await getApiKeyStatus('gemini');
        if (!cancelled) setGeminiKeyStatus(status);
      } catch {
        // Graceful fallback on minimal Linux without D-Bus Secret Service
      }

      try {
        const localStatus = await getApiKeyStatus('local');
        if (!cancelled) setLocalTokenStatus(localStatus);
      } catch {
        // Optional local token; ignore if keychain unavailable
      }

      try {
        const deeplStatus = await getApiKeyStatus('deepl');
        if (!cancelled) setDeeplKeyStatus(deeplStatus);
      } catch {
        // Optional as well
      }
    };

    void initKeychain();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveAiSettings = useCallback((next: AiSettings) => {
    const normalized: AiSettings = {
      provider: next.provider === 'local' ? 'local' : 'gemini',
      preTranslateEngine: next.preTranslateEngine === 'deepl' ? 'deepl' : 'ai',
      enabled: Boolean(next.enabled),
      geminiModel: next.geminiModel.trim() || DEFAULT_AI_SETTINGS.geminiModel,
      localBaseUrl: next.localBaseUrl.trim() || DEFAULT_LOCAL_LLM_BASE_URL,
      localModel: next.localModel.trim(),
      toneProfile: normalizeToneProfile(next.toneProfile),
      suggestionMode: normalizeSuggestionMode(next.suggestionMode),
      useLiveDocs: next.useLiveDocs === true,
    };
    setAiSettings(normalized);
    try {
      localStorage.setItem(STORAGE_KEYS.aiSettings, JSON.stringify(normalized));
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSaveGlobalChecklistRules = useCallback(
    (rules: QaChecklistRule[]) => {
      const normalized = rules.map((r) => ({ ...r, scope: 'global' as const }));
      setGlobalChecklistRules(normalized);
      try {
        localStorage.setItem(
          STORAGE_KEYS.globalChecklist,
          JSON.stringify(normalized)
        );
      } catch {
        // ignore storage errors
      }
    },
    []
  );

  const handleSavePersonalDictionary = useCallback((words: string[]) => {
    setPersonalDictionary(words);
    try {
      localStorage.setItem(
        STORAGE_KEYS.personalDictionary,
        JSON.stringify(words)
      );
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSaveApiKey = useCallback(
    async (provider: KeyOwner, key: string): Promise<boolean> => {
      try {
        const status = await saveApiKey(provider, key);
        if (provider === 'gemini') {
          setGeminiKeyStatus(status);
          showToast('Gemini API anahtarı OS anahtar kasasına kaydedildi.');
        } else if (provider === 'deepl') {
          setDeeplKeyStatus(status);
          showToast('DeepL API anahtarı OS anahtar kasasına kaydedildi.');
        } else {
          setLocalTokenStatus(status);
          showToast('Yerel LLM erişim token’ı OS anahtar kasasına kaydedildi.');
        }
        return true;
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'API anahtarı OS kasasına kaydedilemedi.',
          'error'
        );
        return false;
      }
    },
    [showToast]
  );

  const handleDeleteApiKey = useCallback(
    async (provider: KeyOwner): Promise<void> => {
      try {
        const status = await deleteApiKey(provider);
        if (provider === 'gemini') {
          setGeminiKeyStatus(status);
          showToast('Gemini API anahtarı OS kasasından silindi.', 'info');
        } else if (provider === 'deepl') {
          setDeeplKeyStatus(status);
          showToast('DeepL API anahtarı OS kasasından silindi.', 'info');
        } else {
          setLocalTokenStatus(status);
          showToast('Yerel LLM token’ı OS kasasından silindi.', 'info');
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'API anahtarı OS kasasından silinemedi.',
          'error'
        );
      }
    },
    [showToast]
  );

  const handleSaveQaEditorSettings = useCallback((next: QaEditorSettings) => {
    setQaEditorSettings(next);
    try {
      localStorage.setItem(STORAGE_KEYS.qaEditorSettings, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSaveWebLookup = useCallback((next: WebLookupSettings) => {
    setWebLookup(next);
    saveWebLookupSettings(next);
  }, []);

  const handleSelectShortcutProfile = useCallback(
    (profileId: ShortcutProfileId) => {
      const next: ShortcutConfig = { profileId, overrides: {} };
      setShortcutConfig(next);
      saveShortcutConfig(next);
    },
    []
  );

  const handleUpdateShortcutOverride = useCallback(
    (actionId: ShortcutActionId, combo: string) => {
      setShortcutConfig((prev) => {
        const nextOverrides = pruneRedundantOverrides(prev.profileId, {
          ...prev.overrides,
          [actionId]: combo,
        });
        const next: ShortcutConfig = {
          profileId: prev.profileId,
          overrides: nextOverrides,
        };
        saveShortcutConfig(next);
        return next;
      });
    },
    []
  );

  const handleResetShortcuts = useCallback(() => {
    setShortcutConfig((prev) => {
      const next: ShortcutConfig = { profileId: prev.profileId, overrides: {} };
      saveShortcutConfig(next);
      return next;
    });
  }, []);

  const handleImportShortcutConfig = useCallback((next: ShortcutConfig) => {
    const cleaned: ShortcutConfig = {
      profileId: next.profileId,
      overrides: pruneRedundantOverrides(next.profileId, next.overrides),
    };
    setShortcutConfig(cleaned);
    saveShortcutConfig(cleaned);
  }, []);

  const handleToggleShowInvisibles = useCallback(() => {
    setShowInvisibles((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEYS.showInvisibles, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleToggleCompactTags = useCallback(() => {
    setCompactTags((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEYS.compactTags, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  return {
    themePreference,
    resolvedTheme,
    setThemePreference,
    aiSettings,
    geminiKeyStatus,
    localTokenStatus,
    deeplKeyStatus,
    qaEditorSettings,
    showInvisibles,
    compactTags,
    globalChecklistRules,
    personalDictionary,
    shortcutConfig,
    shortcutBindings,
    shortcutConflicts,
    hasCustomShortcuts,
    webLookup,
    handleSaveWebLookup,
    settingsTab,
    setSettingsTab,
    handleSaveAiSettings,
    handleSaveApiKey,
    handleDeleteApiKey,
    handleSaveQaEditorSettings,
    handleSaveGlobalChecklistRules,
    handleSavePersonalDictionary,
    handleToggleShowInvisibles,
    handleToggleCompactTags,
    handleSelectShortcutProfile,
    handleUpdateShortcutOverride,
    handleResetShortcuts,
    handleImportShortcutConfig,
  };
}
