import type { LanguageCode } from '../types/qa';
import { readingParts } from './documentFlow';

/** An online dictionary; `urlTemplate` holds `{query}` and optional language placeholders. */
export interface WebSource {
  id: string;
  name: string;
  urlTemplate: string;
  enabled: boolean;
  isCustom?: boolean;
}

export interface WebLookupSettings {
  sources: WebSource[];
  /** Skips the picker: the shortcut opens every usable source at once. */
  openAllDirectly: boolean;
}

export interface LangPair {
  source: LanguageCode;
  target: LanguageCode;
}

export const NDA_WEB_LOOKUP_MESSAGE =
  'NDA modu açık: metin dış sözlük sitelerine gönderilmedi. Aramak için önce bu projenin NDA modunu kapatın.';

const STORAGE_KEY = 'hermes_web_lookup_v1';
const MAX_QUERY_LENGTH = 200;

interface BuiltinSource extends WebSource {
  /** Why this site has nothing for a language pair, or null. */
  unsupported?: (pair: LangPair) => string | null;
}

const has = (pair: LangPair, lang: LanguageCode) =>
  pair.source === lang || pair.target === lang;

const NOT_ON_LINGUEE: [LanguageCode, string][] = [
  ['TR', 'Türkçe'],
  ['AR', 'Arapça'],
  ['AZ', 'Azerbaycan Türkçesi'],
  ['KO', 'Korece'],
  ['UK', 'Ukraynaca'],
];

export const BUILTIN_WEB_SOURCES: readonly BuiltinSource[] = [
  {
    id: 'tureng',
    name: 'Tureng',
    urlTemplate: 'https://tureng.com/tr/turkce-ingilizce/{query}',
    enabled: true,
    unsupported: (pair) =>
      has(pair, 'TR') && has(pair, 'EN') ? null : 'Yalnızca İngilizce–Türkçe',
  },
  {
    id: 'tdk',
    name: 'TDK',
    urlTemplate: 'https://sozluk.gov.tr/?ara={query}',
    enabled: true,
    unsupported: (pair) => (has(pair, 'TR') ? null : 'Yalnızca Türkçe'),
  },
  {
    id: 'linguee',
    name: 'Linguee',
    urlTemplate:
      'https://www.linguee.com/{sourceName}-{targetName}/search?source=auto&query={query}',
    enabled: true,
    // Linguee answers a Turkish pair with German results instead of an error
    unsupported: (pair) => {
      const missing = NOT_ON_LINGUEE.find(([code]) => has(pair, code));
      return missing ? `${missing[1]} çifti yok` : null;
    },
  },
  {
    id: 'iate',
    name: 'IATE',
    urlTemplate:
      'https://iate.europa.eu/search/byUrl?term={query}&sl={source}&tl={target}',
    enabled: true,
  },
];

const ENGLISH_NAMES: Record<LanguageCode, string> = {
  EN: 'english',
  TR: 'turkish',
  DE: 'german',
  FR: 'french',
  ES: 'spanish',
  JA: 'japanese',
  AR: 'arabic',
  AZ: 'azerbaijani',
  BG: 'bulgarian',
  CS: 'czech',
  DA: 'danish',
  EL: 'greek',
  FI: 'finnish',
  HU: 'hungarian',
  IT: 'italian',
  KO: 'korean',
  NL: 'dutch',
  PL: 'polish',
  PT: 'portuguese',
  RO: 'romanian',
  RU: 'russian',
  SV: 'swedish',
  UK: 'ukrainian',
  ZH: 'chinese',
};

export const DEFAULT_WEB_LOOKUP_SETTINGS: WebLookupSettings = {
  sources: BUILTIN_WEB_SOURCES.map(({ id, name, urlTemplate, enabled }) => ({
    id,
    name,
    urlTemplate,
    enabled,
  })),
  openAllDirectly: false,
};

/** Returns what is wrong with a template, or null when it can be used. */
export function validateUrlTemplate(template: string): string | null {
  const trimmed = template.trim();
  if (!trimmed.includes('{query}')) {
    return 'Adreste aranan metnin yerini gösteren {query} bulunmalı.';
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return 'Adres https:// veya http:// ile başlamalı.';
  }
  // The searched text may only fill the path or the query string, never pick the site
  const authority = trimmed.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
  if (!authority) return 'Geçerli bir adres girin.';
  if (authority.includes('{')) return '{query} site adının içinde kullanılamaz.';
  if (authority.includes('@')) return 'Adres kullanıcı adı veya parola içeremez.';
  try {
    return new URL(trimmed.replaceAll('{query}', 'a')).hostname
      ? null
      : 'Geçerli bir adres girin.';
  } catch {
    return 'Geçerli bir adres girin.';
  }
}

