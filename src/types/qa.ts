export type SegmentationMode = 'auto' | 'line';

export type SettingsTab = 'qa-editor' | 'shortcuts' | 'ai-api' | 'backup';

export type Severity = 'critical' | 'warning' | 'suggestion';

// v1.5.0 Faz 3B — ISO 5060 / MQM Core 2.0 taxonomy & severities
export type MqmSeverity = 'neutral' | 'minor' | 'major' | 'critical';

export type MqmDimension =
  | 'terminology'
  | 'accuracy'
  | 'linguistic_conventions'
  | 'style'
  | 'locale_conventions'
  | 'audience_appropriateness'
  | 'design_and_markup';

export type MqmProfileId =
  | 'general'
  | 'legal_medical'
  | 'marketing_creative'
  | 'software_ui';

export interface ProjectMqmConfig {
  profileId: MqmProfileId;
  /** Acceptable Penalty Points per 1,000 words (ISO 5060 APP, default 20). */
  app: number;
  /** Designated Passing Interval (ISO 5060 DPI, default 15 => pass at 85, SF = 0.75). */
  dpi: number;
  /** When true, any single Critical error forces FAIL regardless of CQS. */
  failOnCritical: boolean;
  /** When true, repeated errors across other segments score as Neutral (0). */
  deduplicateRepeatedErrors: boolean;
  /** Optional per-dimension weight overrides (defaults come from profileId). */
  dimensionWeights?: Partial<Record<MqmDimension, number>>;
}

export interface ErrorSpanAnnotation {
  id: string;
  segmentId: string;
  start: number;
  end: number;
  selectedText: string;
  severity: Exclude<MqmSeverity, 'neutral'>;
  dimension?: MqmDimension;
  note?: string;
  createdAt: number;
}

export type IssueEngine = 'deterministic' | 'ai';

export type LanguageCode =
  | 'EN'
  | 'TR'
  | 'DE'
  | 'FR'
  | 'ES'
  | 'JA'
  | 'AR'
  | 'AZ'
  | 'BG'
  | 'CS'
  | 'DA'
  | 'EL'
  | 'FI'
  | 'HU'
  | 'IT'
  | 'KO'
  | 'NL'
  | 'PL'
  | 'PT'
  | 'RO'
  | 'RU'
  | 'SV'
  | 'UK'
  | 'ZH';

export interface LanguageOption {
  code: LanguageCode;
  label: string;
  iso: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'EN', label: 'İngilizce (EN)', iso: 'en-US' },
  { code: 'TR', label: 'Türkçe (TR)', iso: 'tr-TR' },
  { code: 'DE', label: 'Almanca (DE)', iso: 'de-DE' },
  { code: 'FR', label: 'Fransızca (FR)', iso: 'fr-FR' },
  { code: 'ES', label: 'İspanyolca (ES)', iso: 'es-ES' },
  { code: 'AR', label: 'Arapça (AR)', iso: 'ar' },
  { code: 'AZ', label: 'Azerbaycan Türkçesi (AZ)', iso: 'az-AZ' },
  { code: 'BG', label: 'Bulgarca (BG)', iso: 'bg-BG' },
  { code: 'CS', label: 'Çekçe (CS)', iso: 'cs-CZ' },
  { code: 'ZH', label: 'Çince, Basitleştirilmiş (ZH)', iso: 'zh-CN' },
  { code: 'DA', label: 'Danca (DA)', iso: 'da-DK' },
  { code: 'NL', label: 'Felemenkçe (NL)', iso: 'nl-NL' },
  { code: 'FI', label: 'Fince (FI)', iso: 'fi-FI' },
  { code: 'SV', label: 'İsveççe (SV)', iso: 'sv-SE' },
  { code: 'IT', label: 'İtalyanca (IT)', iso: 'it-IT' },
  { code: 'JA', label: 'Japonca (JA)', iso: 'ja-JP' },
  { code: 'KO', label: 'Korece (KO)', iso: 'ko-KR' },
  { code: 'PL', label: 'Lehçe (PL)', iso: 'pl-PL' },
  { code: 'HU', label: 'Macarca (HU)', iso: 'hu-HU' },
  { code: 'PT', label: 'Portekizce (PT)', iso: 'pt-PT' },
  { code: 'RO', label: 'Rumence (RO)', iso: 'ro-RO' },
  { code: 'RU', label: 'Rusça (RU)', iso: 'ru-RU' },
  { code: 'UK', label: 'Ukraynaca (UK)', iso: 'uk-UA' },
  { code: 'EL', label: 'Yunanca (EL)', iso: 'el-GR' },
];

