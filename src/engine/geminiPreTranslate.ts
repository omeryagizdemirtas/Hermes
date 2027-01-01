import { translateWithDeepl } from '../services/deeplService';
import { invokeLlmTranslate } from '../services/llmService';
import { searchLiveDocs } from '../services/liveDocsService';
import { searchTmFuzzy } from '../services/tmService';
import {
  LANGUAGE_OPTIONS,
  type AiSettings,
  type AiToneProfile,
  type GlossaryTerm,
  type LanguageCode,
  type Segment,
  type TmMatch,
} from '../types/qa';
import { isCutInTag, tagsForAi, tagsFromAi } from './aiTags';
import { neighbourInFile } from '../utils/projectFiles';
import { extractTags } from '../utils/tagUtils';
import { matchGlossaryTermsForSource } from '../utils/turkishMorph';

export interface AgtTmExample {
  source_text: string;
  target_text: string;
  score: number;
}

export interface PreTranslateContextOptions {
  segments: Segment[];
  segmentIndexInList: number;
  /** Memories whose sentences may be sent to the model as examples. */
  memoryIds: readonly number[];
  glossaryTerms: GlossaryTerm[];
  settings: AiSettings;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  toneProfile?: AiToneProfile;
  localOnlyPolicy?: boolean;
  signal?: AbortSignal;
}

export interface PreTranslateResult {
  translation: string;
  tmMatchCount: number;
  glossaryTermCount: number;
  toneProfile: AiToneProfile;
}

export interface BuildPreTranslatePromptInput {
  current: Segment;
  /** Up to 2 preceding segments for document coherence (preferred AGT field). */
  prevSegments?: Segment[];
  /** Legacy single preceding segment fallback. */
  prevSeg?: Segment | null;
  /** Next 1 following segment for discourse coherence. */
  nextSeg?: Segment | null;
  glossaryTerms: GlossaryTerm[];
  /** Top 3-5 fuzzy TM matches retrieved from SQLite FTS5. */
  tmMatches?: AgtTmExample[];
  /** Similar sentences from reference documents, when the user allows it. */
  liveDocMatches?: AgtTmExample[];
  toneProfile?: AiToneProfile;
  srcLangLabel: string;
  tgtLangLabel: string;
  sourceLang?: LanguageCode;
  /** Optional custom TM block override for backward compatibility. */
  tmHintBlock?: string;
}

const TONE_DIRECTIVES: Record<AiToneProfile, { label: string; guidance: string }> = {
  default: {
    label: 'Varsayılan',
    guidance:
      'Doğal, akıcı, bağlama sadık ve dengeli profesyonel yerelleştirme üslubu kullan.',
  },
  formal: {
    label: 'Resmi',
    guidance:
      'Resmi ve kurumsal üslup kullan; Türkçe hitaplarda daima "siz" dili, mesafeli ve özenli ifade tercih et.',
  },
  casual: {
    label: 'Samimi',
    guidance:
      'Sıcak, doğal ve kullanıcı dostu bir üslup kullan; hitaplarda samimi "sen" dili ve akıcı günlük ifadeler tercih et.',
  },
  technical: {
    label: 'Teknik',
    guidance:
      'Kısa, açık, belirsizlikten uzak ve terminolojiye birebir sadık teknik dokümantasyon/yazılım arayüzü dili kullan.',
  },
};

/**
 * Adaptive Generative Translation (AGT) prompt builder.
 * Automatically injects:
 * 1. Top 3-5 fuzzy TM examples (source + target + similarity %)
 * 2. Active-segment matched mandatory glossary terms & forbidden terms
 * 3. Neighboring document context (previous 2 + next 1 segments)
 * 4. Project / session tone & formality profile
 * 5. Strict inline tag preservation directives
 */
