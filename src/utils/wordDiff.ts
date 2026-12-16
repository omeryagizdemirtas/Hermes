import type { TmDiffPart } from '../types/qa';
import { normalizeForSearch } from './textNorm';

export interface DiffToken {
  type: 'equal' | 'removed' | 'added';
  text: string;
}

function tokenizeWords(text: string): string[] {
  // Split into words + attached punctuation chunks for readable CAT diff
  return text.trim().split(/\s+/).filter(Boolean);
}

/**
 * Computes a word-level diff between the current source segment and a TM source match
 * using language-aware normalization (`İ/i/I/ı` safe).
 * - 'equal': unchanged word
 * - 'removed': present in current source, absent in TM match
 * - 'added': present in TM match, absent in current source
 */
export function computeWordDiff(
  currentSource: string,
  tmSource: string,
  lang?: string
): DiffToken[] {
  const a = tokenizeWords(currentSource);
  const b = tokenizeWords(tmSource);
  const m = a.length;
  const n = b.length;

  const aNorm = a.map((tok) => normalizeForSearch(tok, lang));
  const bNorm = b.map((tok) => normalizeForSearch(tok, lang));

  // Standard LCS DP table
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (aNorm[i] === bNorm[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (aNorm[i] === bNorm[j]) {
      tokens.push({ type: 'equal', text: b[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ type: 'removed', text: a[i] });
      i++;
    } else {
      tokens.push({ type: 'added', text: b[j] });
      j++;
    }
  }

  while (i < m) {
    tokens.push({ type: 'removed', text: a[i++] });
  }
  while (j < n) {
    tokens.push({ type: 'added', text: b[j++] });
  }

  return tokens;
}

/**
 * Computes word-level diff using the Rust-compatible `TmDiffPart` (`equal | insert | delete`)
 * schema for browser-preview (`localStorage`) fallback parity.
 */
export function computeTmDiffParts(
  currentSource: string,
  tmSource: string,
  lang?: string
): TmDiffPart[] {
  return computeWordDiff(currentSource, tmSource, lang).map((tok) => ({
    op:
      tok.type === 'removed'
        ? 'delete'
        : tok.type === 'added'
          ? 'insert'
          : 'equal',
    text: tok.text,
  }));
}