export type TermDomain =
  | 'Genel'
  | 'Hukuk'
  | 'Teknik'
  | 'Oyun'
  | 'Akademik'
  | 'Tıp';

export const TERM_DOMAINS: TermDomain[] = [
  'Genel',
  'Hukuk',
  'Teknik',
  'Oyun',
  'Akademik',
  'Tıp',
];

export type CurrencyCode = 'TRY' | 'USD' | 'EUR';

export type IssueCategory =
  | 'missing_translation'
  | 'identical_source_target'
  | 'number_date_mismatch'
  | 'url_email_mismatch'
  | 'alphanumeric_mismatch'
  | 'unpaired_brackets'
  | 'unpaired_quotes'
  | 'repeated_words'
  | 'whitespace_unicode'
  | 'spelling'
  | 'length_anomaly'
  | 'glossary_violation'
  | 'forbidden_term'
  | 'tag_mismatch'
  | 'subtitle_limit'
  | 'char_limit_exceeded'
  | 'unmatched_camelcase'
  | 'unmatched_allcaps'
  | 'checklist_violation'
  | 'source_to_target_inconsistency'
  | 'target_to_source_inconsistency'
  | 'mistranslation'
  | 'register_inconsistency'
  | 'unnatural_phrasing';

export type SegmentStatus = 'empty' | 'draft' | 'machine_draft' | 'confirmed';

/** ISO 17100 stages: translate, revise bilingually, proofread the target alone. */
export type WorkMode = 'translation' | 'revision' | 'proofreading';

/** A target before revision touched it. */
export interface RevisionBaseline {
  target: string;
  /** The translator had confirmed that text. */
  confirmed: boolean;
}

export type AiToneProfile = 'default' | 'formal' | 'casual' | 'technical';

export type AiSuggestionMode = 'direct' | 'ghost';

export interface AiToneProfileOption {
  id: AiToneProfile;
  label: string;
  description: string;
}

export const AI_TONE_PROFILES: AiToneProfileOption[] = [
  {
    id: 'default',
    label: 'Varsayılan',
    description: 'Doğal, akıcı ve dengeli yerelleştirme üslubu',
  },
  {
    id: 'formal',
    label: 'Resmi',
    description: 'Siz dili, kurumsal ve hukuki resmiyet',
  },
  {
    id: 'casual',
    label: 'Samimi',
    description: 'Sen dili, sıcak ve kullanıcı dostu günlük anlatım',
  },
  {
    id: 'technical',
    label: 'Teknik',
    description: 'Kısa, kesin ve terminoloji odaklı yazılım/mühendislik dili',
  },
];

export interface QaChecklistRule {
  id: string;
  name: string;
  /** Optional condition on source; if set, rule only fires when source matches. */
  sourcePattern?: string;
  /** Pattern checked against target. */
  targetPattern: string;
  /** `'must_not_match'` (default): flags if target matches; `'must_match'`: flags if target does NOT match. */
  mode: 'must_not_match' | 'must_match';
  isRegex: boolean;
  caseSensitive?: boolean;
  severity: Severity;
  enabled: boolean;
  scope?: 'global' | 'project';
}

export interface PendingAiSuggestion {
  segmentId: string;
  translation: string;
  toneProfile: AiToneProfile;
  tmMatchCount: number;
  glossaryTermCount: number;
  createdAt: number;
}

export type ImportedFileFormat =
  | 'docx'
  | 'txt'
  | 'srt'
  | 'json'
  | 'xliff'
  | 'sdlxliff'
  | 'mqxliff'
  | 'po'
  | 'yaml'
  | 'md'
  | 'xlsx'
  | 'pptx'
  | 'resx';

export type TxtSegmentationMode = 'paragraph' | 'sentence';

