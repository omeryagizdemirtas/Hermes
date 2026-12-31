import { FileText, Wand2 } from 'lucide-react';
import type { LiveDocMatch } from '../services/liveDocsService';
import type { LanguageCode } from '../types/qa';
import { textDir } from '../utils/scripts';
import { HighlightQueryText, MatchDiff } from './MatchText';

const NEIGHBOUR_LENGTH = 110;

/** The end of the sentence before, or the start of the one after. */
function Neighbour({ text, side }: { text?: string; side: 'before' | 'after' }) {
  if (!text) return null;
  const isLong = text.length > NEIGHBOUR_LENGTH;
  if (side === 'before') {
    return (
      <span className="text-fg-subtle">
        {isLong ? `…${text.slice(-NEIGHBOUR_LENGTH)}` : text}{' '}
      </span>
    );
  }
  return (
    <span className="text-fg-subtle">
      {' '}
      {isLong ? `${text.slice(0, NEIGHBOUR_LENGTH)}…` : text}
    </span>
  );
}

interface LiveDocsMatchesProps {
  matches: LiveDocMatch[];
  /** Set while searching with F3: marks the query instead of the differences. */
  query?: string;
  sourceLang?: LanguageCode;
  targetLang?: LanguageCode;
  segmentIndex?: number;
  onApply: (targetText: string, label?: string) => void;
}

/** Reference sentences shown inside their document, under the TM matches. */
export function LiveDocsMatches({
  matches,
  query,
  sourceLang,
  targetLang,
  segmentIndex,
  onApply,
}: LiveDocsMatchesProps) {
  return (
    <section
      aria-label="LiveDocs eşleşmeleri"
      className="border-t border-line-subtle pt-2.5"
    >
      <h3 className="px-4 text-meta font-medium text-fg-muted">
        LiveDocs{' '}
        <span className="font-normal tabular-nums text-fg-subtle">
          {matches.length} {query ? 'sonuç' : 'eşleşme'}
        </span>
      </h3>
      {matches.length === 0 ? (
        <p className="px-4 pb-6 pt-1 text-ui text-fg-secondary">
          {query
            ? 'Referans belgelerde bu ifade geçmiyor.'
            : 'Referans belgelerde %50 ve üzeri eşleşme yok.'}
        </p>
      ) : (
        <div className="divide-y divide-line-subtle">
          {matches.map((match) => (
            <article key={match.id} className="px-4 py-2.5">
              <div className="flex items-center justify-between gap-2">
                {query ? null : (
                  <span className="text-ui font-semibold tabular-nums text-fg">
                    %{match.score}
                  </span>
                )}
                <span
                  className="flex min-w-0 items-center gap-1 text-meta text-fg-subtle"
                  title={`${match.document_name}, ${match.position + 1}. çift`}
                >
                  <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{match.document_name}</span>
                  <span className="shrink-0 tabular-nums">· {match.position + 1}</span>
                </span>
              </div>
              <p dir={textDir(sourceLang)} className="mt-1 text-ui leading-relaxed text-fg-secondary">
                <Neighbour text={match.previous?.source_text} side="before" />
                {query ? (
                  <HighlightQueryText
                    text={match.source_text}
                    query={query}
                    lang={sourceLang}
                  />
                ) : (
                  <MatchDiff parts={match.diff} origin="belgede" />
                )}
                <Neighbour text={match.next?.source_text} side="after" />
              </p>
              <p dir={textDir(targetLang)} className="mt-1 text-body text-fg">
                <Neighbour text={match.previous?.target_text} side="before" />
                {query ? (
                  <HighlightQueryText
                    text={match.target_text}
                    query={query}
                    lang={targetLang}
                  />
                ) : (
                  match.target_text
                )}
                <Neighbour text={match.next?.target_text} side="after" />
              </p>
              {segmentIndex !== undefined && (
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onApply(match.target_text, 'LiveDocs çevirisi')}
                    aria-label={`LiveDocs çevirisini segment ${segmentIndex} için uygula`}
                    className="hm-btn hm-btn-tonal hm-btn-sm"
                  >
                    <Wand2 aria-hidden="true" />
                    Uygula
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
