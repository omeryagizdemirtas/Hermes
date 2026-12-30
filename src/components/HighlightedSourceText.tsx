import { memo, useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import type { GlossaryTerm } from '../types/qa';
import {
  getAtomicTagChipClasses,
  getMissingSourceTagIndices,
  parseAtomicTags,
  type AtomicTagKind,
} from '../utils/atomicTags';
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
  targetText?: string;
  compiledGlossary?: CompiledGlossaryHighlighter | null;
  glossaryTerms?: GlossaryTerm[];
  segmentId: string;
  showInvisibles?: boolean;
  compactTags?: boolean;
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
  | {
      type: 'tag';
      raw: string;
      compactLabel: string;
      kind: AtomicTagKind;
      isMissing: boolean;
    };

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
  targetText,
  compiledGlossary,
  glossaryTerms,
  segmentId,
  showInvisibles = false,
  compactTags = true,
  onInsertTerm,
  onInsertTag,
}: HighlightedSourceTextProps) {
  const effectiveCompiled = useMemo(() => {
    if (compiledGlossary !== undefined) return compiledGlossary;
    return glossaryTerms ? compileGlossaryHighlighter(glossaryTerms) : null;
  }, [compiledGlossary, glossaryTerms]);

  const parts = useMemo<RenderPart[]>(() => {
    if (!text) return [];
    const tokens = parseAtomicTags(text);
    if (tokens.length === 0) {
      return splitGlossaryTermsWithCompiled(text, effectiveCompiled);
    }

    const missingIndices =
      targetText !== undefined
        ? getMissingSourceTagIndices(text, targetText)
        : new Set<number>();

    const result: RenderPart[] = [];
    let cursor = 0;

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.start > cursor) {
        result.push(
          ...splitGlossaryTermsWithCompiled(
            text.slice(cursor, t.start),
            effectiveCompiled
          )
        );
      }
      result.push({
        type: 'tag',
        raw: t.raw,
        compactLabel: t.compactLabel,
        kind: t.kind,
        isMissing: missingIndices.has(i),
      });
      cursor = t.end;
    }

    if (cursor < text.length) {
      result.push(
        ...splitGlossaryTermsWithCompiled(text.slice(cursor), effectiveCompiled)
      );
    }

    return result;
  }, [text, targetText, effectiveCompiled]);

  return (
    <span className="whitespace-pre-wrap">
      {parts.map((part, idx) => {
        if (part.type === 'tag') {
          const displayLabel = compactTags ? part.compactLabel : part.raw;
          return (
            <span key={idx} className="group/tag relative inline-block">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  onInsertTag(segmentId, part.raw);
                }}
                title={
                  part.isMissing
                    ? `Eksik etiket: ${part.raw} (Hedef imlece eklemek için tıklayın)`
                    : `Etiket: ${part.raw} (Hedef imlece eklemek için tıklayın)`
                }
                className={`hm-tag ui-transition ${getAtomicTagChipClasses(
                  part.kind,
                  part.isMissing
                )}`}
              >
                {part.isMissing && (
                  <AlertCircle
                    className="h-3 w-3 shrink-0 text-danger-icon"
                    aria-hidden="true"
                  />
                )}
                {showInvisibles ? (
                  <InvisibleText text={displayLabel} />
                ) : (
                  displayLabel
                )}
              </button>

              <span
                className="hm-menu ui-transition pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-1 -translate-x-1/2 whitespace-nowrap px-2 py-1 text-meta opacity-0 group-hover/tag:visible group-hover/tag:opacity-100"
              >
                <span
                  className={`font-mono font-semibold ${
                    part.isMissing ? 'text-danger-fg' : 'text-fg'
                  }`}
                >
                  {part.raw}
                </span>
                <span className="ml-1.5 text-fg-muted">
                  {part.isMissing ? '• hedefte eksik (ekle)' : '• etiket ekle'}
                </span>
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
                className={`ui-transition inline cursor-pointer rounded-xs text-left underline decoration-1 underline-offset-4 ${
                  isOnlyForbidden
                    ? 'decoration-danger-bar decoration-wavy hover:bg-danger-soft'
                    : 'decoration-accent-icon decoration-dotted hover:bg-accent-soft'
                }`}
              >
                {showInvisibles ? (
                  <InvisibleText text={part.content} />
                ) : (
                  part.content
                )}
              </button>

              {/* Rich MultiTerm Hover Tooltip (Domain + Target + Usage Note + Forbidden warning) */}
              <span className="hm-menu ui-transition pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1 w-max max-w-[290px] -translate-x-1/2 px-2.5 py-2 text-left text-meta opacity-0 group-hover/term:visible group-hover/term:opacity-100">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-fg-muted">
                    {part.term.domain}
                  </span>
                  {isOnlyForbidden ? (
                    <span className="font-semibold text-danger-fg">
                      Yasaklı: {targetTerm}
                    </span>
                  ) : (
                    <span className="font-semibold text-fg">
                      {targetTerm}
                    </span>
                  )}
                </span>

                {part.term.note && (
                  <span className="mt-1 block whitespace-normal text-meta leading-snug text-fg-secondary">
                    {part.term.note}
                  </span>
                )}

                {!isOnlyForbidden && part.forbiddenAlternatives.length > 0 && (
                  <span className="mt-1 block whitespace-normal text-meta text-danger-fg">
                    Yasaklı: {part.forbiddenAlternatives.join(', ')}
                  </span>
                )}

                {!isOnlyForbidden && (
                  <span className="mt-1 block text-meta text-fg-muted">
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
