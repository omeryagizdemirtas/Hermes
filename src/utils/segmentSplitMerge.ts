import type {
  ImportedFileFormat,
  ImportedFileInfo,
  Project,
  Segment,
  SegmentMeta,
} from '../types/qa';
import { computeSrtDurationSec } from './formats/srtFormat';
import { fileBounds, fileIdOf, isFileProject } from './projectFiles';
import { sentenceGap } from './scripts';
import { reconstructSourceText, reconstructTargetText } from './segmenter';

export type StructuralFormat = ImportedFileFormat | 'po' | 'txt';

export type CanMergeContext =
  | StructuralFormat
  | ImportedFileInfo
  | {
      format?: StructuralFormat;
      importedFile?: ImportedFileInfo;
      /**
       * Optional ID of the next row currently visible in the editor UI.
       * When a filter/search hides intermediate rows, passing the next visible row's ID
       * (or `null` when at the end of the filtered view) blocks merging non-adjacent segments.
       */
      nextVisibleSegmentId?: string | null;
    }
  | null
  | undefined;

export interface SplitCheckResult {
  allowed: boolean;
  canSplit: boolean;
  reason?: string;
}

export interface MergeCheckResult {
  allowed: boolean;
  canMerge: boolean;
  reason?: string;
}

export interface SplitPreviewResult {
  valid: boolean;
  reason?: string;
  sourcePart1: string;
  sourcePart2: string;
  targetPart1: string;
  targetPart2: string;
}

const COMMON_ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'vs',
  'etc',
  'eg',
  'ie',
  'e.g',
  'i.e',
  'fig',
  'no',
  'inc',
  'ltd',
  'st',
  'co',
  'corp',
  'vb',
  'bkz',
  'örn',
  'yy',
  'av',
  'doç',
]);

function isSurrogateSplit(text: string, pos: number): boolean {
  if (pos <= 0 || pos >= text.length) return false;
  const prevCode = text.charCodeAt(pos - 1);
  const nextCode = text.charCodeAt(pos);
  return (
    prevCode >= 0xd800 &&
    prevCode <= 0xdbff &&
    nextCode >= 0xdc00 &&
    nextCode <= 0xdfff
  );
}

function clampSafeSplitOffset(text: string, rawPos: number): number {
  const clamped = Math.max(0, Math.min(Math.trunc(rawPos), text.length));
  if (isSurrogateSplit(text, clamped)) {
    return clamped + 1 <= text.length ? clamped + 1 : clamped - 1;
  }
  return clamped;
}

function deriveExportGroupId(seg: Segment): string {
  const m = seg.meta;
  if (m?.exportGroupId) return m.exportGroupId;
  if (m?.paragraphIndex !== undefined) {
    return `docx-${m.docxPartPath ?? 'word/document.xml'}-p-${m.paragraphIndex}`;
  }
  if (m?.pptxPartPath !== undefined && m?.pptxParagraphIndex !== undefined) {
    return `pptx-${m.pptxPartPath}-p-${m.pptxParagraphIndex}`;
  }
  if (m?.resxName !== undefined) return `resx-${m.resxName}`;
  if (m?.txtParagraphIndex !== undefined) return `txt-p-${m.txtParagraphIndex}`;
  if (m?.startTime !== undefined || m?.srtIndex !== undefined) {
    return `srt-cue-${m.srtIndex ?? seg.id}`;
  }
  if (Array.isArray(m?.jsonPath) && m.jsonPath.length > 0) {
    return `json-jp-${JSON.stringify(m.jsonPath)}`;
  }
  if (m?.keyPath) return `json-kp-${m.keyPath}`;
  if (m?.xliffOrderIndex !== undefined) return `xliff-ord-${m.xliffOrderIndex}`;
  if (m?.unitId) return `xliff-unit-${m.unitId}`;
  if (m?.poMsgId !== undefined) {
    return `po-${m.poContext ?? ''}:${m.poMsgId}:${m.poPluralIndex ?? 'single'}`;
  }
  if (m?.mdSlotId !== undefined) {
    return `md-slot-${m.mdSlotId}`;
  }
  return `grp-${seg.id}`;
}

