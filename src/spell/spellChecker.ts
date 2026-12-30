import type { GlossaryTerm, LanguageCode } from '../types/qa';
import { parseAtomicTags } from '../utils/atomicTags';
import { extractTags } from '../utils/tagUtils';
import { normalizeForSearch } from '../utils/textNorm';
import {
  isValidTurkishSuffixChain,
  matchesTurkishInflectedWord,
} from '../utils/turkishMorph';
import type { SpellDictionary } from './spellDictionary';
import { suggestCorrections } from './suggestions';

export type SpellLanguage = 'TR' | 'EN';

export interface SpellFinding {
  /** The word as written, without a suffix after an apostrophe. */
  word: string;
  /** Every place where this exact word occurs in the target. */
  ranges: Array<{ start: number; end: number }>;
  suggestions: string[];
}

export interface SpellChecker {
  check(target: string, source: string): SpellFinding[];
}

interface SpellCheckerOptions {
  dictionary: SpellDictionary;
  language: SpellLanguage;
  glossaryTerms: GlossaryTerm[];
  /** Project and personal dictionaries. */
  customWords: string[];
}

export function isSpellCheckSupported(
  language: LanguageCode | undefined
): language is SpellLanguage {
  return language === 'TR' || language === 'EN';
}

/** Everything that is not prose: these spans are blanked before words are read. */
const NON_PROSE_PATTERNS: RegExp[] = [
  /`[^`]*`/g, // code
  /(?<!\p{L})[a-z][a-z0-9+.-]*:\/\/[^\s<>"]+/giu, // URLs
  /(?<![\p{L}\p{N}])www\.[^\s<>"]+/giu,
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+/gu, // e-mail
  /(?<![\p{L}\p{N}])[a-z]:\\\S*/giu, // Windows paths
  /(?<!\S)[/~]\S+/g, // Unix paths
  /\S*[\\_@#$]\S*/g, // identifiers, mentions, hashtags, variables
  /%\(?[a-z@][\w@]*\)?[a-z%]?/gi, // %ld, %@, %(name)s, %PATH%
  /&#?\w+;/g, // entities
  /(?<!\S)-{1,2}[a-z][\w-]*/gi, // command line flags
  /(?<![\p{L}\p{N}])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,5}(?![\p{L}\p{N}])/giu, // example.com, file.txt
  /[\p{L}\p{N}]*(?:[-'’.,:/][\p{L}\p{N}]+)*\p{N}[\p{L}\p{N}]*(?:[-'’.,:/][\p{L}\p{N}]+)*/gu, // numbers and codes
];

const WORD_RE = /\p{L}[\p{L}\p{M}]*(?:['’]\p{L}[\p{L}\p{M}]*)*/gu;
const MAX_WORDS_WITH_SUGGESTIONS = 500;

function maskNonProse(text: string): string {
  const chars = text.split('');
  const blank = (start: number, end: number) => {
    for (let i = start; i < end; i++) chars[i] = ' ';
  };
  for (const tag of [...parseAtomicTags(text), ...extractTags(text)]) {
    blank(tag.start, tag.end);
  }
  for (const pattern of NON_PROSE_PATTERNS) {
    for (const m of chars.join('').matchAll(pattern)) {
      blank(m.index, m.index + m[0].length);
    }
  }
  return chars.join('');
}

/** Circumflexes are optional in Turkish (zekâ / zeka). */
function dropCircumflexes(word: string): string {
  return word.replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
}

/** A word in search form; the other language's casing too: "Item" is "item", not "ıtem". */
function searchForms(word: string, language: SpellLanguage): string[] {
  const forms = [normalizeForSearch(word, language), word.toLowerCase()];
  return [...new Set(forms.map(dropCircumflexes))];
}

/** Whether `word` is `term`, possibly with an ending. */
function isFormOf(word: string, term: string, turkish: boolean): boolean {
  if (word === term) return true;
  if (term.length < 2 || !word.startsWith(term.slice(0, 2))) return false;
  if (matchesTurkishInflectedWord(word, term, turkish)) return true;
  // Foreign words take endings by pronunciation, so any harmony is accepted
  return (
    turkish &&
    term.length >= 3 &&
    word.startsWith(term) &&
    isValidTurkishSuffixChain(word.slice(term.length))
  );
}

/** Words of a text in search form, used to exempt terms and copied source words. */
function wordsOf(text: string, language: SpellLanguage): string[] {
  return (text.match(WORD_RE) ?? []).flatMap((w) =>
    searchForms(w.replace(/['’].*$/, ''), language)
  );
}

/** Tests whether a word is one of the words in `texts`, possibly inflected. */
export function createWordMatcher(
  texts: string[],
  language: SpellLanguage
): (word: string) => boolean {
  const terms = new Set(texts.flatMap((text) => wordsOf(text, language)));
  return (word) =>
    terms.size > 0 &&
    searchForms(word, language).some((form) => {
      if (terms.has(form)) return true;
      for (const term of terms) {
        if (isFormOf(form, term, language === 'TR')) return true;
      }
      return false;
    });
}

/** Replaces every occurrence of a reported word, leaving tags and codes alone. */
export function replaceMisspelling(
  target: string,
  word: string,
  replacement: string
): string {
  let result = '';
  let copied = 0;
  for (const m of maskNonProse(target).matchAll(WORD_RE)) {
    if (m[0].replace(/['’].*$/, '') !== word) continue;
    result += target.slice(copied, m.index) + replacement;
    copied = m.index + word.length;
  }
  return result + target.slice(copied);
}

export function createSpellChecker({
  dictionary,
  language,
  glossaryTerms,
  customWords,
}: SpellCheckerOptions): SpellChecker {
  const turkish = language === 'TR';
  const lower = (w: string) => w.toLocaleLowerCase(turkish ? 'tr' : 'en');
  const verdicts = new Map<string, boolean>();
  const suggestionCache = new Map<string, string[]>();

  const isAllowed = createWordMatcher(
    [...glossaryTerms.flatMap((t) => [t.source, t.target]), ...customWords],
    language
  );

  const inDictionary = (word: string): boolean => {
    const known = verdicts.get(word);
    if (known !== undefined) return known;
    const small = lower(word);
    const title = word[0] + small.slice(1);
    const plain = turkish ? dropCircumflexes(small) : small;
    const ok =
      dictionary.has(word) ||
      // A lower-case word may not match a name ("ankara")
      (word !== small && (dictionary.has(small) || dictionary.has(title))) ||
      (plain !== small && dictionary.has(plain));
    verdicts.set(word, ok);
    return ok;
  };

  const suggest = (word: string): string[] => {
    const cached = suggestionCache.get(word);
    if (cached) return cached;
    if (suggestionCache.size >= MAX_WORDS_WITH_SUGGESTIONS) return [];
    const allCaps = word.length > 1 && word === word.toLocaleUpperCase('tr');
    const capitalized = word[0] !== lower(word[0]);
    const locale = turkish ? 'tr' : 'en';
    const result = suggestCorrections(lower(word), dictionary, turkish).map(
      (s) =>
        allCaps
          ? s.toLocaleUpperCase(locale)
          : capitalized
            ? s[0].toLocaleUpperCase(locale) + s.slice(1)
            : s
    );
    suggestionCache.set(word, result);
    return result;
  };

  return {
    check(target, source) {
      const prose = maskNonProse(target);
      const findings = new Map<string, SpellFinding>();
      let isInSource: ((word: string) => boolean) | null = null;

      for (const m of prose.matchAll(WORD_RE)) {
        const token = m[0].replace(/’/g, "'");
        const start = m.index;
        const apostrophe = token.indexOf("'");
        // English contractions are dictionary words (don't); 's is not
        if (apostrophe > 0 && inDictionary(token)) continue;
        const word = apostrophe > 0 ? token.slice(0, apostrophe) : token;
        const end = start + word.length;

        const finding = findings.get(word);
        if (finding) {
          finding.ranges.push({ start, end });
          continue;
        }
        if (word.length < 3 || inDictionary(word)) continue;
        if (!/^[\p{Script=Latin}\p{M}]+$/u.test(word)) continue;

        const upper = word === word.toLocaleUpperCase('tr') || word === word.toUpperCase();
        if (upper && (word.length <= 5 || inDictionary(word.toLowerCase()))) continue;
        // iPhone, GitHub, McDonald
        if (!upper && /\p{Ll}\p{Lu}/u.test(word)) continue;
        // Short abbreviations: "örn.", "vb."
        if (word.length <= 4 && prose[end] === '.' && /^\s*[\p{Ll}\p{N}]/u.test(prose.slice(end + 1))) {
          continue;
        }
        const capitalized = /^\p{Lu}/u.test(word);
        // Kubernetes'te: in Turkish an apostrophe marks a proper noun
        if (turkish && apostrophe > 0 && capitalized) continue;

        // Terms, names and brands taken over from the source are intentional
        if (isAllowed(word)) continue;
        isInSource ??= createWordMatcher(
          (maskNonProse(source).match(WORD_RE) ?? []).filter((w) => w.length >= 3),
          language
        );
        if (isInSource(word)) continue;

        const suggestions = suggest(word);
        if (capitalized && !upper) {
          // Probably a name, unless it is one slip from a word; mid-sentence, short
          // words do not count because nearly every short name resembles some word
          const before = prose.slice(0, start).trimEnd();
          const startsSentence = before === '' || /[.!?…:;"“”«(\n•–—-]$/.test(before);
          if (suggestions.length === 0 || (!startsSentence && word.length < 6)) {
            continue;
          }
        }
        findings.set(word, { word, ranges: [{ start, end }], suggestions });
      }
      return [...findings.values()];
    },
  };
}
