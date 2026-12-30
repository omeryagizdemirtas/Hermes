import { useMemo, useRef } from 'react';
import {
  getLoadedSpellDictionary,
  loadSpellDictionary,
} from '../spell/loadDictionary';
import {
  createSpellChecker,
  isSpellCheckSupported,
  type SpellChecker,
} from '../spell/spellChecker';
import type { GlossaryTerm, LanguageCode } from '../types/qa';
import { useEventCallback } from './useEventCallback';

interface UseSpellCheckerOptions {
  enabled: boolean;
  targetLang: LanguageCode;
  glossaryTerms: GlossaryTerm[];
  /** Project and personal dictionaries together. */
  customWords: string[];
}

/** Checker for the active project; its dictionary is read on first use. */
export function useSpellChecker({
  enabled,
  targetLang,
  glossaryTerms,
  customWords,
}: UseSpellCheckerOptions) {
  const isActive = enabled && isSpellCheckSupported(targetLang);
  const options = useMemo(
    () => ({ targetLang, glossaryTerms, customWords }),
    [targetLang, glossaryTerms, customWords]
  );
  // Kept between runs because it remembers checked words
  const cache = useRef<{ options: unknown; checker: SpellChecker } | null>(null);

  /** The checker if its dictionary is already in memory. */
  const getSpellChecker = useEventCallback((): SpellChecker | undefined => {
    if (!enabled || !isSpellCheckSupported(targetLang)) return undefined;
    const dictionary = getLoadedSpellDictionary(targetLang);
    if (!dictionary) return undefined;
    if (cache.current?.options !== options) {
      cache.current = {
        options,
        checker: createSpellChecker({
          dictionary,
          language: targetLang,
          glossaryTerms,
          customWords,
        }),
      };
    }
    return cache.current.checker;
  });

  const loadSpellChecker = useEventCallback(
    async (): Promise<SpellChecker | undefined> => {
      if (!enabled || !isSpellCheckSupported(targetLang)) return undefined;
      const dictionary = await loadSpellDictionary(targetLang);
      return (
        getSpellChecker() ??
        // The project or its language changed while the file was being read
        createSpellChecker({
          dictionary,
          language: targetLang,
          glossaryTerms,
          customWords,
        })
      );
    }
  );

  return { isActive, getSpellChecker, loadSpellChecker };
}
