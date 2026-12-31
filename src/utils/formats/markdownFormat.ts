import type { Project, Segment } from '../../types/qa';
import type {
  EmptySegmentPolicy,
  ExportFormatOptions,
  ImportedProjectPayload,
} from './shared';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';
import { segmentTextWithSrx } from '../srxSegmentation';

const SLOT_PREFIX = '{{__HERMES_MD_SLOT_';
const SLOT_SUFFIX = '__}}';

function makeSlotToken(slotId: string): string {
  return `${SLOT_PREFIX}${slotId}${SLOT_SUFFIX}`;
}

/**
 * Protects inline Markdown code spans (`` `code` ``) as `<ph id="cN"/>` and
 * Markdown links (`[label](url)`) as `<g id="lN">label</g>` so translators
 * edit ONLY human text while URLs and inline code remain atomic & untouched.
 */
function protectMarkdownInline(text: string): {
  protectedText: string;
  mdInlineCodes: Record<string, string>;
  mdLinks: Record<string, string>;
} {
  const mdInlineCodes: Record<string, string> = {};
  const mdLinks: Record<string, string> = {};
  let codeCounter = 1;
  let linkCounter = 1;

  // 1. Protect inline code spans first so `[a](b)` inside backticks isn't treated as a link
  let result = text.replace(/(`+)([^`]+?)\1/g, (fullMatch) => {
    const id = `c${codeCounter++}`;
    mdInlineCodes[id] = fullMatch;
    return `<ph id="${id}"/>`;
  });

  // 2. Protect Markdown links `[label](url)` (excluding images `![alt](url)` URLs as well)
  result = result.replace(
    /(!?)\[([^\]]+)\]\(([^)\s]+(?:\s+"[^"]*")?)\)/g,
    (_fullMatch, bang: string, label: string, urlPart: string) => {
      const id = `l${linkCounter++}`;
      mdLinks[id] = `${bang}|${urlPart}`;
      return `<g id="${id}">${label}</g>`;
    }
  );

  return { protectedText: result, mdInlineCodes, mdLinks };
}

function restoreMarkdownInline(
  text: string,
  mdInlineCodes?: Record<string, string>,
  mdLinks?: Record<string, string>
): string {
  let out = text;

  // Restore links `<g id="lN">translated label</g>` -> `[translated label](original url)`
  if (mdLinks && Object.keys(mdLinks).length > 0) {
    out = out.replace(
      /<g\s+id="(l\d+)">([\s\S]*?)<\/g>/g,
      (full, id: string, label: string) => {
        const stored = mdLinks[id];
        if (!stored) return full;
        const pipeIdx = stored.indexOf('|');
        const bang = pipeIdx >= 0 ? stored.slice(0, pipeIdx) : '';
        const urlPart = pipeIdx >= 0 ? stored.slice(pipeIdx + 1) : stored;
        return `${bang}[${label}](${urlPart})`;
      }
    );
  }

  // Restore inline code `<ph id="cN"/>` -> original `` `...` ``
  if (mdInlineCodes && Object.keys(mdInlineCodes).length > 0) {
    out = out.replace(/<ph\s+id="(c\d+)"\s*\/>/g, (full, id: string) => {
      return mdInlineCodes[id] ?? full;
    });
  }

  return out;
}

export interface ParsedMarkdownResult {
  segments: Segment[];
  template: string;
}

/**
 * Parses Markdown into translatable segments (headings, list items, blockquotes,
 * SRX 2.0-segmented paragraphs) while preserving YAML frontmatter, fenced code
 * blocks (` ```...``` ` / `~~~...~~~`), inline code, link URLs, and layout.
 */
