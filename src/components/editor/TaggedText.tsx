import { memo, useMemo } from 'react';
import {
  getAtomicTagChipClasses,
  parseAtomicTags,
} from '../../utils/atomicTags';
import { diffTrackedText } from '../../utils/trackChanges';
import { InvisibleText } from '../InvisibleText';

interface TaggedTextProps {
  text: string;
  /** Keeps the short tag numbers in step with the source. */
  sourceText: string;
  compactTags: boolean;
  showInvisibles: boolean;
}

/** Read-only text with the same tag chips as `AtomicTargetEditor`. */
export const TaggedText = memo(function TaggedText({
  text,
  sourceText,
  compactTags,
  showInvisibles,
}: TaggedTextProps) {
  const tokens = useMemo(
    () => parseAtomicTags(text, { referenceSource: sourceText }),
    [text, sourceText]
  );
  const out: React.ReactNode[] = [];
  let cursor = 0;
  const addText = (end: number) => {
    if (end <= cursor) return;
    const part = text.slice(cursor, end);
    out.push(
      <span key={cursor}>
        {showInvisibles ? <InvisibleText text={part} /> : part}
      </span>
    );
  };
  for (const token of tokens) {
    addText(token.start);
    const label = compactTags ? token.compactLabel : token.raw;
    out.push(
      <span
        key={token.start}
        title={
          label !== token.raw
            ? `Ham etiket: ${token.raw}`
            : `Korumalı etiket: ${token.raw}`
        }
        className={`hermes-cm-tag ${getAtomicTagChipClasses(token.kind)}`}
      >
        {label}
      </span>
    );
    cursor = token.end;
  }
  addText(text.length);
  return <>{out}</>;
});

/**
 * Tracked changes: removed text struck through, added text underlined, each
 * with its colour and a word for screen readers.
 */
export const TrackedText = memo(function TrackedText({
  baseline,
  text,
  ...display
}: TaggedTextProps & { baseline: string }) {
  const parts = useMemo(() => diffTrackedText(baseline, text), [baseline, text]);
  return (
    <>
      {parts.map((part, i) => {
        const content = <TaggedText text={part.text} {...display} />;
        if (part.kind === 'delete') {
          return (
            <del
              key={i}
              className="rounded-xs bg-danger-soft text-danger-fg line-through decoration-2"
            >
              <span className="sr-only">silinen: </span>
              {content}
            </del>
          );
        }
        if (part.kind === 'insert') {
          return (
            <ins
              key={i}
              className="rounded-xs bg-success-soft text-success-fg underline decoration-success-icon decoration-2 underline-offset-2"
            >
              <span className="sr-only">eklenen: </span>
              {content}
            </ins>
          );
        }
        return <span key={i}>{content}</span>;
      })}
    </>
  );
});