function jsonPathsEqual(
  a?: Array<string | number>,
  b?: Array<string | number>
): boolean {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function resolveMergeContext(ctx?: CanMergeContext): {
  format?: StructuralFormat;
  nextVisibleSegmentId?: string | null;
} {
  if (!ctx) return {};
  if (typeof ctx === 'string') return { format: ctx };
  if ('fileName' in ctx && 'format' in ctx) {
    return { format: ctx.format };
  }
  return {
    format: ctx.format ?? ctx.importedFile?.format,
    nextVisibleSegmentId: ctx.nextVisibleSegmentId,
  };
}

function inferFormatFromSegments(
  segA: Segment,
  segB: Segment,
  explicitFormat?: StructuralFormat
): StructuralFormat {
  if (explicitFormat) return explicitFormat;
  const ma = segA.meta;
  const mb = segB.meta;
  if (
    ma?.pptxPartPath !== undefined ||
    mb?.pptxPartPath !== undefined ||
    ma?.pptxParagraphIndex !== undefined ||
    mb?.pptxParagraphIndex !== undefined
  ) {
    return 'pptx';
  }
  if (ma?.resxName !== undefined || mb?.resxName !== undefined) {
    return 'resx';
  }
  if (
    ma?.xlsxSheetPath !== undefined ||
    mb?.xlsxSheetPath !== undefined ||
    ma?.xlsxTargetCellRef !== undefined ||
    mb?.xlsxTargetCellRef !== undefined
  ) {
    return 'xlsx';
  }
  if (
    (Array.isArray(ma?.yamlPath) && ma.yamlPath.length > 0) ||
    (Array.isArray(mb?.yamlPath) && mb.yamlPath.length > 0)
  ) {
    return 'yaml';
  }
  if (ma?.mdSlotId !== undefined || mb?.mdSlotId !== undefined) {
    return 'md';
  }
  if (ma?.sdlMid !== undefined || mb?.sdlMid !== undefined) {
    return 'sdlxliff';
  }
  if (ma?.mqStatus !== undefined || mb?.mqStatus !== undefined) {
    return 'mqxliff';
  }
  if (
    ma?.keyPath !== undefined ||
    mb?.keyPath !== undefined ||
    (Array.isArray(ma?.jsonPath) && ma.jsonPath.length > 0) ||
    (Array.isArray(mb?.jsonPath) && mb.jsonPath.length > 0)
  ) {
    return 'json';
  }
  if (
    ma?.unitId !== undefined ||
    mb?.unitId !== undefined ||
    ma?.xliffOrderIndex !== undefined ||
    mb?.xliffOrderIndex !== undefined
  ) {
    return 'xliff';
  }
  if (ma?.poMsgId !== undefined || mb?.poMsgId !== undefined) {
    return 'po';
  }
  if (
    ma?.startTime !== undefined ||
    mb?.startTime !== undefined ||
    ma?.srtIndex !== undefined ||
    mb?.srtIndex !== undefined
  ) {
    return 'srt';
  }
  if (ma?.paragraphIndex !== undefined || mb?.paragraphIndex !== undefined) {
    return 'docx';
  }
  return 'txt';
}

/**
 * Returns true if two segments originate from the exact same structural unit
 * (e.g., two parts previously split from the same JSON key, XLIFF unit, DOCX paragraph, SRT cue, or PO entry).
 */
export function areSameStructuralOrigin(
  segA: Segment,
  segB: Segment
): boolean {
  const ma = segA.meta;
  const mb = segB.meta;
  if (!ma || !mb) return false;

  if (ma.exportGroupId && ma.exportGroupId === mb.exportGroupId) {
    return true;
  }
  if (
    ma.paragraphIndex !== undefined &&
    ma.paragraphIndex === mb.paragraphIndex &&
    (ma.docxPartPath ?? 'word/document.xml') ===
      (mb.docxPartPath ?? 'word/document.xml')
  ) {
    return true;
  }
  if (ma.pptxPartPath || mb.pptxPartPath) {
    // `keyPath` is only the slide label here: equal labels are NOT the same paragraph
    return (
      ma.pptxPartPath === mb.pptxPartPath &&
      ma.pptxParagraphIndex !== undefined &&
      ma.pptxParagraphIndex === mb.pptxParagraphIndex
    );
  }
  if (ma.resxName && ma.resxName === mb.resxName) {
    return true;
  }
  if (
    ma.txtParagraphIndex !== undefined &&
    ma.txtParagraphIndex === mb.txtParagraphIndex
  ) {
    return true;
  }
  if (jsonPathsEqual(ma.jsonPath, mb.jsonPath)) {
    return true;
  }
  if (jsonPathsEqual(ma.yamlPath, mb.yamlPath)) {
    return true;
  }
  if (
    ma.xlsxSheetPath &&
    ma.xlsxSheetPath === mb.xlsxSheetPath &&
    ma.xlsxTargetCellRef &&
    ma.xlsxTargetCellRef === mb.xlsxTargetCellRef
  ) {
    return true;
  }
  if (ma.mdSlotId && ma.mdSlotId === mb.mdSlotId) {
    return true;
  }
  if (ma.keyPath && ma.keyPath === mb.keyPath) {
    return true;
  }
  if (ma.sdlMid !== undefined || mb.sdlMid !== undefined) {
    return (
      ma.xliffOrderIndex !== undefined &&
      ma.xliffOrderIndex === mb.xliffOrderIndex &&
      ma.sdlMid !== undefined &&
      ma.sdlMid === mb.sdlMid
    );
  }
  if (
    ma.xliffOrderIndex !== undefined &&
    ma.xliffOrderIndex === mb.xliffOrderIndex
  ) {
    return true;
  }
  if (ma.unitId && ma.unitId === mb.unitId) {
    return true;
  }
  if (
    ma.poMsgId !== undefined &&
    ma.poMsgId === mb.poMsgId &&
    (ma.poContext ?? '') === (mb.poContext ?? '') &&
    ma.poPluralIndex === mb.poPluralIndex
  ) {
    return true;
  }
  return false;
}

/**
 * Detailed eligibility check for splitting a segment (includes human-readable Turkish reason).
 */
export function getSplitSegmentCheck(
  segment: Segment | null | undefined
): SplitCheckResult {
  if (!segment) {
    return {
      allowed: false,
      canSplit: false,
      reason: 'Bölünecek segment bulunamadı.',
    };
  }
  if (segment.locked) {
    return {
      allowed: false,
      canSplit: false,
      reason: `Segment #${segment.index} kilitli olduğu için bölünemez. Önce kilidi açın (Ctrl+L).`,
    };
  }
  const codePointLen = Array.from(segment.source.trim()).length;
  if (codePointLen < 2) {
    return {
      allowed: false,
      canSplit: false,
      reason:
        'Kaynak metin bölünebilmek için boşluklar hariç en az 2 karakter içermelidir.',
    };
  }
  return { allowed: true, canSplit: true };
}

/**
 * Returns true when a segment is unlocked and its trimmed source text is long enough to split (>= 2 chars).
 */
export function canSplitSegment(segment: Segment | null | undefined): boolean {
  return getSplitSegmentCheck(segment).canSplit;
}

/**
 * Computes a smart default cursor position for splitting a text:
 * 1. First valid sentence boundary (`. `, `? `, `! `) or line break (`\n`)
 * 2. Closest word boundary (`\s+`) to the midpoint of the string
 * 3. Midpoint character boundary fallback
 */
export function findSmartSplitPosition(text: string): number {
  if (!text || text.length < 2) return 0;

  const producesTwoParts = (pos: number): boolean => {
    const safe = clampSafeSplitOffset(text, pos);
    return (
      text.slice(0, safe).trim().length > 0 &&
      text.slice(safe).trim().length > 0
    );
  };

  // 1. Sentence-ending punctuation followed by whitespace, or explicit line break (\n)
  const boundaryRe =
    /([.?!…؟۔]+["'”’“»)\]]*(?=[ \t]+\S)|[。！？]+[」』）】”’》〉]*(?=\s*\S))|(\r?\n)/g;
  let fallbackAbbrevPos: number | null = null;

  for (const m of text.matchAll(boundaryRe)) {
    const start = m.index ?? 0;
    if (m[2] !== undefined) {
      // Line break (\n): position right at the newline
      if (producesTwoParts(start)) {
        return clampSafeSplitOffset(text, start);
      }
      continue;
    }

    const punctSpan = m[1];
    const candidatePos = start + punctSpan.length;
    if (!producesTwoParts(candidatePos)) continue;

    // Avoid false positive on abbreviations like "Dr. Smith" if a real sentence break follows
    if (punctSpan === '.') {
      const before = text.slice(0, start);
      const tokenMatch = before.match(/([A-Za-zÇĞİÖŞÜçğıöşü0-9.]+)$/);
      const token = (tokenMatch?.[1] ?? '').toLocaleLowerCase('tr-TR');
      if (
        token.length === 1 ||
        COMMON_ABBREVIATIONS.has(token) ||
        (/^\d+$/.test(token) &&
          /^\p{Ll}/u.test(text.slice(candidatePos).trimStart()))
      ) {
        if (fallbackAbbrevPos === null) {
          fallbackAbbrevPos = candidatePos;
        }
        continue;
      }
    }

    return clampSafeSplitOffset(text, candidatePos);
  }

  if (fallbackAbbrevPos !== null) {
    return clampSafeSplitOffset(text, fallbackAbbrevPos);
  }

  // 2. Word boundary closest to the middle of the text
  const mid = text.length / 2;
  let bestWordPos: number | null = null;
  let bestDist = Number.POSITIVE_INFINITY;

  for (const m of text.matchAll(/\s+/g)) {
    const pos = m.index ?? 0;
    if (!producesTwoParts(pos)) continue;
    const dist = Math.abs(pos - mid);
    if (dist < bestDist) {
      bestDist = dist;
      bestWordPos = pos;
    }
  }

  if (bestWordPos !== null) {
    return clampSafeSplitOffset(text, bestWordPos);
  }

  // 3. Single continuous token fallback (no spaces)
  const midPos = clampSafeSplitOffset(text, Math.floor(text.length / 2));
  if (producesTwoParts(midPos)) return midPos;

  for (let i = 1; i < text.length; i++) {
    const safe = clampSafeSplitOffset(text, i);
    if (producesTwoParts(safe)) return safe;
  }

  return 0;
}

/**
 * Non-throwing preview helper used by `SplitSegmentModal` to render live Part 1 / Part 2 previews.
 */
export function previewSplitSegment(
  segment: Segment,
  sourceSplitPos: number,
  targetSplitPos?: number
): SplitPreviewResult {
  const baseCheck = getSplitSegmentCheck(segment);
  if (!baseCheck.allowed) {
    return {
      valid: false,
      reason: baseCheck.reason,
      sourcePart1: segment.source,
      sourcePart2: '',
      targetPart1: segment.target,
      targetPart2: '',
    };
  }

  const safeSrcPos = clampSafeSplitOffset(segment.source, sourceSplitPos);
  const sourcePart1 = segment.source.slice(0, safeSrcPos).trim();
  const sourcePart2 = segment.source.slice(safeSrcPos).trim();

  let targetPart1 = segment.target;
  let targetPart2 = '';
  if (targetSplitPos !== undefined) {
    const safeTgtPos = clampSafeSplitOffset(segment.target, targetSplitPos);
    targetPart1 = segment.target.slice(0, safeTgtPos).trim();
    targetPart2 = segment.target.slice(safeTgtPos).trim();
  }

  if (!sourcePart1 || !sourcePart2) {
    return {
      valid: false,
      reason:
        'Bölme noktası kaynak metnin başında veya sonunda olamaz (boş parça oluşturulamaz).',
      sourcePart1,
      sourcePart2,
      targetPart1,
      targetPart2,
    };
  }

  return {
    valid: true,
    sourcePart1,
    sourcePart2,
    targetPart1,
    targetPart2,
  };
}

/**
 * Checks whether `segments[index]` and `segments[index + 1]` can be safely merged,
 * enforcing bounds, lock protection, filter/search consecutiveness, and structural format boundaries.
 */
export function canMergeWithNext(
  segments: Segment[],
  index: number,
  fileMeta?: CanMergeContext
): MergeCheckResult {
  if (!Array.isArray(segments) || !Number.isInteger(index) || index < 0) {
    return {
      allowed: false,
      canMerge: false,
      reason: 'Geçersiz segment dizini.',
    };
  }

  if (index >= segments.length - 1) {
    return {
      allowed: false,
      canMerge: false,
      reason:
        'Son segment kendisinden sonra gelen bir segment olmadığı için birleştirilemez.',
    };
  }

  const segA = segments[index];
  const segB = segments[index + 1];

  if (fileIdOf(segA) !== fileIdOf(segB)) {
    return {
      allowed: false,
      canMerge: false,
      reason: 'Farklı dosyalardaki segmentler birleştirilemez.',
    };
  }

  // Filter / Non-consecutive protection:
  // 1) If a filtered array slice is passed directly, display indices will have a gap (e.g. #1 followed by #3)
  if (segB.index !== segA.index + 1) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Filtre veya arama aktifken gerçek dizide ardışık olmayan segmentler (#${segA.index} ve #${segB.index}) birleştirilemez.`,
    };
  }

  // 2) If full segments array is passed along with the UI's nextVisibleSegmentId, block when the real neighbor is hidden
  const { format: explicitFormat, nextVisibleSegmentId } =
    resolveMergeContext(fileMeta);
  if (
    nextVisibleSegmentId !== undefined &&
    nextVisibleSegmentId !== segB.id
  ) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Aktif filtre görünümünde sonraki ardışık segment (#${segB.index}) gizli olduğu için birleştirme yapılamaz. Birleştirmek için "Tümü" filtresine geçin.`,
    };
  }

  // Lock protection
  if (segA.locked && segB.locked) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Segment #${segA.index} ve #${segB.index} kilitli olduğu için birleştirilemez.`,
    };
  }
  if (segA.locked) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Segment #${segA.index} kilitli olduğu için birleştirilemez. Önce kilidi açın (Ctrl+L).`,
    };
  }
  if (segB.locked) {
    return {
      allowed: false,
      canMerge: false,
      reason: `Sonraki segment (#${segB.index}) kilitli olduğu için birleştirilemez. Önce kilidi açın.`,
    };
  }

  // Sub-segments previously split from the SAME structural unit can always be merged back
  if (areSameStructuralOrigin(segA, segB)) {
    return { allowed: true, canMerge: true };
  }

  const effectiveFormat = inferFormatFromSegments(segA, segB, explicitFormat);

  if (effectiveFormat === 'json') {
    const keyA = segA.meta?.keyPath ?? JSON.stringify(segA.meta?.jsonPath ?? '?');
    const keyB = segB.meta?.keyPath ?? JSON.stringify(segB.meta?.jsonPath ?? '?');
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı JSON anahtarlarına ("${keyA}" ve "${keyB}") ait segmentler anahtar bütünlüğünü bozmamak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'yaml') {
    const keyA = segA.meta?.keyPath ?? JSON.stringify(segA.meta?.yamlPath ?? '?');
    const keyB = segB.meta?.keyPath ?? JSON.stringify(segB.meta?.yamlPath ?? '?');
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı YAML anahtarlarına ("${keyA}" ve "${keyB}") ait segmentler anahtar bütünlüğünü bozmamak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'xlsx') {
    const cellA = segA.meta?.keyPath ?? segA.meta?.xlsxTargetCellRef ?? '?';
    const cellB = segB.meta?.keyPath ?? segB.meta?.xlsxTargetCellRef ?? '?';
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı Excel hücrelerine ("${cellA}" ve "${cellB}") ait segmentler tablo yapısını bozmamak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'md') {
    return {
      allowed: false,
      canMerge: false,
      reason:
        'Farklı Markdown yapısal bloklarına / cümle yuvalarına ait segmentler şablon bütünlüğünü korumak için birleştirilemez.',
    };
  }

  if (
    effectiveFormat === 'xliff' ||
    effectiveFormat === 'sdlxliff' ||
    effectiveFormat === 'mqxliff'
  ) {
    const unitA =
      segA.meta?.unitId ?? String(segA.meta?.xliffOrderIndex ?? '?');
    const unitB =
      segB.meta?.unitId ?? String(segB.meta?.xliffOrderIndex ?? '?');
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı XLIFF çeviri birimlerine ("${unitA}" ve "${unitB}") ait segmentler XML birim bütünlüğünü korumak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'pptx') {
    const slideA =
      segA.meta?.keyPath ??
      (segA.meta?.pptxSlideNumber
        ? `Slayt ${segA.meta.pptxSlideNumber}`
        : '?');
    const slideB =
      segB.meta?.keyPath ??
      (segB.meta?.pptxSlideNumber
        ? `Slayt ${segB.meta.pptxSlideNumber}`
        : '?');
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı PowerPoint metin bloklarına ("${slideA}" ve "${slideB}") ait segmentler slayt düzenini korumak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'resx') {
    const keyA = segA.meta?.resxName ?? segA.meta?.keyPath ?? '?';
    const keyB = segB.meta?.resxName ?? segB.meta?.keyPath ?? '?';
    return {
      allowed: false,
      canMerge: false,
      reason: `Farklı RESX kaynak anahtarlarına ("${keyA}" ve "${keyB}") ait segmentler .NET XML yapısını korumak için birleştirilemez.`,
    };
  }

  if (effectiveFormat === 'docx') {
    const partA = segA.meta?.docxPartPath ?? 'word/document.xml';
    const partB = segB.meta?.docxPartPath ?? 'word/document.xml';
    if (partA !== partB) {
      return {
        allowed: false,
        canMerge: false,
        reason: `Farklı Word belge parçalarına ("${partA}" ve "${partB}") ait segmentler belge bütünlüğünü korumak için birleştirilemez.`,
      };
    }
  }

  if (effectiveFormat === 'po') {
    return {
      allowed: false,
      canMerge: false,
      reason:
        'Farklı PO çeviri birimlerine (msgid) ait segmentler anahtar bütünlüğünü korumak için birleştirilemez.',
    };
  }

  // Plain text ('txt'), SubRip ('.srt'), and Word ('.docx') support consecutive merging
  return { allowed: true, canMerge: true };
}

