import { Fragment } from 'react';
import type { TmDiffPart } from '../types/qa';
import { splitTextForHighlight } from '../utils/textNorm';

/** Text with every occurrence of the search query marked. */
export function HighlightQueryText({
  text,
  query,
  lang,
}: {
  text: string;
  query: string;
  lang?: string;
}) {
  return (
    <>
      {splitTextForHighlight(text, query, lang).map((chunk, i) =>
        chunk.matched ? (
          <mark
            key={i}
            className="rounded-xs bg-mark-bg px-0.5 font-semibold text-warning-fg"
          >
            {chunk.text}
          </mark>
        ) : (
          <span key={i}>{chunk.text}</span>
        )
      )}
    </>
  );
}

/** Word differences between the segment's source and the source of a match. */
export function MatchDiff({ parts, origin }: { parts: TmDiffPart[]; origin: string }) {
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <DiffWord part={part} origin={origin} />
        </Fragment>
      ))}
    </>
  );
}

function DiffWord({ part, origin }: { part: TmDiffPart; origin: string }) {
        if (part.op === 'delete') {
          return (
            <span
              className="rounded-xs bg-danger-soft px-1 text-danger-fg line-through decoration-2"
              title={`Mevcut kaynakta var, ${origin} yok`}
            >
              <span className="sr-only">silinen: </span>
              {part.text}
            </span>
          );
        }
        if (part.op === 'insert') {
          return (
            <span
              className="rounded-xs bg-success-soft px-1 text-success-fg underline decoration-success-icon decoration-2 underline-offset-2"
              title={`${origin} farklı/ek kelime`}
            >
              <span className="sr-only">eklenen: </span>
              {part.text}
            </span>
          );
        }
        return <>{part.text}</>;
}