export interface SegmentMeta {
  // v1.1.0 Faz 3 — Structural round-trip grouping for split & merged segments
  exportGroupId?: string;
  joinWithPrev?: ' ' | '\n';
  // DOCX metadata
  docxPartPath?: string; // e.g. 'word/document.xml', 'word/header1.xml', 'word/footnotes.xml'
  paragraphIndex?: number;
  consumedParagraphIndices?: number[];
  docxTags?: Record<string, string>; // tagId ("1") -> serialized <w:rPr> XML
  /** `paragraphIndex` is set when the link came from a paragraph merged into this one. */
  docxHyperlinks?: Record<
    string,
    { order: number; rPrXml?: string; paragraphIndex?: number }
  >;
  docxNoteRefs?: Record<string, { kind: 'footnote' | 'endnote'; id: string }>;
  // SRT metadata
  srtIndex?: number;
  startTime?: string;
  endTime?: string;
  durationSec?: number;
  // JSON / RESX metadata
  keyPath?: string;
  jsonPath?: Array<string | number>;
  // XLIFF / SDLXLIFF / MQXLIFF metadata
  unitId?: string;
  xliffVersion?: '1.2' | '2.0';
  xliffOrderIndex?: number;
  sdlMid?: string;
  sdlConf?: string;
  mqStatus?: string;
  // TXT metadata (preserves blank lines & paragraph structure across round-trip)
  txtParagraphIndex?: number;
  txtLeadingNewlines?: string;
  // PO / POT (GNU Gettext) metadata
  poMsgId?: string;
  poContext?: string;
  poEntryIndex?: number;
  poPluralIndex?: number;
  poDeveloperComment?: string;
  // YAML AST key path metadata
  yamlPath?: Array<string | number>;
  // Markdown slot & protected inline structures
  mdSlotId?: string;
  mdLinks?: Record<string, string>;
  mdInlineCodes?: Record<string, string>;
  // XLSX (Excel) worksheet & cell coordinate metadata
  xlsxSheetPath?: string;
  xlsxSheetName?: string;
  xlsxRow?: number;
  xlsxSourceCol?: string;
  xlsxTargetCol?: string;
  xlsxTargetCellRef?: string;
  // PPTX (PowerPoint) slide & speaker notes metadata
  pptxPartPath?: string;
  pptxSlideNumber?: number;
  pptxIsNotes?: boolean;
  pptxParagraphIndex?: number;
  // RESX (.NET Resource XML) metadata
  resxName?: string;
  resxComment?: string;
}

export interface ImportedFileInfo {
  format: ImportedFileFormat;
  fileName: string;
  // Original file payload for lossless round-trip export:
  // - docx / xlsx / pptx: base64 ZIP string (or in-memory asset key)
  // - json / yaml / po / md / xliff / sdlxliff / mqxliff / resx: original raw text/XML
  // - srt: optional original raw text
  originalPayload?: string;
  docxAssetKey?: string;
  xlsxAssetKey?: string;
  pptxAssetKey?: string;
  // XLSX import column mapping
  xlsxMode?: 'columns' | 'all-text';
  xlsxSourceCol?: string;
  xlsxTargetCol?: string;
  // Markdown lossless template with slot placeholders
  mdTemplate?: string;
  // TXT round-trip metadata
  txtSegmentationMode?: TxtSegmentationMode;
  txtLeadingWhitespace?: string;
  txtTrailingNewline?: string;
  /** Set by `fileView` only: where the stored original of this file is. */
  storedFileId?: string;
  /** v2.3.0 — place and ID of the file in the Trados package it came from. */
  packagePath?: string;
  packageFileGuid?: string;
}

/** v2.3.0 — what a return package needs of the `.sdlppx`, see `utils/tradosPackage.ts`. */
export interface TradosPackage {
  fileName: string;
  /** The `.sdlproj` as a base64 ZIP: it is saved with every edit, so it has to be small. */
  projectFileZip: string;
  comment?: string;
  /** Parts of the package Hermes does not open. */
  memoryCount: number;
  termbaseCount: number;
  referenceCount: number;
}

/** v2.2.0 — one file of a multi-file project, see `utils/projectFiles.ts`. */
export interface ProjectFile {
  id: string;
  info: ImportedFileInfo;
}

export interface ConflictingSegmentPreview {
  segmentId: string;
  segmentIndex: number;
  source: string;
  target: string;
}

export interface Segment {
  id: string;
  index: number; // 1-based display index
  lineGroup: number; // Tracks original paragraph/line grouping for clean text reconstruction
  source: string;
  target: string;
  meta?: SegmentMeta;
  // v1.1.0 — optional for backward compatibility with older saved projects
  locked?: boolean;
  comment?: string;
  // v1.4.0 — optional segment-level character limit (auto-imported from XLIFF maxwidth or set manually)
  maxChars?: number;
  // v1.5.0 — explicit workflow status (`machine_draft` preserved until confirmed)
  status?: SegmentStatus;
  /** v2.2.0 — the file it belongs to, in projects with `files`. */
  fileId?: string;
}

