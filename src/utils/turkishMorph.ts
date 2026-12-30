import type { GlossaryTerm, LanguageCode } from '../types/qa';
import { hasHangul, hasRtlChars, hasUnspacedChars } from './scripts';
import {
  findNormalizedWordMatches,
  containsTurkishSpecificChars,
  isTurkicLang,
  normalizeForSearch,
} from './textNorm';

const TURKISH_VOWELS = new Set(['a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü']);
const VOICELESS_CONSONANTS = new Set(['f', 's', 't', 'k', 'ç', 'ş', 'h', 'p']);

const CONSONANT_SOFTENING: Record<string, string> = {
  p: 'b',
  ç: 'c',
  t: 'd',
  k: 'ğ',
};

/**
 * Closed set of monosyllabic Turkish nouns that undergo final-stop softening
 * before vowel-initial suffixes (other monosyllabic stems like `kat`, `süt`,
 * `top`, `hat` do not soften).
 */
const MONOSYLLABIC_SOFTENING_STEMS: Record<string, string> = {
  kap: 'kab',
  cep: 'ceb',
  dip: 'dib',
  uç: 'uc',
  taç: 'tac',
  güç: 'güc',
  borç: 'borc',
  harç: 'harc',
  genç: 'genc',
  tunç: 'tunc',
  dinç: 'dinc',
  çok: 'çoğ',
  gök: 'göğ',
  tat: 'tad',
  but: 'bud',
  yurt: 'yurd',
  kurt: 'kurd',
  dört: 'dörd',
  kalp: 'kalb',
  harp: 'harb',
  darp: 'darb',
  kulp: 'kulb',
};

/**
 * Short Turkish loanwords with consonant gemination (ünsüz türemesi) before
 * vowel-initial inflectional suffixes (e.g. `hat` -> `hattı`/`hatta`, NOT
 * `hata`; `sır` -> `sırrı`, NOT `sıra`; `tıp` -> `tıbbı`, NOT `tıpa`).
 */
const CONSONANT_GEMINATION_STEMS: Record<string, string> = {
  hat: 'hatt',
  hak: 'hakk',
  ret: 'redd',
  sır: 'sırr',
  zam: 'zamm',
  tıp: 'tıbb',
  his: 'hiss',
  af: 'aff',
  zan: 'zann',
  şık: 'şıkk',
  had: 'hadd',
  şer: 'şerr',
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
  devir: ['devr'],
  sabır: ['sabr'],
  nesil: ['nesl'],
  asıl: ['asl'],
  emir: ['emr'],
  zihin: ['zihn'],
  hacim: ['hacm'],
  nakit: ['nakd'],
};

/**
 * Strict Turkish nominal inflectional morphotactics (no derivational suffixes
 * like `-lı/-li`, `-lık/-lik`, `-cı/-ci` so lexicalized words such as `bel` ->
 * `belli` do not false-match, and strict slot ordering so impossible case
 * stacks such as `kas` + `-a` + `-da` = `kasada` are rejected).
 *
 * Known limitation (intentional — requires a full Turkish root lexicon rather
 * than rule-based hacks): short stems whose valid single-letter dative/accusative
 * inflection is homographic with another root (e.g. `kas` -> `kasa`, `kar` ->
 * `kara`) still match as morphologically valid `stem + -a`.
 */
const PLURAL_SUFFIXES: readonly string[] = ['lar', 'ler'];

const POSS_AFTER_CONSONANT_NON3: readonly string[] = [
  'ımız',
  'imiz',
  'umuz',
  'ümüz',
  'ınız',
  'iniz',
  'unuz',
  'ünüz',
  'ım',
  'im',
  'um',
  'üm',
  'ın',
  'in',
  'un',
  'ün',
];

const POSS_AFTER_CONSONANT_3: readonly string[] = ['ı', 'i', 'u', 'ü'];

const POSS_AFTER_VOWEL_NON3: readonly string[] = [
  'mız',
  'miz',
  'muz',
  'müz',
  'nız',
  'niz',
  'nuz',
  'nüz',
  'm',
  'n',
];

const POSS_AFTER_VOWEL_3: readonly string[] = ['sı', 'si', 'su', 'sü'];

