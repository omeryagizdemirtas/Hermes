import { invoke } from '@tauri-apps/api/core';
import type { AiProvider, ApiKeyStatus } from '../types/qa';
import { isTauriRuntime } from './tmService';

export const LEGACY_GEMINI_KEY_STORAGE = 'lingoguard_gemini_api_key';

const BROWSER_PREVIEW_AI_NOTICE =
  'AI çağrıları ve OS anahtar kasası güvenlik nedeniyle yalnızca Hermes masaüstü (Tauri) uygulamasında çalışır. Tarayıcı önizleme modunda devre dışıdır.';

export interface LlmTranslateParams {
  provider: AiProvider;
  model: string;
  localBaseUrl?: string;
  prompt: string;
  localOnly: boolean;
}

export interface LlmTranslateResult {
  translation: string;
}

export interface RawAiQaIssue {
  segmentIndex: number;
  category: string;
  severity: string;
  title: string;
  description: string;
  suggestedFix?: string | null;
}

export interface LlmSemanticQaParams {
  provider: AiProvider;
  model: string;
  localBaseUrl?: string;
  prompt: string;
  localOnly: boolean;
}

export interface LlmSemanticQaResult {
  issues: RawAiQaIssue[];
}

export interface LlmTestConnectionParams {
  provider: AiProvider;
  model?: string;
  localBaseUrl?: string;
  localOnly: boolean;
}

export interface LlmConnectionTestResult {
  ok: boolean;
  message: string;
  models: string[];
}

export interface LlmListLocalModelsParams {
  localBaseUrl?: string;
  localOnly: boolean;
}

function toError(err: unknown, fallback: string): Error {
  if (err instanceof Error) return err;
  if (typeof err === 'string' && err.trim()) return new Error(err.trim());
  return new Error(fallback);
}

export async function saveApiKey(
  provider: AiProvider,
  apiKey: string
): Promise<ApiKeyStatus> {
  if (!isTauriRuntime()) {
    throw new Error(BROWSER_PREVIEW_AI_NOTICE);
  }
  try {
    return await invoke<ApiKeyStatus>('save_api_key', { provider, apiKey });
  } catch (err) {
    throw toError(err, 'API anahtarı OS kasasına kaydedilemedi.');
  }
}

export async function deleteApiKey(provider: AiProvider): Promise<ApiKeyStatus> {
  if (!isTauriRuntime()) {
    throw new Error(BROWSER_PREVIEW_AI_NOTICE);
  }
  try {
    return await invoke<ApiKeyStatus>('delete_api_key', { provider });
  } catch (err) {
    throw toError(err, 'API anahtarı OS kasasından silinemedi.');
  }
}

export async function getApiKeyStatus(
  provider: AiProvider
): Promise<ApiKeyStatus> {
  if (!isTauriRuntime()) {
    return { hasKey: false, maskedHint: null };
  }
  try {
    return await invoke<ApiKeyStatus>('get_api_key_status', { provider });
  } catch (err) {
    throw toError(err, 'OS anahtar kasası durumu okunamadı.');
  }
}

export async function hasApiKey(provider: AiProvider): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  try {
    return await invoke<boolean>('has_api_key', { provider });
  } catch (err) {
    throw toError(err, 'OS anahtar kasası kontrol edilemedi.');
  }
}

/**
 * One-time safe migration: moves any legacy plaintext Gemini API key stored
 * in localStorage (<= v1.2.x) into the OS Keychain and removes it from
 * localStorage ONLY after the OS Keychain write succeeds.
 */
export async function migrateLegacyGeminiKeyFromLocalStorage(): Promise<{
  migrated: boolean;
  status: ApiKeyStatus | null;
  error?: string;
}> {
  if (!isTauriRuntime()) {
    return { migrated: false, status: null };
  }

  let legacyKey = '';
  try {
    legacyKey = (localStorage.getItem(LEGACY_GEMINI_KEY_STORAGE) ?? '').trim();
  } catch {
    return { migrated: false, status: null };
  }

  if (!legacyKey) {
    return { migrated: false, status: null };
  }

  try {
    const status = await saveApiKey('gemini', legacyKey);
    try {
      localStorage.removeItem(LEGACY_GEMINI_KEY_STORAGE);
    } catch {
      // ignore storage cleanup errors
    }
    return { migrated: true, status };
  } catch (err) {
    return {
      migrated: false,
      status: null,
      error:
        err instanceof Error
          ? err.message
          : 'Eski API anahtarı OS kasasına taşınamadı.',
    };
  }
}

export async function invokeLlmTranslate(
  req: LlmTranslateParams
): Promise<LlmTranslateResult> {
  if (!isTauriRuntime()) {
    throw new Error(BROWSER_PREVIEW_AI_NOTICE);
  }
  try {
    return await invoke<LlmTranslateResult>('llm_translate', { req });
  } catch (err) {
    throw toError(err, 'AI ön çeviri başarısız oldu.');
  }
}

export async function invokeLlmSemanticQa(
  req: LlmSemanticQaParams
): Promise<LlmSemanticQaResult> {
  if (!isTauriRuntime()) {
    throw new Error(BROWSER_PREVIEW_AI_NOTICE);
  }
  try {
    return await invoke<LlmSemanticQaResult>('llm_semantic_qa', { req });
  } catch (err) {
    throw toError(err, 'Semantik AI QA denetimi başarısız oldu.');
  }
}

export async function invokeLlmTestConnection(
  req: LlmTestConnectionParams
): Promise<LlmConnectionTestResult> {
  if (!isTauriRuntime()) {
    throw new Error(BROWSER_PREVIEW_AI_NOTICE);
  }
  try {
    return await invoke<LlmConnectionTestResult>('llm_test_connection', {
      req,
    });
  } catch (err) {
    throw toError(err, 'AI bağlantı testi başarısız oldu.');
  }
}

export async function invokeLlmListLocalModels(
  req: LlmListLocalModelsParams
): Promise<string[]> {
  if (!isTauriRuntime()) {
    throw new Error(BROWSER_PREVIEW_AI_NOTICE);
  }
  try {
    return await invoke<string[]>('llm_list_local_models', { req });
  } catch (err) {
    throw toError(err, 'Yerel LLM model listesi alınamadı.');
  }
}
