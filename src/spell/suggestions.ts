import type { SpellDictionary } from './spellDictionary';

/** Letters that are commonly typed for one another in Turkish. */
const LOOKALIKES: Record<string, string> = {
  ı: 'i',
  i: 'ı',
  s: 'ş',
  ş: 's',
  c: 'ç',
  ç: 'c',
  g: 'ğ',
  ğ: 'g',
  o: 'ö',
  ö: 'o',
  u: 'ü',
  ü: 'u',
};

/** Consonants that sound alike at the end of a word (`herkez`, `sebeb`). */
const SOUNDALIKES = ['zs', 'sz', 'dt', 'td', 'bp', 'pb', 'cç', 'çc', 'ğk', 'ğy', 'yğ'];

const COST = {
  lookalike: 0.3,
  transpose: 0.7,
  doubled: 0.75,
  soundalike: 0.8,
  split: 0.85,
  insert: 0.9,
  remove: 0.95,
  replace: 1,
};
const VOWEL_RE = /[aeıioöuü]/;
const MAX_LOOKALIKES = 10;

/**
 * Up to `limit` corrections one edit away from `word` (lower case), best first.
 * Any number of Turkish letters typed without their marks (`guncelleme`) and a
 * missing space (`birşey`) count as one edit.
 */
export function suggestCorrections(
  word: string,
  dictionary: SpellDictionary,
  turkish: boolean,
  limit = 3
): string[] {
  const costs = new Map<string, number>();
  const offer = (candidate: string, cost: number) => {
    if (candidate === word || (costs.get(candidate) ?? Infinity) <= cost) return;
    if (dictionary.has(candidate)) costs.set(candidate, cost);
  };

  // Names written in lower case
  const locale = turkish ? 'tr' : 'en';
  offer(word[0].toLocaleUpperCase(locale) + word.slice(1), 0.1);

  if (turkish) {
    const spots = [...word].flatMap((ch, i) => (LOOKALIKES[ch] ? [i] : []));
    if (spots.length > 0 && spots.length <= MAX_LOOKALIKES) {
      for (let mask = 1; mask < 1 << spots.length; mask++) {
        const letters = [...word];
        let changed = 0;
        spots.forEach((at, bit) => {
          if (!(mask & (1 << bit))) return;
          letters[at] = LOOKALIKES[letters[at]];
          changed++;
        });
        offer(letters.join(''), COST.lookalike + changed * 0.01);
      }
    }
  }

  const alphabet = [...dictionary.alphabet].filter((ch) => /\p{Ll}/u.test(ch));
  for (let i = 0; i <= word.length; i++) {
    const head = word.slice(0, i);
    const rest = word.slice(i);
    if (rest.length > 1 && rest[0] !== rest[1]) {
      offer(head + rest[1] + rest[0] + rest.slice(2), COST.transpose);
    }
    if (rest) {
      const doubled = rest[0] === word[i - 1];
      offer(head + rest.slice(1), doubled ? COST.doubled : COST.remove);
    }
    for (const ch of alphabet) {
      // A dropped vowel or a dropped double letter is the likelier slip
      const doubled = ch === word[i - 1];
      offer(
        head + ch + rest,
        doubled ? COST.doubled : COST.insert - (VOWEL_RE.test(ch) ? 0.05 : 0)
      );
      if (rest) {
        const alike = turkish && SOUNDALIKES.includes(rest[0] + ch);
        offer(head + ch + rest.slice(1), alike ? COST.soundalike : COST.replace);
      }
    }
    if (
      head.length >= 2 &&
      rest.length >= 2 &&
      dictionary.has(head) &&
      dictionary.has(rest)
    ) {
      costs.set(`${head} ${rest}`, COST.split);
    }
  }

  const ranked = [...costs].sort(
    (a, b) => a[1] - b[1] || a[0].localeCompare(b[0], locale)
  );
  // Two words are only worth offering when that is the best explanation
  const splitIsBest = ranked[0]?.[1] === COST.split;
  return ranked
    .filter(([, cost]) => splitIsBest || cost !== COST.split)
    .slice(0, limit)
    .map(([candidate]) => candidate);
}