interface CaseSuffixDef {
  suffix: string;
  allowsKi: boolean;
}

const CASE_AFTER_3SG_OR_KI: readonly CaseSuffixDef[] = [
  { suffix: 'ndan', allowsKi: false },
  { suffix: 'nden', allowsKi: false },
  { suffix: 'nın', allowsKi: true },
  { suffix: 'nin', allowsKi: true },
  { suffix: 'nun', allowsKi: true },
  { suffix: 'nün', allowsKi: true },
  { suffix: 'nda', allowsKi: true },
  { suffix: 'nde', allowsKi: true },
  { suffix: 'yla', allowsKi: false },
  { suffix: 'yle', allowsKi: false },
  { suffix: 'nca', allowsKi: false },
  { suffix: 'nce', allowsKi: false },
  { suffix: 'nı', allowsKi: false },
  { suffix: 'ni', allowsKi: false },
  { suffix: 'nu', allowsKi: false },
  { suffix: 'nü', allowsKi: false },
  { suffix: 'na', allowsKi: false },
  { suffix: 'ne', allowsKi: false },
];

const CASE_AFTER_CONSONANT_BASE: readonly CaseSuffixDef[] = [
  { suffix: 'ın', allowsKi: true },
  { suffix: 'in', allowsKi: true },
  { suffix: 'un', allowsKi: true },
  { suffix: 'ün', allowsKi: true },
  { suffix: 'la', allowsKi: false },
  { suffix: 'le', allowsKi: false },
  { suffix: 'ı', allowsKi: false },
  { suffix: 'i', allowsKi: false },
  { suffix: 'u', allowsKi: false },
  { suffix: 'ü', allowsKi: false },
  { suffix: 'a', allowsKi: false },
  { suffix: 'e', allowsKi: false },
];

const CASE_AFTER_CONSONANT_VOICED: readonly CaseSuffixDef[] = [
  { suffix: 'dan', allowsKi: false },
  { suffix: 'den', allowsKi: false },
  { suffix: 'da', allowsKi: true },
  { suffix: 'de', allowsKi: true },
  { suffix: 'ca', allowsKi: false },
  { suffix: 'ce', allowsKi: false },
];

const CASE_AFTER_CONSONANT_VOICELESS: readonly CaseSuffixDef[] = [
  { suffix: 'tan', allowsKi: false },
  { suffix: 'ten', allowsKi: false },
  { suffix: 'ta', allowsKi: true },
  { suffix: 'te', allowsKi: true },
  { suffix: 'ça', allowsKi: false },
  { suffix: 'çe', allowsKi: false },
];

const CASE_AFTER_VOWEL: readonly CaseSuffixDef[] = [
  { suffix: 'dan', allowsKi: false },
  { suffix: 'den', allowsKi: false },
  { suffix: 'nın', allowsKi: true },
  { suffix: 'nin', allowsKi: true },
  { suffix: 'nun', allowsKi: true },
  { suffix: 'nün', allowsKi: true },
  { suffix: 'yla', allowsKi: false },
  { suffix: 'yle', allowsKi: false },
  { suffix: 'da', allowsKi: true },
  { suffix: 'de', allowsKi: true },
  { suffix: 'ca', allowsKi: false },
  { suffix: 'ce', allowsKi: false },
  { suffix: 'yı', allowsKi: false },
  { suffix: 'yi', allowsKi: false },
  { suffix: 'yu', allowsKi: false },
  { suffix: 'yü', allowsKi: false },
  { suffix: 'ya', allowsKi: false },
  { suffix: 'ye', allowsKi: false },
];

const COPULA_ANY_VOICED: readonly string[] = [
  'sınız',
  'siniz',
  'sunuz',
  'sünüz',
  'dır',
  'dir',
  'dur',
  'dür',
  'sın',
  'sin',
  'sun',
  'sün',
];

const COPULA_ANY_VOICELESS: readonly string[] = [
  'sınız',
  'siniz',
  'sunuz',
  'sünüz',
  'tır',
  'tir',
  'tur',
  'tür',
  'sın',
  'sin',
  'sun',
  'sün',
];

