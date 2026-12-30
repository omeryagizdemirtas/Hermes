import type { SpellLanguage } from './spellChecker';
import { SpellDictionary } from './spellDictionary';

const loading = new Map<SpellLanguage, Promise<SpellDictionary>>();
const loaded = new Map<SpellLanguage, SpellDictionary>();

/** File shipped with the app: nothing is requested from the network. */
async function readDictionary(language: SpellLanguage): Promise<SpellDictionary> {
  const { default: url } =
    language === 'TR'
      ? await import('./dictionaries/tr.bin?url')
      : await import('./dictionaries/en.bin?url');
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Yazım sözlüğü açılamadı (${language}).`);
  }
  const dictionary = new SpellDictionary(await response.arrayBuffer());
  loaded.set(language, dictionary);
  return dictionary;
}

export function getLoadedSpellDictionary(
  language: SpellLanguage
): SpellDictionary | undefined {
  return loaded.get(language);
}

/** Loads a dictionary once, the first time a spelling check asks for it. */
export function loadSpellDictionary(
  language: SpellLanguage
): Promise<SpellDictionary> {
  let pending = loading.get(language);
  if (!pending) {
    pending = readDictionary(language).catch((err: unknown) => {
      loading.delete(language); // Try again on the next check
      throw err;
    });
    loading.set(language, pending);
  }
  return pending;
}