export function parseMarkdownContent(
  raw: string,
  sourceLang = 'auto'
): ParsedMarkdownResult {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  if (!withoutBom.trim()) {
    throw new Error('Yüklenen Markdown (.md) dosyası boş.');
  }

  const newline = withoutBom.includes('\r\n') ? '\r\n' : '\n';
  const lines = withoutBom.split(/\r?\n/);
  const outLines: string[] = [];
  const segments: Segment[] = [];
  let segIndex = 1;
  let slotCounter = 1;

  const pushTranslatableBlock = (
    prefix: string,
    body: string,
    suffix: string,
    allowSentenceSplit: boolean
  ): string => {
    const trimmed = body.trim();
    if (!trimmed) return `${prefix}${body}${suffix}`;

    const sentences = allowSentenceSplit
      ? segmentTextWithSrx(trimmed, sourceLang)
      : [trimmed];

    const slotTokens: string[] = [];
    for (const sentence of sentences) {
      const slotId = String(slotCounter++);
      const { protectedText, mdInlineCodes, mdLinks } =
        protectMarkdownInline(sentence);

      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: protectedText,
        target: '',
        meta: {
          mdSlotId: slotId,
          ...(Object.keys(mdInlineCodes).length > 0 ? { mdInlineCodes } : {}),
          ...(Object.keys(mdLinks).length > 0 ? { mdLinks } : {}),
        },
      });
      segIndex++;
      slotTokens.push(makeSlotToken(slotId));
    }

    return `${prefix}${slotTokens.join(' ')}${suffix}`;
  };

  let i = 0;

  // Preserve YAML frontmatter at top of file verbatim
  if (lines[0]?.trim() === '---') {
    let endFm = -1;
    for (let j = 1; j < lines.length; j++) {
      if (lines[j].trim() === '---' || lines[j].trim() === '...') {
        endFm = j;
        break;
      }
    }
    if (endFm !== -1) {
      for (let j = 0; j <= endFm; j++) outLines.push(lines[j]);
      i = endFm + 1;
    }
  }

  let activeFence: { char: string; len: number } | null = null;
  let inHtmlComment = false;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Inside or toggling fenced code block (` ``` ` or `~~~`)
    if (activeFence) {
      outLines.push(line);
      const closeRe = new RegExp(`^${activeFence.char}{${activeFence.len},}\\s*$`);
      if (closeRe.test(trimmed)) {
        activeFence = null;
      }
      i++;
      continue;
    }

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      activeFence = { char: fenceMatch[1][0], len: fenceMatch[1].length };
      outLines.push(line);
      i++;
      continue;
    }

    // 2. HTML comment blocks
    if (inHtmlComment) {
      outLines.push(line);
      if (trimmed.includes('-->')) inHtmlComment = false;
      i++;
      continue;
    }
    if (trimmed.startsWith('<!--')) {
      outLines.push(line);
      if (!trimmed.includes('-->')) inHtmlComment = true;
      i++;
      continue;
    }

    // 3. Blank lines, horizontal rules, or raw HTML tag lines
    if (
      trimmed === '' ||
      /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed) ||
      /^<\/?[a-zA-Z][^>]*>$/.test(trimmed)
    ) {
      outLines.push(line);
      i++;
      continue;
    }

    // 4. ATX Headings (`# Heading`, `## Heading`)
    const headingMatch = line.match(/^(\s*#{1,6}\s+)(.+?)(\s*#*\s*)$/);
    if (headingMatch) {
      outLines.push(
        pushTranslatableBlock(
          headingMatch[1],
          headingMatch[2],
          headingMatch[3],
          false
        )
      );
      i++;
      continue;
    }

    // 5. List items (`- item`, `* item`, `+ item`, `1. item`, `- [x] task`)
    const listMatch = line.match(
      /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)(.+)$/
    );
    if (listMatch) {
      outLines.push(
        pushTranslatableBlock(listMatch[1], listMatch[2], '', true)
      );
      i++;
      continue;
    }

    // 6. Blockquotes (`> text`)
    const quoteMatch = line.match(/^(\s*(?:>\s*)+)(.+)$/);
    if (quoteMatch) {
      outLines.push(
        pushTranslatableBlock(quoteMatch[1], quoteMatch[2], '', true)
      );
      i++;
      continue;
    }

    // 7. Markdown table separator row (`| --- | --- |`)
    if (/^\|?[\s:-]+\|[\s|:-]*$/.test(trimmed)) {
      outLines.push(line);
      i++;
      continue;
    }

    // 7b. GFM Markdown table data/header row (`| Col A | Col B |`) — preserve `|` boundaries & newlines
    if (/^\|.+\|$/.test(trimmed)) {
      const splitTableLine = (rawLine: string): string => {
        // Split on unescaped `|` delimiters (protecting `\|` and `` `a|b` `` code spans)
        const parts: string[] = [];
        let current = '';
        let activeTicks = 0;
        let k = 0;
        while (k < rawLine.length) {
          const ch = rawLine[k];
          if (ch === '\\' && k + 1 < rawLine.length) {
            current += rawLine.slice(k, k + 2);
            k += 2;
            continue;
          }
          if (ch === '`') {
            let tickLen = 1;
            while (k + tickLen < rawLine.length && rawLine[k + tickLen] === '`') {
              tickLen++;
            }
            if (activeTicks === 0) activeTicks = tickLen;
            else if (activeTicks === tickLen) activeTicks = 0;
            current += rawLine.slice(k, k + tickLen);
            k += tickLen;
            continue;
          }
          if (ch === '|' && activeTicks === 0) {
            parts.push(current);
            current = '';
            k++;
            continue;
          }
          current += ch;
          k++;
        }
        parts.push(current);

        // First element is leading indent before first `|`, last element is trailing spaces after last `|`
        const rebuilt = parts.map((cellRaw, idx) => {
          if (idx === 0 || idx === parts.length - 1) return cellRaw;
          const cellMatch = cellRaw.match(/^(\s*)([\s\S]*?)(\s*)$/);
          if (!cellMatch) return cellRaw;
          const [, leadWs, body, trailWs] = cellMatch;
          if (!body) return cellRaw;
          // Skip cells that are purely inline code (no human text outside backticks)
          if (/^(`+)[^`]+\1$/.test(body)) return cellRaw;
          return pushTranslatableBlock(leadWs, body, trailWs, false);
        });

        return rebuilt.join('|');
      };

      outLines.push(splitTableLine(line));
      i++;
      continue;
    }

    // 8. Standard prose paragraph (collect contiguous plain lines)
    const leadingIndentMatch = line.match(/^(\s*)/);
    const leadingIndent = leadingIndentMatch ? leadingIndentMatch[1] : '';
    const paraLines: string[] = [trimmed];
    let j = i + 1;
    while (j < lines.length) {
      const next = lines[j];
      const nextTrim = next.trim();
      if (
        nextTrim === '' ||
        /^(`{3,}|~{3,})/.test(nextTrim) ||
        /^#{1,6}\s+/.test(nextTrim) ||
        /^(?:[-*+]|\d+[.)])\s+/.test(nextTrim) ||
        /^>\s*/.test(nextTrim) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(nextTrim) ||
        /^\|?[\s:-]+\|[\s|:-]*$/.test(nextTrim) ||
        /^\|.+\|$/.test(nextTrim) ||
        nextTrim.startsWith('<!--')
      ) {
        break;
      }
      paraLines.push(nextTrim);
      j++;
    }

    const joinedParagraph = paraLines.join(' ');
    outLines.push(
      pushTranslatableBlock(leadingIndent, joinedParagraph, '', true)
    );
    i = j;
  }

  if (segments.length === 0) {
    throw new Error(
      'Markdown (.md) dosyasında çevrilebilir metin içeriği bulunamadı.'
    );
  }

  return {
    segments,
    template: outLines.join(newline),
  };
}

export async function importMarkdownFile(
  file: File,
  sourceLang = 'auto'
): Promise<ImportedProjectPayload> {
  const raw = await file.text();
  const parsed = parseMarkdownContent(raw, sourceLang);

  return {
    projectName: file.name,
    importedFile: {
      format: 'md',
      fileName: file.name,
      originalPayload: raw,
      mdTemplate: parsed.template,
    },
    segments: parsed.segments,
    sourceText: parsed.segments.map((s) => s.source).join('\n'),
    targetText: parsed.segments.map((s) => s.target).join('\n'),
  };
}

export function buildMarkdownExportContent(
  template: string,
  segments: Segment[],
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  const bySlot = new Map<string, Segment[]>();
  for (const seg of segments) {
    const slotId = seg.meta?.mdSlotId;
    if (!slotId) continue;
    const list = bySlot.get(slotId);
    if (list) list.push(seg);
    else bySlot.set(slotId, [seg]);
  }

  let output = template;
  for (const [slotId, group] of bySlot.entries()) {
    const isUntranslated = group.every((s) => s.target.trim().length === 0);
    const mergedCodes: Record<string, string> = {};
    const mergedLinks: Record<string, string> = {};
    for (const s of group) {
      if (s.meta?.mdInlineCodes) Object.assign(mergedCodes, s.meta.mdInlineCodes);
      if (s.meta?.mdLinks) Object.assign(mergedLinks, s.meta.mdLinks);
    }

    const combined = isUntranslated
      ? emptySegmentPolicy === 'keep-empty'
        ? ''
        : group.map((s) => s.source).join(' ')
      : group
          .map((s) =>
            s.target.trim().length > 0
              ? s.target
              : emptySegmentPolicy === 'keep-empty'
                ? ''
                : s.source
          )
          .filter(Boolean)
          .join(' ');

    const restored = restoreMarkdownInline(combined, mergedCodes, mergedLinks);
    output = output.split(makeSlotToken(slotId)).join(restored);
  }

  return output;
}

export async function exportMarkdownProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'md' || !info.mdTemplate) {
    throw new Error('Orijinal Markdown (.md) şablonu bulunamadı.');
  }

  const content = buildMarkdownExportContent(
    info.mdTemplate,
    segments,
    emptySegmentPolicy
  );
  const dotIdx = info.fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? info.fileName.slice(0, dotIdx) : info.fileName;

  return (options?.save ?? saveExportedFile)(
    `${base}-ceviri.md`,
    content,
    'text/markdown;charset=utf-8'
  );
}