const COPULA_AFTER_VOWEL: readonly string[] = [
  'ymış',
  'ymiş',
  'ymuş',
  'ymüş',
  'yken',
  'ydı',
  'ydi',
  'ydu',
  'ydü',
  'yım',
  'yim',
  'yum',
  'yüm',
  'yız',
  'yiz',
  'yuz',
  'yüz',
  'ysa',
  'yse',
];

const COPULA_AFTER_CONSONANT_BASE: readonly string[] = [
  'mış',
  'miş',
  'muş',
  'müş',
  'ken',
  'ım',
  'im',
  'um',
  'üm',
  'ız',
  'iz',
  'uz',
  'üz',
  'sa',
  'se',
];

const COPULA_AFTER_CONSONANT_VOICED: readonly string[] = ['dı', 'di', 'du', 'dü'];
const COPULA_AFTER_CONSONANT_VOICELESS: readonly string[] = ['tı', 'ti', 'tu', 'tü'];

export interface SuffixChainOptions {
  stemEndsWithVowel?: boolean;
  stemEndsWithVoiceless?: boolean;
  stemLastVowel?: string | null;
  forbidVowelStart?: boolean;
  strictBacknessHarmony?: boolean;
}

interface StemVariant {
  stem: string;
  requiresVowelSuffix: boolean;
  forbidVowelSuffix?: boolean;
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

function countTurkishVowels(word: string): number {
  let count = 0;
  for (let i = 0; i < word.length; i++) {
    if (TURKISH_VOWELS.has(word[i])) count++;
  }
  return count;
}

function respectsHarmonyStep(
  prevVowel: string | null | undefined,
  suffix: string,
  isFirstSuffix: boolean,
  strictBacknessHarmony = false
): boolean {
  if (!prevVowel || !suffix) return true;
  if (suffix === 'ki' || suffix === 'ken' || suffix === 'yken') return true;

  const nextVowel = findFirstTurkishVowel(suffix);
  if (!nextVowel) return true;

  // Unrounded vowels (`a, ı, e, i`) never take rounded suffix vowels (`u, ü, o, ö`)
  if (UNROUNDED_VOWELS.has(prevVowel) && ROUNDED_VOWELS.has(nextVowel)) {
    return false;
  }

  // Front vowels (`e, i, ö, ü`) never take back suffix vowels (`a, ı, o, u`)
  if (FRONT_VOWELS.has(prevVowel) && BACK_VOWELS.has(nextVowel)) {
    return false;
  }

  // Suffix-to-suffix backness must also stay consistent (palatal loanword
  // exceptions like `saati`/`kontrolü`/`kalbi` only occur at consonant-final
  // non-apostrophe stem boundaries; apostrophe proper nouns like `Ankara'de`
  // enforce strict backness harmony).
  if (
    (!isFirstSuffix || strictBacknessHarmony) &&
    BACK_VOWELS.has(prevVowel) &&
    FRONT_VOWELS.has(nextVowel)
  ) {
    return false;
  }

  return true;
}

function getSurfaceEnding(
  suffix: string,
  prevEndsVowel: boolean | undefined,
  prevVoiceless: boolean | undefined
): { endsVowel: boolean | undefined; voiceless: boolean | undefined } {
  if (!suffix) return { endsVowel: prevEndsVowel, voiceless: prevVoiceless };
  const last = suffix[suffix.length - 1];
  const endsVowel = TURKISH_VOWELS.has(last);
  const voiceless = !endsVowel && VOICELESS_CONSONANTS.has(last);
  return { endsVowel, voiceless };
}

function matchCopulaTail(
  tail: string,
  endsVowel: boolean | undefined,
  voiceless: boolean | undefined,
  prevVowel: string | null | undefined,
  isFirstSuffix: boolean,
  allow3PlCopula: boolean,
  strictBacknessHarmony = false
): boolean {
  if (!tail) return true;

  const candidates: string[] = [];
  if (voiceless === true) {
    candidates.push(...COPULA_ANY_VOICELESS);
  } else if (voiceless === false) {
    candidates.push(...COPULA_ANY_VOICED);
  } else {
    candidates.push(...COPULA_ANY_VOICED, ...COPULA_ANY_VOICELESS);
  }

  if (endsVowel === true) {
    candidates.push(...COPULA_AFTER_VOWEL);
    if (allow3PlCopula) candidates.push(...PLURAL_SUFFIXES);
  } else if (endsVowel === false) {
    candidates.push(...COPULA_AFTER_CONSONANT_BASE);
    if (voiceless === true) {
      candidates.push(...COPULA_AFTER_CONSONANT_VOICELESS);
    } else if (voiceless === false) {
      candidates.push(...COPULA_AFTER_CONSONANT_VOICED);
    } else {
      candidates.push(
        ...COPULA_AFTER_CONSONANT_VOICED,
        ...COPULA_AFTER_CONSONANT_VOICELESS
      );
    }
  } else {
    candidates.push(
      ...COPULA_AFTER_VOWEL,
      ...COPULA_AFTER_CONSONANT_BASE,
      ...COPULA_AFTER_CONSONANT_VOICED,
      ...COPULA_AFTER_CONSONANT_VOICELESS
    );
    if (allow3PlCopula) candidates.push(...PLURAL_SUFFIXES);
  }

  for (const cop of candidates) {
    if (
      tail === cop &&
      respectsHarmonyStep(prevVowel, cop, isFirstSuffix, strictBacknessHarmony)
    ) {
      return true;
    }
  }
  return false;
}

function matchNominalInflection(
  str: string,
  endsVowel: boolean | undefined,
  voiceless: boolean | undefined,
  prevVowel: string | null | undefined,
  isFirstSuffix: boolean,
  allowKiCycle: boolean,
  afterKi = false,
  strictBacknessHarmony = false
): boolean {
  if (!str) return true;

  // Step helper: after Case (or skipped Case), check optional `-ki` cycle or Copula
  const matchPostCase = (
    rest: string,
    ev: boolean | undefined,
    vl: boolean | undefined,
    pv: string | null | undefined,
    first: boolean,
    allowsKi: boolean,
    hasCaseOrPoss: boolean
  ): boolean => {
    if (!rest) return true;

    if (allowsKi && allowKiCycle && rest.startsWith('ki')) {
      const afterKiRest = rest.slice(2);
      if (!afterKiRest) return true;
      if (matchNominalInflection(afterKiRest, true, false, 'i', false, false, true)) {
        return true;
      }
    }

    return matchCopulaTail(
      rest,
      ev,
      vl,
      pv,
      first,
      hasCaseOrPoss,
      strictBacknessHarmony
    );
  };

  // Step helper: match optional Case slot (Slot 3)
  const matchCaseSlot = (
    rest: string,
    ev: boolean | undefined,
    vl: boolean | undefined,
    pv: string | null | undefined,
    first: boolean,
    needsPronominalN: boolean,
    hasPluralOrPoss: boolean
  ): boolean => {
    if (!rest) return true;

    // 1. Skip Case -> optional Copula
    if (matchPostCase(rest, ev, vl, pv, first, false, hasPluralOrPoss)) {
      return true;
    }

    // 2. Try matching Case suffix
    const caseDefs: CaseSuffixDef[] = [];
    if (needsPronominalN) {
      caseDefs.push(...CASE_AFTER_3SG_OR_KI);
    } else if (ev === true) {
      caseDefs.push(...CASE_AFTER_VOWEL);
    } else if (ev === false) {
      caseDefs.push(...CASE_AFTER_CONSONANT_BASE);
      if (vl === true) {
        caseDefs.push(...CASE_AFTER_CONSONANT_VOICELESS);
      } else if (vl === false) {
        caseDefs.push(...CASE_AFTER_CONSONANT_VOICED);
      } else {
        caseDefs.push(
          ...CASE_AFTER_CONSONANT_VOICED,
          ...CASE_AFTER_CONSONANT_VOICELESS
        );
      }
    } else {
      // Unknown stem ending (e.g. acronym after apostrophe): permit vowel/consonant case forms
      caseDefs.push(
        ...CASE_AFTER_VOWEL,
        ...CASE_AFTER_CONSONANT_BASE,
        ...CASE_AFTER_CONSONANT_VOICED,
        ...CASE_AFTER_CONSONANT_VOICELESS,
        ...CASE_AFTER_3SG_OR_KI
      );
    }

    for (const def of caseDefs) {
      if (!rest.startsWith(def.suffix)) continue;
      if (!respectsHarmonyStep(pv, def.suffix, first, strictBacknessHarmony))
        continue;
      const nextRest = rest.slice(def.suffix.length);
      const nextEnd = getSurfaceEnding(def.suffix, ev, vl);
      const nextVowel = findLastTurkishVowel(def.suffix) ?? pv;
      if (
        matchPostCase(
          nextRest,
          nextEnd.endsVowel,
          nextEnd.voiceless,
          nextVowel,
          false,
          def.allowsKi,
          true
        )
      ) {
        return true;
      }
    }

    return false;
  };

  // Step helper: match optional Possessive slot (Slot 2)
  const matchPossSlot = (
    rest: string,
    ev: boolean | undefined,
    vl: boolean | undefined,
    pv: string | null | undefined,
    first: boolean,
    hasPlural: boolean
  ): boolean => {
    if (!rest) return true;

    // 1. Skip Possessive -> Case / Copula
    if (matchCaseSlot(rest, ev, vl, pv, first, afterKi && !hasPlural, hasPlural)) {
      return true;
    }

    // Direct possessive does not attach immediately after `-ki` without `-ler`
    if (afterKi && !hasPlural) return false;

    const non3Poss: string[] = [];
    const thirdPoss: string[] = [];

    if (ev === true) {
      non3Poss.push(...POSS_AFTER_VOWEL_NON3);
      thirdPoss.push(...POSS_AFTER_VOWEL_3);
    } else if (ev === false) {
      non3Poss.push(...POSS_AFTER_CONSONANT_NON3);
      thirdPoss.push(...POSS_AFTER_CONSONANT_3);
    } else {
      non3Poss.push(...POSS_AFTER_CONSONANT_NON3, ...POSS_AFTER_VOWEL_NON3);
      thirdPoss.push(...POSS_AFTER_CONSONANT_3, ...POSS_AFTER_VOWEL_3);
    }

    for (const poss of non3Poss) {
      if (!rest.startsWith(poss)) continue;
      if (!respectsHarmonyStep(pv, poss, first, strictBacknessHarmony))
        continue;
      const nextRest = rest.slice(poss.length);
      const nextEnd = getSurfaceEnding(poss, ev, vl);
      const nextVowel = findLastTurkishVowel(poss) ?? pv;
      if (
        matchCaseSlot(
          nextRest,
          nextEnd.endsVowel,
          nextEnd.voiceless,
          nextVowel,
          false,
          false,
          true
        )
      ) {
        return true;
      }
    }

    for (const poss of thirdPoss) {
      if (!rest.startsWith(poss)) continue;
      if (!respectsHarmonyStep(pv, poss, first, strictBacknessHarmony))
        continue;
      const nextRest = rest.slice(poss.length);
      const nextEnd = getSurfaceEnding(poss, ev, vl);
      const nextVowel = findLastTurkishVowel(poss) ?? pv;
      if (
        matchCaseSlot(
          nextRest,
          nextEnd.endsVowel,
          nextEnd.voiceless,
          nextVowel,
          false,
          true,
          true
        )
      ) {
        return true;
      }
    }

    return false;
  };

  // Slot 1: Optional Plural (`-lar/-ler`)
  for (const pl of PLURAL_SUFFIXES) {
    if (!str.startsWith(pl)) continue;
    if (!respectsHarmonyStep(prevVowel, pl, isFirstSuffix, strictBacknessHarmony))
      continue;
    const nextRest = str.slice(pl.length);
    const nextVowel = findLastTurkishVowel(pl) ?? prevVowel;
    if (matchPossSlot(nextRest, false, false, nextVowel, false, true)) {
      return true;
    }
  }

  // Skip Slot 1 (Plural) -> Possessive / Case / Copula
  return matchPossSlot(str, endsVowel, voiceless, prevVowel, isFirstSuffix, false);
}

/**
 * Verifies whether `remainder` (already Turkish-lowercased, apostrophe stripped)
 * conforms to Turkish nominal inflectional morphotactics:
 *   `[Plural]? [Possessive]? [Case]? [-ki + nominal cycle]? [Copula]?`
 */
export function isValidTurkishSuffixChain(
  remainder: string,
  requiresVowelStart = false,
  options?: SuffixChainOptions
): boolean {
  if (!remainder) return !requiresVowelStart;

  // Reject excessive length or non-letter characters inside suffix chain
  if (remainder.length > 24 || !/^\p{L}+$/u.test(remainder)) {
    return false;
  }

  const startsWithVowel = TURKISH_VOWELS.has(remainder[0]);
  if (requiresVowelStart && !startsWithVowel) {
    return false;
  }
  if (options?.forbidVowelStart && startsWithVowel) {
    return false;
  }

  return matchNominalInflection(
    remainder,
    options?.stemEndsWithVowel,
    options?.stemEndsWithVoiceless,
    options?.stemLastVowel,
    true,
    true,
    false,
    Boolean(options?.strictBacknessHarmony)
  );
}

/**
 * Generates surface stem variants for a single normalized Turkish word:
 * - exact lemma (blocking vowel-initial suffixes on geminating stems like `hat`)
 * - consonant gemination (`hat -> hatt`, `hak -> hakk`, `sır -> sırr`, etc.)
 * - consonant softening (`p->b`, `ç->c`, `t->d`, `k->ğ`, `nk->ng`) for
 *   multi-syllable stems and the closed set of softening monosyllables
 * - common vowel-drop stems (`kayıt->kayd`, `metin->metn`, etc.)
 * - possessive-stem base for compound nouns ending in `ğı/ği/ğu/ğü` (`belleği -> bellek/belleğ`)
 */
export function buildTurkishStemVariants(
  normalizedWord: string,
  allowCompoundPossessiveDrop = false
): StemVariant[] {
  const clean = normalizedWord.trim();
  if (!clean) return [];

  const geminated = CONSONANT_GEMINATION_STEMS[clean];
  const variants: StemVariant[] = [
    {
      stem: clean,
      requiresVowelSuffix: false,
      ...(geminated ? { forbidVowelSuffix: true } : {}),
    },
  ];
  const seen = new Set<string>([`${clean}:0:${geminated ? 1 : 0}`]);

  const add = (
    stem: string,
    requiresVowelSuffix: boolean,
    forbidVowelSuffix = false
  ) => {
    if (!stem) return;
    const key = `${stem}:${requiresVowelSuffix ? 1 : 0}:${forbidVowelSuffix ? 1 : 0}`;
    if (!seen.has(key)) {
      seen.add(key);
      variants.push({
        stem,
        requiresVowelSuffix,
        ...(forbidVowelSuffix ? { forbidVowelSuffix: true } : {}),
      });
    }
  };

  if (geminated) {
    add(geminated, true);
  } else {
    const lastChar = clean.slice(-1);
    const monoSoft = MONOSYLLABIC_SOFTENING_STEMS[clean];

    if (monoSoft) {
      add(monoSoft, true);
    } else if (clean.length >= 4 && clean.endsWith('nk')) {
      // `nk` -> `ng` softening (e.g., renk -> rengi, denk -> dengi)
      add(clean.slice(0, -1) + 'g', true);
    } else if (
      countTurkishVowels(clean) >= 2 &&
      CONSONANT_SOFTENING[lastChar]
    ) {
      // Standard consonant softening for multi-syllable stems (`kitap -> kitab`, `ağaç -> ağac`, `kanıt -> kanıd`, `çocuk -> çocuğ`)
      add(clean.slice(0, -1) + CONSONANT_SOFTENING[lastChar], true);
    }
  }

  // Known narrow-vowel drop stems (`kayıt -> kayd`, `metin -> metn`, `hüküm -> hükm`)
  const dropList = VOWEL_DROP_STEMS[clean];
  if (dropList) {
    for (const dropped of dropList) {
      add(dropped, true);
    }
  }

  // Turkish compound possessive noun head (`çeviri belleği` -> base `bellek` / `belleğ`,
  // `kullanıcı sözleşmesi` -> base `sözleşme`). Restricted to the final word of multi-word
  // compounds (`termWords.length >= 2`) so standalone nouns like `demokrasi` do not drop
  // `-si` and false-match unrelated stems like `demokrata`.
  if (allowCompoundPossessiveDrop && clean.length >= 5) {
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

/**
 * Checks whether a single normalized candidate word in the text matches a
 * single normalized glossary term word (with Turkish stem softening, vowel
 * drop, consonant gemination, apostrophe inflection, and strict nominal
 * inflection morphotactics when `turkishMode` is enabled).
 */
export function matchesTurkishInflectedWord(
  candidateWord: string,
  termWord: string,
  turkishMode = true,
  allowCompoundPossessiveDrop = false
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
      const lastBaseChar = basePart[basePart.length - 1];
      const stemEndsWithVowel = TURKISH_VOWELS.has(lastBaseChar);
      const stemEndsWithVoiceless =
        !stemEndsWithVowel && VOICELESS_CONSONANTS.has(lastBaseChar);
      return isValidTurkishSuffixChain(suffixPart, false, {
        stemEndsWithVowel,
        stemEndsWithVoiceless,
        stemLastVowel: findLastTurkishVowel(basePart),
        strictBacknessHarmony: true,
      });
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

  const variants = buildTurkishStemVariants(
    termWord,
    allowCompoundPossessiveDrop
  );
  for (const variant of variants) {
    if (!cleanCandidate.startsWith(variant.stem)) continue;
    const remainder = cleanCandidate.slice(variant.stem.length);
    if (remainder === '' && !variant.requiresVowelSuffix) {
      return true;
    }
    const lastStemChar = variant.stem[variant.stem.length - 1];
    const stemEndsWithVowel = TURKISH_VOWELS.has(lastStemChar);
    const stemEndsWithVoiceless =
      !stemEndsWithVowel && VOICELESS_CONSONANTS.has(lastStemChar);
    if (
      isValidTurkishSuffixChain(remainder, variant.requiresVowelSuffix, {
        stemEndsWithVowel,
        stemEndsWithVoiceless,
        stemLastVowel: findLastTurkishVowel(variant.stem),
        forbidVowelStart: variant.forbidVowelSuffix,
      })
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

  // Azerbaijani suffixes follow the Turkish ones, with ə for e and q for a hard k
  const toTurkishLetters = (norm: string) =>
    /^az/i.test(lang ?? '') ? norm.replace(/ə/g, 'e').replace(/q/g, 'k') : norm;
  const normText = toTurkishLetters(normalizeForSearch(text, effectiveLang));
  const normTerm = toTurkishLetters(normalizeForSearch(trimmedTerm, effectiveLang));
  if (!normText || !normTerm) return false;

  // No spaces to find words by, or particles and articles written on them
  if (hasUnspacedChars(normTerm) || hasHangul(normTerm) || hasRtlChars(normTerm)) {
    return findNormalizedWordMatches(text, [normTerm], effectiveLang).length > 0;
  }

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
      const allowCompoundPossessiveDrop = isLastWord && termWords.length >= 2;
      const matched = isLastWord
        ? matchesTurkishInflectedWord(
            candidate,
            expected,
            useTurkish,
            allowCompoundPossessiveDrop
          )
        : candidate === expected ||
          (useTurkish &&
            matchesTurkishInflectedWord(candidate, expected, true, false));
      if (!matched) {
        allMatched = false;
        break;
      }
    }
    if (allMatched) return true;
  }

  return false;
}

/** Languages the strict matcher knows, or that have no endings to allow for. */
const EXACT_TERM_LANGS = /^(?:tr|en|zh|ja|ko)/i;

/**
 * Whether the text holds the term with other endings: программы for программа.
 * It also accepts some related words, so it may only silence a warning.
 */
export function hasInflectedTerm(text: string, term: string, lang: string): boolean {
  if (EXACT_TERM_LANGS.test(lang)) return false;
  const words = (value: string) =>
    tokenizeNormalizedWords(normalizeForSearch(value, lang)).map((t) =>
      t.word.replace(/^(?:[وف]?[بكل]?ال|[وف]?لل)(?=.{3})/, '')
    );
  const termWords = words(term);
  const textWords = words(text);
  if (termWords.length === 0) return false;
  const isForm = (word: string, base: string) => {
    if (word === base) return true;
    const stem = base.slice(0, Math.max(3, base.length - 2));
    return base.length > 3 && word.startsWith(stem) && word.length <= base.length + 4;
  };
  return textWords.some((_, i) =>
    termWords.every((base, j) => i + j < textWords.length && isForm(textWords[i + j], base))
  );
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