export interface GlossaryTerm {
  id: string;
  source: string;
  target: string;
  domain: TermDomain;
  note?: string;
  forbidden?: boolean;
  lineNumber?: number;
  /** Name of the shared termbase it comes from; only set on terms merged for use. */
  termbase?: string;
}

/** v2.1.0 — terms several projects share. It only applies to its own language pair. */
export interface Termbase {
  id: string;
  name: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  terms: GlossaryTerm[];
}

export interface GlossaryInvalidLine {
  lineNumber: number;
  text: string;
}

export interface GlossaryParseResult {
  terms: GlossaryTerm[];
  invalidLines: GlossaryInvalidLine[];
}

export interface QaIssue {
  id: string;
  segmentId: string;
  segmentIndex: number;
  engine: IssueEngine;
  category: IssueCategory;
  categoryLabel: string;
  severity: Severity;
  title: string;
  description: string;
  suggestedFix?: string;
  applyButtonLabel?: string;
  conflictingSegments?: ConflictingSegmentPreview[];
  applied?: boolean;
  /** Only for `spelling`: the word as written and its likely corrections. */
  spelling?: { word: string; suggestions: string[] };
  // v1.5.0 — deterministic fingerprint for persistent false-positive ignore memory
  fingerprint?: string;
  ignored?: boolean;
  // v1.5.0 Faz 3B — optional explicit ISO 5060 / MQM 2.0 metadata
  mqmDimension?: MqmDimension;
  mqmSubType?: string;
  mqmSeverity?: MqmSeverity;
}

export type AiProvider = 'gemini' | 'local';

/** Services with a key in the OS keychain. DeepL translates but cannot review. */
export type KeyOwner = AiProvider | 'deepl';

/** What pre-translates: the selected AI provider, or DeepL. */
export type PreTranslateEngine = 'ai' | 'deepl';

export interface ApiKeyStatus {
  hasKey: boolean;
  maskedHint: string | null;
}

export interface AiSettings {
  provider: AiProvider;
  preTranslateEngine: PreTranslateEngine;
  enabled: boolean;
  geminiModel: string;
  localBaseUrl: string;
  localModel: string;
  // v1.5.0 — AGT tone/formality default & ghost-text suggestion mode
  toneProfile: AiToneProfile;
  suggestionMode: AiSuggestionMode;
  /** Adds matching LiveDocs sentences to the translation prompt. */
  useLiveDocs: boolean;
}

export const DEFAULT_LOCAL_LLM_BASE_URL = 'http://localhost:11434/v1';
export const LM_STUDIO_BASE_URL = 'http://localhost:1234/v1';

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'gemini',
  preTranslateEngine: 'ai',
  enabled: false,
  geminiModel: 'gemini-2.5-flash',
  localBaseUrl: DEFAULT_LOCAL_LLM_BASE_URL,
  localModel: 'qwen3:14b',
  toneProfile: 'default',
  suggestionMode: 'direct',
  useLiveDocs: false,
};

export interface QaEditorSettings {
  minLengthRatioPct: number; // default 45 (%)
  maxLengthRatioPct: number; // default 185 (%)
  maxSubtitleCps: number; // default 20
  maxSubtitleLineLength: number; // default 42
  checkNumbersAndDates: boolean;
  checkLengthAnomaly: boolean;
  checkGlossary: boolean;
  checkTags: boolean;
  checkInconsistency: boolean;
  // v1.5.0 — Xbench 17 deterministic QA toggles
  checkIdenticalSourceTarget: boolean; // default false
  checkUrlsAndEmails: boolean; // default true
  checkAlphanumericCodes: boolean; // default true
  checkUnpairedBrackets: boolean; // default true
  checkUnpairedQuotes: boolean; // default true
  checkRepeatedWords: boolean; // default true
  checkWhitespaceAndUnicode: boolean; // default true
  checkCamelCase: boolean; // default false
  checkAllCaps: boolean; // default false
  checkChecklist: boolean; // default true
  // Built-in offline dictionaries (TR / EN targets); not the browser's spellcheck below
  checkSpelling: boolean; // default true
  autoSaveToTmOnConfirm: boolean;
  // v1.1.0 — Auto-Propagation of confirmed translations to repeated source segments
  autoPropagation: boolean;
  autoPropagationOverwriteConfirmed: boolean;
  autoPropagationConfirm: boolean;
  // v1.1.0 Faz 2 — Inline AutoSuggest
  autoSuggestEnabled: boolean;
  // v2.0.0 — inline completion from glossary terms, TM phrases and placeables
  predictiveTypingEnabled: boolean;
  // v1.2 — Optional browser spellcheck on target textareas (default off to prevent false red underlines)
  spellCheckEnabled: boolean;
}

