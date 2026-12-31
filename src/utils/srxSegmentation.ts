export interface SrxRule {
  beforeBreak: string;
  afterBreak: string;
  break: boolean;
}

export interface SrxLanguageRule {
  name: string;
  rules: SrxRule[];
}

export interface SrxMapRule {
  languagePattern: string;
  languageRuleName: string;
}

export interface SrxRuleset {
  id: string;
  name: string;
  cascade: boolean;
  languageRules: SrxLanguageRule[];
  mapRules: SrxMapRule[];
  isBuiltIn?: boolean;
  fileName?: string;
  rawXml?: string;
}

export interface StoredSrxState {
  activeMode: 'builtin' | 'custom';
  customRuleset: SrxRuleset | null;
}

const SRX_STORAGE_KEY = 'hermes_srx_ruleset_v1';

// Built-in Turkish non-break abbreviations (case-sensitive to avoid matching lowercase words)
const TR_ABBREVIATIONS = [
  'Dr',
  'Prof',
  'Doç',
  'Yrd',
  'Av',
  'vb',
  'vd',
  'örn',
  'bkz',
  'yy',
  'Md',
  'Mah',
  'Cad',
  'Sok',
  'Apt',
  'No',
  'Tel',
  'Fax',
  'T\\.C',
  'A\\.Ş',
  'Ltd',
  'Şti',
  'St',
];

