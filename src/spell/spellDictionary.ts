import { acceptsEnding, EntryKind } from './suffixRules';

/** First four bytes of a compiled dictionary (`scripts/spell/build-dictionaries.mjs`). */
export const DICTIONARY_MAGIC = 0x31505348; // "HSP1"

const LETTER_MASK = 0x7f;
const KIND_SHIFT = 7;
const LAST_EDGE = 0x400;
const TARGET_SHIFT = 11;

/**
 * Read-only word graph (DAWG). The file is used as is, without parsing or
 * expanding words, so opening it costs only the read.
 *
 * Layout (little endian u32): magic, alphabet size, alphabet char codes, edges.
 * Edge: bits 0-6 letter, 7-9 `EntryKind` of the word ending here, 10 last
 * sibling, 11-31 index of the first child edge (0 = none). The root is edge 1.
 */
export class SpellDictionary {
  readonly alphabet: string;
  private readonly letters = new Map<string, number>();
  private readonly edges: Uint32Array;

  constructor(data: ArrayBuffer) {
    const words = new Uint32Array(data, 0, data.byteLength >> 2);
    if (words[0] !== DICTIONARY_MAGIC) {
      throw new Error('Yazım sözlüğü okunamadı: dosya biçimi tanınmıyor.');
    }
    const size = words[1];
    this.alphabet = String.fromCharCode(...words.subarray(2, 2 + size));
    for (let i = 0; i < size; i++) this.letters.set(this.alphabet[i], i);
    this.edges = words.subarray(2 + size);
  }

  /** Exact, case-sensitive check; Turkish endings on known stems count as known. */
  has(word: string): boolean {
    if (!word) return false;
    const { edges } = this;
    let node = 1;
    for (let i = 0; i < word.length; i++) {
      const letter = this.letters.get(word[i]);
      if (letter === undefined || node === 0) return false;
      let index = node;
      while ((edges[index] & LETTER_MASK) !== letter) {
        if (edges[index] & LAST_EDGE) return false;
        index++;
      }
      const edge = edges[index];
      const kind = (edge >>> KIND_SHIFT) & 7;
      if (i === word.length - 1) {
        return (
          kind !== EntryKind.None &&
          kind !== EntryKind.Bound &&
          kind !== EntryKind.BoundFront
        );
      }
      if (
        kind >= EntryKind.Free &&
        acceptsEnding(kind, word.slice(0, i + 1), word.slice(i + 1))
      ) {
        return true;
      }
      node = edge >>> TARGET_SHIFT;
    }
    return false;
  }
}