export const DEFAULT_QA_EDITOR_SETTINGS: QaEditorSettings = {
  minLengthRatioPct: 45,
  maxLengthRatioPct: 185,
  maxSubtitleCps: 20,
  maxSubtitleLineLength: 42,
  checkNumbersAndDates: true,
  checkLengthAnomaly: true,
  checkGlossary: true,
  checkTags: true,
  checkInconsistency: true,
  checkIdenticalSourceTarget: false,
  checkUrlsAndEmails: true,
  checkAlphanumericCodes: true,
  checkUnpairedBrackets: true,
  checkUnpairedQuotes: true,
  checkRepeatedWords: true,
  checkWhitespaceAndUnicode: true,
  checkCamelCase: false,
  checkAllCaps: false,
  checkChecklist: true,
  checkSpelling: true,
  autoSaveToTmOnConfirm: true,
  autoPropagation: true,
  autoPropagationOverwriteConfirmed: false,
  autoPropagationConfirm: false,
  autoSuggestEnabled: true,
  predictiveTypingEnabled: true,
  spellCheckEnabled: false,
};

/** A screenshot shown next to segments; its bytes live in the image store. */
export interface SegmentImage {
  id: string;
  name: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  size: number;
}

export interface Project {
  id: string;
  name: string;
  sourceLang?: LanguageCode;
  targetLang?: LanguageCode;
  sourceText: string;
  targetText: string;
  glossaryText: string;
  glossaryEntries?: GlossaryTerm[];
  /** v2.1.0 — memory the project saves to, and the ones it only reads (`utils/tmMemories.ts`). */
  tmMemoryId?: number;
  tmReferenceIds?: number[];
  /** v2.1.0 — linked shared termbases, the most important first (`utils/termbases.ts`). */
  termbaseIds?: string[];
  segmentationMode: SegmentationMode;
  confirmedSegmentIds: Record<string, boolean>;
  aiTranslatedSegmentIds?: Record<string, boolean>;
  /** Auto-propagation history, see `utils/propagation.ts`. */
  propagatedSegmentIds?: Record<string, 'propagated' | 'own'>;
  // v2.0.0 — ISO 17100 work mode and revision state, see `utils/revision.ts`
  workMode?: WorkMode;
  revisionBaselines?: Record<string, RevisionBaseline>;
  reviewedSegmentIds?: Record<string, boolean>;
  // v1.1.0 — lock / comment maps for plain-text (derived) segments.
  // Structured (imported) projects store these inline on `structuredSegments`.
  lockedSegmentIds?: Record<string, boolean>;
  segmentComments?: Record<string, string>;
  // v1.4.0 — per-segment & project-wide character limit overrides
  maxCharsBySegmentId?: Record<string, number>;
  defaultMaxChars?: number;
  // v2.0.0 — screenshots, see `utils/segmentImages.ts`
  images?: Record<string, SegmentImage>;
  segmentImageIds?: Record<string, string[]>;
  importedFile?: ImportedFileInfo;
  /** v2.2.0 — replaces `importedFile` when the project has several files. */
  files?: ProjectFile[];
  /** v2.3.0 — set when the project was opened from a Trados package. */
  tradosPackage?: TradosPackage;
  structuredSegments?: Segment[];
  // v1.3.0 — Project-level NDA / Local-Only lock (enforced in Rust network layer)
  localOnlyPolicy?: boolean;
  // v1.5.0 — Project AGT tone profile, persistent QA ignore memory & custom checklist rules
  toneProfile?: AiToneProfile;
  ignoredQaFingerprints?: Record<string, boolean>;
  qaChecklistRules?: QaChecklistRule[];
  /** Words the spelling check accepts in this project. */
  customDictionary?: string[];
  // v1.5.0 Faz 3B — ISO 5060 / MQM 2.0 calibration profile & reviewer Error Span Annotations
  mqmConfig?: ProjectMqmConfig;
  errorSpans?: ErrorSpanAnnotation[];
  updatedAt: number;
}

