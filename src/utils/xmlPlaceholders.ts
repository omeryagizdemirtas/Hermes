import { parseAtomicTags } from './atomicTags';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
};

const escapeXml = (text: string) => text.replace(/[&<>]/g, (c) => ESCAPES[c]);
const unescapeXml = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) => ENTITIES[name]);

/**
 * Replaces every tag by a numbered XML element, for a translator that understands XML.
 * Text without tags is returned as it is, without escaping.
 */
export function protectTags(source: string): { text: string; tags: string[] } {
  const tokens = parseAtomicTags(source);
  if (tokens.length === 0) return { text: source, tags: [] };
  let text = '';
  let at = 0;
  tokens.forEach((token, i) => {
    text += `${escapeXml(source.slice(at, token.start))}<x id="${i}"/>`;
    at = token.end;
  });
  return {
    text: text + escapeXml(source.slice(at)),
    tags: tokens.map((t) => t.raw),
  };
}

/** Puts the tags back. One the translator dropped stays missing, for QA to report. */
export function restoreTags(translated: string, tags: readonly string[]): string {
  if (tags.length === 0) return translated;
  return translated
    .split(/(<x id="\d+"\s*\/>|<x id="\d+"\s*><\/x>)/)
    .map((part, i) =>
      i % 2 === 0 ? unescapeXml(part) : (tags[Number(/\d+/.exec(part)![0])] ?? '')
    )
    .join('');
}

export function stripTags(text: string): string {
  let plain = '';
  let at = 0;
  for (const token of parseAtomicTags(text)) {
    plain += text.slice(at, token.start);
    at = token.end;
  }
  return (plain + text.slice(at)).replace(/\s+/g, ' ').trim();
}
