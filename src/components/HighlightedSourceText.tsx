import { memo, useMemo } from 'react';
import type { GlossaryTerm } from '../types/qa';
import { extractTags, type TagMatch } from '../utils/tagUtils';
import {
  containsTurkishSpecificChars,
  findNormalizedWordMatches,
  normalizeForSearch,
} from '../utils/textNorm';
import { InvisibleText } from './InvisibleText';

export interface CompiledGlossaryHighlighter {
  normalizedTerms: string[];
  lang: string;
  approvedByKey: Map<string, GlossaryTerm>;
  anyByKey: Map<string, GlossaryTerm>;
  forbiddenByKey: Map<string, string[]>;
}

interface HighlightedSourceTextProps {
  text: string;
  compiledGlossary?: CompiledGlossaryHighlighter | null;
  glossaryTerms?: GlossaryTerm[];
  segmentId: string;
  showInvisibles?: boolean;
  onInsertTerm: (segmentId: string, targetTerm: string) => void;
  onInsertTag: (segmentId: string, tag: string) => void;
}

type RenderPart =
  | { type: 'text'; content: string }
  | {
      type: 'term';
      content: string;
      term: GlossaryTerm;
      forbiddenAlternatives: string[];
    }
  | { type: 'tag'; content: string; kind: TagMatch['kind'] };

export function compileGlossaryHighlighter(
  glossaryTerms: GlossaryTerm[],
  sourceLang?: string
): CompiledGlossaryHighlighter | null {
  if (!glossaryTerms || glossaryTerms.length === 0) return null;

  const withSource = glossaryTerms.filter((t) => t.source.trim().length > 0);
  if (withSource.length === 0) return null;

  const hasTurkishSources = withSource.some((t) =>
    containsTurkishSpecificChars(t.source)
  );
  const lang = sourceLang?.trim() || (hasTurkishSources ? 'tr' : 'en');

  const approvedByKey = new Map<string, GlossaryTerm>();
  const forbiddenByKey = new Map<string, string[]>();
  const anyByKey = new Map<string, GlossaryTerm>();

  for (const term of withSource) {
    const key = normalizeForSearch(term.source, lang);
    if (!key) continue;
    if (term.forbidden) {
      const list = forbiddenByKey.get(key) ?? [];
      list.push(term.target);
      forbiddenByKey.set(key, list);
      if (!anyByKey.has(key)) anyByKey.set(key, term);
    } else {
      if (!approvedByKey.has(key)) approvedByKey.set(key, term);
      anyByKey.set(key, term);
    }
  }

  const normalizedTerms = Array.from(anyByKey.keys()).sort(
    (a, b) => b.length - a.length
  );

  if (normalizedTerms.length === 0) return null;

  return {
    normalizedTerms,
    lang,
    approvedByKey,
    anyByKey,
    forbiddenByKey,
  };
}

function getTagBadgeClasses(kind: TagMatch['kind']): string {
  switch (kind) {
    case 'docx':
      return 'border-cyan-border bg-cyan-soft text-cyan-fg hover:bg-cyan-soft-hover';
    case 'html':
      return 'border-fuchsia-border bg-fuchsia-soft text-fuchsia-fg hover:bg-fuchsia-soft-hover';
    case 'placeholder':
      return 'border-warning-border bg-warning-soft text-warning-fg hover:bg-warning-soft-hover';
    case 'printf':
      return 'border-orange-border bg-orange-soft text-orange-fg hover:bg-orange-soft-hover';
    case 'escape':
      return 'border-info-border bg-info-soft text-info-fg hover:bg-info-soft-hover';
  }
}

function splitGlossaryTermsWithCompiled(
  plainText: string,
  compiled: CompiledGlossaryHighlighter | null
): RenderPart[] {
  if (!plainText || !compiled) {
    return plainText ? [{ type: 'text', content: plainText }] : [];
  }

  const parts: RenderPart[] = [];
  let lastIndex = 0;

  const hits = findNormalizedWordMatches(
    plainText,
    compiled.normalizedTerms,
    compiled.lang
  );

  for (const hit of hits) {
    if (hit.start > lastIndex) {
      parts.push({
        type: 'text',
        content: plainText.slice(lastIndex, hit.start),
      });
    }

    const matchedText = plainText.slice(hit.start, hit.end);
    const chosenTerm =
      compiled.approvedByKey.get(hit.normalizedTerm) ??
      compiled.anyByKey.get(hit.normalizedTerm);
    if (chosenTerm) {
      parts.push({
        type: 'term',
        content: matchedText,
        term: chosenTerm,
        forbiddenAlternatives:
          compiled.forbiddenByKey.get(hit.normalizedTerm) ?? [],
      });
    } else {
      parts.push({ type: 'text', content: matchedText });
    }

    lastIndex = hit.end;
  }

  if (lastIndex < plainText.length) {
    parts.push({ type: 'text', content: plainText.slice(lastIndex) });
  }

  return parts;
}