// Built-in English non-break abbreviations
const EN_ABBREVIATIONS = [
  'Mr',
  'Mrs',
  'Ms',
  'Dr',
  'Prof',
  'Sr',
  'Jr',
  'St',
  'vs',
  'etc',
  'e\\.g',
  'i\\.e',
  'eg',
  'ie',
  'Fig',
  'No',
  'Vol',
  'Ch',
  'Inc',
  'Ltd',
  'Co',
  'Corp',
  'Dept',
  'Est',
  'Approx',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Aug',
  'Sep',
  'Sept',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Abbreviations that stand before a capital or a number. Those before a
 * lower-case word need no list: see the 'Other languages' rules.
 */
const ABBREVIATIONS_BY_LANG: Record<string, string[]> = {
  AZ: ['Dr', 'Prof', 'Dos', 'Akad', 'şək', 'səh', 'cəd'],
  BG: ['г', 'гр', 'ул', 'бул', 'проф', 'доц', 'инж', 'фиг', 'табл', 'стр', 'чл', 'ал'],
  CS: ['Ing', 'Mgr', 'Bc', 'MUDr', 'JUDr', 'PhDr', 'RNDr', 'Dr', 'Prof', 'prof', 'doc', 'sv', 'č', 'str', 'obr', 'tab', 'čl', 'odst', 'tzv', 'např'],
  DA: ['Dr', 'dr', 'Prof', 'prof', 'nr', 'Nr', 'kl', 'ca', 'stk', 'fig', 'Fig'],
  DE: ['Dr', 'Prof', 'Dipl', 'Ing', 'Hr', 'Fr', 'Nr', 'Abs', 'Abb', 'Tab', 'Kap', 'Bd', 'Str', 'St', 'ca', 'bzw', 'vgl', 'Vgl', 'inkl', 'zzgl', 'z\\.\\s?B', 'd\\.\\s?h', 'u\\.\\s?a'],
  EL: ['κ', 'κα', 'Δρ', 'δρ', 'καθ', 'αρ', 'σελ', 'εικ', 'παρ', 'άρθ', 'Αγ', 'π\\.χ'],
  ES: ['Sr', 'Sra', 'Srta', 'Dr', 'Dra', 'Prof', 'Ud', 'Uds', 'núm', 'Núm', 'pág', 'págs', 'fig', 'Fig', 'art', 'Art', 'Av', 'p\\.\\s?ej'],
  FI: ['esim', 'nro', 'ks', 'kpl', 'klo', 'prof', 'tri', 'n'],
  FR: ['M', 'MM', 'Dr', 'Pr', 'Me', 'St', 'Ste', 'art', 'Art', 'fig', 'Fig', 'chap', 'vol', 'env', 'cf', 'Cf', 'p\\.\\s?ex'],
  HU: ['Dr', 'dr', 'Prof', 'prof', 'Ifj', 'id', 'Szt', 'sz', 'kb', 'pl', 'ún', 'ill'],
  IT: ['Sig', 'Sigg', 'Dott', 'Prof', 'Ing', 'Avv', 'Arch', 'sig', 'dott', 'prof', 'ing', 'avv', 'art', 'Art', 'fig', 'Fig', 'pag', 'n', 'ca'],
  NL: ['Dhr', 'dhr', 'Mevr', 'mevr', 'Mw', 'mw', 'Dr', 'dr', 'Prof', 'prof', 'Ir', 'ir', 'St', 'nr', 'Nr', 'art', 'Art', 'bijv', 'ca', 'blz', 'afb'],
  PL: ['prof', 'Prof', 'inż', 'mgr', 'hab', 'św', 'ul', 'al', 'pl', 'nr', 'Nr', 'art', 'Art', 'ust', 'rys', 'Rys', 'tab', 'np', 'ok', 'tzw', 'gen', 'płk'],
  PT: ['Sr', 'Sra', 'Dr', 'Dra', 'Prof', 'Profa', 'Eng', 'Av', 'art', 'Art', 'fig', 'Fig', 'pág', 'págs', 'núm', 'p\\.\\s?ex'],
  RO: ['Dl', 'dl', 'Dna', 'dna', 'Dr', 'dr', 'Prof', 'prof', 'ing', 'Sf', 'str', 'Str', 'nr', 'Nr', 'art', 'Art', 'alin', 'fig', 'Fig', 'pag'],
  RU: ['г', 'гг', 'ул', 'пр', 'просп', 'д', 'им', 'проф', 'акад', 'доц', 'рис', 'Рис', 'табл', 'Табл', 'стр', 'ст', 'гл', 'св', 'т\\.\\s?е', 'т\\.\\s?н'],
  SV: ['Dr', 'dr', 'Prof', 'prof', 'nr', 'Nr', 'kl', 'ca', 'St', 'fig', 'Fig', 'bl\\.\\s?a', 't\\.\\s?ex'],
  UK: ['м', 'вул', 'просп', 'буд', 'ім', 'проф', 'акад', 'доц', 'рис', 'Рис', 'табл', 'Табл', 'стор', 'ст', 'гл', 'св', 'т\\.\\s?зв'],
};

function buildAbbrevPattern(abbrevs: string[]): string {
  // Match start-of-string or non-letter boundary before abbreviation + trailing period + whitespace
  return `(?:^|[^\\p{L}\\p{N}])(?:${abbrevs.join('|')})\\.\\s+`;
}

/**
 * Built-in SRX 2.0 ruleset with Turkish + English abbreviation non-break rules,
 * decimal/version number protection, initial protection, and universal sentence break.
 */
export const BUILT_IN_SRX_RULESET: SrxRuleset = {
  id: 'builtin-tr-en-srx2',
  name: 'Hermes Varsayılan SRX 2.0',
  cascade: true,
  isBuiltIn: true,
  languageRules: [
    {
      name: 'Turkish',
      rules: [
        // Known Turkish abbreviations (Dr., Prof., Doç., Av., vb., örn., bkz., yy., Md., No. ...)
        {
          beforeBreak: buildAbbrevPattern(TR_ABBREVIATIONS),
          afterBreak: '',
          break: false,
        },
        // Turkish ordinals before lowercase word (e.g. "1. madde", "20. yüzyıl")
        {
          beforeBreak: '(?:^|\\s)\\d+\\.\\s+',
          afterBreak: '[a-zçğıöşü]',
          break: false,
        },
      ],
    },
    {
      name: 'English',
      rules: [
        // Known English abbreviations (Mr., Mrs., Ms., Dr., Prof., e.g., i.e., vs., Fig., No. ...)
        {
          beforeBreak: buildAbbrevPattern(EN_ABBREVIATIONS),
          afterBreak: '',
          break: false,
        },
      ],
    },
    ...Object.entries(ABBREVIATIONS_BY_LANG).map(([code, abbreviations]) => ({
      name: code,
      rules: [
        { beforeBreak: buildAbbrevPattern(abbreviations), afterBreak: '', break: false },
      ],
    })),
    {
      name: 'Greek question mark',
      rules: [{ beforeBreak: '[;\u037e]+["”’»)]*\\s+', afterBreak: '\\S', break: true }],
    },
    {
      name: 'Other languages',
      rules: [
        // Abbreviations, day and ordinal numbers inside a sentence: "т.е. так", "14. května"
        { beforeBreak: '\\.\\s+', afterBreak: '\\p{Ll}', break: false },
      ],
    },
    {
      name: 'German dates',
      rules: [
        {
          beforeBreak: '(?:^|\\s)\\d{1,2}\\.\\s+',
          afterBreak:
            '(?:Jan|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)\\p{L}*',
          break: false,
        },
      ],
    },
    {
      name: 'Default',
      rules: [
        // Decimal & version numbers (e.g. 3.14, 1.6.0)
        {
          beforeBreak: '\\d\\.',
          afterBreak: '\\d',
          break: false,
        },
        // Single-letter initials (e.g. "A. Einstein", "U.S. A.")
        {
          beforeBreak: '(?:^|[\\s(\\[])\\p{L}\\.\\s+',
          afterBreak: '',
          break: false,
        },
        // Ellipsis followed by lowercase continuation
        {
          beforeBreak: '\\.{3}\\s+',
          afterBreak: '\\p{Ll}',
          break: false,
        },
        // Sentence break: . ! ? … and Arabic ؟ ۔ (+ optional closing quotes/brackets) + whitespace
        {
          beforeBreak: '[.!?…؟۔]+(?:[ \u00a0\u202f]?»|["\'”’“)\\]])*\\s+',
          afterBreak: '\\S',
          break: true,
        },
        // CJK sentence break (Japanese / Chinese full-width punctuation)
        {
          beforeBreak: '[。！？]+[」』）】”’》〉"\']*\\s*',
          afterBreak: '\\S',
          break: true,
        },
      ],
    },
  ],
  mapRules: [
    // Always evaluate both TR and EN exception sets when language is TR, EN, or unspecified
    { languagePattern: '^(?:tr|TR|default|auto|)$', languageRuleName: 'Turkish' },
    { languagePattern: '^(?:en|EN|tr|TR|default|auto|)$', languageRuleName: 'English' },
    ...Object.keys(ABBREVIATIONS_BY_LANG).map((code) => ({
      languagePattern: `${code}(?:[-_].*)?`,
      languageRuleName: code,
    })),
    { languagePattern: 'el(?:[-_].*)?', languageRuleName: 'Greek question mark' },
    { languagePattern: 'de(?:[-_].*)?', languageRuleName: 'German dates' },
    {
      languagePattern: `(?:${Object.keys(ABBREVIATIONS_BY_LANG).join('|')})(?:[-_].*)?`,
      languageRuleName: 'Other languages',
    },
    { languagePattern: '.*', languageRuleName: 'Default' },
  ],
};

interface CompiledRule {
  beforeRegex: RegExp | null;
  beforeSuffixRegex: RegExp | null;
  afterPrefixRegex: RegExp | null;
  break: boolean;
}

/**
 * Translates common SRX / ICU regex constructs (`(?i)`, `(?u)`) into JS RegExp
 * flags so real-world SRX 2.0 files exported from Trados, memoQ, Okapi, and
 * LanguageTool compile cleanly in JavaScript.
 */
function compileSrxPattern(
  rawPattern: string,
  mode: 'global' | 'suffix' | 'prefix',
  caseInsensitiveDefault = false
): RegExp | null {
  let pattern = rawPattern ?? '';
  let caseInsensitive = caseInsensitiveDefault;

  // Strip leading inline flags such as (?i), (?m), (?u), (?s)
  const flagPrefix = pattern.match(/^\(\?([imsu]+)\)/);
  if (flagPrefix) {
    if (flagPrefix[1].includes('i')) caseInsensitive = true;
    pattern = pattern.slice(flagPrefix[0].length);
  }
  pattern = pattern.replace(/\(\?[imsu]+\)/g, '');

  if (pattern.length === 0) return null;

  const flags =
    mode === 'global'
      ? caseInsensitive
        ? 'giu'
        : 'gu'
      : caseInsensitive
        ? 'iu'
        : 'u';

  const wrapped =
    mode === 'suffix'
      ? `(?:${pattern})$`
      : mode === 'prefix'
        ? `^(?:${pattern})`
        : pattern;

  try {
    return new RegExp(wrapped, flags);
  } catch {
    // Fallback without 'u' flag for non-Unicode-escaped legacy SRX regexes
    const fallbackFlags = flags.replace('u', '');
    try {
      return new RegExp(wrapped, fallbackFlags);
    } catch {
      return null;
    }
  }
}

function resolveApplicableRules(
  ruleset: SrxRuleset,
  langCode: string
): SrxRule[] {
  const byName = new Map<string, SrxLanguageRule>();
  for (const lr of ruleset.languageRules) {
    byName.set(lr.name, lr);
  }

  const collected: SrxRule[] = [];
  const addedNames = new Set<string>();

  for (const map of ruleset.mapRules) {
    let matches = false;
    try {
      const re = new RegExp(`^(?:${map.languagePattern})$`, 'i');
      matches = re.test(langCode);
    } catch {
      matches = map.languagePattern === '.*';
    }
    if (!matches) continue;

    const langRule = byName.get(map.languageRuleName);
    if (!langRule || addedNames.has(langRule.name)) continue;

    addedNames.add(langRule.name);
    collected.push(...langRule.rules);
    if (!ruleset.cascade) break;
  }

  // Fallback: if no maprule matched, include all rules
  if (collected.length === 0) {
    for (const lr of ruleset.languageRules) {
      collected.push(...lr.rules);
    }
  }
  return collected;
}

/**
 * Segments a single text block/line into sentences using SRX 2.0 ordered
 * break / non-break rules (first matching rule wins at every candidate offset).
 */
export function segmentTextWithSrx(
  text: string,
  langCode = 'auto',
  ruleset?: SrxRuleset
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const activeRuleset = ruleset ?? getActiveSrxRuleset();
  const rules = resolveApplicableRules(activeRuleset, langCode || 'auto');
  if (rules.length === 0) return [trimmed];

  const compiled: CompiledRule[] = rules.map((r) => ({
    beforeRegex: r.beforeBreak
      ? compileSrxPattern(r.beforeBreak, 'global')
      : null,
    beforeSuffixRegex: r.beforeBreak
      ? compileSrxPattern(r.beforeBreak, 'suffix')
      : null,
    afterPrefixRegex: r.afterBreak
      ? compileSrxPattern(r.afterBreak, 'prefix')
      : null,
    break: r.break,
  }));

  // 1. Collect candidate break positions from all `break="yes"` rules
  const candidatePositions = new Set<number>();
  for (const rule of compiled) {
    if (!rule.break) continue;
    if (rule.beforeRegex) {
      rule.beforeRegex.lastIndex = 0;
      for (const m of trimmed.matchAll(rule.beforeRegex)) {
        const pos = (m.index ?? 0) + m[0].length;
        if (pos <= 0 || pos >= trimmed.length) continue;
        if (
          !rule.afterPrefixRegex ||
          rule.afterPrefixRegex.test(trimmed.slice(pos))
        ) {
          candidatePositions.add(pos);
        }
      }
    } else if (rule.afterPrefixRegex) {
      for (let pos = 1; pos < trimmed.length; pos++) {
        if (rule.afterPrefixRegex.test(trimmed.slice(pos))) {
          candidatePositions.add(pos);
        }
      }
    }
  }

  if (candidatePositions.size === 0) {
    return [trimmed];
  }

  // 2. Evaluate SRX 2.0 strict priority order at each candidate offset
  const sortedCandidates = Array.from(candidatePositions).sort((a, b) => a - b);
  const confirmedBreaks: number[] = [];

  for (const pos of sortedCandidates) {
    const beforeSlice = trimmed.slice(0, pos);
    const afterSlice = trimmed.slice(pos);

    for (const rule of compiled) {
      const beforeOk =
        !rule.beforeSuffixRegex || rule.beforeSuffixRegex.test(beforeSlice);
      if (!beforeOk) continue;
      const afterOk =
        !rule.afterPrefixRegex || rule.afterPrefixRegex.test(afterSlice);
      if (!afterOk) continue;

      // First matching rule wins
      if (rule.break) {
        confirmedBreaks.push(pos);
      }
      break;
    }
  }

  if (confirmedBreaks.length === 0) {
    return [trimmed];
  }

  const segments: string[] = [];
  let cursor = 0;
  for (const pos of confirmedBreaks) {
    if (pos <= cursor) continue;
    const piece = trimmed.slice(cursor, pos).trim();
    if (piece) segments.push(piece);
    cursor = pos;
  }
  if (cursor < trimmed.length) {
    const tail = trimmed.slice(cursor).trim();
    if (tail) segments.push(tail);
  }

  return segments.length > 0 ? segments : [trimmed];
}

function getElementsLocal(root: Document | Element, localName: string): Element[] {
  const byNs = Array.from(root.getElementsByTagNameNS('*', localName));
  if (byNs.length > 0) return byNs;
  return Array.from(root.getElementsByTagName(localName));
}

function getDirectChildLocal(parent: Element, localName: string): Element | undefined {
  for (const child of Array.from(parent.childNodes)) {
    if (
      child.nodeType === Node.ELEMENT_NODE &&
      (child as Element).localName.toLowerCase() === localName.toLowerCase()
    ) {
      return child as Element;
    }
  }
  return undefined;
}

/**
 * Parses an SRX 2.0 XML document (`<srx version="2.0">...</srx>`) into a
 * runnable `SrxRuleset`.
 */
export function parseSrxXml(xml: string, fileName = 'custom.srx'): SrxRuleset {
  const cleaned = xml.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('SRX dosyası boş.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error(
      'Geçersiz SRX 2.0 XML dosyası: XML sözdizimi ayrıştırılamadı.'
    );
  }

  const rootLocal = (
    doc.documentElement.localName || doc.documentElement.nodeName
  ).toLowerCase();
  if (rootLocal !== 'srx') {
    throw new Error(
      `Geçersiz SRX dosyası: Kök <srx> öğesi yerine <${doc.documentElement.nodeName}> bulundu.`
    );
  }

  const headerEl = getElementsLocal(doc, 'header')[0];
  const cascadeAttr = headerEl?.getAttribute('cascade')?.trim().toLowerCase();
  const cascade = cascadeAttr !== 'no' && cascadeAttr !== 'false';

  const languageRuleEls = getElementsLocal(doc, 'languagerule');
  const languageRules: SrxLanguageRule[] = [];

  for (const lrEl of languageRuleEls) {
    const name =
      lrEl.getAttribute('languagerulename')?.trim() ||
      `Rule_${languageRules.length + 1}`;
    const ruleEls = getElementsLocal(lrEl, 'rule');
    const rules: SrxRule[] = [];

    for (const rEl of ruleEls) {
      const breakAttr = rEl.getAttribute('break')?.trim().toLowerCase();
      const shouldBreak = breakAttr !== 'no' && breakAttr !== 'false';
      const beforeEl = getDirectChildLocal(rEl, 'beforebreak');
      const afterEl = getDirectChildLocal(rEl, 'afterbreak');
      const beforeBreak = beforeEl?.textContent ?? '';
      const afterBreak = afterEl?.textContent ?? '';
      if (!beforeBreak && !afterBreak) continue;
      rules.push({
        beforeBreak,
        afterBreak,
        break: shouldBreak,
      });
    }

    if (rules.length > 0) {
      languageRules.push({ name, rules });
    }
  }

  if (languageRules.length === 0) {
    throw new Error(
      'SRX dosyasında geçerli bir <languagerule> / <rule> tanımı bulunamadı.'
    );
  }

  const mapRuleEls = getElementsLocal(doc, 'languagemap');
  const mapRules: SrxMapRule[] = [];
  for (const mEl of mapRuleEls) {
    const languagePattern = mEl.getAttribute('languagepattern')?.trim();
    const languageRuleName = mEl.getAttribute('languagerulename')?.trim();
    if (languagePattern && languageRuleName) {
      mapRules.push({ languagePattern, languageRuleName });
    }
  }

  if (mapRules.length === 0) {
    for (const lr of languageRules) {
      mapRules.push({ languagePattern: '.*', languageRuleName: lr.name });
    }
  }

  return {
    id: `custom-srx-${Date.now()}`,
    name: fileName.replace(/\.srx$/i, '') || 'Özel SRX 2.0',
    cascade,
    languageRules,
    mapRules,
    isBuiltIn: false,
    fileName,
    rawXml: cleaned,
  };
}

// ============================================================================
// Persistence helpers (localStorage)
// ============================================================================

export function loadStoredSrxState(): StoredSrxState {
  try {
    const raw = localStorage.getItem(SRX_STORAGE_KEY);
    if (!raw) {
      return { activeMode: 'builtin', customRuleset: null };
    }
    const parsed = JSON.parse(raw) as Partial<StoredSrxState>;
    const custom =
      parsed.customRuleset &&
      Array.isArray(parsed.customRuleset.languageRules) &&
      parsed.customRuleset.languageRules.length > 0
        ? parsed.customRuleset
        : null;
    return {
      activeMode:
        parsed.activeMode === 'custom' && custom ? 'custom' : 'builtin',
      customRuleset: custom,
    };
  } catch {
    return { activeMode: 'builtin', customRuleset: null };
  }
}

export function saveStoredSrxState(state: StoredSrxState): void {
  try {
    localStorage.setItem(SRX_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveSrxRuleset(): SrxRuleset {
  const stored = loadStoredSrxState();
  if (stored.activeMode === 'custom' && stored.customRuleset) {
    return stored.customRuleset;
  }
  return BUILT_IN_SRX_RULESET;
}
