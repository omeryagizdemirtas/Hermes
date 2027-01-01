import { LANGUAGE_OPTIONS, type LanguageCode } from '../types/qa';
import type { FileLanguages, ImportedProjectPayload } from './formats/shared';

export interface LanguagePair {
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
}

/** The app's language for a code such as `de-DE`; undefined when it has none. */
export function findLanguageCode(iso: string): LanguageCode | undefined {
  // ZH stands for simplified Chinese only
  if (/^zh[-_](hant|tw|hk|mo)/i.test(iso)) return undefined;
  const code = iso.trim().split(/[-_]/)[0].toUpperCase();
  return LANGUAGE_OPTIONS.find((l) => l.code === code)?.code;
}

/** The languages an XLIFF file of any kind says it is in. */
export function readXliffLanguages(xml: string): FileLanguages | undefined {
  const tags = xml.matchAll(/<(?:[\w.-]+:)?(?:xliff|file)(?=\s)(?:[^<>"']|"[^"]*"|'[^']*')*>/g);
  for (const [tag] of tags) {
    const read = (name: RegExp) => tag.match(name)?.[2].trim() || undefined;
    const source = read(/\s(?:source-language|srcLang)\s*=\s*(["'])(.*?)\1/);
    const target = read(/\s(?:target-language|trgLang)\s*=\s*(["'])(.*?)\1/);
    if (source || target) return { source, target };
  }
  return undefined;
}

/** The pair for a project made of these files; `current` where they do not say. */
export function pairForFiles(
  payloads: readonly ImportedProjectPayload[],
  current: LanguagePair
): LanguagePair {
  const languages = payloads.find((p) => p.languages)?.languages;
  if (!languages) return current;
  const sourceLang = findLanguageCode(languages.source ?? '') ?? current.sourceLang;
  const targetLang = findLanguageCode(languages.target ?? '') ?? current.targetLang;
  // A file that only names its source must not end up translated into itself
  return !languages.target && sourceLang === targetLang
    ? { sourceLang, targetLang: current.sourceLang }
    : { sourceLang, targetLang };
}

/** Whether the file says it is in other languages than the project. */
export function isOtherPair(payload: ImportedProjectPayload, pair: LanguagePair): boolean {
  const { source, target } = payload.languages ?? {};
  return (
    (source !== undefined && findLanguageCode(source) !== pair.sourceLang) ||
    (target !== undefined && findLanguageCode(target) !== pair.targetLang)
  );
}

const nameOf = (code: LanguageCode) =>
  (LANGUAGE_OPTIONS.find((l) => l.code === code)?.label ?? code).replace(/ \(\w+\)$/, '');

export const describePair = (pair: LanguagePair) =>
  `${nameOf(pair.sourceLang)} → ${nameOf(pair.targetLang)}`;

export function describeFileLanguages({ source, target }: FileLanguages): string {
  const name = (iso: string | undefined) => {
    if (!iso) return '?';
    const code = findLanguageCode(iso);
    return code ? nameOf(code) : `${iso} (desteklenmiyor)`;
  };
  return `${name(source)} → ${name(target)}`;
}
