import {
  LANGUAGE_OPTIONS,
  type GlossaryTerm,
  type LanguageCode,
  type Project,
  type Segment,
} from '../types/qa';
import { reconstructSourceText, reconstructTargetText } from './segmenter';

/**
 * Writes an updated segment list back into the project, keeping
 * structured (imported) and plain-text projects in sync.
 */
export function applySegmentsToProject(
  p: Project,
  updated: Segment[]
): Project {
  if (p.importedFile) {
    return {
      ...p,
      structuredSegments: updated,
      sourceText: updated.map((s) => s.source).join('\n'),
      targetText: updated.map((s) => s.target).join('\n'),
    };
  }
  if (Array.isArray(p.structuredSegments)) {
    return {
      ...p,
      structuredSegments: updated,
      sourceText: reconstructSourceText(updated),
      targetText: reconstructTargetText(updated),
    };
  }
  return { ...p, targetText: reconstructTargetText(updated) };
}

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