function generateUniqueSplitId(segments: Segment[], baseId: string): string {
  const existing = new Set(segments.map((s) => s.id));
  const cleanBase = baseId.replace(/-s\d+$/, '');
  let counter = 1;
  while (existing.has(`${cleanBase}-s${counter}`)) {
    counter++;
  }
  return `${cleanBase}-s${counter}`;
}

/**
 * Splits `segments[index]` at `sourceSplitPos` (and optionally `targetSplitPos`),
 * returning a new re-indexed `Segment[]` array while preserving object references
 * for all preceding untouched segments.
 */
/**
 * Shares a character limit between two halves by source length. The halves plus
 * their joining character never exceed the original limit (for limits of 3+).
 */
function splitMaxChars(
  limit: number | undefined,
  sourceA: string,
  sourceB: string
): [number | undefined, number | undefined] {
  if (!limit) return [undefined, undefined];
  const total = Math.max(2, limit - 1);
  const share = sourceA.length / Math.max(1, sourceA.length + sourceB.length);
  const first = Math.min(total - 1, Math.max(1, Math.round(total * share)));
  return [first, total - first];
}

/** Inverse of `splitMaxChars`; a limit set on only one side is kept as is. */
function mergeMaxChars(
  a: number | undefined,
  b: number | undefined
): number | undefined {
  return a && b ? a + b + 1 : a || b || undefined;
}