export function buildPreTranslatePrompt({
  current,
  prevSegments,
  prevSeg,
  nextSeg,
  glossaryTerms,
  tmMatches,
  liveDocMatches = [],
  toneProfile = 'default',
  srcLangLabel,
  tgtLangLabel,
  sourceLang,
  tmHintBlock = '',
}: BuildPreTranslatePromptInput): string {
  // 1. Active-segment matched glossary & forbidden terms (morphology-aware)
  const { matchedApproved, matchedForbidden } = matchGlossaryTermsForSource(
    current.source,
    glossaryTerms,
    sourceLang
  );

  const glossaryBlock =
    matchedApproved.length > 0
      ? `\nZorunlu Sözlükçe Terimleri (Aktif segmentle eşleşen — BİREBİR UYGULA):\n${matchedApproved
          .map(
            (t) =>
              `- [${t.domain}] "${t.source}" => "${t.target}"${
                t.note ? ` (Not: ${t.note})` : ''
              }`
          )
          .join('\n')}\n`
      : '';

  const forbiddenBlock =
    matchedForbidden.length > 0
      ? `\nYASAKLI TERİMLER (Hedef çeviride KESİNLİKLE KULLANMA):\n${matchedForbidden
          .map(
            (t) =>
              `- "${t.target}"${t.source ? ` (Kaynak: "${t.source}")` : ''}${
                t.note ? ` — ${t.note}` : ''
              }`
          )
          .join('\n')}\n`
      : '';

  // 2. Top 3-5 Fuzzy TM matches block
  const effectiveTmMatches = (tmMatches ?? []).slice(0, 5);
  const computedTmBlock =
    effectiveTmMatches.length > 0
      ? `\nÇeviri Belleği (TM) Benzer Eşleşmeleri (terminoloji ve üslup referansı — en yüksek ${effectiveTmMatches.length} eşleşme):\n${effectiveTmMatches
          .map(
            (m, i) =>
              `${i + 1}. [%${m.score}] Kaynak: "${m.source_text}" => Hedef: "${m.target_text}"`
          )
          .join('\n')}\n`
      : tmHintBlock;

  const liveDocsBlock =
    liveDocMatches.length > 0
      ? `\nReferans Belgelerden Benzer Cümleler (yalnızca terminoloji ve üslup için; TM ve sözlükçe önceliklidir):\n${liveDocMatches
          .map(
            (m, i) =>
              `${i + 1}. [%${m.score}] Kaynak: "${m.source_text}" => Hedef: "${m.target_text}"`
          )
          .join('\n')}\n`
      : '';

  // 3. Neighboring context: previous 2 + next 1 segments
  const resolvedPrev: Segment[] =
    prevSegments && prevSegments.length > 0
      ? prevSegments.slice(-2)
      : prevSeg
        ? [prevSeg]
        : [];

  const contextLines: string[] = [];
  resolvedPrev.forEach((seg, idx) => {
    if (!seg.source.trim()) return;
    const offset = resolvedPrev.length - idx;
    contextLines.push(
      `- Önceki Segment (-${offset}) Kaynak: "${seg.source}"${
        seg.target.trim() ? ` | Hedef: "${seg.target}"` : ''
      }`
    );
  });
  if (nextSeg && nextSeg.source.trim()) {
    contextLines.push(`- Sonraki Segment (+1) Kaynak: "${nextSeg.source}"`);
  }

  const contextBlock =
    contextLines.length > 0
      ? `\nKomşu Segment Bağlamı (önceki ${resolvedPrev.length} + sonraki ${
          nextSeg && nextSeg.source.trim() ? 1 : 0
        } segment — belge tutarlılığı için):\n${contextLines.join('\n')}\n`
      : '';

  // 4. Tone & Formality profile directive
  const toneInfo = TONE_DIRECTIVES[toneProfile] ?? TONE_DIRECTIVES.default;
  const toneBlock = `\nTon ve Resmiyet Profili (${toneInfo.label}):\n- ${toneInfo.guidance}\n`;

  // 5. Strict inline tag preservation rule
  const tags = extractTags(current.source).map((t) => t.tag);
  const tagsBlock =
    tags.length > 0
      ? `\nKRİTİK ETİKET KORUMA KURALI: Kaynak metinde şu satır içi etiketler/yer tutucular var: ${tags
          .map((t) => `"${t}"`)
          .join(
            ', '
          )}. Bu etiketlerin TAMAMINI hiçbir karakterini değiştirmeden, çevirmeden, birleştirmeden veya eksiltmeden hedef çeviride doğru konumda koru!\n`
      : '';

  const trimmedComment = current.comment?.trim() ?? '';
  const commentBlock =
    trimmedComment.length > 0
      ? `\nÇevirmen Notu / Bağlam: ${trimmedComment}\n`
      : '';

  const charLimitBlock =
    current.maxChars && current.maxChars > 0
      ? `\nKarakter Limiti: Etiketsiz hedef metin mümkünse ${current.maxChars} karakteri aşmamalıdır.\n`
      : '';

  return `Sen Adaptive Generative Translation (AGT) ilkeleriyle çalışan kıdemli bir çevirmen ve yerelleştirme uzmanısın.
Aşağıdaki kaynak metni ${srcLangLabel} dilinden ${tgtLangLabel} diline bağlam, TM eşleşmeleri, sözlükçe ve ton profiline tam uyarak çevir.

Zorunlu Kurallar:
- Yalnızca hedef çeviriyi üret; açıklama, tırnak işareti veya ekstra not ekleme.
- Satır içi etiketleri ve yer tutucuları (<g>, </g>, <x/>, <ph>, [1], [/1], {0}, {name}, {{var}}, %s, %1$s, <b>, <i>, \\n vb.) aynen koru.
- Eşleşen zorunlu sözlükçe terimlerini doğru Türkçe ek/çekimle kullan; yasaklı terimleri kesinlikle kullanma.
- Verilen TM örneklerinin üslubunu ve terminolojisini referans al.
${toneBlock}${contextBlock}${commentBlock}${charLimitBlock}${glossaryBlock}${forbiddenBlock}${computedTmBlock}${liveDocsBlock}${tagsBlock}
Çevrilecek Kaynak Segment:
"""
${current.source}
"""`;
}

