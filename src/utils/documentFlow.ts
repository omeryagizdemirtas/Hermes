import { sentenceGap } from './scripts';
import type { ProjectFile, Segment } from '../types/qa';
import { fileBounds, fileIdOf } from './projectFiles';
import { parseAtomicTags, type AtomicTagKind } from './atomicTags';

/** Markdown sentences that follow another one on the same line of the template. */
function continuedSlots(mdTemplate: string): Set<string> {
  const slot = /\{\{__HERMES_MD_SLOT_(\d+)__\}\}/g;
  const continued = new Set<string>();
  let end = -1;
  for (const match of mdTemplate.matchAll(slot)) {
    if (end >= 0 && mdTemplate.slice(end, match.index) === ' ') continued.add(match[1]);
    end = match.index + match[0].length;
  }
  return continued;
}

/** What grouping needs to know, so the preview window can use a lighter segment. */
type FlowSegment = Pick<Segment, 'lineGroup' | 'fileId'> & {
  meta?: Pick<NonNullable<Segment['meta']>, 'exportGroupId' | 'mdSlotId'>;
};

function sameParagraph(a: FlowSegment, b: FlowSegment): boolean {
  if (a.fileId !== b.fileId) return false;
  const groupA = a.meta?.exportGroupId;
  const groupB = b.meta?.exportGroupId;
  if (groupA || groupB) return groupA === groupB;
  return a.lineGroup === b.lineGroup;
}

/** Consecutive segments that came from the same paragraph of the document. */
export function groupIntoParagraphs<T extends FlowSegment>(
  segments: readonly T[],
  mdTemplate?: string
): T[][] {
  const continued = mdTemplate ? continuedSlots(mdTemplate) : null;
  const paragraphs: T[][] = [];
  for (const segment of segments) {
    const last = paragraphs[paragraphs.length - 1];
    const slot = segment.meta?.mdSlotId;
    if (
      last &&
      ((slot !== undefined && continued?.has(slot)) ||
        sameParagraph(last[last.length - 1], segment))
    ) {
      last.push(segment);
    }
    else paragraphs.push([segment]);
  }
  return paragraphs;
}

/** The same for segments of several files, each with its own layout. */
export function groupFilesIntoParagraphs(
  segments: readonly Segment[],
  files: readonly ProjectFile[]
): Segment[][] {
  const paragraphs: Segment[][] = [];
  for (let start = 0; start < segments.length; ) {
    const { end } = fileBounds(segments, start);
    const id = fileIdOf(segments[start]);
    paragraphs.push(
      ...groupIntoParagraphs(
        segments.slice(start, end),
        files.find((f) => f.id === id)?.info.mdTemplate
      )
    );
    start = end;
  }
  return paragraphs;
}

/** Formatting only: hidden while reading. Placeholders are part of the text. */
const FORMATTING_KINDS = new Set<AtomicTagKind>([
  'markup_open',
  'markup_close',
  'docx_open',
  'docx_close',
]);

export interface ReadingPart {
  text: string;
  /** Position in the segment text, so a click lands on the same letter. */
  start: number;
  isTag: boolean;
}

/** Splits a target into what a reader should see. */
export function readingParts(text: string): ReadingPart[] {
  const parts: ReadingPart[] = [];
  let cursor = 0;
  const addText = (end: number) => {
    if (end > cursor) {
      parts.push({ text: text.slice(cursor, end), start: cursor, isTag: false });
    }
  };
  for (const tag of parseAtomicTags(text)) {
    addText(tag.start);
    if (!FORMATTING_KINDS.has(tag.kind)) {
      parts.push({ text: tag.raw, start: tag.start, isTag: true });
    }
    cursor = tag.end;
  }
  addText(text.length);
  return parts;
}

/** Characters per line in the reading column, for the first height guess. */
export function estimateParagraphHeight(paragraph: Segment[] | undefined): number {
  const length = paragraph?.reduce((sum, s) => sum + s.target.length + 1, 0) ?? 0;
  return 16 + Math.max(1, Math.ceil(length / 78)) * 29;
}

/** What to draw between two sentences of a paragraph. */
export function joinBetween(
  previous: Pick<Segment, 'target'>,
  next: { target: string; meta?: Pick<NonNullable<Segment['meta']>, 'joinWithPrev'> }
): string {
  if (next.meta?.joinWithPrev === '\n') return '\n';
  // An untranslated sentence is shown as a note, which needs its space
  if (!previous.target.trim() || !next.target.trim()) return ' ';
  return sentenceGap(previous.target, next.target);
}