export function splitSegmentAt(
  segments: Segment[],
  index: number,
  sourceSplitPos: number,
  targetSplitPos?: number
): Segment[] {
  return withinFile(segments, index, (own, at) =>
    splitInFile(own, at, sourceSplitPos, targetSplitPos)
  );
}

function splitInFile(
  segments: Segment[],
  index: number,
  sourceSplitPos: number,
  targetSplitPos?: number
): Segment[] {
  if (!Array.isArray(segments) || !Number.isInteger(index) || index < 0 || index >= segments.length) {
    throw new Error('Geçersiz segment dizini.');
  }

  const seg = segments[index];
  const eligibility = getSplitSegmentCheck(seg);
  if (!eligibility.allowed) {
    throw new Error(eligibility.reason ?? 'Bu segment bölünemez.');
  }

  const safeSrcPos = clampSafeSplitOffset(seg.source, sourceSplitPos);
  const rawLeft = seg.source.slice(0, safeSrcPos);
  const rawRight = seg.source.slice(safeSrcPos);
  const source1 = rawLeft.trim();
  const source2 = rawRight.trim();

  if (!source1 || !source2) {
    throw new Error(
      'Bölme işlemi boş kaynak parça oluşturamaz. Lütfen metin içinde geçerli bir bölme noktası seçin.'
    );
  }

  // Detect whether the split boundary spanned a line break (\n) or horizontal space
  const leftContentEnd = rawLeft.trimEnd().length;
  const rightLeadingWsLen = rawRight.length - rawRight.trimStart().length;
  const removedGap = seg.source.slice(
    leftContentEnd,
    safeSrcPos + rightLeadingWsLen
  );
  const joinSep: ' ' | '\n' = /\r?\n/.test(removedGap) ? '\n' : ' ';

  let target1 = seg.target;
  let target2 = '';
  if (targetSplitPos !== undefined) {
    const safeTgtPos = clampSafeSplitOffset(seg.target, targetSplitPos);
    target1 = seg.target.slice(0, safeTgtPos).trim();
    target2 = seg.target.slice(safeTgtPos).trim();
  }

  let part1Meta: SegmentMeta | undefined;
  let part2Meta: SegmentMeta | undefined;

  if (seg.meta) {
    const groupId = deriveExportGroupId(seg);
    part1Meta = {
      ...seg.meta,
      exportGroupId: groupId,
    };
    const {
      consumedParagraphIndices: _omitConsumed,
      txtLeadingNewlines: _omitTxtLeading,
      ...restMeta
    } = seg.meta;
    part2Meta = {
      ...restMeta,
      exportGroupId: groupId,
      joinWithPrev: joinSep,
    };
  } else if (joinSep === '\n') {
    part2Meta = { joinWithPrev: '\n' };
  }

  const [maxChars1, maxChars2] = splitMaxChars(seg.maxChars, source1, source2);

  const part1: Segment = {
    id: seg.id,
    index: index + 1,
    lineGroup: seg.lineGroup,
    source: source1,
    target: target1,
    ...(part1Meta ? { meta: part1Meta } : {}),
    ...(seg.comment ? { comment: seg.comment } : {}),
    ...(maxChars1 ? { maxChars: maxChars1 } : {}),
  };

  const part2: Segment = {
    id: generateUniqueSplitId(segments, seg.id),
    index: index + 2,
    lineGroup: seg.lineGroup,
    source: source2,
    target: target2,
    ...(part2Meta ? { meta: part2Meta } : {}),
    ...(maxChars2 ? { maxChars: maxChars2 } : {}),
  };

  const next: Segment[] = new Array(segments.length + 1);
  // Preserve exact references for all segments before `index` (O(1) for React.memo)
  for (let i = 0; i < index; i++) {
    next[i] = segments[i];
  }
  next[index] = part1;
  next[index + 1] = part2;
  for (let i = index + 1; i < segments.length; i++) {
    const s = segments[i];
    next[i + 1] = { ...s, index: i + 2 };
  }

  return next;
}