export interface TmMemory {
  id: number;
  name: string;
  entry_count: number;
}

export interface TmEntry {
  id: number;
  /** Missing on browser entries saved before 2.1: the general memory. */
  memory_id?: number;
  source_text: string;
  target_text: string;
  project_name: string;
  created_at: number;
  updated_at: number;
  /** Upper-case primary subtag ("EN"); empty / missing when unknown (legacy entries). */
  source_lang?: string;
  target_lang?: string;
}

/** Canonical TM language: "en-US" -> "EN". */
export function toTmLang(lang: string | undefined | null): string {
  return (lang ?? '').trim().split(/[-_]/)[0].toUpperCase();
}

/** True when a TM entry belongs to the pair; unknown languages match every pair. */
export function matchesTmLangPair(
  entry: Pick<TmEntry, 'source_lang' | 'target_lang'>,
  sourceLang?: string,
  targetLang?: string
): boolean {
  const accepts = (stored: string | undefined, wanted: string | undefined) =>
    !toTmLang(stored) || !toTmLang(wanted) || toTmLang(stored) === toTmLang(wanted);
  return (
    accepts(entry.source_lang, sourceLang) &&
    accepts(entry.target_lang, targetLang)
  );
}

export type TmDiffOp = 'equal' | 'insert' | 'delete';

export interface TmDiffPart {
  op: TmDiffOp;
  text: string;
}

export interface TmMatch extends TmEntry {
  score: number;
  diff?: TmDiffPart[];
}

export interface TmUpsertInput {
  source_text: string;
  target_text: string;
  project_name: string;
  source_lang?: string;
  target_lang?: string;
}

export const CATEGORY_LABELS: Record<IssueCategory, string> = {
  missing_translation: 'Eksik Çeviri',
  identical_source_target: 'Kaynakla Aynı Hedef',
  number_date_mismatch: 'Sayı / Tarih Uyuşmazlığı',
  url_email_mismatch: 'URL / E-posta Uyuşmazlığı',
  alphanumeric_mismatch: 'Alfasayısal Kod Uyuşmazlığı',
  unpaired_brackets: 'Eşleşmemiş Parantez',
  unpaired_quotes: 'Eşleşmemiş Tırnak',
  repeated_words: 'Ardışık Tekrarlanan Kelime',
  whitespace_unicode: 'Boşluk / Gizli Unicode',
  spelling: 'Yazım Hatası',
  length_anomaly: 'Uzunluk Anomalisi',
  glossary_violation: 'Terimce İhlali',
  forbidden_term: 'Yasaklı Terim Kullanımı',
  tag_mismatch: 'Etiket (Tag) Uyuşmazlığı',
  subtitle_limit: 'Altyazı Kısıtı (CPS / Satır)',
  char_limit_exceeded: 'Karakter Limiti Aşımı',
  unmatched_camelcase: 'Karşılıksız CamelCase',
  unmatched_allcaps: 'Karşılıksız Büyük Harf',
  checklist_violation: 'Özel Kontrol Listesi',
  source_to_target_inconsistency: 'Kaynak → Hedef Tutarsızlığı',
  target_to_source_inconsistency: 'Hedef → Kaynak Tutarsızlığı',
  mistranslation: 'Anlam Kayması',
  register_inconsistency: 'Üslup / Register Tutarsızlığı',
  unnatural_phrasing: 'Çeviri Kokusu',
};

/**
 * Resolves the canonical workflow status of a segment, ensuring backward
 * compatibility with legacy projects that tracked confirmation & AI drafts
 * via project-level maps.
 */
export function resolveSegmentStatus(
  segment: Segment,
  confirmedMap?: Record<string, boolean>,
  aiDraftMap?: Record<string, boolean>
): SegmentStatus {
  if (confirmedMap?.[segment.id] || segment.status === 'confirmed') {
    return 'confirmed';
  }
  if (
    segment.target.trim().length > 0 &&
    (segment.status === 'machine_draft' || Boolean(aiDraftMap?.[segment.id]))
  ) {
    return 'machine_draft';
  }
  if (segment.target.trim().length > 0) {
    return 'draft';
  }
  return 'empty';
}

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Kritik',
  warning: 'Uyarı',
  suggestion: 'Öneri',
};
