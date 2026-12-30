import type { GlossaryTerm, LanguageCode, Project, Termbase } from '../types/qa';
import { normalizeForSearch } from './textNorm';

/** Term IDs are only unique within a list: imports and old projects number them. */
export function newTermId(): string {
  return `term-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function hasPair(
  termbase: Termbase,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): boolean {
  return termbase.sourceLang === sourceLang && termbase.targetLang === targetLang;
}

/** Termbases the project is linked to, in its order, as far as they fit its languages. */
export function linkedTermbases(
  termbaseIds: Project['termbaseIds'],
  termbases: readonly Termbase[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Termbase[] {
  return (termbaseIds ?? []).flatMap((id) => {
    const found = termbases.find((t) => t.id === id);
    return found && hasPair(found, sourceLang, targetLang) ? [found] : [];
  });
}

/**
 * The terms in force: the project's own, then each linked termbase in order. A higher
 * list decides what a source term is called and whether a wording is allowed; within
 * one list nothing is dropped, so alternatives stay possible.
 */
export function mergeTerms(
  own: GlossaryTerm[],
  linked: readonly Termbase[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): GlossaryTerm[] {
  if (linked.length === 0) return own;

  const approvedSources = new Set<string>();
  const approvedTargets = new Set<string>();
  const approvedPairs = new Set<string>();
  /** Keyed like a pair; without a source the wording is forbidden everywhere. */
  const forbidden = new Set<string>();
  const merged: GlossaryTerm[] = [];

  const lists = [
    own,
    ...linked.map((t) =>
      t.terms.map((term) => ({ ...term, id: `${t.id}:${term.id}`, termbase: t.name }))
    ),
  ];
  for (const list of lists) {
    const kept = list
      .map((term) => {
        const source = normalizeForSearch(term.source, sourceLang);
        const target = normalizeForSearch(term.target, targetLang);
        return { term, source, target, pair: `${source}\u001f${target}` };
      })
      .filter(({ term, source, target, pair }) =>
        term.forbidden
          ? !forbidden.has(pair) &&
            !(source ? approvedPairs.has(pair) : approvedTargets.has(target))
          : !approvedSources.has(source) &&
            !forbidden.has(pair) &&
            !forbidden.has(`\u001f${target}`)
      );
    for (const { term, source, target, pair } of kept) {
      merged.push(term);
      if (term.forbidden) {
        forbidden.add(pair);
      } else {
        approvedSources.add(source);
        approvedTargets.add(target);
        approvedPairs.add(pair);
      }
    }
  }
  return merged;
}

/**
 * Adds terms to a list. A pair the list already has is not added twice; where the two
 * disagree on whether it is forbidden, the list stays as it is and the term is returned
 * in `rejected`.
 */
export function addToList(
  list: readonly GlossaryTerm[],
  incoming: readonly GlossaryTerm[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): { terms: GlossaryTerm[]; rejected: GlossaryTerm[] } {
  const keyOf = (t: GlossaryTerm) =>
    `${normalizeForSearch(t.source, sourceLang)}\u001f${normalizeForSearch(t.target, targetLang)}`;
  const known = new Map(list.map((t) => [keyOf(t), Boolean(t.forbidden)]));
  const added: GlossaryTerm[] = [];
  const rejected: GlossaryTerm[] = [];
  for (const term of incoming) {
    const key = keyOf(term);
    const existing = known.get(key);
    if (existing === undefined) {
      known.set(key, Boolean(term.forbidden));
      added.push({ ...term, id: newTermId() });
    } else if (existing !== Boolean(term.forbidden)) {
      rejected.push(term);
    }
  }
  return { terms: [...added, ...list], rejected };
}