export const HighlightedSourceText = memo(function HighlightedSourceText({
  text,
  compiledGlossary,
  glossaryTerms,
  segmentId,
  showInvisibles = false,
  onInsertTerm,
  onInsertTag,
}: HighlightedSourceTextProps) {
  const effectiveCompiled = useMemo(() => {
    if (compiledGlossary !== undefined) return compiledGlossary;
    return glossaryTerms ? compileGlossaryHighlighter(glossaryTerms) : null;
  }, [compiledGlossary, glossaryTerms]);

  const parts = useMemo<RenderPart[]>(() => {
    if (!text) return [];
    const tags = extractTags(text);
    if (tags.length === 0) {
      return splitGlossaryTermsWithCompiled(text, effectiveCompiled);
    }

    const result: RenderPart[] = [];
    let cursor = 0;

    for (const t of tags) {
      if (t.start > cursor) {
        result.push(
          ...splitGlossaryTermsWithCompiled(
            text.slice(cursor, t.start),
            effectiveCompiled
          )
        );
      }
      result.push({ type: 'tag', content: t.tag, kind: t.kind });
      cursor = t.end;
    }

    if (cursor < text.length) {
      result.push(
        ...splitGlossaryTermsWithCompiled(text.slice(cursor), effectiveCompiled)
      );
    }

    return result;
  }, [text, effectiveCompiled]);

  return (
    <span className="whitespace-pre-wrap">
      {parts.map((part, idx) => {
        if (part.type === 'tag') {
          return (
            <span key={idx} className="group/tag relative mx-0.5 inline-block">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  onInsertTag(segmentId, part.content);
                }}
                title={`Etiket: ${part.content} (Hedef imlece eklemek için tıklayın)`}
                className={`inline-flex cursor-pointer items-center rounded-xs border px-1.5 py-0.5 font-mono text-xs font-semibold leading-none transition ${getTagBadgeClasses(
                  part.kind
                )}`}
              >
                {showInvisibles ? (
                  <InvisibleText text={part.content} />
                ) : (
                  part.content
                )}
              </button>

              <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-control border border-cyan-border bg-elevated px-2.5 py-1 text-xs shadow-popover opacity-0 transition group-hover/tag:visible group-hover/tag:opacity-100">
                <span className="font-mono font-semibold text-cyan-fg">
                  {part.content}
                </span>
                <span className="ml-1.5 text-fg-muted">• etiket ekle</span>
              </span>
            </span>
          );
        }

        if (part.type === 'term') {
          const isOnlyForbidden = Boolean(part.term.forbidden);
          const targetTerm = part.term.target;
          const tooltipTitle = isOnlyForbidden
            ? `[${part.term.domain}] Yasaklı: ${targetTerm}${
                part.term.note ? ` — ${part.term.note}` : ''
              }`
            : `[${part.term.domain}] ${targetTerm}${
                part.term.note ? ` — ${part.term.note}` : ''
              }`;

          return (
            <span key={idx} className="group/term relative inline-block">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isOnlyForbidden) {
                    onInsertTerm(segmentId, targetTerm);
                  }
                }}
                title={tooltipTitle}
                className={`inline cursor-pointer rounded-xs border-b-2 px-1 py-0.5 font-medium transition ${
                  isOnlyForbidden
                    ? 'border-danger-icon bg-danger-soft text-danger-fg hover:bg-danger-soft-hover'
                    : 'border-ai-icon bg-ai-soft text-ai-fg hover:bg-ai-soft-hover'
                }`}
              >
                {showInvisibles ? (
                  <InvisibleText text={part.content} />
                ) : (
                  part.content
                )}
              </button>

              {/* Rich MultiTerm Hover Tooltip (Domain + Target + Usage Note + Forbidden warning) */}
              <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-max max-w-[290px] -translate-x-1/2 rounded-card border border-ai-border bg-elevated p-2.5 text-left text-xs shadow-popover opacity-0 transition group-hover/term:visible group-hover/term:opacity-100">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-xs border border-cyan-border bg-cyan-soft px-1.5 py-0.5 text-xs font-semibold text-cyan-fg">
                    {part.term.domain}
                  </span>
                  {isOnlyForbidden ? (
                    <span className="font-semibold text-danger-fg">
                      Yasaklı: {targetTerm}
                    </span>
                  ) : (
                    <span className="font-semibold text-success-fg">
                      {targetTerm}
                    </span>
                  )}
                </span>

                {part.term.note && (
                  <span className="mt-1 block whitespace-normal text-xs leading-snug text-fg-secondary">
                    {part.term.note}
                  </span>
                )}

                {!isOnlyForbidden && part.forbiddenAlternatives.length > 0 && (
                  <span className="mt-1 block whitespace-normal text-xs text-danger-fg">
                    Yasaklı: {part.forbiddenAlternatives.join(', ')}
                  </span>
                )}

                {!isOnlyForbidden && (
                  <span className="mt-1 block text-xs text-fg-muted">
                    Hedefe eklemek için tıklayın
                  </span>
                )}
              </span>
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
      })}
    </span>
  );
});
