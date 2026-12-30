/**
 * Compiles the offline spelling dictionaries in `src/spell/dictionaries/`.
 * Only needed when a word list or `suffixRules.ts` changes; the results are
 * committed. The source packages are not project dependencies:
 *
 *   npm pack dictionary-tr@2.0.0 dictionary-en@4.0.0 dictionary-en-gb@3.0.0
 *   (extract each one to <dir>/dictionary-tr, <dir>/dictionary-en, ...)
 *   node --max-old-space-size=8000 scripts/spell/build-dictionaries.mjs <dir> [tr|en]
 *
 * Turkish: the Hunspell list holds 1.36 million inflected forms. Verb paradigms
 * are completed from verbs of the same sound class, nominal stems are classified
 * from the forms in the list, and every form that the runtime can derive from a
 * stem (`acceptsEnding`) is dropped. What remains is stored as a word graph.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { runnerImport } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const [sourceDir, only] = process.argv.slice(2);
if (!sourceDir) throw new Error('Usage: build-dictionaries.mjs <dir with dictionary-*> [tr|en]');

const { module: rules } = await runnerImport(join(root, 'src/spell/suffixRules.ts'), {
  root,
  configFile: false,
});
const { module: dictionaryModule } = await runnerImport(
  join(root, 'src/spell/spellDictionary.ts'),
  { root, configFile: false }
);
const { EntryKind, acceptsEnding, isValidEnding, isVowel, lastVowelOf } = rules;

/** All surface forms of a Hunspell dictionary (one affix level, as these use). */
function expandHunspell(name) {
  const dir = join(sourceDir, name);
  const affix = readFileSync(join(dir, 'index.aff'), 'utf8').split(/\r?\n/);
  const numeric = affix.includes('FLAG num');
  const parseFlags = (f) => (!f ? [] : numeric ? f.split(',') : [...f]);
  const groups = { SFX: {}, PFX: {} };
  for (const line of affix) {
    const [type, flag, strip, add, cond] = line.split(/\s+/);
    const group = groups[type];
    if (!group) continue;
    if (!group[flag]) {
      group[flag] = { cross: strip === 'Y', rules: [] };
      continue;
    }
    group[flag].rules.push({
      strip: strip === '0' ? '' : strip,
      add: add === '0' ? '' : add.split('/')[0],
      cond:
        !cond || cond === '.'
          ? null
          : new RegExp(type === 'SFX' ? `${cond}$` : `^${cond}`),
    });
  }
  const forms = new Set();
  for (const line of readFileSync(join(dir, 'index.dic'), 'utf8').split(/\r?\n/).slice(1)) {
    if (!line) continue;
    const slash = line.indexOf('/');
    const word = (slash < 0 ? line : line.slice(0, slash)).split(/\s/)[0];
    const flags = slash < 0 ? [] : parseFlags(line.slice(slash + 1).split(/\s/)[0]);
    if (/\d/.test(word)) continue;
    forms.add(word);
    const crossed = [];
    for (const flag of flags) {
      const prefix = groups.PFX[flag];
      for (const r of prefix?.rules ?? []) {
        if (r.cond && !r.cond.test(word)) continue;
        const form = r.add + word.slice(r.strip.length);
        forms.add(form);
        if (prefix.cross) crossed.push(form);
      }
    }
    for (const flag of flags) {
      const suffix = groups.SFX[flag];
      for (const r of suffix?.rules ?? []) {
        if (!word.endsWith(r.strip) || (r.cond && !r.cond.test(word))) continue;
        for (const base of suffix.cross ? [word, ...crossed] : [word]) {
          forms.add(base.slice(0, base.length - r.strip.length) + r.add);
        }
      }
    }
  }
  return forms;
}

function readExtra(file) {
  return readFileSync(join(here, file), 'utf8')
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('#'))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean);
}

const isBackVowel = (v) => 'aıou'.includes(v);

/**
 * Adds missing verb forms: an ending found on enough verbs of the same sound
 * class (final letter, last vowel, aorist type, t/d change) fits all of them.
 */
