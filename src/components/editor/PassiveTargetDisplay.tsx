import { memo } from 'react';
import { textDir } from '../../utils/scripts';
import { TaggedText, TrackedText } from './TaggedText';

interface PassiveTargetDisplayProps {
  segmentId: string;
  segmentIndex: number;
  langIso: string;
  targetText: string;
  sourceText: string;
  /** Text from before revision: the difference is marked in place. */
  baseline?: string;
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
  langIso,
  targetText,
  sourceText,
  baseline,
  placeholder,
  compactTags,
  showInvisibles,
  isLocked,
  surfaceClassName,
  onActivate,
}: PassiveTargetDisplayProps) {
  const display = { text: targetText, sourceText, compactTags, showInvisibles };
  return (
    <div
      role="textbox"
      tabIndex={0}
      aria-multiline="true"
      lang={langIso}
      dir={textDir(langIso)}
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
      className={`hm-text ui-transition min-h-[34px] w-full cursor-text whitespace-pre-wrap break-words rounded-control border px-2.5 py-1 ${surfaceClassName}`}
    >
      {baseline !== undefined ? (
        <TrackedText baseline={baseline} {...display} />
      ) : targetText.length === 0 ? (
        <span className="select-none text-fg-subtle">{placeholder}</span>
      ) : (
        <TaggedText {...display} />
      )}
    </div>
  );
});