function smartJoinTexts(
  textA: string,
  textB: string,
  preferredSep: ' ' | '\n' = ' '
): string {
  const hasA = textA.trim().length > 0;
  const hasB = textB.trim().length > 0;
  if (!hasA && !hasB) return '';
  if (!hasA) return textB.trim();
  if (!hasB) return textA.trim();

  if (
    preferredSep === '\n' ||
    /\r?\n[ \t]*$/.test(textA) ||
    /^[ \t]*\r?\n/.test(textB)
  ) {
    return `${textA.trimEnd()}\n${textB.trimStart()}`;
  }
  return `${textA.trimEnd()}${sentenceGap(textA, textB)}${textB.trimStart()}`;
}

/** Numeric bracket markers (`[12]`) in `source` that are literal text (e.g. citations), not tags. */
function collectLiteralBracketIds(
  source: string,
  tags: Record<string, string>
): Set<string> {
  const ids = new Set<string>();
  for (const m of source.matchAll(/\[\/?(\d+)\]/g)) {
    if (tags[m[1]] === undefined) ids.add(m[1]);
  }
  return ids;
}

function rewriteDocxTagIds(text: string, remap: Map<string, string>): string {
  if (remap.size === 0) return text;
  return text.replace(
    /\[(\/?)((?:h|fn|en)?\d+)\]/g,
    (full, slash: string, id: string) => {
      const mapped = remap.get(id);
      return mapped ? `[${slash}${mapped}]` : full;
    }
  );
}

function renameDocxIds(seg: Segment, remap: Map<string, string>): Segment {
  if (remap.size === 0) return seg;
  const renameKeys = <T,>(rec: Record<string, T> | undefined) =>
    rec &&
    Object.fromEntries(
      Object.entries(rec).map(([id, v]) => [remap.get(id) ?? id, v])
    );
  return {
    ...seg,
    source: rewriteDocxTagIds(seg.source, remap),
    target: rewriteDocxTagIds(seg.target, remap),
    meta: {
      ...seg.meta,
      docxTags: renameKeys(seg.meta?.docxTags),
      docxHyperlinks: renameKeys(seg.meta?.docxHyperlinks),
      docxNoteRefs: renameKeys(seg.meta?.docxNoteRefs),
    },
  };
}

/** Remembers which paragraph a segment's links live in before it moves into `into`'s paragraph. */
function pinHyperlinksToParagraph(seg: Segment, into: Segment): Segment {
  const own = seg.meta?.paragraphIndex;
  if (
    !seg.meta?.docxHyperlinks ||
    own === undefined ||
    own === into.meta?.paragraphIndex
  ) {
    return seg;
  }
  return {
    ...seg,
    meta: {
      ...seg.meta,
      docxHyperlinks: Object.fromEntries(
        Object.entries(seg.meta.docxHyperlinks).map(([id, link]) => [
          id,
          { ...link, paragraphIndex: link.paragraphIndex ?? own },
        ])
      ),
    },
  };
}

/**
 * Hyperlinks and note references are numbered per paragraph (`h1`, `fn1`, ...).
 * When another paragraph is merged in, its numbers continue after the first one's.
 */
function buildStructuralIdRemap(
  metaA: SegmentMeta | undefined,
  metaB: SegmentMeta | undefined
): Map<string, string> {
  const remap = new Map<string, string>();
  if (
    metaA?.paragraphIndex === undefined ||
    metaA.paragraphIndex === metaB?.paragraphIndex
  ) {
    return remap;
  }
  const idsOf = (m: SegmentMeta | undefined) => [
    ...Object.keys(m?.docxHyperlinks ?? {}),
    ...Object.keys(m?.docxNoteRefs ?? {}),
  ];
  const idsA = idsOf(metaA);
  for (const id of idsOf(metaB)) {
    const prefix = id.replace(/\d+$/, '');
    const offset = idsA.filter((a) => a.replace(/\d+$/, '') === prefix).length;
    if (offset > 0) {
      remap.set(id, `${prefix}${Number(id.slice(prefix.length)) + offset}`);
    }
  }
  return remap;
}

/**
 * Combines both segments' style tags, renumbering any tag that would collide
 * with a different tag or with literal `[n]` text in the other segment.
 */
function renumberCollidingDocxTags(
  segA: Segment,
  segB: Segment
): {
  mergedTags: Record<string, string> | undefined;
  sourceA: string;
  targetA: string;
  sourceB: string;
  targetB: string;
  remapB: Map<string, string>;
} {
  const tagsA = segA.meta?.docxTags ?? {};
  const tagsB = segB.meta?.docxTags ?? {};
  const literalsA = collectLiteralBracketIds(segA.source, tagsA);
  const literalsB = collectLiteralBracketIds(segB.source, tagsB);

  let nextNumericId =
    Math.max(
      0,
      ...[
        ...Object.keys(tagsA),
        ...Object.keys(tagsB),
        ...literalsA,
        ...literalsB,
      ]
        .map(Number)
        .filter(Number.isFinite)
    ) + 1;

  const mergedTags: Record<string, string> = {};
  const remapA = new Map<string, string>();
  const remapB = new Map<string, string>();

  for (const [id, rPrXml] of Object.entries(tagsA)) {
    if (literalsB.has(id)) {
      const freshId = String(nextNumericId++);
      mergedTags[freshId] = rPrXml;
      remapA.set(id, freshId);
    } else {
      mergedTags[id] = rPrXml;
    }
  }
  for (const [id, rPrXml] of Object.entries(tagsB)) {
    const collides =
      literalsA.has(id) ||
      (mergedTags[id] !== undefined && mergedTags[id] !== rPrXml);
    if (collides) {
      const freshId = String(nextNumericId++);
      mergedTags[freshId] = rPrXml;
      remapB.set(id, freshId);
    } else {
      mergedTags[id] = rPrXml;
    }
  }

  return {
    mergedTags: Object.keys(mergedTags).length > 0 ? mergedTags : undefined,
    sourceA: rewriteDocxTagIds(segA.source, remapA),
    targetA: rewriteDocxTagIds(segA.target, remapA),
    sourceB: rewriteDocxTagIds(segB.source, remapB),
    targetB: rewriteDocxTagIds(segB.target, remapB),
    remapB,
  };
}

