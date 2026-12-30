import { invoke } from '@tauri-apps/api/core';
import type { AiToneProfile, LanguageCode } from '../types/qa';
import { protectTags, restoreTags, stripTags } from '../utils/xmlPlaceholders';
import { isTauriRuntime } from './tmService';

export interface DeeplUsage {
  characterCount: number;
  characterLimit: number;
}

const DESKTOP_ONLY = 'DeepL yalnızca Hermes masaüstü uygulamasında çalışır.';

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw err instanceof Error
      ? err
      : new Error(typeof err === 'string' && err ? err : 'DeepL isteği başarısız oldu.');
  }
}

/** DeepL wants a variant for some targets; as a source the plain code is enough. */
const TARGET_VARIANTS: Partial<Record<LanguageCode, string>> = {
  EN: 'EN-US',
  PT: 'PT-PT',
  ZH: 'ZH-HANS',
};

/** `prefer_*` is ignored for languages without a formal register, instead of failing. */
const FORMALITY: Partial<Record<AiToneProfile, string>> = {
  formal: 'prefer_more',
  casual: 'prefer_less',
};

/** Translates one segment; its tags come back as they were. */
export async function translateWithDeepl(req: {
  source: string;
  /** Source sentences around it. They are not translated. */
  neighbours: string[];
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  toneProfile: AiToneProfile;
  localOnly: boolean;
}): Promise<string> {
  const { text, tags } = protectTags(req.source);
  const answer = await call<string>('deepl_translate', {
    req: {
      text,
      isXml: tags.length > 0,
      context: req.neighbours.map(stripTags).filter(Boolean).join('\n') || null,
      sourceLang: req.sourceLang,
      targetLang: TARGET_VARIANTS[req.targetLang] ?? req.targetLang,
      formality: FORMALITY[req.toneProfile] ?? null,
      localOnly: req.localOnly,
    },
  });
  return restoreTags(answer, tags).trim();
}

export function getDeeplUsage(): Promise<DeeplUsage> {
  return call<DeeplUsage>('deepl_usage');
}
