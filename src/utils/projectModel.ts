import {
  LANGUAGE_OPTIONS,
  type GlossaryTerm,
  type LanguageCode,
  type Project,
  type Segment,
} from '../types/qa';
import { isFileProject } from './projectFiles';
import { reconstructTargetText } from './segmenter';

/**
 * Writes target edits back into the project, keeping structured (imported) and
 * plain-text projects in sync.
 *
 * Plain-text projects store their rows from the first edit on: deriving them
 * again from the joined target text would re-split it by sentence and shift
 * translations into neighbouring rows. A raw text edit (`applyRawTextEdit`)
 * goes back to derived rows.
 */
export function applySegmentsToProject(
  p: Project,
  updated: Segment[]
): Project {
  if (isFileProject(p)) {
    return {
      ...p,
      structuredSegments: updated,
      sourceText: updated.map((s) => s.source).join('\n'),
      targetText: updated.map((s) => s.target).join('\n'),
    };
  }
  const structuredSegments = updated.map((seg): Segment => {
    // Rows derived straight from the raw text keep this state in separate maps
    const locked = seg.locked || p.lockedSegmentIds?.[seg.id];
    const comment = seg.comment || p.segmentComments?.[seg.id];
    const maxChars = seg.maxChars || p.maxCharsBySegmentId?.[seg.id];
    if (
      seg.locked === locked &&
      seg.comment === comment &&
      seg.maxChars === maxChars
    ) {
      return seg; // Unchanged rows keep their identity so memoized rows stay valid
    }
    return {
      ...seg,
      ...(locked ? { locked: true } : {}),
      ...(comment ? { comment } : {}),
      ...(maxChars ? { maxChars } : {}),
    };
  });
  return {
    ...p,
    structuredSegments,
    targetText: reconstructTargetText(structuredSegments),
  };
}

/** Everything recorded about segments, emptied for a project whose text is replaced. */
export const NO_SEGMENT_STATE = {
  confirmedSegmentIds: {},
  aiTranslatedSegmentIds: {},
  propagatedSegmentIds: {},
  workMode: undefined,
  revisionBaselines: {},
  reviewedSegmentIds: {},
  images: {},
  segmentImageIds: {},
  lockedSegmentIds: {},
  segmentComments: {},
  tradosPackage: undefined,
} satisfies Partial<Project>;

export function getLangIso(code: LanguageCode): string {
  return LANGUAGE_OPTIONS.find((l) => l.code === code)?.iso ?? 'en-US';
}

export function createProject(
  name: string,
  glossaryText = '',
  glossaryEntries?: GlossaryTerm[],
  sourceLang: LanguageCode = 'EN',
  targetLang: LanguageCode = 'TR'
): Project {
  const randomSuffix = Math.random().toString(36).slice(2, 7);
  return {
    id: `proj-${Date.now()}-${randomSuffix}`,
    name,
    sourceLang,
    targetLang,
    sourceText: '',
    targetText: '',
    glossaryText,
    glossaryEntries,
    segmentationMode: 'auto',
    confirmedSegmentIds: {},
    updatedAt: Date.now(),
  };
}