function cleanEmptyMeta(meta: SegmentMeta | undefined): SegmentMeta | undefined {
  if (!meta) return undefined;
  const hasDefinedValue = Object.values(meta).some((v) => v !== undefined);
  return hasDefinedValue ? meta : undefined;
}

/**
 * Merges `segments[index]` and `segments[index + 1]` into a single segment,
 * combining sources, targets, comments, and round-trip metadata (including SRT timecodes
 * and DOCX consumed paragraph tracking).
 */
export function mergeSegments(
  segments: Segment[],
  index: number,
  fileMeta?: CanMergeContext
): Segment[] {
  const check = canMergeWithNext(segments, index, fileMeta);
  if (!check.allowed) {
    throw new Error(check.reason ?? 'Bu iki segment birleştirilemez.');
  }
  return withinFile(segments, index, mergeInFile);
}

/**
 * Runs a structural change on the segments of one file only: paragraph and group
 * numbers in `meta` start again in every file, so they must not meet.
 */
function withinFile(
  segments: Segment[],
  index: number,
  change: (own: Segment[], index: number) => Segment[]
): Segment[] {
  const fileId = segments?.[index]?.fileId;
  if (!fileId) return change(segments, index);
  const { start, end } = fileBounds(segments, index);
  const own = change(segments.slice(start, end), index - start);
  return [...segments.slice(0, start), ...own, ...segments.slice(end)].map((s, i) =>
    s.index === i + 1 && s.fileId ? s : { ...s, index: i + 1, fileId: s.fileId ?? fileId }
  );
}

