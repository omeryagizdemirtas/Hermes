import { memo, useMemo } from 'react';
import {
  getAtomicTagChipClasses,
  parseAtomicTags,
} from '../../utils/atomicTags';
import { InvisibleText } from '../InvisibleText';

interface PassiveTargetDisplayProps {
  segmentId: string;
  segmentIndex: number;
  targetText: string;
  sourceText: string;
  placeholder: string;
  compactTags: boolean;
  showInvisibles: boolean;
  isLocked: boolean;
  surfaceClassName: string;
  onActivate: (clickCoords?: { x: number; y: number }) => void;
}

/**
 * Lightweight read-only DOM presentation rendered for all passive (unfocused)
 * rows in the virtualized list. Displays the exact same atomic tag chips and
 * invisible character cues as `AtomicTargetEditor`, ensuring 60 fps scrolling
 * across 10,000+ rows and zero layout shift when clicking into a segment.
 */
export const PassiveTargetDisplay = memo(function PassiveTargetDisplay({
  segmentId,
  segmentIndex,
  targetText,
  sourceText,
  placeholder,
  compactTags,
  showInvisibles,
  isLocked,
  surfaceClassName,
  onActivate,
}: PassiveTargetDisplayProps) {
  const parts = useMemo(() => {
    if (!targetText) return [];
    const tokens = parseAtomicTags(targetText, { referenceSource: sourceText });
    if (tokens.length === 0) {
      return [{ type: 'text' as const, content: targetText }];
    }

    const out: Array<
      | { type: 'text'; content: string }
      | {
          type: 'tag';
          raw: string;
          label: string;
          kind: (typeof tokens)[number]['kind'];
        }
    > = [];

    let cursor = 0;
    for (const token of tokens) {
      if (token.start > cursor) {
        out.push({ type: 'text', content: targetText.slice(cursor, token.start) });
      }
      out.push({
        type: 'tag',
        raw: token.raw,
        label: compactTags ? token.compactLabel : token.raw,
        kind: token.kind,
      });
      cursor = token.end;
    }

    if (cursor < targetText.length) {
      out.push({ type: 'text', content: targetText.slice(cursor) });
    }
    return out;
  }, [targetText, sourceText, compactTags]);

  return (
    <div
      role="textbox"
      tabIndex={0}
      aria-multiline="true"
      aria-label={`Hedef segment ${segmentIndex}`}
      aria-readonly={isLocked}
      data-segment-target-id={segmentId}
      onMouseDown={(e) => {
        e.preventDefault();
        // Capture click coordinates so CodeMirror snaps caret right where clicked
        onActivate({ x: e.clientX, y: e.clientY });
      }}
      onFocus={() => {
        onActivate();
      }}
      className={`min-h-[56px] w-full cursor-text whitespace-pre-wrap break-words rounded-control border px-3 py-1.5 text-[14.5px] font-normal leading-[var(--lg-editor-line-height)] transition focus:outline-none focus:ring-2 ${surfaceClassName}`}
    >
      {targetText.length === 0 ? (
        <span className="select-none text-fg-subtle/75">{placeholder}</span>
      ) : (
        parts.map((part, idx) => {
          if (part.type === 'tag') {
            return (
              <span
                key={idx}
                title={
                  compactTags && part.label !== part.raw
                    ? `Ham etiket: ${part.raw}`
                    : `Korumalı etiket: ${part.raw}`
                }
                className={`hermes-cm-tag ${getAtomicTagChipClasses(part.kind)}`}
              >
                {part.label}
              </span>
            );
          }
          return (
            <span key={idx}>
              {showInvisibles ? (
                <InvisibleText text={part.content} />
              ) : (
                part.content
              )}
            </span>
          );
        })
      )}
    </div>
  );
});
