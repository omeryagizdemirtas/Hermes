import { parseAtomicTags } from './atomicTags';

export interface TrackedPart {
  kind: 'equal' | 'insert' | 'delete';
  text: string;
}

/** Above this many token pairs the changed middle is shown as one replacement. */
const MAX_LCS_CELLS = 4_000_000;

/** Words, runs of white space and single symbols; an inline tag is one token. */
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const addText = (part: string) => {
    tokens.push(...(part.match(/[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]/gu) ?? []));
  };
  let from = 0;
  for (const tag of parseAtomicTags(text)) {
    addText(text.slice(from, tag.start));
    tokens.push(tag.raw);
    from = tag.end;
  }
  addText(text.slice(from));
  return tokens;
}

export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/**
 * Exact word-level difference between two versions of a target. Unlike the TM
 * diff, case and white space count: equal + delete parts give `before`,
 * equal + insert parts give `after`. Tags are never cut in two.
 */
export function diffTrackedText(before: string, after: string): TrackedPart[] {
  const a = tokenize(normalizeNewlines(before));
  const b = tokenize(normalizeNewlines(after));

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const parts: TrackedPart[] = [];
  let removed = '';
  let added = '';
  const flush = () => {
    if (removed) parts.push({ kind: 'delete', text: removed });
    if (added) parts.push({ kind: 'insert', text: added });
    removed = '';
    added = '';
  };
  const keep = (text: string) => {
    if (!text) return;
    flush();
    const last = parts[parts.length - 1];
    if (last?.kind === 'equal') last.text += text;
    else parts.push({ kind: 'equal', text });
  };

  keep(a.slice(0, start).join(''));

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if (n * m > MAX_LCS_CELLS) {
    removed = midA.join('');
    added = midB.join('');
  } else {
    // lcs[i][j]: longest common run of tokens of midA from i and midB from j
    const width = m + 1;
    const lcs = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * width + j] =
          midA[i] === midB[j]
            ? lcs[(i + 1) * width + j + 1] + 1
            : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        const token = midA[i];
        const nextChanged = i + 1 < n && j + 1 < m && midA[i + 1] !== midB[j + 1];
        // A lone space between two changed words: show one phrase, not fragments
        if ((removed || added) && nextChanged && !token.trim()) {
          removed += token;
          added += token;
        } else {
          keep(token);
        }
        i++;
        j++;
      } else if (
        j >= m ||
        (i < n && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])
      ) {
        removed += midA[i++];
      } else {
        added += midB[j++];
      }
    }
  }
  flush();
  keep(a.slice(endA).join(''));
  return parts;
}