function mergeInFile(
  segments: Segment[],
  index: number,
): Segment[] {
  const segA = segments[index];
  const structuralRemap = buildStructuralIdRemap(
    segA.meta,
    segments[index + 1].meta
  );
  const segB = renameDocxIds(
    pinHyperlinksToParagraph(segments[index + 1], segA),
    structuralRemap
  );
  const preferredSep: ' ' | '\n' = segB.meta?.joinWithPrev ?? ' ';

  const {
    mergedTags,
    sourceA: adjustedSourceA,
    targetA: adjustedTargetA,
    sourceB: adjustedSourceB,
    targetB: adjustedTargetB,
    remapB: styleRemap,
  } = renumberCollidingDocxTags(segA, segB);

  const mergedSource = smartJoinTexts(adjustedSourceA, adjustedSourceB, preferredSep);
  const mergedTarget = smartJoinTexts(adjustedTargetA, adjustedTargetB, preferredSep);

  const commentParts = [segA.comment?.trim(), segB.comment?.trim()].filter(
    (c): c is string => Boolean(c && c.length > 0)
  );
  const mergedComment =
    commentParts.length > 0 ? commentParts.join('\n') : undefined;

  let mergedMeta: SegmentMeta | undefined;
  let unifySrtGroup:
    | {
        oldGroupIds: Set<string>;
        newGroupId: string;
        startTime?: string;
        endTime?: string;
        durationSec?: number;
      }
    | undefined;
  let unifyDocxParagraph:
    | {
        fromParagraphIndex: number;
        toParagraphIndex: number;
        toGroupId: string;
      }
    | undefined;
  let unifyTxtParagraph:
    | {
        fromParagraphIndex: number;
        toParagraphIndex: number;
        toGroupId: string;
      }
    | undefined;

  if (segA.meta || segB.meta) {
    const baseMeta: SegmentMeta = {
      ...(segB.meta ?? {}),
      ...(segA.meta ?? {}),
    };
    // Preserve segA's joinWithPrev (its link to index-1), never segB's consumed joinWithPrev
    if (segA.meta?.joinWithPrev) {
      baseMeta.joinWithPrev = segA.meta.joinWithPrev;
    } else {
      delete baseMeta.joinWithPrev;
    }
    // Preserve segA's txtLeadingNewlines (separator before segA's paragraph), never segB's
    if (segA.meta?.txtLeadingNewlines !== undefined) {
      baseMeta.txtLeadingNewlines = segA.meta.txtLeadingNewlines;
    } else {
      delete baseMeta.txtLeadingNewlines;
    }

    // TXT cross-paragraph merge handling
    if (
      segA.meta?.txtParagraphIndex !== undefined &&
      segB.meta?.txtParagraphIndex !== undefined &&
      segA.meta.txtParagraphIndex !== segB.meta.txtParagraphIndex
    ) {
      const targetTxtIdx = segA.meta.txtParagraphIndex;
      const unifiedGroupId = deriveExportGroupId(segA);
      baseMeta.txtParagraphIndex = targetTxtIdx;
      baseMeta.exportGroupId = unifiedGroupId;
      unifyTxtParagraph = {
        fromParagraphIndex: segB.meta.txtParagraphIndex,
        toParagraphIndex: targetTxtIdx,
        toGroupId: unifiedGroupId,
      };
    }

    if (mergedTags && Object.keys(mergedTags).length > 0) {
      baseMeta.docxTags = mergedTags;
    } else {
      delete baseMeta.docxTags;
    }

    if (segA.meta?.docxHyperlinks || segB.meta?.docxHyperlinks) {
      baseMeta.docxHyperlinks = {
        ...segB.meta?.docxHyperlinks,
        ...segA.meta?.docxHyperlinks,
      };
    }
    if (segA.meta?.docxNoteRefs || segB.meta?.docxNoteRefs) {
      baseMeta.docxNoteRefs = {
        ...segB.meta?.docxNoteRefs,
        ...segA.meta?.docxNoteRefs,
      };
    }

    // DOCX paragraph merge handling
    if (segA.meta?.paragraphIndex !== undefined) {
      const targetPIdx = segA.meta.paragraphIndex;
      baseMeta.paragraphIndex = targetPIdx;
      const consumed = new Set<number>(segA.meta.consumedParagraphIndices ?? []);
      if (
        segB.meta?.paragraphIndex !== undefined &&
        segB.meta.paragraphIndex !== targetPIdx
      ) {
        consumed.add(segB.meta.paragraphIndex);
        unifyDocxParagraph = {
          fromParagraphIndex: segB.meta.paragraphIndex,
          toParagraphIndex: targetPIdx,
          toGroupId: deriveExportGroupId(segA),
        };
      }
      for (const c of segB.meta?.consumedParagraphIndices ?? []) {
        if (c !== targetPIdx) consumed.add(c);
      }
      if (consumed.size > 0) {
        baseMeta.consumedParagraphIndices = Array.from(consumed).sort(
          (a, b) => a - b
        );
      } else {
        delete baseMeta.consumedParagraphIndices;
      }
    }

    // SRT cue merge handling (start1 --> end2 + updated durationSec)
    if (
      segA.meta?.startTime !== undefined ||
      segB.meta?.endTime !== undefined
    ) {
      const startTime = segA.meta?.startTime ?? segB.meta?.startTime;
      const endTime = segB.meta?.endTime ?? segA.meta?.endTime;
      const computedDuration = computeSrtDurationSec(startTime, endTime);
      const fallbackDuration =
        segA.meta?.durationSec !== undefined &&
        segB.meta?.durationSec !== undefined &&
        !areSameStructuralOrigin(segA, segB)
          ? Number((segA.meta.durationSec + segB.meta.durationSec).toFixed(2))
          : segA.meta?.durationSec ?? segB.meta?.durationSec;

      baseMeta.startTime = startTime;
      baseMeta.endTime = endTime;
      baseMeta.durationSec = computedDuration ?? fallbackDuration;

      if (!areSameStructuralOrigin(segA, segB)) {
        const oldGroupIds = new Set<string>();
        if (segA.meta?.exportGroupId) oldGroupIds.add(segA.meta.exportGroupId);
        if (segB.meta?.exportGroupId) oldGroupIds.add(segB.meta.exportGroupId);
        if (oldGroupIds.size > 0) {
          const unifiedGroupId = deriveExportGroupId(segA);
          baseMeta.exportGroupId = unifiedGroupId;
          unifySrtGroup = {
            oldGroupIds,
            newGroupId: unifiedGroupId,
            startTime,
            endTime,
            durationSec: baseMeta.durationSec,
          };
        }
      }
    }

    mergedMeta = cleanEmptyMeta(baseMeta);
  }

  // Compact lineGroup if segB was the sole segment on a later lineGroup
  const lineShift =
    segB.lineGroup > segA.lineGroup &&
    !segments.some(
      (s, idx) => idx > index + 1 && s.lineGroup === segB.lineGroup
    )
      ? segB.lineGroup - segA.lineGroup
      : 0;

  const mergedMaxChars = mergeMaxChars(segA.maxChars, segB.maxChars);

  const mergedSegment: Segment = {
    id: segA.id,
    index: index + 1,
    lineGroup: segA.lineGroup,
    source: mergedSource,
    target: mergedTarget,
    ...(mergedMeta ? { meta: mergedMeta } : {}),
    ...(mergedComment ? { comment: mergedComment } : {}),
    ...(mergedMaxChars ? { maxChars: mergedMaxChars } : {}),
  };

  const next: Segment[] = new Array(segments.length - 1);

  for (let i = 0; i < index; i++) {
    const s = segments[i];
    if (
      unifySrtGroup &&
      s.meta?.exportGroupId &&
      unifySrtGroup.oldGroupIds.has(s.meta.exportGroupId)
    ) {
      next[i] = {
        ...s,
        meta: {
          ...s.meta,
          exportGroupId: unifySrtGroup.newGroupId,
          startTime: unifySrtGroup.startTime,
          endTime: unifySrtGroup.endTime,
          durationSec: unifySrtGroup.durationSec,
        },
      };
    } else {
      next[i] = s;
    }
  }

  next[index] = mergedSegment;

  for (let i = index + 2; i < segments.length; i++) {
    let s = segments[i];
    if (
      unifyDocxParagraph &&
      s.meta?.paragraphIndex === unifyDocxParagraph.fromParagraphIndex &&
      s.meta.docxPartPath === segB.meta?.docxPartPath
    ) {
      s = renameDocxIds(
        pinHyperlinksToParagraph(s, segA),
        new Map([...structuralRemap, ...styleRemap])
      );
    }
    let updatedMeta = s.meta;
    if (
      unifySrtGroup &&
      s.meta?.exportGroupId &&
      unifySrtGroup.oldGroupIds.has(s.meta.exportGroupId)
    ) {
      updatedMeta = {
        ...s.meta,
        exportGroupId: unifySrtGroup.newGroupId,
        startTime: unifySrtGroup.startTime,
        endTime: unifySrtGroup.endTime,
        durationSec: unifySrtGroup.durationSec,
      };
    } else if (
      unifyDocxParagraph &&
      s.meta?.paragraphIndex === unifyDocxParagraph.fromParagraphIndex
    ) {
      updatedMeta = {
        ...s.meta,
        paragraphIndex: unifyDocxParagraph.toParagraphIndex,
        exportGroupId: unifyDocxParagraph.toGroupId,
      };
    } else if (
      unifyTxtParagraph &&
      s.meta?.txtParagraphIndex === unifyTxtParagraph.fromParagraphIndex
    ) {
      const { txtLeadingNewlines: _dropLeading, ...restTxtMeta } = s.meta;
      updatedMeta = {
        ...restTxtMeta,
        txtParagraphIndex: unifyTxtParagraph.toParagraphIndex,
        exportGroupId: unifyTxtParagraph.toGroupId,
        joinWithPrev: s.meta.joinWithPrev ?? ' ',
      };
    }

    const nextLineGroup =
      lineShift > 0 && s.lineGroup >= segB.lineGroup
        ? s.lineGroup - lineShift
        : s.lineGroup;

    next[i - 1] = {
      ...s,
      index: i,
      lineGroup: nextLineGroup,
      ...(updatedMeta ? { meta: updatedMeta } : {}),
    };
  }

  return next;
}

/**
 * Applies a split or merge segment list transition onto a `Project`,
 * resetting affected segments to `draft` (unconfirmed, non-AI-draft) and syncing
 * both structured and plain-text project fields for SQLite persistence.
 */
