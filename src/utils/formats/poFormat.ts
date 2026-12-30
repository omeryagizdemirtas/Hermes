import type { Project, Segment } from '../../types/qa';
import type {
  EmptySegmentPolicy,
  ExportFormatOptions,
  ImportedProjectPayload,
} from './shared';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';

interface PoTargetSlot {
  /** Line index where `msgstr` or `msgstr[n]` starts in original lines. */
  startLine: number;
  /** Exclusive end line index (including continuation `"..."` lines). */
  endLine: number;
  /** Undefined for singular `msgstr`, or `0, 1, 2...` for `msgstr[n]`. */
  pluralIndex?: number;
  value: string;
}

interface ParsedPoEntry {
  entryIndex: number;
  msgctxt?: string;
  msgid: string;
  msgidPlural?: string;
  developerComments: string[];
  flagLines: Array<{ lineIndex: number; rawLine: string }>;
  slots: PoTargetSlot[];
  isHeader: boolean;
}

function unescapePoString(quoted: string): string {
  const inner = quoted.trim().replace(/^"/, '').replace(/"$/, '');
  let out = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (next === 'n') out += '\n';
      else if (next === 't') out += '\t';
      else if (next === 'r') out += '\r';
      else if (next === '"') out += '"';
      else if (next === '\\') out += '\\';
      else out += next;
      i++;
    } else {
      out += inner[i];
    }
  }
  return out;
}

function escapePoLine(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\t/g, '\\t')
    .replace(/\r/g, '\\r');
}

function formatPoDirective(directive: string, value: string): string[] {
  if (!value.includes('\n')) {
    return [`${directive} "${escapePoLine(value)}"`];
  }
  // Preserve multi-line Gettext style cleanly (`msgstr ""\n"line1\n"\n"line2"`)
  const parts = value.split('\n');
  const lines: string[] = [`${directive} ""`];
  for (let i = 0; i < parts.length; i++) {
    const isLast = i === parts.length - 1;
    const chunk = parts[i];
    if (isLast && chunk.length === 0) break;
    lines.push(`"${escapePoLine(chunk)}${isLast ? '' : '\\n'}"`);
  }
  return lines;
}

function parsePoEntries(raw: string): {
  lines: string[];
  newline: string;
  entries: ParsedPoEntry[];
} {
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const entries: ParsedPoEntry[] = [];

  let i = 0;
  let entryIndex = 0;

  while (i < lines.length) {
    // Skip blank lines between blocks
    while (i < lines.length && lines[i].trim() === '') i++;
    if (i >= lines.length) break;

    const developerComments: string[] = [];
    const flagLines: Array<{ lineIndex: number; rawLine: string }> = [];
    let msgctxt: string | undefined;
    let msgid: string | undefined;
    let msgidPlural: string | undefined;
    const slots: PoTargetSlot[] = [];
    let hasObsoleteOnly = true;

    while (i < lines.length && lines[i].trim() !== '') {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith('#~')) {
        i++;
        continue;
      }

      if (trimmed.startsWith('#')) {
        if (trimmed.startsWith('#,')) {
          flagLines.push({ lineIndex: i, rawLine: line });
        } else if (trimmed.startsWith('#.')) {
          const text = trimmed.slice(2).trim();
          if (text) developerComments.push(text);
        } else if (trimmed.startsWith('#:')) {
          const ref = trimmed.slice(2).trim();
          if (ref) developerComments.push(`Kaynak: ${ref}`);
        }
        i++;
        continue;
      }

      hasObsoleteOnly = false;

      const readMultilineValue = (firstQuoted: string): { val: string; endLine: number } => {
        let val = unescapePoString(firstQuoted);
        let j = i + 1;
        while (j < lines.length && lines[j].trim().startsWith('"')) {
          val += unescapePoString(lines[j]);
          j++;
        }
        return { val, endLine: j };
      };

      const ctxMatch = trimmed.match(/^msgctxt\s+(".*")$/);
      if (ctxMatch) {
        const { val, endLine } = readMultilineValue(ctxMatch[1]);
        msgctxt = val;
        i = endLine;
        continue;
      }

      const pluralIdMatch = trimmed.match(/^msgid_plural\s+(".*")$/);
      if (pluralIdMatch) {
        const { val, endLine } = readMultilineValue(pluralIdMatch[1]);
        msgidPlural = val;
        i = endLine;
        continue;
      }

      const idMatch = trimmed.match(/^msgid\s+(".*")$/);
      if (idMatch) {
        const { val, endLine } = readMultilineValue(idMatch[1]);
        msgid = val;
        i = endLine;
        continue;
      }

      const pluralStrMatch = trimmed.match(/^msgstr\[(\d+)\]\s+(".*")$/);
      if (pluralStrMatch) {
        const pluralIndex = Number.parseInt(pluralStrMatch[1], 10);
        const startLine = i;
        const { val, endLine } = readMultilineValue(pluralStrMatch[2]);
        slots.push({ startLine, endLine, pluralIndex, value: val });
        i = endLine;
        continue;
      }

      const strMatch = trimmed.match(/^msgstr\s+(".*")$/);
      if (strMatch) {
        const startLine = i;
        const { val, endLine } = readMultilineValue(strMatch[1]);
        slots.push({ startLine, endLine, value: val });
        i = endLine;
        continue;
      }

      i++;
    }

    if (!hasObsoleteOnly && msgid !== undefined) {
      const isHeader = msgid === '' && msgctxt === undefined;
      entries.push({
        entryIndex,
        msgctxt,
        msgid,
        msgidPlural,
        developerComments,
        flagLines,
        slots,
        isHeader,
      });
      entryIndex++;
    }
  }

  return { lines, newline, entries };
}

