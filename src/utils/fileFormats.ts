import { readXliffLanguages } from './fileLanguages';
import type {
  ImportedFileFormat,
  Project,
  Segment,
  TxtSegmentationMode,
} from '../types/qa';
import type { SaveFileResult } from './downloadUtils';
import {
  exportMqXliffProject,
  exportSdlXliffProject,
  importMqXliffFile,
  importSdlXliffFile,
} from './formats/agencyXliff';
import { exportDocxProject } from './formats/docxExport';
import { importDocxFile } from './formats/docxImport';
import { exportJsonProject, importJsonFile } from './formats/jsonFormat';
import {
  exportMarkdownProject,
  importMarkdownFile,
} from './formats/markdownFormat';
import { exportPoProject, importPoFile } from './formats/poFormat';
import { exportPptxProject, importPptxFile } from './formats/pptxFormat';
import { exportResxProject, importResxFile } from './formats/resxFormat';
import type {
  ExportFormatOptions,
  ImportedProjectPayload,
} from './formats/shared';
import { exportSrtProject, importSrtFile } from './formats/srtFormat';
import { exportTxtProject, importTxtFile } from './formats/txtFormat';
import { exportXliffProject, importXliffFile } from './formats/xliffFormat';
import {
  exportXlsxProject,
  importXlsxFile,
  type XlsxImportOptions,
} from './formats/xlsxFormat';
import { exportYamlProject, importYamlFile } from './formats/yamlFormat';

export type {
  EmptySegmentPolicy,
  ExportFormatOptions,
  ImportedProjectPayload,
} from './formats/shared';
export { computeSrtDurationSec, parseSrtTimeToMs } from './formats/srtFormat';
export {
  buildTxtExportContent,
  parseTxtContent,
  type ParsedTxtResult,
} from './formats/txtFormat';

export function detectFileFormat(fileName: string): ImportedFileFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.sdlxliff')) return 'sdlxliff';
  if (lower.endsWith('.mqxliff')) return 'mqxliff';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.pptx')) return 'pptx';
  if (lower.endsWith('.resx')) return 'resx';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.srt')) return 'srt';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.xliff') || lower.endsWith('.xlf')) return 'xliff';
  if (lower.endsWith('.po') || lower.endsWith('.pot')) return 'po';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  return null;
}

export function countUntranslatedSegments(segments: Segment[]): number {
  let count = 0;
  for (const seg of segments) {
    if (seg.source.trim().length > 0 && seg.target.trim().length === 0) {
      count++;
    }
  }
  return count;
}

export interface ImportTranslationOptions {
  txtMode?: TxtSegmentationMode;
  sourceLang?: string;
  xlsxOptions?: XlsxImportOptions;
}

const withLanguages = (payload: ImportedProjectPayload): ImportedProjectPayload => ({
  ...payload,
  languages: readXliffLanguages(payload.importedFile.originalPayload ?? ''),
});

export async function importTranslationFile(
  file: File,
  options?: ImportTranslationOptions
): Promise<ImportedProjectPayload> {
  if (!file) {
    throw new Error('İçe aktarılacak dosya seçilmedi.');
  }

  const format = detectFileFormat(file.name);
  if (!format) {
    throw new Error(
      `Desteklenmeyen dosya biçimi: "${file.name}". Desteklenen formatlar: .docx, .xlsx, .pptx, .resx, .txt, .md, .srt, .json, .yaml/.yml, .po/.pot, .xliff/.xlf, .sdlxliff, .mqxliff`
    );
  }

  if (file.size === 0) {
    throw new Error(
      `Yüklenen "${file.name}" dosyası boş (0 bayt). Lütfen geçerli içerik barındıran bir dosya seçin.`
    );
  }

  const srcLang = options?.sourceLang ?? 'auto';

  switch (format) {
    case 'docx':
      return importDocxFile(file, srcLang);
    case 'txt':
      return importTxtFile(file, options?.txtMode ?? 'paragraph', srcLang);
    case 'srt':
      return importSrtFile(file, srcLang);
    case 'json':
      return importJsonFile(file);
    case 'xliff':
      return withLanguages(await importXliffFile(file));
    case 'sdlxliff':
      return withLanguages(await importSdlXliffFile(file));
    case 'mqxliff':
      return withLanguages(await importMqXliffFile(file));
    case 'po':
      return importPoFile(file);
    case 'yaml':
      return importYamlFile(file);
    case 'md':
      return importMarkdownFile(file, srcLang);
    case 'xlsx':
      return importXlsxFile(file, options?.xlsxOptions);
    case 'pptx':
      return importPptxFile(file, srcLang);
    case 'resx':
      return importResxFile(file);
  }
}

export async function exportOriginalFormat(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const format = project.importedFile?.format;
  if (!format) {
    throw new Error('Bu proje dışa aktarılacak orijinal bir dosya içermiyor.');
  }

  switch (format) {
    case 'docx':
      return exportDocxProject(project, segments, options);
    case 'txt':
      return exportTxtProject(project, segments, options);
    case 'srt':
      return exportSrtProject(project, segments, options);
    case 'json':
      return exportJsonProject(project, segments, options);
    case 'xliff':
      return exportXliffProject(project, segments, options);
    case 'sdlxliff':
      return exportSdlXliffProject(project, segments, options);
    case 'mqxliff':
      return exportMqXliffProject(project, segments, options);
    case 'po':
      return exportPoProject(project, segments, options);
    case 'yaml':
      return exportYamlProject(project, segments, options);
    case 'md':
      return exportMarkdownProject(project, segments, options);
    case 'xlsx':
      return exportXlsxProject(project, segments, options);
    case 'pptx':
      return exportPptxProject(project, segments, options);
    case 'resx':
      return exportResxProject(project, segments, options);
  }
}