export async function preTranslateSegmentWithContext({
  segments,
  segmentIndexInList,
  memoryIds,
  glossaryTerms,
  settings,
  sourceLang,
  targetLang,
  toneProfile,
  localOnlyPolicy = false,
  signal,
}: PreTranslateContextOptions): Promise<PreTranslateResult> {
  const effectiveTone: AiToneProfile =
    toneProfile ?? settings.toneProfile ?? 'default';

  if (signal?.aborted) {
    throw new DOMException('İşlem iptal edildi.', 'AbortError');
  }

  const usesDeepl = settings.preTranslateEngine === 'deepl';
  if (localOnlyPolicy && (usesDeepl || settings.provider === 'gemini')) {
    throw new Error(
      'Bu proje NDA / Yalnızca Yerel Modda kilitli; bulut AI kullanılamaz.'
    );
  }

  const current = segments[segmentIndexInList];
  if (!current || !current.source.trim()) {
    return {
      translation: '',
      tmMatchCount: 0,
      glossaryTermCount: 0,
      toneProfile: effectiveTone,
    };
  }

  // Neighboring context: previous 2 + next 1 segments
  const prevSegments: Segment[] = [];
  for (const offset of [-2, -1]) {
    const prev = neighbourInFile(segments, segmentIndexInList, offset);
    if (prev) prevSegments.push(prev);
  }
  const nextSeg = neighbourInFile(segments, segmentIndexInList, 1) ?? null;

  if (usesDeepl) {
    const translation = await translateWithDeepl({
      source: current.source,
      neighbours: [...prevSegments, ...(nextSeg ? [nextSeg] : [])].map((s) => s.source),
      sourceLang,
      targetLang,
      toneProfile: effectiveTone,
      localOnly: localOnlyPolicy,
    });
    if (signal?.aborted) {
      throw new DOMException('İşlem iptal edildi.', 'AbortError');
    }
    return {
      translation,
      tmMatchCount: 0,
      glossaryTermCount: 0,
      toneProfile: effectiveTone,
    };
  }

  const srcLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === sourceLang)?.label ?? sourceLang;
  const tgtLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === targetLang)?.label ?? targetLang;

  // Retrieve top 5 fuzzy matches from SQLite FTS5 TM (AGT few-shot retrieval)
  let tmMatches: TmMatch[] = [];
  try {
    tmMatches = await searchTmFuzzy(
      memoryIds,
      current.source,
      50,
      5,
      sourceLang,
      targetLang
    );
  } catch {
    tmMatches = [];
  }

  const liveDocMatches = settings.useLiveDocs
    ? await searchLiveDocs(
        memoryIds,
        current.source,
        50,
        3,
        sourceLang,
        targetLang
      ).catch(() => [])
    : [];

  const { matchedApproved } = matchGlossaryTermsForSource(
    current.source,
    glossaryTerms,
    sourceLang
  );

  const prompt = buildPreTranslatePrompt({
    current,
    prevSegments,
    nextSeg,
    glossaryTerms,
    tmMatches,
    liveDocMatches,
    toneProfile: effectiveTone,
    srcLangLabel,
    tgtLangLabel,
    sourceLang,
  });

  if (signal?.aborted) {
    throw new DOMException('İşlem iptal edildi.', 'AbortError');
  }

  const activeModel =
    settings.provider === 'local'
      ? settings.localModel.trim()
      : settings.geminiModel || 'gemini-2.5-flash';

  const result = await invokeLlmTranslate({
    provider: settings.provider,
    model: activeModel,
    localBaseUrl:
      settings.provider === 'local' ? settings.localBaseUrl : undefined,
    prompt: tagsForAi(prompt),
    localOnly: Boolean(localOnlyPolicy),
  });

  if (signal?.aborted) {
    throw new DOMException('İşlem iptal edildi.', 'AbortError');
  }

  if (typeof result?.translation !== 'string' || !result.translation.trim()) {
    throw new Error(
      'AI Ön Çeviri geçerli bir çeviri metni üretmedi. Lütfen tekrar deneyin.'
    );
  }

  const translation = tagsFromAi(result.translation.trim(), current.source);
  if (isCutInTag(translation, current.source)) {
    throw new Error(
      'AI tam bir çeviri metni üretmedi: yanıt bir etiketin ortasında kesildi. Lütfen tekrar deneyin.'
    );
  }

  return {
    translation,
    tmMatchCount: tmMatches.length,
    glossaryTermCount: matchedApproved.length,
    toneProfile: effectiveTone,
  };
}
