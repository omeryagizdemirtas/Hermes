import type { ImportedFileInfo, Segment } from '../../types/qa';
import type { saveExportedFile } from '../downloadUtils';
import { sentenceGap } from '../scripts';

/** Encodings of old text files that are not Unicode. */
const LEGACY_ENCODINGS: Record<string, string> = {
  JA: 'shift_jis',
  ZH: 'gb18030',
  KO: 'euc-kr',
  RU: 'windows-1251',
  UK: 'windows-1251',
  BG: 'windows-1251',
  EL: 'windows-1253',
  PL: 'windows-1250',
  CS: 'windows-1250',
  HU: 'windows-1250',
  RO: 'windows-1250',
  AR: 'windows-1256',
};

/** Language codes as written in the file, such as `de-DE`. */
export interface FileLanguages {
  source?: string;
  target?: string;
}

export interface ImportedProjectPayload {
  projectName: string;
  /** Only for formats that name their languages. */
  languages?: FileLanguages;
  importedFile: ImportedFileInfo;
  segments: Segment[];
  confirmedSegmentIds?: Record<string, boolean>;
  sourceText: string;
  targetText: string;
}

export type EmptySegmentPolicy = 'keep-empty' | 'fallback-source';

export interface ExportFormatOptions {
  emptySegmentPolicy?: EmptySegmentPolicy;
  /** Where the finished file goes; a save dialog when missing. */
  save?: typeof saveExportedFile;
}

export const XML_NS = 'http://www.w3.org/XML/1998/namespace';

export function buildTranslatedFileName(originalName: string, ext: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${base}-ceviri.${ext}`;
}

export function assertNonBinaryText(raw: string, formatLabel: string): void {
  if (raw.includes('\u0000')) {
    throw new Error(
      `Geçersiz ${formatLabel} dosyası: İkili (binary) veri tespit edildi. Lütfen UTF-8 metin tabanlı geçerli bir ${formatLabel} dosyası yükleyin.`
    );
  }
}

export function getElementsByLocalName(
  root: Document | Element,
  localName: string
): Element[] {
  const byNs = Array.from(root.getElementsByTagNameNS('*', localName));
  if (byNs.length > 0) return byNs;
  return Array.from(root.getElementsByTagName(localName));
}

export function getFirstChildByLocalName(
  parent: Element,
  localName: string
): Element | undefined {
  for (const child of Array.from(parent.childNodes)) {
    if (
      child.nodeType === Node.ELEMENT_NODE &&
      (child as Element).localName === localName
    ) {
      return child as Element;
    }
  }
  // Direct children only: a nested match (e.g. <alt-trans><target>) is a different thing
  return undefined;
}

/** Reads a legacy text file: BOM, then strict UTF-8, then the regional ANSI code page. */
export async function readTextWithEncodingFallback(
  file: File,
  sourceLang: string
): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // windows-1254 (Turkish) also covers Western text saved as windows-1252
    const legacy =
      LEGACY_ENCODINGS[sourceLang.slice(0, 2).toUpperCase()] ?? 'windows-1254';
    return new TextDecoder(legacy).decode(bytes);
  }
}

function getEffectiveSegmentText(
  seg: Segment,
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  if (seg.target.trim().length > 0) return seg.target;
  return emptySegmentPolicy === 'keep-empty' ? '' : seg.source;
}

function smartAppendExportPart(
  acc: string,
  nextPart: string,
  sep: ' ' | '\n'
): string {
  if (!acc.trim()) return nextPart;
  if (!nextPart.trim()) return acc;
  if (sep === '\n' || /\r?\n[ \t]*$/.test(acc) || /^[ \t]*\r?\n/.test(nextPart)) {
    return `${acc.trimEnd()}\n${nextPart.trimStart()}`;
  }
  return `${acc.trimEnd()}${sentenceGap(acc, nextPart)}${nextPart.trimStart()}`;
}

export function combineGroupSegmentTexts(
  group: Segment[],
  defaultSep: ' ' | '\n' = ' ',
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  if (group.length === 0) return '';
  if (group.length === 1) {
    return getEffectiveSegmentText(group[0], emptySegmentPolicy);
  }

  let combined = getEffectiveSegmentText(group[0], emptySegmentPolicy);
  for (let i = 1; i < group.length; i++) {
    const seg = group[i];
    const sep = seg.meta?.joinWithPrev ?? defaultSep;
    combined = smartAppendExportPart(
      combined,
      getEffectiveSegmentText(seg, emptySegmentPolicy),
      sep
    );
  }
  return combined;
}
