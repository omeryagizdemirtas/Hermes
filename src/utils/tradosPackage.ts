import JSZip from 'jszip';
import {
  LANGUAGE_OPTIONS,
  type LanguageCode,
  type Project,
  type Segment,
  type TradosPackage,
} from '../types/qa';
import { arrayBufferToBase64, base64ToArrayBuffer } from './downloadUtils';
import { exportSdlXliffProject, importSdlXliffFile } from './formats/agencyXliff';
import { getElementsByLocalName, type ImportedProjectPayload } from './formats/shared';
import { fileView, projectFiles, segmentsOfFile } from './projectFiles';

/**
 * Trados Studio packages: ZIP files with a `.sdlproj` (XML) that lists the files.
 *
 * - `.sdlppx` comes from the agency. It becomes one project per target language.
 * - `.sdlrpx` goes back: the same `.sdlproj`, marked as a return package, and the
 *   translated files at the paths they came from.
 */
export function isTradosPackage(fileName: string): boolean {
  return fileName.trim().toLowerCase().endsWith('.sdlppx');
}

/** One target language of a package, ready to become a project. */
export interface TradosPackageProject {
  name: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  payloads: ImportedProjectPayload[];
  tradosPackage: TradosPackage;
}

export interface OpenedTradosPackage {
  projects: TradosPackageProject[];
  problems: Array<{ fileName: string; message: string }>;
}

const parseXml = (xml: string): Document | null => {
  const doc = new DOMParser().parseFromString(
    xml.replace(/^\uFEFF/, ''),
    'application/xml'
  );
  return doc.getElementsByTagName('parsererror').length > 0 ? null : doc;
};

const attr = (el: Element, name: string) => el.getAttribute(name) ?? '';

const zipPath = (path: string) => path.replace(/\\/g, '/').replace(/^\/+/, '');

function toLanguageCode(iso: string): LanguageCode {
  const code = iso.split('-')[0].toUpperCase();
  // ZH stands for simplified Chinese only
  const isTraditional = /^zh-(hant|tw|hk|mo)/i.test(iso);
  const known = isTraditional ? undefined : LANGUAGE_OPTIONS.find((l) => l.code === code);
  if (!known) throw new Error(`Paketin dili (${iso}) Hermes'te desteklenmiyor.`);
  return known.code;
}

interface PackageFile {
  /** Path in the package, as the `.sdlproj` writes it. */
  path: string;
  languageFileGuid: string;
  language: string;
  isReference: boolean;
}

/** The newest version of every file, in each language. */
function listFiles(doc: Document): PackageFile[] {
  return getElementsByLocalName(doc, 'ProjectFile').flatMap((projectFile) =>
    getElementsByLocalName(projectFile, 'LanguageFile').flatMap((languageFile) => {
      const versions = getElementsByLocalName(languageFile, 'FileVersion').sort(
        (a, b) => Number(attr(b, 'VersionNumber')) - Number(attr(a, 'VersionNumber'))
      );
      const path = versions[0] ? attr(versions[0], 'PhysicalPath') : '';
      if (!path) return [];
      return {
        path,
        languageFileGuid: attr(languageFile, 'Guid'),
        language: attr(languageFile, 'LanguageCode'),
        isReference: attr(projectFile, 'Role') === 'Reference',
      };
    })
  );
}

/** Reads a package the agency sent. Files that cannot be read are reported. */
export async function openTradosPackage(file: File): Promise<OpenedTradosPackage> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new Error(`"${file.name}" açılamadı: dosya bozuk veya eksik indirilmiş.`);
  }
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  const entryByPath = new Map(entries.map((e) => [zipPath(e.name).toLowerCase(), e]));
  const projectEntry = entries.find((e) => /^[^/\\]+\.sdlproj$/i.test(e.name));
  const projectXml = await projectEntry?.async('string');
  const doc = projectXml ? parseXml(projectXml) : null;
  if (!projectEntry || !projectXml || !doc) {
    throw new Error(`"${file.name}" geçerli bir Trados paketi değil.`);
  }
  if (attr(doc.documentElement, 'PackageType') === 'ReturnPackage') {
    throw new Error(`"${file.name}" bir dönüş paketi; çeviri için gönderilen paketi açın.`);
  }

  const countOf = (ext: string) =>
    entries.filter((e) => e.name.toLowerCase().endsWith(ext)).length;
  const files = listFiles(doc);
  const problems: OpenedTradosPackage['problems'] = [];
  const projects: TradosPackageProject[] = [];
  const projectZip = new JSZip();
  projectZip.file(projectEntry.name, projectXml);
  const projectFileZip = arrayBufferToBase64(
    await projectZip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })
  );
  const directions = getElementsByLocalName(doc, 'LanguageDirection');
  const baseName = file.name.replace(/\.[^.]+$/, '');

  for (const direction of directions) {
    const targetIso = attr(direction, 'TargetLanguageCode');
    const sourceLang = toLanguageCode(attr(direction, 'SourceLanguageCode'));
    const targetLang = toLanguageCode(targetIso);
    const payloads: ImportedProjectPayload[] = [];
    for (const item of files) {
      if (item.isReference || item.language.toLowerCase() !== targetIso.toLowerCase()) {
        continue;
      }
      const fileName = zipPath(item.path).split('/').pop()!;
      try {
        if (!fileName.toLowerCase().endsWith('.sdlxliff')) {
          throw new Error('Yalnızca .sdlxliff dosyaları çevrilebilir.');
        }
        const entry = entryByPath.get(zipPath(item.path).toLowerCase());
        if (!entry) throw new Error('Paketin listesinde var ama içinde yok.');
        const payload = await importSdlXliffFile(
          new File([await entry.async('arraybuffer')], fileName),
          // It has to go back too, or the package would be incomplete
          { allowEmpty: true }
        );
        payload.importedFile = {
          ...payload.importedFile,
          packagePath: item.path,
          packageFileGuid: item.languageFileGuid,
        };
        payloads.push(payload);
      } catch (err) {
        problems.push({
          fileName,
          message: err instanceof Error ? err.message : 'Dosya açılamadı.',
        });
      }
    }
    if (!payloads.some((p) => p.segments.length > 0)) continue;
    projects.push({
      name: directions.length > 1 ? `${baseName} (${targetIso})` : baseName,
      sourceLang,
      targetLang,
      payloads,
      tradosPackage: {
        fileName: file.name,
        projectFileZip,
        comment: attr(doc.documentElement, 'Comment').trim() || undefined,
        memoryCount: countOf('.sdltm'),
        termbaseCount: countOf('.sdltb'),
        referenceCount: files.filter((f) => f.isReference).length,
      },
    });
  }
  if (projects.length === 0 && problems.length === 0) {
    throw new Error(`"${file.name}" içinde çevrilecek dosya yok.`);
  }
  return { projects, problems };
}