/** Selection as a dictionary query: no tags, one line, bounded length. */
export function cleanLookupQuery(raw: string): string {
  const text = readingParts(raw)
    .map((part) => (part.isTag ? ' ' : part.text))
    .join('');
  return Array.from(text.replace(/\s+/g, ' ').trim())
    .slice(0, MAX_QUERY_LENGTH)
    .join('')
    .trim();
}

/**
 * The word that touches `pos`; a Turkish suffix after an apostrophe is left out.
 * At the end of a sentence, where a segment opens, it is the last word.
 */
export function wordAt(text: string, pos: number): string {
  const caret = Math.max(0, Math.min(pos, text.length));
  const head = text.slice(0, caret);
  const before = /[\p{L}\p{N}-]*$/u.exec(head)?.[0] ?? '';
  const after = /^[\p{L}\p{N}-]*/u.exec(text.slice(caret))?.[0] ?? '';
  const word = (before + after).replace(/^-+|-+$/g, '');
  return word || (/([\p{L}\p{N}-]*[\p{L}\p{N}])\p{P}+$/u.exec(head)?.[1] ?? '');
}

export function buildLookupUrl(
  source: WebSource,
  query: string,
  pair: LangPair
): string | null {
  const text = cleanLookupQuery(query);
  if (!text || validateUrlTemplate(source.urlTemplate)) return null;
  const values: Record<string, string> = {
    query: encodeURIComponent(text),
    source: pair.source.toLowerCase(),
    target: pair.target.toLowerCase(),
    sourceName: ENGLISH_NAMES[pair.source],
    targetName: ENGLISH_NAMES[pair.target],
  };
  return new URL(
    source.urlTemplate
      .trim()
      .replace(/\{(query|source|target|sourceName|targetName)\}/g, (_, k) => values[k])
  ).toString();
}

export function unsupportedReason(
  source: WebSource,
  pair: LangPair
): string | null {
  const builtin = BUILTIN_WEB_SOURCES.find((b) => b.id === source.id);
  return builtin?.unsupported?.(pair) ?? null;
}

/** What "open all" opens: enabled sources that cover the language pair. */
export function usableSources(
  settings: WebLookupSettings,
  pair: LangPair
): WebSource[] {
  return settings.sources.filter(
    (s) => s.enabled && !unsupportedReason(s, pair)
  );
}

/** Keeps the saved order and choices; built-in addresses always come from the app. */
export function normalizeWebLookupSettings(raw: unknown): WebLookupSettings {
  const saved = (raw ?? {}) as Partial<WebLookupSettings>;
  const sources: WebSource[] = [];
  for (const item of Array.isArray(saved.sources) ? saved.sources : []) {
    if (!item || typeof item.id !== 'string') continue;
    if (sources.some((s) => s.id === item.id)) continue;
    const enabled = item.enabled !== false;
    const builtin = DEFAULT_WEB_LOOKUP_SETTINGS.sources.find(
      (b) => b.id === item.id
    );
    if (builtin) {
      sources.push({ ...builtin, enabled });
    } else if (
      typeof item.name === 'string' &&
      item.name.trim() &&
      typeof item.urlTemplate === 'string' &&
      !validateUrlTemplate(item.urlTemplate)
    ) {
      sources.push({
        id: item.id,
        name: item.name.trim(),
        urlTemplate: item.urlTemplate.trim(),
        enabled,
        isCustom: true,
      });
    }
  }
  for (const builtin of DEFAULT_WEB_LOOKUP_SETTINGS.sources) {
    if (!sources.some((s) => s.id === builtin.id)) sources.push(builtin);
  }
  return { sources, openAllDirectly: saved.openAllDirectly === true };
}

export function loadWebLookupSettings(): WebLookupSettings {
  try {
    return normalizeWebLookupSettings(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    );
  } catch {
    return DEFAULT_WEB_LOOKUP_SETTINGS;
  }
}

export function saveWebLookupSettings(settings: WebLookupSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