export function commitSplitOrMergeToProject(
  project: Project,
  nextSegments: Segment[],
  draftSegmentIds: string[],
  removedSegmentIds: string[] = []
): Project {
  const nextConfirmed = { ...project.confirmedSegmentIds };
  const nextAiMap = { ...(project.aiTranslatedSegmentIds ?? {}) };
  const nextMarks = { ...(project.propagatedSegmentIds ?? {}) };

  for (const id of draftSegmentIds) {
    delete nextConfirmed[id];
    delete nextAiMap[id];
    delete nextMarks[id];
  }
  for (const id of removedSegmentIds) {
    delete nextConfirmed[id];
    delete nextAiMap[id];
    delete nextMarks[id];
  }

  if (isFileProject(project)) {
    return {
      ...project,
      structuredSegments: nextSegments,
      sourceText: nextSegments.map((s) => s.source).join('\n'),
      targetText: nextSegments.map((s) => s.target).join('\n'),
      confirmedSegmentIds: nextConfirmed,
      aiTranslatedSegmentIds: nextAiMap,
      propagatedSegmentIds: nextMarks,
    };
  }

  // Plain-text projects promote to `structuredSegments` so custom split/merge boundaries
  // and untouched segment IDs persist losslessly across reloads & SQLite saves.
  const nextLocks: Record<string, boolean> = {};
  const nextComments: Record<string, string> = {};
  const nextMaxChars: Record<string, number> = {};
  for (const seg of nextSegments) {
    if (seg.locked) nextLocks[seg.id] = true;
    if (seg.comment && seg.comment.trim()) nextComments[seg.id] = seg.comment;
    if (seg.maxChars) nextMaxChars[seg.id] = seg.maxChars;
  }

  return {
    ...project,
    structuredSegments: nextSegments,
    sourceText: reconstructSourceText(nextSegments),
    targetText: reconstructTargetText(nextSegments),
    confirmedSegmentIds: nextConfirmed,
    aiTranslatedSegmentIds: nextAiMap,
    propagatedSegmentIds: nextMarks,
    lockedSegmentIds: nextLocks,
    segmentComments: nextComments,
    maxCharsBySegmentId: nextMaxChars,
  };
}

export interface SplitMergeUndoRecord {
  /** Full segment list right before the split / merge. */
  before: Segment[];
  /** Full segment list right after the split / merge. */
  after: Segment[];
  /** Array index of the segment that was split, or of the first merged segment. */
  index: number;
}

/**
 * Reverses ONLY the structural split / merge described by `record`, keeping all
 * work done since (translations, confirmations, comments, locks, glossary, ...).
 * If the split / merged rows themselves were edited afterwards, their new text is
 * kept in the restored rows as an unconfirmed draft.
 * Returns `null` when the segment structure has changed again in the meantime.
 */
export function undoSplitOrMergeOnProject(
  project: Project,
  record: SplitMergeUndoRecord
): Project | null {
  const { before, after, index } = record;
  const current = project.structuredSegments;
  if (
    !current ||
    current.length !== after.length ||
    current.some((s, i) => s.id !== after[i].id || s.source !== after[i].source)
  ) {
    return null;
  }

  const wasSplit = after.length > before.length;
  const rowsBefore = wasSplit ? 1 : 2;
  const rowsAfter = wasSplit ? 2 : 1;
  const editedRows = current.slice(index, index + rowsAfter);
  const originalRows = before.slice(index, index + rowsBefore);
  const targetEdited = editedRows.some(
    (s, i) => s.target !== after[index + i].target
  );
  const commentEdited = editedRows.some(
    (s, i) => (s.comment ?? '') !== (after[index + i].comment ?? '')
  );
  const editedTarget = editedRows.reduce(
    (acc, s, i) =>
      i === 0 ? s.target : smartJoinTexts(acc, s.target, s.meta?.joinWithPrev),
    ''
  );
  const editedComment = editedRows
    .map((s) => s.comment?.trim())
    .filter(Boolean)
    .join('\n');
  const locked = editedRows.some((s) => s.locked);
  const maxCharsEdited = editedRows.some(
    (s, i) => s.maxChars !== after[index + i].maxChars
  );
  const editedMaxChars = wasSplit
    ? [mergeMaxChars(editedRows[0].maxChars, editedRows[1].maxChars)]
    : splitMaxChars(
        editedRows[0].maxChars,
        originalRows[0].source,
        originalRows[1].source
      );

  const nextConfirmed = { ...project.confirmedSegmentIds };
  const nextAiMap = { ...(project.aiTranslatedSegmentIds ?? {}) };
  const nextMarks = { ...(project.propagatedSegmentIds ?? {}) };
  for (const row of [...editedRows, ...originalRows]) {
    delete nextConfirmed[row.id];
    delete nextAiMap[row.id];
    delete nextMarks[row.id];
  }

  const restoredRows = originalRows.map((original, i): Segment => {
    const row: Segment = { ...original };
    if (targetEdited) {
      row.target = i === 0 ? editedTarget : '';
      row.status = row.target.trim() ? 'draft' : 'empty';
    }
    if (commentEdited) {
      row.comment = i === 0 && editedComment ? editedComment : undefined;
    }
    if (locked) row.locked = true;
    if (maxCharsEdited) row.maxChars = editedMaxChars[i];
    if (row.status === 'confirmed') nextConfirmed[row.id] = true;
    if (row.status === 'machine_draft') nextAiMap[row.id] = true;
    return row;
  });

  // Untouched rows: structure (index, lineGroup, meta) from before, content from now
  const restored = before.map((original, i): Segment => {
    if (i >= index && i < index + rowsBefore) return restoredRows[i - index];
    const now = current[i < index ? i : i - rowsBefore + rowsAfter];
    return {
      ...now,
      index: original.index,
      lineGroup: original.lineGroup,
      meta: original.meta,
    };
  });

  const restoredIds = new Set(restored.map((s) => s.id));
  const base: Project = {
    ...project,
    structuredSegments: restored,
    confirmedSegmentIds: nextConfirmed,
    aiTranslatedSegmentIds: nextAiMap,
    propagatedSegmentIds: nextMarks,
    errorSpans: project.errorSpans?.filter((s) => restoredIds.has(s.segmentId)),
  };
  if (isFileProject(project)) {
    return {
      ...base,
      sourceText: restored.map((s) => s.source).join('\n'),
      targetText: restored.map((s) => s.target).join('\n'),
    };
  }

  const nextLocks: Record<string, boolean> = {};
  const nextComments: Record<string, string> = {};
  const nextMaxChars: Record<string, number> = {};
  for (const seg of restored) {
    if (seg.locked) nextLocks[seg.id] = true;
    if (seg.comment?.trim()) nextComments[seg.id] = seg.comment;
    if (seg.maxChars) nextMaxChars[seg.id] = seg.maxChars;
  }
  return {
    ...base,
    sourceText: reconstructSourceText(restored),
    targetText: reconstructTargetText(restored),
    lockedSegmentIds: nextLocks,
    segmentComments: nextComments,
    maxCharsBySegmentId: nextMaxChars,
  };
}