/** What is not finished in the files that go back. */
export function returnPackageState(project: Project, segments: readonly Segment[]) {
  const files = projectFiles(project);
  const own = files.filter((f) => f.info.packagePath);
  let empty = 0;
  let unconfirmed = 0;
  for (const { id } of own) {
    for (const s of segmentsOfFile(segments, id)) {
      if (!s.source.trim()) continue;
      if (!s.target.trim()) empty++;
      else if (!project.confirmedSegmentIds[s.id]) unconfirmed++;
    }
  }
  return { empty, unconfirmed, otherFiles: files.length - own.length };
}

/** Marks the project file as a return package with the given files finished. */
function toReturnProject(doc: Document, returned: ReadonlySet<string>): void {
  const now = new Date().toISOString();
  const root = doc.documentElement;
  const packageTasks = new Set(
    getElementsByLocalName(doc, 'TaskRef').map((t) => attr(t, 'TaskGuid'))
  );
  let translator = '';
  for (const task of getElementsByLocalName(doc, 'ManualTask')) {
    if (packageTasks.size > 0 && !packageTasks.has(attr(task, 'Guid'))) continue;
    const taskFiles = getElementsByLocalName(task, 'TaskFile').filter((f) =>
      returned.has(attr(f, 'LanguageFileGuid'))
    );
    if (taskFiles.length === 0) continue;
    for (const taskFile of taskFiles) taskFile.setAttribute('Completed', 'true');
    task.setAttribute('Status', 'Completed');
    task.setAttribute('PercentComplete', '100');
    task.setAttribute('CompletedAt', now);
    translator ||= attr(task, 'AssignedTo');
  }
  root.setAttribute('PackageType', 'ReturnPackage');
  root.setAttribute('PackageGuid', crypto.randomUUID());
  root.setAttribute('PackageCreatedAt', now);
  if (translator) root.setAttribute('PackageCreatedBy', translator);
}

export interface ReturnPackage {
  fileName: string;
  content: Uint8Array;
  fileCount: number;
  warnings: string[];
}

/** Builds the `.sdlrpx` the agency gets back. Empty segments stay empty. */
export async function buildReturnPackage(
  project: Project,
  segments: readonly Segment[]
): Promise<ReturnPackage> {
  const { tradosPackage } = project;
  const files = projectFiles(project).filter((f) => f.info.packagePath);
  if (!tradosPackage || files.length === 0) {
    throw new Error('Bu proje bir Trados paketinden açılmadı.');
  }
  const stored = await JSZip.loadAsync(base64ToArrayBuffer(tradosPackage.projectFileZip));
  const projectEntry = Object.values(stored.files)[0];
  const doc = parseXml(await projectEntry.async('string'));
  if (!doc) throw new Error('Paketin proje bilgisi okunamadı.');

  const out = new JSZip();
  const warnings: string[] = [];
  const returned = new Set<string>();
  for (const file of files) {
    let xml = '';
    const res = await exportSdlXliffProject(
      fileView(project, file),
      segmentsOfFile(segments, file.id),
      {
        emptySegmentPolicy: 'keep-empty',
        save: async (_name, content) => {
          xml = String(content);
          return { saved: true };
        },
      }
    );
    for (const w of res.warnings ?? []) warnings.push(`${file.info.fileName}: ${w}`);
    // Trados writes its files with a byte order mark
    out.file(zipPath(file.info.packagePath!), `\uFEFF${xml}`);
    if (file.info.packageFileGuid) returned.add(file.info.packageFileGuid);
  }
  toReturnProject(doc, returned);
  const body = new XMLSerializer()
    .serializeToString(doc)
    .replace(/^<\?xml[^>]*\?>\s*/, '');
  out.file(projectEntry.name, `<?xml version="1.0" encoding="utf-8"?>\n${body}`);

  return {
    fileName: `${tradosPackage.fileName.replace(/\.[^.]+$/, '')}.sdlrpx`,
    content: await out.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    fileCount: files.length,
    warnings,
  };
}