function completeVerbParadigms(words) {
  const highVowel = { a: 'ı', ı: 'ı', o: 'u', u: 'u', e: 'i', i: 'i', ö: 'ü', ü: 'ü' };
  const groups = new Map();
  for (const word of words) {
    if (!/m[ae]k$/.test(word)) continue;
    const verb = word.slice(0, -3);
    const vowel = lastVowelOf(verb);
    if (verb.length < 2 || !vowel) continue;
    const last = verb[verb.length - 1];
    let key;
    let softens = false;
    if (isVowel(last)) {
      key = `v${last}${lastVowelOf(verb.slice(0, -1)) ?? ''}`;
    } else {
      const base = verb.slice(0, -1);
      const high = highVowel[vowel];
      const low = isBackVowel(vowel) ? 'a' : 'e';
      softens = last === 't' && (words.has(`${base}d${high}yor`) || words.has(`${base}d${low}n`));
      const wideAorist = words.has(`${verb}${low}r`) && !words.has(`${verb}${high}r`);
      const sound = softens ? 'T' : 'tlnr'.includes(last) ? last : 'fskçşhp'.includes(last) ? 'p' : 'd';
      key = `${sound}${vowel}${wideAorist ? 'w' : 'n'}`;
    }
    // The part before a final letter that changes (başla -> başlıyor, git -> gidiyor)
    const kept = isVowel(last) || last === 't' ? verb.slice(0, -1) : verb;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ kept, tail: verb.slice(kept.length), softens });
  }

  const sorted = [...words].sort((a, b) => (a < b ? -1 : 1));
  const lowerBound = (x) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  for (const verbs of groups.values()) {
    if (verbs.length < 8) continue;
    const counts = new Map();
    for (const { kept, tail, softens } of verbs) {
      for (let i = lowerBound(kept); sorted[i]?.startsWith(kept); i++) {
        const ending = sorted[i].slice(kept.length);
        const belongs =
          !tail ||
          ending.startsWith(tail) ||
          (softens && ending[0] === 'd') ||
          (tail !== 't' && /^[ıiuü]yor/.test(ending));
        if (ending && belongs) counts.set(ending, (counts.get(ending) ?? 0) + 1);
      }
    }
    const threshold = Math.max(6, Math.min(verbs.length * 0.1, 25));
    for (const [ending, count] of counts) {
      if (count < threshold) continue;
      for (const { kept } of verbs) words.add(kept + ending);
    }
  }
}

const CASES_VOWEL_START =
  'a e ı i u ü ın in un ün ında inde unda ünde ından inden undan ünden ına ine una üne ını ini unu ünü ım im um üm ıyla iyle uyla üyle'.split(' ');
const CASES_CONSONANT_START =
  'lar ler da de ta te dan den tan ten la le ları leri'.split(' ');
const CASES_AFTER_VOWEL =
  'lar ler da de dan den yı yi yu yü ya ye nın nin nun nün yla yle sı si su sü'.split(' ');
const SOFTENED = { p: 'b', ç: 'c', t: 'd', k: 'ğ' };

