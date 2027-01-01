import JSZip from 'jszip';
import {
  type LanguageCode,
  type Project,
  type Segment,
  type TradosPackage,
} from '../types/qa';
import { arrayBufferToBase64, base64ToArrayBuffer } from './downloadUtils';
import { findLanguageCode } from './fileLanguages';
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
  /** Every memory of the package, for any language; the project's own ones last. */
  memories: PackagedMemory[];
}

export interface PackagedMemory {
  fileName: string;
  read: () => Promise<Uint8Array>;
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
  const known = findLanguageCode(iso);
  if (!known) throw new Error(`Paketin dili (${iso}) Hermes'te desteklenmiyor.`);
  return known;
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

  const withExtension = (ext: string) =>
    entries.filter((e) => e.name.toLowerCase().endsWith(ext));
  const depth = (e: JSZip.JSZipObject) => zipPath(e.name).split('/').length;
  // A project memory (`Tm/de-DE/x.sdltm`) holds the translations chosen for this job
  const memories = withExtension('.sdltm')
    .sort((a, b) => depth(a) - depth(b))
    .map((e) => ({
      fileName: zipPath(e.name).split('/').pop()!,
      read: () => e.async('uint8array'),
    }));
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
      memories,
      tradosPackage: {
        fileName: file.name,
        projectFileZip,
        comment: attr(doc.documentElement, 'Comment').trim() || undefined,
        memoryCount: memories.length,
        termbaseCount: withExtension('.sdltb').length,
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

/**
 * Marks the project file as a return package with the given files finished. Trados
 * looks for everything listed in it, so what is not sent back is taken off the list.
 */
function toReturnProject(doc: Document, returned: ReadonlySet<string>): void {
  const now = new Date().toISOString();
  const root = doc.documentElement;
  const packageTasks = new Set(
    getElementsByLocalName(doc, 'TaskRef').map((t) => attr(t, 'TaskGuid'))
  );
  let translator = '';
  for (const task of getElementsByLocalName(doc, 'ManualTask')) {
    if (packageTasks.size > 0 && !packageTasks.has(attr(task, 'Guid'))) {
      task.remove();
      continue;
    }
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
  for (const languageFile of getElementsByLocalName(doc, 'LanguageFile')) {
    if (!returned.has(attr(languageFile, 'Guid'))) languageFile.remove();
  }
  for (const projectFile of getElementsByLocalName(doc, 'ProjectFile')) {
    if (getElementsByLocalName(projectFile, 'LanguageFile').length === 0) projectFile.remove();
  }
  for (const taskFile of getElementsByLocalName(doc, 'TaskFile')) {
    if (!returned.has(attr(taskFile, 'LanguageFileGuid'))) taskFile.remove();
  }
  // Reports, memories and termbases stay with the agency
  for (const name of ['AutomaticTask', 'CascadeEntryItem', 'Termbases']) {
    for (const el of getElementsByLocalName(doc, name)) el.remove();
  }
  root.setAttribute('PackageType', 'ReturnPackage');
  root.setAttribute('PackageGuid', crypto.randomUUID());
  root.setAttribute('PackageCreatedAt', now);
  if (translator) root.setAttribute('PackageCreatedBy', translator);
}

/**
 * Marks every name in the ZIP as UTF-8, as Trados does. The names are written that
 * way already, but JSZip only says so when one has letters outside ASCII.
 */
function markNamesAsUtf8(zip: Uint8Array): Uint8Array {
  const UTF8_NAMES = 0x0800;
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const mark = (at: number) =>
    view.setUint16(at, view.getUint16(at, true) | UTF8_NAMES, true);
  // Without a comment, the end record is exactly the last 22 bytes
  const end = zip.length - 22;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    mark(at + 8);
    mark(view.getUint32(at + 42, true) + 6);
    at +=
      46 +
      view.getUint16(at + 28, true) +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return zip;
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
    out.file(zipPath(file.info.packagePath!), `\uFEFF${xml}`, { createFolders: false });
    if (file.info.packageFileGuid) returned.add(file.info.packageFileGuid);
  }
  toReturnProject(doc, returned);
  const body = new XMLSerializer()
    .serializeToString(doc)
    .replace(/^<\?xml[^>]*\?>\s*/, '');
  out.file(projectEntry.name, `<?xml version="1.0" encoding="utf-8"?>\n${body}`);

  return {
    fileName: `${tradosPackage.fileName.replace(/\.[^.]+$/, '')}.sdlrpx`,
    content: markNamesAsUtf8(
      await out.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    ),
    fileCount: files.length,
    warnings,
  };
}
