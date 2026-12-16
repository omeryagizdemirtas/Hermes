import type { GlossaryTerm, LanguageCode } from '../types/qa';
import {
  containsTurkishSpecificChars,
  isTurkicLang,
  normalizeForSearch,
} from './textNorm';

const TURKISH_VOWELS = new Set(['a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü']);

const CONSONANT_SOFTENING: Record<string, string> = {
  p: 'b',
  ç: 'c',
  t: 'd',
  k: 'ğ',
};

/**
 * Common Turkish 2-syllable nouns exhibiting narrow-vowel drop (ünlü düşmesi)
 * before vowel-initial inflectional suffixes.
 */
const VOWEL_DROP_STEMS: Record<string, string[]> = {
  kayıt: ['kayd'],
  metin: ['metn'],
  resim: ['resm'],
  isim: ['ism'],
  hüküm: ['hükm'],
  şehir: ['şehr'],
  ağız: ['ağz'],
  beyin: ['beyn'],
  ömür: ['ömr'],
  izin: ['izn'],
  akıl: ['akl'],
  vakit: ['vakt'],
  kısım: ['kısm'],
  şekil: ['şekl'],
  fikir: ['fikr'],
  nehir: ['nehr'],
  oğul: ['oğl'],
  göğüs: ['göğs'],
  burun: ['burn'],
  karın: ['karn'],
  alın: ['aln'],
  uyku: ['uyk'],
  devir: ['devr'],
  sabır: ['sabr'],
  sürüm: ['sürm'],
  çevrim: ['çevrm'],
  nesil: ['nesl'],
  asıl: ['asl'],
  emir: ['emr'],
  zihin: ['zihn'],
  hacim: ['hacm'],
  nakit: ['nakd'],
};

/**
 * Comprehensive set of productive Turkish inflectional and derivational
 * suffix morphemes (normalized to Turkish lowercase), ordered for fast DP
 * segmentation of agglutinative suffix chains (e.g. `bölümlerinden`,
 * `sözleşmelerimizdeki`, `kitabın`, `ağacı`, `istanbul'da`).
 */
const TURKISH_SUFFIX_MORPHEMES: readonly string[] = [
  // Multi-syllable / compound common suffixes
  'lerimiz',
  'larımız',
  'leriniz',
  'larınız',
  'lerden',
  'lardan',
  'lerde',
  'larda',
  'lerin',
  'ların',
  'leri',
  'ları',
  'lere',
  'lara',
  'ler',
  'lar',
  'ndaki',
  'ndeki',
  'daki',
  'deki',
  'taki',
  'teki',
  'ndan',
  'nden',
  'dan',
  'den',
  'tan',
  'ten',
  'nda',
  'nde',
  'da',
  'de',
  'ta',
  'te',
  'nın',
  'nin',
  'nun',
  'nün',
  'ımız',
  'imiz',
  'umuz',
  'ümüz',
  'ınız',
  'iniz',
  'unuz',
  'ünüz',
  'mız',
  'miz',
  'muz',
  'müz',
  'nız',
  'niz',
  'nuz',
  'nüz',
  'sınız',
  'siniz',
  'sunuz',
  'sünüz',
  'yla',
  'yle',
  'la',
  'le',
  'nca',
  'nce',
  'ca',
  'ce',
  'ça',
  'çe',
  'sız',
  'siz',
  'suz',
  'süz',
  'lık',
  'lik',
  'luk',
  'lük',
  'lığ',
  'liğ',
  'luğ',
  'lüğ',
  'cık',
  'cik',
  'cuk',
  'cük',
  'çık',
  'çik',
  'çuk',
  'çük',
  'sal',
  'sel',
  'dır',
  'dir',
  'dur',
  'dür',
  'tır',
  'tir',
  'tur',
  'tür',
  'mış',
  'miş',
  'muş',
  'müş',
  'yor',
  'acak',
  'ecek',
  'acağ',
  'eceğ',
  'arak',
  'erek',
  'mak',
  'mek',
  'maz',
  'mez',
  'yken',
  'ken',
  'ysa',
  'yse',
  'yız',
  'yiz',
  'yuz',
  'yüz',
  'sın',
  'sin',
  'sun',
  'sün',
  'cı',
  'ci',
  'cu',
  'cü',
  'çı',
  'çi',
  'çu',
  'çü',
  'lı',
  'li',
  'lu',
  'lü',
  'ki',
  'sı',
  'si',
  'su',
  'sü',
  'yı',
  'yi',
  'yu',
  'yü',
  'nı',
  'ni',
  'nu',
  'nü',
  'ya',
  'ye',
  'na',
  'ne',
  'ım',
  'im',
  'um',
  'üm',
  'ın',
  'in',
  'un',
  'ün',
  'ız',
  'iz',
  'uz',
  'üz',
  'ma',
  'me',
  'sa',
  'se',
  'm',
  'n',
  'a',
  'e',
  'ı',
  'i',
  'u',
  'ü',
];

