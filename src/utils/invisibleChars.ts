export type InvisibleTokenKind =
  | 'text'
  | 'space'
  | 'double_space'
  | 'nbsp'
  | 'tab'
  | 'newline'
  | 'zero_width';

export interface InvisibleToken {
  kind: InvisibleTokenKind;
  raw: string;
  symbol: string;
  label?: string;
  codePoint?: string;
}

export interface InvisibleCharSummary {
  doubleSpaces: number;
  nbspCount: number;
  tabCount: number;
  newlineCount: number;
  zeroWidthCount: number;
  hasAnomalies: boolean;
}

const ZERO_WIDTH_LABELS: Record<string, string> = {
  '\u200B': 'ZWSP',
  '\u200C': 'ZWNJ',
  '\u200D': 'ZWJ',
  '\u2060': 'WJ',
  '\uFEFF': 'BOM',
  '\u00AD': 'SHY',
  '\u200E': 'LRM',
  '\u200F': 'RLM',
};

function formatCodePoint(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

/**
 * Tokenizes plain text into visible chunks and non-printing / invisible tokens
 * without ever mutating the underlying source or target string:
 * - single ASCII space `' '` -> `'·'`
 * - consecutive spaces (`'  '+`) -> `'··'` (`double_space`, highlighted)
 * - NBSP `'\u00A0'` -> `'°'` (distinct highlight)
 * - tab `'\t'` -> `'→'`
 * - newline `'\n'` / `'\r\n'` -> `'↵'`
 * - zero-width / hidden Unicode (`\u200B`, `\uFEFF`, `\u200C`, `\u200D`, `\u2060`, `\u00AD`, `\u200E`, `\u200F`)
 */
export function tokenizeInvisibleChars(text: string): InvisibleToken[] {
  if (!text) return [];

  const tokens: InvisibleToken[] = [];
  let buffer = '';

  const flushText = () => {
    if (buffer.length > 0) {
      tokens.push({ kind: 'text', raw: buffer, symbol: buffer });
      buffer = '';
    }
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    // Regular ASCII spaces (group runs to detect double/multiple spaces)
    if (ch === ' ') {
      flushText();
      let end = i + 1;
      while (end < text.length && text[end] === ' ') {
        end++;
      }
      const runLen = end - i;
      const raw = text.slice(i, end);
      if (runLen >= 2) {
        tokens.push({
          kind: 'double_space',
          raw,
          symbol: '·'.repeat(runLen),
          label: `Çift boşluk (${runLen}×)`,
        });
      } else {
        tokens.push({
          kind: 'space',
          raw,
          symbol: '·',
          label: 'Boşluk',
        });
      }
      i = end;
      continue;
    }

    // Non-breaking space (NBSP)
    if (ch === '\u00A0') {
      flushText();
      tokens.push({
        kind: 'nbsp',
        raw: ch,
        symbol: '°',
        label: 'Bölünmez boşluk (NBSP)',
        codePoint: 'U+00A0',
      });
      i++;
      continue;
    }

    // Tab
    if (ch === '\t') {
      flushText();
      tokens.push({
        kind: 'tab',
        raw: ch,
        symbol: '→',
        label: 'Sekme (Tab)',
        codePoint: 'U+0009',
      });
      i++;
      continue;
    }

    // Line break (\r\n or \n)
    if (ch === '\r' && text[i + 1] === '\n') {
      flushText();
      tokens.push({
        kind: 'newline',
        raw: '\r\n',
        symbol: '↵',
        label: 'Satır sonu (CRLF)',
      });
      i += 2;
      continue;
    }
    if (ch === '\n') {
      flushText();
      tokens.push({
        kind: 'newline',
        raw: '\n',
        symbol: '↵',
        label: 'Satır sonu (LF)',
      });
      i++;
      continue;
    }

    // Zero-width / invisible Unicode control characters
    const zwLabel = ZERO_WIDTH_LABELS[ch];
    if (zwLabel) {
      flushText();
      tokens.push({
        kind: 'zero_width',
        raw: ch,
        symbol: zwLabel,
        label: `Gizli Unicode (${zwLabel} ${formatCodePoint(ch)})`,
        codePoint: formatCodePoint(ch),
      });
      i++;
      continue;
    }

    buffer += ch;
    i++;
  }

  flushText();
  return tokens;
}

/**
 * Counts noteworthy non-printing character anomalies in a segment string.
 */
export function summarizeInvisibleChars(text: string): InvisibleCharSummary {
  const tokens = tokenizeInvisibleChars(text);
  let doubleSpaces = 0;
  let nbspCount = 0;
  let tabCount = 0;
  let newlineCount = 0;
  let zeroWidthCount = 0;

  for (const tok of tokens) {
    if (tok.kind === 'double_space') doubleSpaces++;
    else if (tok.kind === 'nbsp') nbspCount++;
    else if (tok.kind === 'tab') tabCount++;
    else if (tok.kind === 'newline') newlineCount++;
    else if (tok.kind === 'zero_width') zeroWidthCount++;
  }

  return {
    doubleSpaces,
    nbspCount,
    tabCount,
    newlineCount,
    zeroWidthCount,
    hasAnomalies: doubleSpaces > 0 || nbspCount > 0 || zeroWidthCount > 0,
  };
}
