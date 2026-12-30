import { isValidTurkishSuffixChain } from '../utils/turkishMorph';

/**
 * How a dictionary entry may be used. Nominal stems take Turkish case,
 * possessive, plural and copula endings from `turkishMorph`:
 * - `Hard`: only consonant-initial endings (`kitap` + `lar`, never `kitapı`)
 * - `Bound`: only vowel-initial endings, not a word itself (`kitab` + `ı`)
 * - `*Front`: back-vowel loanwords with front endings (`saat` + `ler`)
 */
export const EntryKind = {
  None: 0,
  Word: 1,
  Free: 2,
  Hard: 3,
  Bound: 4,
  FreeFront: 5,
  HardFront: 6,
  BoundFront: 7,
} as const;

const VOWELS = 'aıoueiöü';
const VOICELESS = 'fstkçşhp';
const FRONTED: Record<string, string> = { a: 'e', ı: 'i', o: 'ö', u: 'ü' };

export const isVowel = (ch: string) => ch !== '' && VOWELS.includes(ch);

export function lastVowelOf(word: string): string | null {
  for (let i = word.length - 1; i >= 0; i--) {
    if (isVowel(word[i])) return word[i];
  }
  return null;
}

const verdicts = new Map<string, boolean>();

/** Whether `ending` is a well-formed nominal ending for `stem`. */
export function isValidEnding(
  stem: string,
  ending: string,
  front = false
): boolean {
  const ownVowel = lastVowelOf(stem);
  if (!ownVowel) return false;
  const vowel = front ? (FRONTED[ownVowel] ?? ownVowel) : ownVowel;
  const last = stem[stem.length - 1];
  const endsWithVowel = isVowel(last);
  const voiceless = !endsWithVowel && VOICELESS.includes(last);
  const key = `${endsWithVowel ? 'v' : voiceless ? 'p' : 'b'}${vowel}${ending}`;
  const known = verdicts.get(key);
  if (known !== undefined) return known;

  const valid =
    isValidTurkishSuffixChain(ending, false, {
      stemEndsWithVowel: endsWithVowel,
      stemEndsWithVoiceless: voiceless,
      stemLastVowel: vowel,
      strictBacknessHarmony: true,
    }) && keepsRounding(vowel, ending);
  if (verdicts.size > 200_000) verdicts.clear();
  verdicts.set(key, valid);
  return valid;
}

/** `okul` + `u`, not `okulı`: ı / i never follow a rounded vowel, except in `-ki`. */
function keepsRounding(stemVowel: string, ending: string): boolean {
  let previous = stemVowel;
  for (let i = 0; i < ending.length; i++) {
    const ch = ending[i];
    if (!isVowel(ch)) continue;
    if (
      'oöuü'.includes(previous) &&
      (ch === 'ı' || ch === 'i') &&
      ending[i - 1] !== 'k'
    ) {
      return false;
    }
    previous = ch;
  }
  return true;
}

/** Whether an entry of this kind may carry the ending. */
export function acceptsEnding(
  kind: number,
  stem: string,
  ending: string
): boolean {
  if (kind < EntryKind.Free) return false;
  const front = kind >= EntryKind.FreeFront;
  const base = front ? kind - 3 : kind;
  const vowelStart = isVowel(ending[0]);
  if (base === EntryKind.Hard && vowelStart) return false;
  if (base === EntryKind.Bound && !vowelStart) return false;
  return isValidEnding(stem, ending, front);
}