/** Nominal stems and their kind, judged by the endings seen in the word list. */
function classifyStems(words) {
  // stem -> endings seen on it, collected from the word side (few endings per word)
  const probes = new Set([...CASES_VOWEL_START, ...CASES_CONSONANT_START, ...CASES_AFTER_VOWEL]);
  const longest = Math.max(...[...probes].map((e) => e.length));
  const evidence = new Map();
  for (const word of words) {
    for (let n = 1; n <= longest && word.length - n >= 2; n++) {
      const ending = word.slice(-n);
      if (!probes.has(ending)) continue;
      const stem = word.slice(0, -n);
      const list = evidence.get(stem);
      if (list) list.push(ending);
      else evidence.set(stem, [ending]);
    }
  }

  const vowelStart = new Set(CASES_VOWEL_START);
  const afterConsonant = new Set([...CASES_VOWEL_START, ...CASES_CONSONANT_START]);
  const afterVowel = new Set(CASES_AFTER_VOWEL);
  const seen = (stem, allowed, front) =>
    (evidence.get(stem) ?? []).filter((e) => allowed.has(e) && isValidEnding(stem, e, front));
  const bestHarmony = (stem, allowed) => {
    const regular = seen(stem, allowed, false);
    if (!isBackVowel(lastVowelOf(stem))) return [regular, false];
    const fronted = seen(stem, allowed, true);
    return fronted.length > regular.length ? [fronted, true] : [regular, false];
  };

  const kinds = new Map();
  for (const [stem, endings] of evidence) {
    if (endings.length < 2 || !lastVowelOf(stem)) continue;
    const isWord = words.has(stem);
    const last = stem[stem.length - 1];
    if (isVowel(last)) {
      if (!isWord) continue;
      const [found, front] = bestHarmony(stem, afterVowel);
      if (found.length >= 3) kinds.set(stem, front ? EntryKind.FreeFront : EntryKind.Free);
      continue;
    }
    if (!isWord && endings.length < 5) continue;
    const [found, front] = bestHarmony(stem, afterConsonant);
    const vowelCount = found.filter((e) => isVowel(e[0])).length;
    const shift = front ? 3 : 0;
    if (isWord && found.length - vowelCount >= 2) {
      let kind = vowelCount < 2 ? EntryKind.Hard : EntryKind.Free;
      const softened = SOFTENED[last];
      if (kind === EntryKind.Free && softened && stem.length > 3) {
        const soft = seen(stem.slice(0, -1) + softened, vowelStart, front).length;
        if (soft >= 3 && soft >= vowelCount) kind = EntryKind.Hard;
      }
      kinds.set(stem, kind + shift);
    } else if (!isWord && vowelCount >= 5) {
      kinds.set(stem, EntryKind.Bound + shift);
    }
  }
  return kinds;
}

function addExtraStems(kinds, entries) {
  for (const entry of entries) {
    const front = entry.endsWith('^');
    const [stem, irregular] = entry.replace(/[!^]$/, '').split('/');
    const shift = front ? 3 : 0;
    const last = stem[stem.length - 1];
    const vowels = [...stem].filter(isVowel).length;
    const softened =
      irregular ??
      (SOFTENED[last] && vowels > 1 && !/[!^]$/.test(entry)
        ? stem.slice(0, -1) + (stem.endsWith('nk') ? 'g' : SOFTENED[last])
        : null);
    kinds.set(stem, (softened ? EntryKind.Hard : EntryKind.Free) + shift);
    if (softened) kinds.set(softened, EntryKind.Bound + shift);
  }
}

function buildTurkish() {
  const all = expandHunspell('dictionary-tr');
  const extra = readExtra('tr-extra.txt').filter((w) => !w.includes('-'));
  const words = new Set([...all].filter((w) => /^\p{Ll}+$/u.test(w)));
  for (const w of extra) {
    // The bare stem is the imperative: yoksay
    if (/m[ae]k$/.test(w)) words.add(w).add(w.slice(0, -3));
  }
  completeVerbParadigms(words);
  const kinds = classifyStems(words);
  const extraStems = extra.filter((w) => !/m[ae]k$/.test(w));
  addExtraStems(kinds, extraStems);

  const derivable = (word) => {
    for (let i = 2; i < word.length; i++) {
      const kind = kinds.get(word.slice(0, i));
      if (kind && acceptsEnding(kind, word.slice(0, i), word.slice(i))) return true;
    }
    return false;
  };
  const entries = new Map();
  for (const word of words) {
    if (!derivable(word)) entries.set(word, kinds.get(word) ?? EntryKind.Word);
  }
  const probes = [...CASES_VOWEL_START, ...CASES_CONSONANT_START, ...CASES_AFTER_VOWEL];
  const added = new Set(extraStems.map((e) => e.replace(/[!^]$/, '')).flatMap((e) => e.split('/')));
  for (const [stem, kind] of kinds) {
    if (entries.has(stem)) continue;
    // A stem inside another stem's inflection is stored only if it explains more
    const useful =
      added.has(stem) ||
      kind % 3 === EntryKind.Bound % 3 ||
      probes.some((e) => words.has(stem + e) && acceptsEnding(kind, stem, e) && !derivableFromShorter(stem, e));
    if (useful) entries.set(stem, kind);
  }
  function derivableFromShorter(stem, ending) {
    const word = stem + ending;
    for (let i = 2; i < stem.length; i++) {
      const kind = kinds.get(word.slice(0, i));
      if (kind && acceptsEnding(kind, word.slice(0, i), word.slice(i))) return true;
    }
    return false;
  }
  // Names: endings after an apostrophe are handled by the tokenizer
  for (const word of all) {
    if (/^\p{Lu}\p{L}+$/u.test(word)) entries.set(word, EntryKind.Word);
  }
  return entries;
}

