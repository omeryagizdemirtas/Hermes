import { matchesTmLangPair, toTmLang, type LanguageCode } from '../types/qa';
import { parseAtomicTags } from './atomicTags';
import { groupIntoParagraphs } from './documentFlow';
import { importTranslationFile } from './fileFormats';
import { rowsFromPairs, type AlignRow, type AlignUnit } from './liveAlign';
import { deleteDocxBinaryBuffer } from './projectStorage';
import { splitLineIntoSentences } from './segmenter';
import { parseTmxXml } from './tmxUtils';

export const REFERENCE_ACCEPT = '.docx,.txt,.md,.markdown,.srt';
export const BILINGUAL_ACCEPT = '.tmx,.xliff,.xlf,.sdlxliff,.mqxliff';

/** Alignment cells a text pair may need: about 100 MB and a few seconds. */
const MAX_ALIGN_CELLS = 12_000_000;

function accepts(fileName: string, accept: string): boolean {
  const lower = fileName.toLowerCase();
  return accept.split(',').some((ext) => lower.endsWith(ext));
}

/**
 * Text without markup: tags of another document mean nothing here. Variables
 * such as {0} and %s are content and stay.
 */
export function stripMarkup(text: string, inlineCode?: Record<string, string>): string {
  const withCode = inlineCode
    ? text.replace(/<ph\s+id="(c\d+)"\s*\/>/g, (tag, id: string) =>
        (inlineCode[id] ?? tag).replace(/^`+|`+$/g, '')
      )
    : text;
  let out = '';
  let cursor = 0;
  for (const tag of parseAtomicTags(withCode)) {
    const isMarkup = tag.kind.startsWith('markup') || tag.kind.startsWith('docx');
    if (!isMarkup) continue;
    out += withCode.slice(cursor, tag.start);
    cursor = tag.end;
  }
  return (out + withCode.slice(cursor)).replace(/\s+/g, ' ').trim();
}

/** Sentences of pasted text; every line is a paragraph. */
export function unitsFromText(text: string, lang: LanguageCode): AlignUnit[] {
  return text.split(/\r?\n/).flatMap((line) =>
    splitLineIntoSentences(line.trim(), lang)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((sentence, i) => ({ text: sentence, startsParagraph: i === 0 }))
  );
}

/** Sentences of a document; a subtitle stays one unit. */
export async function unitsFromFile(
  file: File,
  lang: LanguageCode
): Promise<AlignUnit[]> {
  if (!accepts(file.name, REFERENCE_ACCEPT)) {
    throw new Error(
      `"${file.name}" kullanılamıyor. Kaynak ve hedef için .docx, .txt, .md veya .srt seçin.`
    );
  }
  const { importedFile, segments } = await importTranslationFile(file, {
    sourceLang: lang,
  });
  // Only the text is needed, not the package for exporting
  if (importedFile.docxAssetKey) deleteDocxBinaryBuffer(importedFile.docxAssetKey);

  return groupIntoParagraphs(segments, importedFile.mdTemplate).flatMap((paragraph) =>
    paragraph
      .flatMap((s) => {
        const text = stripMarkup(s.source, s.meta?.mdInlineCodes);
        return importedFile.format === 'srt' ? [text] : splitLineIntoSentences(text, lang);
      })
      .map((s) => s.trim())
      .filter(Boolean)
      .map((text, i) => ({ text, startsParagraph: i === 0 }))
  );
}

/** Reason a pair cannot be aligned, or null. */
export function alignmentProblem(source: AlignUnit[], target: AlignUnit[]): string | null {
  if (source.length === 0) return 'Kaynak belgede metin bulunamadı.';
  if (target.length === 0) return 'Hedef belgede metin bulunamadı.';
  const [n, m] = [source.length, target.length];
  const band = Math.max(200, Math.abs(n - m) + 50, Math.max(n, m) / 20);
  if (n * 2 * band > MAX_ALIGN_CELLS) {
    return `Belgeler tek seferde hizalanamayacak kadar büyük ya da uzunlukları çok farklı (${n} ve ${m} cümle). Bölüm bölüm ekleyin.`;
  }
  return null;
}

interface PairWithLangs {
  source: string;
  target: string;
  source_lang: string;
  target_lang: string;
}

async function readPairs(file: File): Promise<PairWithLangs[]> {
  if (file.name.toLowerCase().endsWith('.tmx')) {
    return parseTmxXml(await file.text()).map((e) => ({
      source: e.source_text,
      target: e.target_text,
      source_lang: e.source_lang ?? '',
      target_lang: e.target_lang ?? '',
    }));
  }
  const [{ segments }, xml] = await Promise.all([
    importTranslationFile(file),
    file.text(),
  ]);
  const langOf = (attribute: RegExp) => toTmLang(xml.match(attribute)?.[1]);
  const source_lang = langOf(/\s(?:source-language|srcLang)\s*=\s*["']([^"']*)/);
  const target_lang = langOf(/\s(?:target-language|trgLang)\s*=\s*["']([^"']*)/);
  return segments.map((s) => ({
    source: s.source,
    target: s.target,
    source_lang,
    target_lang,
  }));
}

/** Translated pairs of a TMX or bilingual XLIFF, turned to the wanted direction. */
export async function rowsFromBilingualFile(
  file: File,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<AlignRow[]> {
  if (!accepts(file.name, BILINGUAL_ACCEPT)) {
    throw new Error(
      `"${file.name}" kullanılamıyor. İki dilli dosya olarak .tmx, .xliff, .sdlxliff veya .mqxliff seçin.`
    );
  }
  const translated = (await readPairs(file))
    .map((p) => ({ ...p, source: stripMarkup(p.source), target: stripMarkup(p.target) }))
    .filter((p) => p.source && p.target);
  if (translated.length === 0) {
    throw new Error(`"${file.name}" içinde çevrilmiş çift bulunamadı.`);
  }
  const rows = translated.flatMap((p) => {
    if (matchesTmLangPair(p, sourceLang, targetLang)) return [p];
    if (matchesTmLangPair(p, targetLang, sourceLang)) {
      return [{ source: p.target, target: p.source }];
    }
    return [];
  });
  if (rows.length === 0) {
    const { source_lang, target_lang } = translated[0];
    throw new Error(
      `"${file.name}" ${source_lang} → ${target_lang} dilinde; seçilen dil çifti ${sourceLang} → ${targetLang}.`
    );
  }
  return rowsFromPairs(rows.map(({ source, target }) => ({ source, target })));
}