const SUFFIX_SET = new Set<string>(TURKISH_SUFFIX_MORPHEMES);
const MAX_MORPHEME_LEN = 7;

interface StemVariant {
  stem: string;
  requiresVowelSuffix: boolean;
}

/**
 * Verifies whether `remainder` (already Turkish-lowercased, apostrophe stripped)
 * cleanly decomposes into a sequence of valid Turkish suffixes.
 */
export function isValidTurkishSuffixChain(
  remainder: string,
  requiresVowelStart = false
): boolean {
  if (!remainder) return !requiresVowelStart;

  // Reject excessive length or non-letter characters inside suffix chain
  if (remainder.length > 24 || !/^\p{L}+$/u.test(remainder)) {
    return false;
  }

  if (requiresVowelStart && !TURKISH_VOWELS.has(remainder[0])) {
    return false;
  }

  const n = remainder.length;
  const dp = new Uint8Array(n + 1);
  dp[0] = 1;

  for (let i = 0; i < n; i++) {
    if (!dp[i]) continue;
    const maxEnd = Math.min(n, i + MAX_MORPHEME_LEN);
    for (let j = i + 1; j <= maxEnd; j++) {
      const piece = remainder.slice(i, j);
      if (SUFFIX_SET.has(piece)) {
        dp[j] = 1;
      }
    }
  }

  return dp[n] === 1;
}

/**
 * Generates surface stem variants for a single normalized Turkish word:
 * - exact lemma
 * - consonant softening (`p->b`, `ç->c`, `t->d`, `k->ğ`, `nk->ng`)
 * - common vowel-drop stems (`kayıt->kayd`, `metin->metn`, etc.)
 * - possessive-stem base for compound nouns ending in `ğı/ği/ğu/ğü` (`belleği -> bellek/belleğ`)
 */
export function buildTurkishStemVariants(normalizedWord: string): StemVariant[] {
  const clean = normalizedWord.trim();
  if (!clean) return [];

  const variants: StemVariant[] = [{ stem: clean, requiresVowelSuffix: false }];
  const seen = new Set<string>([`${clean}:0`]);

  const add = (stem: string, requiresVowelSuffix: boolean) => {
    if (!stem) return;
    const key = `${stem}:${requiresVowelSuffix ? 1 : 0}`;
    if (!seen.has(key)) {
      seen.add(key);
      variants.push({ stem, requiresVowelSuffix });
    }
  };

  const lastChar = clean.slice(-1);

  // `nk` -> `ng` softening (e.g., renk -> rengi, denk -> dengi)
  if (clean.length >= 4 && clean.endsWith('nk')) {
    add(clean.slice(0, -1) + 'g', true);
  } else if (clean.length >= 3 && CONSONANT_SOFTENING[lastChar]) {
    // Standard consonant softening (`kitap -> kitab`, `ağaç -> ağac`, `kanıt -> kanıd`, `çocuk -> çocuğ`)
    add(clean.slice(0, -1) + CONSONANT_SOFTENING[lastChar], true);
  }

  // Known narrow-vowel drop stems (`kayıt -> kayd`, `metin -> metn`, `hüküm -> hükm`)
  const dropList = VOWEL_DROP_STEMS[clean];
  if (dropList) {
    for (const dropped of dropList) {
      add(dropped, true);
    }
  }

  // Turkish compound possessive noun head (`çeviri belleği` -> base `bellek` / `belleğ`,
  // `kullanıcı sözleşmesi` -> base `sözleşme`)
  if (clean.length >= 5) {
    if (/(?:ğı|ği|ğu|ğü)$/.test(clean)) {
      const rootWithSoft = clean.slice(0, -1); // belleğ
      const rootHard = clean.slice(0, -2) + 'k'; // bellek
      add(rootWithSoft, true);
      add(rootHard, false);
    } else if (/(?:sı|si|su|sü)$/.test(clean) && clean.length >= 6) {
      // e.g., sözleşmesi -> sözleşme
      add(clean.slice(0, -2), false);
    }
  }

  return variants;
}