function buildEnglish() {
  const entries = new Map();
  const add = (w) => {
    if (/^\p{L}[\p{L}']*$/u.test(w) && !w.endsWith("'s")) entries.set(w, EntryKind.Word);
  };
  for (const name of ['dictionary-en', 'dictionary-en-gb']) expandHunspell(name).forEach(add);
  readExtra('en-extra.txt').forEach(add);
  return entries;
}

/** Minimal acyclic word graph (Daciuk), written in the `SpellDictionary` layout. */
function writeGraph(entries) {
  const list = [...entries].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const rootNode = { edges: [], kind: 0, id: 0 };
  const register = new Map();
  const open = [];
  let nextId = 1;
  const minimize = (depth) => {
    while (open.length > depth) {
      const { parent, node } = open.pop();
      const key = `${node.kind}:${node.edges.map(([c, n]) => c + n.id).join('|')}`;
      const same = register.get(key);
      if (same) parent.edges[parent.edges.length - 1][1] = same;
      else {
        node.id = nextId++;
        register.set(key, node);
      }
    }
  };
  let previous = '';
  for (const [word, kind] of list) {
    let common = 0;
    while (common < previous.length && word[common] === previous[common]) common++;
    minimize(common);
    let node = open.length ? open[open.length - 1].node : rootNode;
    for (let i = common; i < word.length; i++) {
      const child = { edges: [], kind: 0, id: -1 };
      node.edges.push([word[i], child]);
      open.push({ parent: node, node: child });
      node = child;
    }
    node.kind = kind;
    previous = word;
  }
  minimize(0);

  const alphabet = [...new Set(list.flatMap(([w]) => [...w]))].sort().join('');
  if (alphabet.length > 128) throw new Error(`Alphabet too large: ${alphabet.length}`);
  const nodes = [rootNode, ...register.values()];
  const offsets = new Map();
  let size = 1;
  for (const node of nodes) {
    offsets.set(node, node.edges.length ? size : 0);
    size += node.edges.length;
  }
  if (size >= 2 ** 21) throw new Error(`Graph too large: ${size} edges`);
  const header = 2 + alphabet.length;
  const data = new Uint32Array(header + size);
  data[0] = dictionaryModule.DICTIONARY_MAGIC;
  data[1] = alphabet.length;
  for (let i = 0; i < alphabet.length; i++) data[2 + i] = alphabet.charCodeAt(i);
  for (const node of nodes) {
    node.edges.forEach(([letter, child], i) => {
      data[header + offsets.get(node) + i] =
        ((offsets.get(child) << 11) |
          (i === node.edges.length - 1 ? 0x400 : 0) |
          (child.kind << 7) |
          alphabet.indexOf(letter)) >>> 0;
    });
  }
  return Buffer.from(data.buffer);
}

const outDir = join(root, 'src/spell/dictionaries');
mkdirSync(outDir, { recursive: true });
for (const [lang, build] of [['tr', buildTurkish], ['en', buildEnglish]]) {
  if (only && only !== lang) continue;
  const entries = build();
  const file = writeGraph(entries);
  writeFileSync(join(outDir, `${lang}.bin`), file);
  console.log(
    `${lang}: ${entries.size} entries, ${(file.length / 1024).toFixed(0)} KiB, brotli ${(brotliCompressSync(file).length / 1024).toFixed(0)} KiB`
  );
}