export async function importPoFile(file: File): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  if (!raw.trim()) {
    throw new Error('Yüklenen .po / .pot dosyası boş.');
  }

  const { entries } = parsePoEntries(raw);
  const segments: Segment[] = [];
  let segIndex = 1;

  for (const entry of entries) {
    if (entry.isHeader || !entry.msgid.trim()) continue;

    const devComment =
      entry.developerComments.length > 0
        ? entry.developerComments.join(' • ')
        : undefined;

    if (entry.msgidPlural !== undefined && entry.slots.length > 0) {
      for (const slot of entry.slots) {
        const pIdx = slot.pluralIndex ?? 0;
        const srcText = pIdx === 0 ? entry.msgid : entry.msgidPlural;
        const keyBase = entry.msgctxt
          ? `${entry.msgctxt}::${entry.msgid}`
          : entry.msgid;
        const keyPath = `${keyBase}[${pIdx}]`;

        segments.push({
          id: `seg-${segIndex}`,
          index: segIndex,
          lineGroup: segIndex - 1,
          source: srcText,
          target: slot.value,
          meta: {
            keyPath,
            poMsgId: entry.msgid,
            poContext: entry.msgctxt,
            poEntryIndex: entry.entryIndex,
            poPluralIndex: pIdx,
            poDeveloperComment: devComment,
          },
        });
        segIndex++;
      }
    } else {
      const targetVal = entry.slots[0]?.value ?? '';
      const keyPath = entry.msgctxt
        ? `${entry.msgctxt}::${entry.msgid}`
        : entry.msgid;

      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: entry.msgid,
        target: targetVal,
        meta: {
          keyPath,
          poMsgId: entry.msgid,
          poContext: entry.msgctxt,
          poEntryIndex: entry.entryIndex,
          poDeveloperComment: devComment,
        },
      });
      segIndex++;
    }
  }

  if (segments.length === 0) {
    throw new Error(
      '.po / .pot dosyasında çevrilebilir msgid girdisi bulunamadı.'
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'po',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

export function buildPoExportContent(
  originalRaw: string,
  segments: Segment[],
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  const { lines, newline, entries } = parsePoEntries(originalRaw);

  // Map (entryIndex, pluralIndex) -> combined translated text
  const grouped = new Map<string, Segment[]>();
  for (const seg of segments) {
    const eIdx = seg.meta?.poEntryIndex;
    if (eIdx === undefined) continue;
    const pKey =
      seg.meta?.poPluralIndex !== undefined
        ? String(seg.meta.poPluralIndex)
        : 'single';
    const slotKey = `${eIdx}::${pKey}`;
    const list = grouped.get(slotKey);
    if (list) list.push(seg);
    else grouped.set(slotKey, [seg]);
  }

  const replacements: Array<{
    startLine: number;
    endLine: number;
    newLines: string[];
  }> = [];

  for (const entry of entries) {
    if (entry.isHeader) continue;

    let entryHasAnyTranslation = false;

    for (const slot of entry.slots) {
      const pKey =
        slot.pluralIndex !== undefined ? String(slot.pluralIndex) : 'single';
      const group = grouped.get(`${entry.entryIndex}::${pKey}`);
      if (!group || group.length === 0) continue;

      const isUntranslated = group.every((s) => s.target.trim().length === 0);
      if (!isUntranslated) {
        entryHasAnyTranslation = true;
      }
      const finalText = isUntranslated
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

      const directive =
        slot.pluralIndex !== undefined
          ? `msgstr[${slot.pluralIndex}]`
          : 'msgstr';
      replacements.push({
        startLine: slot.startLine,
        endLine: slot.endLine,
        newLines: formatPoDirective(directive, finalText),
      });
    }

    // Clear `fuzzy` flag from `#, ...` comment lines once an entry is translated
    if (entryHasAnyTranslation && entry.flagLines.length > 0) {
      for (const fl of entry.flagLines) {
        const prefixMatch = fl.rawLine.match(/^(\s*#,)(.*)$/);
        if (!prefixMatch) continue;
        const flags = prefixMatch[2]
          .split(',')
          .map((f) => f.trim())
          .filter(Boolean);
        if (!flags.some((f) => f.toLowerCase() === 'fuzzy')) continue;
        const remaining = flags.filter((f) => f.toLowerCase() !== 'fuzzy');
        replacements.push({
          startLine: fl.lineIndex,
          endLine: fl.lineIndex + 1,
          newLines:
            remaining.length > 0 ? [`${prefixMatch[1]} ${remaining.join(', ')}`] : [],
        });
      }
    }
  }

  // Apply replacements from bottom to top so line indices remain valid
  replacements.sort((a, b) => b.startLine - a.startLine);
  const outLines = [...lines];
  for (const rep of replacements) {
    outLines.splice(rep.startLine, rep.endLine - rep.startLine, ...rep.newLines);
  }

  return outLines.join(newline);
}

export async function exportPoProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'po' || !info.originalPayload) {
    throw new Error('Orijinal .po / .pot içeriği bulunamadı.');
  }

  const content = buildPoExportContent(
    info.originalPayload,
    segments,
    emptySegmentPolicy
  );
  const dotIdx = info.fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? info.fileName.slice(0, dotIdx) : info.fileName;
  return (options?.save ?? saveExportedFile)(
    `${base}-ceviri.po`,
    content,
    'text/x-gettext-translation;charset=utf-8'
  );
}
