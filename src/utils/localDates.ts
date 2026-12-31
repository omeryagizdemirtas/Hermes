import { LANGUAGE_OPTIONS, type LanguageCode } from '../types/qa';

/** Month names used in Syria, Lebanon, Jordan and Iraq; Intl gives the Egyptian ones. */
const LEVANTINE_MONTHS = [
  'كانون الثاني',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
  'حزيران',
  'تموز',
  'آب',
  'أيلول',
  'تشرين الأول',
  'تشرين الثاني',
  'كانون الأول',
];

/** Gregorian calendar and 0-9, whatever the region prefers. */
function localeOf(lang: LanguageCode): string {
  const iso = LANGUAGE_OPTIONS.find((o) => o.code === lang)?.iso ?? 'tr-TR';
  return `${iso}-u-ca-gregory-nu-latn`;
}

const monthCache = new Map<LanguageCode, ReadonlyMap<string, number>>();

/** Lower-cased month names of a language, as written inside and outside a date. */
export function monthNamesOf(lang: LanguageCode): ReadonlyMap<string, number> {
  const cached = monthCache.get(lang);
  if (cached) return cached;
  const names = new Map<string, number>();
  const shapes: Intl.DateTimeFormatOptions[] = (['long', 'short'] as const).flatMap(
    (month) => [{ month }, { day: 'numeric', month, year: 'numeric' }]
  );
  for (const shape of shapes) {
    const format = new Intl.DateTimeFormat(localeOf(lang), { ...shape, timeZone: 'UTC' });
    for (let month = 0; month < 12; month++) {
      const name = format
        .formatToParts(Date.UTC(2026, month, 14))
        .find((part) => part.type === 'month')
        ?.value.replace(/\.$/, '')
        .toLowerCase();
      // Chinese, Japanese and Korean months are numbers
      if (name && !/\d/.test(name)) names.set(name, month + 1);
    }
  }
  if (lang === 'AR') LEVANTINE_MONTHS.forEach((name, i) => names.set(name, i + 1));
  monthCache.set(lang, names);
  return names;
}

export function formatLongDate(
  date: { year: number; month: number; day: number },
  lang: LanguageCode
): string {
  return new Intl.DateTimeFormat(localeOf(lang), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(date.year, date.month - 1, date.day));
}

/** Languages that group thousands with a space: 1 250 000. */
const SPACE_GROUPING = new Set<LanguageCode>([
  'BG', 'CS', 'ES', 'FI', 'FR', 'HU', 'PL', 'PT', 'RU', 'SV', 'UK',
]);
/** Languages that write 149.90 with a point. */
const POINT_DECIMALS = new Set<LanguageCode>(['AR', 'EN', 'JA', 'KO', 'ZH']);

export function groupsWithSpaces(lang: LanguageCode | undefined): boolean {
  return lang !== undefined && SPACE_GROUPING.has(lang);
}

export function usesDecimalComma(lang: LanguageCode): boolean {
  return !POINT_DECIMALS.has(lang);
}