interface TokenSpan {
  word: string; // normalized word (with apostrophe intact if present)
  start: number;
  end: number;
}

/**
 * Splits normalized text into word tokens preserving apostrophes inside proper
 * nouns (`istanbul'da`, `türkiye’nin`).
 */
function tokenizeNormalizedWords(normalizedText: string): TokenSpan[] {
  const spans: TokenSpan[] = [];
  const re = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
  for (const m of normalizedText.matchAll(re)) {
    const start = m.index ?? 0;
    spans.push({
      word: m[0],
      start,
      end: start + m[0].length,
    });
  }
  return spans;
}

const UNROUNDED_VOWELS = new Set(['a', 'ı', 'e', 'i']);
const FRONT_VOWELS = new Set(['e', 'i', 'ö', 'ü']);
const BACK_VOWELS = new Set(['a', 'ı', 'o', 'u']);
const ROUNDED_VOWELS = new Set(['o', 'ö', 'u', 'ü']);

function findLastTurkishVowel(word: string): string | null {
  for (let i = word.length - 1; i >= 0; i--) {
    if (TURKISH_VOWELS.has(word[i])) return word[i];
  }
  return null;
}

function findFirstTurkishVowel(word: string): string | null {
  for (let i = 0; i < word.length; i++) {
    if (TURKISH_VOWELS.has(word[i])) return word[i];
  }
  return null;
}

/**
 * Checks core Turkish vowel harmony (rounding + frontness) between a stem's
 * last vowel and the first vowel of an attached suffix chain, blocking false
 * prefix hits like `kan` -> `kanun` while preserving palatal loanwords (`saati`,
 * `kontrolü`, `kalbi`) and invariant suffixes (`-yor`, `-ki`, `-ken`).
 */
function respectsTurkishFirstSuffixHarmony(
  stem: string,
  remainder: string
): boolean {
  if (!remainder) return true;
  if (
    remainder.startsWith('yor') ||
    remainder.startsWith('ki') ||
    remainder.startsWith('ken')
  ) {
    return true;
  }

  const stemVowel = findLastTurkishVowel(stem);
  const suffixVowel = findFirstTurkishVowel(remainder);
  if (!stemVowel || !suffixVowel) return true;

  // Unrounded stems (`a, ı, e, i`) never take rounded suffix vowels (`u, ü, o, ö`)
  if (UNROUNDED_VOWELS.has(stemVowel) && ROUNDED_VOWELS.has(suffixVowel)) {
    return false;
  }

  // Front stems (`e, i, ö, ü`) never take back suffix vowels (`a, ı, o, u`)
  if (FRONT_VOWELS.has(stemVowel) && BACK_VOWELS.has(suffixVowel)) {
    return false;
  }

  return true;
}

/**
 * Checks whether a single normalized candidate word in the text matches a
 * single normalized glossary term word (with Turkish stem softening, vowel
 * drop, apostrophe inflection, and suffix chain validation when `turkishMode`
 * is enabled).
 */
