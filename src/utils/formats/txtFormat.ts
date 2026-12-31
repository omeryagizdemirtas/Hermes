import type { Project, Segment, TxtSegmentationMode } from '../../types/qa';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';
import { splitLineIntoSentences } from '../segmenter';
import {
  assertNonBinaryText,
  buildTranslatedFileName,
  combineGroupSegmentTexts,
  readTextWithEncodingFallback,
  type EmptySegmentPolicy,
  type ExportFormatOptions,
  type ImportedProjectPayload,
} from './shared';

export interface ParsedTxtResult {
  segments: Segment[];
  leadingWhitespace: string;
  trailingNewline: string;
}

export function parseTxtContent(
  raw: string,
  mode: TxtSegmentationMode = 'paragraph',
  sourceLang = 'auto'
): ParsedTxtResult {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  assertNonBinaryText(withoutBom, '.txt');

  const normalized = withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    throw new Error('Yüklenen .txt dosyası boş.');
  }

  const lines = normalized.split('\n');
  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  let lastIdx = lines.length - 1;
  while (lastIdx > firstIdx && lines[lastIdx].trim().length === 0) {
    lastIdx--;
  }

  const leadingWhitespace =
    firstIdx > 0 ? `${lines.slice(0, firstIdx).join('\n')}\n` : '';
  const trailingNewline =
    lastIdx < lines.length - 1
      ? `\n${lines.slice(lastIdx + 1).join('\n')}`
      : '';

  const segments: Segment[] = [];
  let blankLineCount = 0;
  let paragraphIdx = 0;
  let segIndex = 1;

  for (let i = firstIdx; i <= lastIdx; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      blankLineCount++;
      continue;
    }

    const separatorBefore =
      paragraphIdx === 0 ? '' : '\n'.repeat(blankLineCount + 1);
    blankLineCount = 0;

    const groupId = `txt-p-${paragraphIdx}`;

    if (mode === 'sentence') {
      const sentenceParts = splitLineIntoSentences(trimmed, sourceLang);
      const parts = sentenceParts.length > 0 ? sentenceParts : [trimmed];
      parts.forEach((sentence, sIdx) => {
        segments.push({
          id: `seg-${segIndex}`,
          index: segIndex,
          lineGroup: paragraphIdx,
          source: sentence,
          target: '',
          meta: {
            exportGroupId: groupId,
            txtParagraphIndex: paragraphIdx,
            ...(sIdx === 0
              ? { txtLeadingNewlines: separatorBefore }
              : { joinWithPrev: ' ' }),
          },
        });
        segIndex++;
      });
    } else {
      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: paragraphIdx,
        source: trimmed,
        target: '',
        meta: {
          exportGroupId: groupId,
          txtParagraphIndex: paragraphIdx,
          txtLeadingNewlines: separatorBefore,
        },
      });
      segIndex++;
    }

    paragraphIdx++;
  }

  if (segments.length === 0) {
    throw new Error('Yüklenen .txt dosyasında çevrilebilir metin bulunamadı.');
  }

  return { segments, leadingWhitespace, trailingNewline };
}

export function buildTxtExportContent(
  project: Project,
  segments: Segment[],
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  const info = project.importedFile;
  const groups: Segment[][] = [];

  for (const seg of segments) {
    const groupId = seg.meta?.exportGroupId;
    const prevGroup = groups[groups.length - 1];
    if (
      groupId &&
      prevGroup &&
      prevGroup[0].meta?.exportGroupId === groupId
    ) {
      prevGroup.push(seg);
    } else {
      groups.push([seg]);
    }
  }

  let out = info?.txtLeadingWhitespace ?? '';
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx];
    const text = combineGroupSegmentTexts(group, ' ', emptySegmentPolicy);
    if (gIdx > 0) {
      out += group[0].meta?.txtLeadingNewlines ?? '\n';
    }
    out += text;
  }
  out += info?.txtTrailingNewline ?? '';
  return out;
}

export async function importTxtFile(
  file: File,
  mode: TxtSegmentationMode = 'paragraph',
  sourceLang = 'auto'
): Promise<ImportedProjectPayload> {
  const raw = await readTextWithEncodingFallback(file, sourceLang);
  const parsed = parseTxtContent(raw, mode, sourceLang);

  return {
    projectName: file.name,
    importedFile: {
      format: 'txt',
      fileName: file.name,
      txtSegmentationMode: mode,
      txtLeadingWhitespace: parsed.leadingWhitespace,
      txtTrailingNewline: parsed.trailingNewline,
    },
    segments: parsed.segments,
    sourceText: parsed.segments.map((s) => s.source).join('\n'),
    targetText: parsed.segments.map((s) => s.target).join('\n'),
  };
}

export async function exportTxtProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'txt') {
    throw new Error('Bu proje .txt olarak içe aktarılmamış.');
  }

  const content = buildTxtExportContent(project, segments, emptySegmentPolicy);
  return (options?.save ?? saveExportedFile)(
    buildTranslatedFileName(info.fileName, 'txt'),
    content,
    'text/plain;charset=utf-8'
  );
}
