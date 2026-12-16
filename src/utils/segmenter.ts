import type { Segment, SegmentationMode } from '../types/qa';
import { segmentTextWithSrx } from './srxSegmentation';

/**
 * Splits a single line into sentences via the active SRX 2.0 segmentation
 * engine (with built-in Turkish/English abbreviation non-break rules or a
 * user-imported custom `.srx` XML ruleset).
 */
export function splitLineIntoSentences(
  line: string,
  langCode = 'auto'
): string[] {
  return segmentTextWithSrx(line, langCode);
}

function splitLinesTrimTrailing(text: string): string[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines;
}

/**
 * Aligns source and target texts into paired segments based on the selected mode.
 */
export function buildSegments(
  sourceText: string,
  targetText: string,
  mode: SegmentationMode
): Segment[] {
  const sourceLines = splitLinesTrimTrailing(sourceText);
  const targetLines = splitLinesTrimTrailing(targetText);

  if (sourceLines.length === 0 && targetLines.length === 0) {
    return [];
  }

  const segments: Segment[] = [];
  let counter = 1;

  if (mode === 'line') {
    const maxLines = Math.max(sourceLines.length, targetLines.length);
    for (let lineIdx = 0; lineIdx < maxLines; lineIdx++) {
      const src = (sourceLines[lineIdx] ?? '').trim();
      const tgt = (targetLines[lineIdx] ?? '').trim();
      if (!src && !tgt) continue;
      segments.push({
        id: `seg-${counter}`,
        index: counter,
        lineGroup: lineIdx,
        source: src,
        target: tgt,
      });
      counter++;
    }
    return segments;
  }

  // Auto mode (Line + Sentence):
  // If one side is a single multi-sentence paragraph and the other side has multiple lines,
  // flatten both sides by sentence so they still pair naturally.
  const oneSideSingleLine =
    (sourceLines.length === 1 && targetLines.length > 1) ||
    (targetLines.length === 1 && sourceLines.length > 1);

  if (oneSideSingleLine) {
    const srcSentences = sourceLines.flatMap((line) =>
      splitLineIntoSentences(line)
    );
    const tgtSentences = targetLines.flatMap((line) =>
      splitLineIntoSentences(line)
    );
    const maxLen = Math.max(srcSentences.length, tgtSentences.length);
    for (let i = 0; i < maxLen; i++) {
      segments.push({
        id: `seg-${counter}`,
        index: counter,
        lineGroup: i,
        source: srcSentences[i] ?? '',
        target: tgtSentences[i] ?? '',
      });
      counter++;
    }
    return segments;
  }

  // Standard line-by-line alignment with sentence splitting inside each line pair.
  // Preserves blank lines in target as missing translations without shifting subsequent lines!
  const maxLines = Math.max(sourceLines.length, targetLines.length);
  for (let lineIdx = 0; lineIdx < maxLines; lineIdx++) {
    const rawSrc = sourceLines[lineIdx] ?? '';
    const rawTgt = targetLines[lineIdx] ?? '';
    const srcSentences = splitLineIntoSentences(rawSrc);
    const tgtSentences = splitLineIntoSentences(rawTgt);

    if (srcSentences.length === 0 && tgtSentences.length === 0) {
      continue;
    }

    const pairCount = Math.max(srcSentences.length, tgtSentences.length);
    for (let s = 0; s < pairCount; s++) {
      segments.push({
        id: `seg-${counter}`,
        index: counter,
        lineGroup: lineIdx,
        source: srcSentences[s] ?? '',
        target: tgtSentences[s] ?? '',
      });
      counter++;
    }
  }

  return segments;
}

/**
 * Reconstructs the source text string from segments while preserving lineGroup structure.
 */
export function reconstructSourceText(segments: Segment[]): string {
  if (segments.length === 0) return '';

  const maxGroup = Math.max(...segments.map((s) => s.lineGroup));
  const grouped: string[][] = Array.from({ length: maxGroup + 1 }, () => []);

  for (const seg of segments) {
    grouped[seg.lineGroup].push(seg.source.trim());
  }

  return grouped
    .map((parts) => parts.filter((p) => p.length > 0).join(' '))
    .join('\n');
}

/**
 * Reconstructs the target text string from segments while preserving lineGroup structure.
 */
export function reconstructTargetText(segments: Segment[]): string {
  if (segments.length === 0) return '';

  const maxGroup = Math.max(...segments.map((s) => s.lineGroup));
  const grouped: string[][] = Array.from({ length: maxGroup + 1 }, () => []);

  for (const seg of segments) {
    grouped[seg.lineGroup].push(seg.target.trim());
  }

  return grouped
    .map((parts) => parts.filter((p) => p.length > 0).join(' '))
    .join('\n');
}