export function matchesTurkishInflectedWord(
  candidateWord: string,
  termWord: string,
  turkishMode = true
): boolean {
  if (!candidateWord || !termWord) return false;
  if (candidateWord === termWord) return true;

  // Handle apostrophe-inflected form (e.g., `istanbul'da` vs `istanbul`, `api'nin` vs `api`)
  const aposIdx = candidateWord.search(/['’]/);
  if (aposIdx > 0) {
    const basePart = candidateWord.slice(0, aposIdx);
    const suffixPart = candidateWord.slice(aposIdx + 1);
    if (basePart === termWord) {
      if (!turkishMode) return true;
      return isValidTurkishSuffixChain(suffixPart, false);
    }
  }

  if (!turkishMode) {
    // Basic English plural/possessive tolerance when non-Turkish
    if (
      candidateWord === `${termWord}s` ||
      candidateWord === `${termWord}es` ||
      (termWord.endsWith('y') &&
        candidateWord === `${termWord.slice(0, -1)}ies`)
    ) {
      return true;
    }
    return false;
  }

  const cleanCandidate = candidateWord.replace(/['’]/g, '');
  if (cleanCandidate === termWord) return true;

  const variants = buildTurkishStemVariants(termWord);
  for (const variant of variants) {
    if (!cleanCandidate.startsWith(variant.stem)) continue;
    const remainder = cleanCandidate.slice(variant.stem.length);
    if (remainder === '' && !variant.requiresVowelSuffix) {
      return true;
    }
    if (
      respectsTurkishFirstSuffixHarmony(variant.stem, remainder) &&
      isValidTurkishSuffixChain(remainder, variant.requiresVowelSuffix)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether `term` (single- or multi-word) appears in `text`, tolerating
 * Turkish agglutinative suffixes, consonant softening (`p→b`, `ç→c`, `t→d`,
 * `k→ğ`), apostrophe inflections (`istanbul'da`), and Turkish `İ/i/I/ı`
 * casing rules.
 */
export function matchesGlossaryTermInText(
  text: string,
  term: string,
  lang?: LanguageCode | string
): boolean {
  const trimmedTerm = term.trim();
  if (!text || !trimmedTerm) return false;

  const useTurkish =
    (lang ? isTurkicLang(lang) : false) ||
    containsTurkishSpecificChars(trimmedTerm) ||
    containsTurkishSpecificChars(text);
  const effectiveLang = useTurkish ? 'tr' : (lang ?? 'en');

  const normText = normalizeForSearch(text, effectiveLang);
  const normTerm = normalizeForSearch(trimmedTerm, effectiveLang);
  if (!normText || !normTerm) return false;

  const termWords = tokenizeNormalizedWords(normTerm).map((t) => t.word);
  if (termWords.length === 0) return false;

  const textWords = tokenizeNormalizedWords(normText);
  if (textWords.length < termWords.length) return false;

  const lastTermIdx = termWords.length - 1;

  for (let i = 0; i <= textWords.length - termWords.length; i++) {
    let allMatched = true;
    for (let j = 0; j < termWords.length; j++) {
      const candidate = textWords[i + j].word;
      const expected = termWords[j];
      const isLastWord = j === lastTermIdx;
      const matched = isLastWord
        ? matchesTurkishInflectedWord(candidate, expected, useTurkish)
        : candidate === expected ||
          (useTurkish && matchesTurkishInflectedWord(candidate, expected, true));
      if (!matched) {
        allMatched = false;
        break;
      }
    }
    if (allMatched) return true;
  }

  return false;
}

/**
 * Filters a project's glossary to terms relevant for the active source segment
 * (used by AGT pre-translation prompt builder to inject exact mandatory &
 * forbidden terminology without bloating context).
 */
export function matchGlossaryTermsForSource(
  sourceText: string,
  glossaryTerms: GlossaryTerm[],
  sourceLang?: LanguageCode | string
): {
  matchedApproved: GlossaryTerm[];
  matchedForbidden: GlossaryTerm[];
} {
  if (!sourceText.trim() || glossaryTerms.length === 0) {
    return { matchedApproved: [], matchedForbidden: [] };
  }

  const matchedApproved: GlossaryTerm[] = [];
  const matchedForbidden: GlossaryTerm[] = [];

  for (const term of glossaryTerms) {
    const hasSrc = term.source.trim().length > 0;
    const hasTgt = term.target.trim().length > 0;
    if (!hasTgt) continue;

    if (term.forbidden) {
      // Include global forbidden terms (no source) OR source-matched forbidden terms
      if (!hasSrc || matchesGlossaryTermInText(sourceText, term.source, sourceLang)) {
        matchedForbidden.push(term);
      }
    } else if (
      hasSrc &&
      matchesGlossaryTermInText(sourceText, term.source, sourceLang)
    ) {
      matchedApproved.push(term);
    }
  }

  return { matchedApproved, matchedForbidden };
}
