import {
  resolveSegmentStatus,
  type ImportedFileInfo,
  type Project,
  type ProjectFile,
  type Segment,
} from '../types/qa';
import type { ImportedProjectPayload } from './formats/shared';
import { dropSegmentImages } from './segmentImages';

/**
 * Projects made of several files.
 *
 * - `project.files`: the files in order; only set on multi-file projects, where
 *   `project.importedFile` is undefined. A single file stays in `importedFile`.
 * - All segments live in one `structuredSegments` list, so QA, search and repeats
 *   work across files. A file's segments are contiguous and carry its `fileId`.
 * - The first file keeps its segment IDs and its place in storage, so turning a
 *   single-file project into a multi-file one moves nothing. Segment IDs of the
 *   others start with their file ID.
 */
export const MAIN_FILE_ID = 'main';

/** Imported from a file, as opposed to pasted text. */
export function isFileProject(p: Project): boolean {
  return Boolean(p.importedFile || p.files);
}

/** True when the project shows its files (selector, headers, per-file numbers). */
export function hasSeveralFiles(p: Project): boolean {
  return (p.files?.length ?? 0) > 1;
}

/** The details of the only file; undefined with several files or pasted text. */
export function onlyFileInfo(p: Project): ImportedFileInfo | undefined {
  return hasSeveralFiles(p) ? undefined : projectFiles(p)[0]?.info;
}

/** Every file of the project, whichever way it is stored. */
export function projectFiles(p: Project): ProjectFile[] {
  if (p.files) return p.files;
  return p.importedFile ? [{ id: MAIN_FILE_ID, info: p.importedFile }] : [];
}

export function fileIdOf(segment: Segment | undefined): string {
  return segment?.fileId ?? MAIN_FILE_ID;
}

/** The file a segment came from; undefined for pasted text. */
export function fileOfSegment(
  p: Project,
  segment: Segment | undefined
): ProjectFile | undefined {
  if (!segment) return undefined;
  return projectFiles(p).find((f) => f.id === fileIdOf(segment));
}

export function segmentsOfFile(
  segments: readonly Segment[],
  fileId: string
): Segment[] {
  return segments.filter((s) => fileIdOf(s) === fileId);
}

/** The first and the last segment index of the file the segment belongs to. */
export function fileBounds(
  segments: readonly Segment[],
  index: number
): { start: number; end: number } {
  const id = fileIdOf(segments[index]);
  let start = index;
  let end = index + 1;
  while (start > 0 && fileIdOf(segments[start - 1]) === id) start--;
  while (end < segments.length && fileIdOf(segments[end]) === id) end++;
  return { start, end };
}

/** The neighbour in the same file; text of another file is not context. */
export function neighbourInFile(
  segments: readonly Segment[],
  index: number,
  offset: number
): Segment | undefined {
  const other = segments[index + offset];
  return other && fileIdOf(other) === fileIdOf(segments[index]) ? other : undefined;
}

/** One file as a project of its own, for everything that works on a single file. */
export function fileView(p: Project, file: ProjectFile): Project {
  if (!p.files) return p;
  return {
    ...p,
    files: undefined,
    importedFile: { ...file.info, storedFileId: file.id },
  };
}

/** Numbers the segments through all files; unchanged ones keep their identity. */
function joinFiles(
  files: ProjectFile[],
  segmentsById: ReadonlyMap<string, Segment[]>
): Segment[] {
  const all: Segment[] = [];
  let nextLine = -Infinity;
  for (const file of files) {
    const segments = segmentsById.get(file.id) ?? [];
    let lowest = Infinity;
    let highest = -Infinity;
    for (const s of segments) {
      lowest = Math.min(lowest, s.lineGroup);
      highest = Math.max(highest, s.lineGroup);
    }
    // Line numbers only have to keep rising through the files
    const shift = segments.length > 0 ? Math.max(0, nextLine - lowest) : 0;
    for (const s of segments) {
      const index = all.length + 1;
      const same = s.index === index && shift === 0 && s.fileId === file.id;
      all.push(
        same ? s : { ...s, index, lineGroup: s.lineGroup + shift, fileId: file.id }
      );
    }
    nextLine = Math.max(nextLine, highest + shift + 1);
  }
  return all;
}

function withFiles(
  p: Project,
  files: ProjectFile[],
  segmentsById: ReadonlyMap<string, Segment[]>
): Project {
  const segments = joinFiles(files, segmentsById);
  return {
    ...p,
    importedFile: undefined,
    files,
    structuredSegments: segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function groupByFile(segments: readonly Segment[]): Map<string, Segment[]> {
  const byId = new Map<string, Segment[]>();
  for (const s of segments) {
    const list = byId.get(fileIdOf(s));
    if (list) list.push(s);
    else byId.set(fileIdOf(s), [s]);
  }
  return byId;
}

/** Random, so old undo steps and findings never match the ID of a removed file. */
export function createFileIds(count: number): string[] {
  return Array.from({ length: count }, () => `f${crypto.randomUUID().slice(0, 8)}`);
}

/**
 * Adds files at the end. An empty project takes the first one as its main file.
 * The caller makes sure the project is not pasted text.
 */
export function addFilesToProject(
  p: Project,
  payloads: readonly ImportedProjectPayload[],
  newIds: readonly string[]
): Project {
  const files = [...projectFiles(p)];
  const segmentsById = groupByFile(files.length > 0 ? (p.structuredSegments ?? []) : []);
  const confirmed = { ...p.confirmedSegmentIds };
  payloads.forEach((payload, i) => {
    const id = files.length === 0 ? MAIN_FILE_ID : newIds[i];
    const rename = (segmentId: string) =>
      id === MAIN_FILE_ID ? segmentId : `${id}:${segmentId}`;
    files.push({ id, info: payload.importedFile });
    segmentsById.set(
      id,
      payload.segments.map((s) => ({ ...s, id: rename(s.id), fileId: id }))
    );
    for (const [segmentId, value] of Object.entries(payload.confirmedSegmentIds ?? {})) {
      if (value) confirmed[rename(segmentId)] = true;
    }
  });
  const joined = withFiles(p, files, segmentsById);
  return {
    ...joined,
    confirmedSegmentIds: confirmed,
    // With the status they are shown with; otherwise the first edit would change the
    // segments of every file, and all files would be written again
    structuredSegments: joined.structuredSegments?.map((s) => {
      const status = resolveSegmentStatus(s, confirmed, p.aiTranslatedSegmentIds ?? {});
      return s.status === status ? s : { ...s, status };
    }),
  };
}

function omitKeys<T>(
  map: Record<string, T> | undefined,
  gone: ReadonlySet<string>
): Record<string, T> | undefined {
  if (!map) return map;
  return Object.fromEntries(Object.entries(map).filter(([id]) => !gone.has(id)));
}

/** Removes a file with everything recorded for its segments. */
export function removeFileFromProject(p: Project, fileId: string): Project {
  const files = p.files?.filter((f) => f.id !== fileId) ?? [];
  if (!p.files || files.length === 0 || files.length === p.files.length) return p;
  const byId = groupByFile(p.structuredSegments ?? []);
  const gone = new Set((byId.get(fileId) ?? []).map((s) => s.id));
  return {
    ...dropSegmentImages(withFiles(p, files, byId), gone),
    confirmedSegmentIds: omitKeys(p.confirmedSegmentIds, gone) ?? {},
    aiTranslatedSegmentIds: omitKeys(p.aiTranslatedSegmentIds, gone),
    propagatedSegmentIds: omitKeys(p.propagatedSegmentIds, gone),
    revisionBaselines: omitKeys(p.revisionBaselines, gone),
    reviewedSegmentIds: omitKeys(p.reviewedSegmentIds, gone),
    errorSpans: p.errorSpans?.filter((s) => !gone.has(s.segmentId)),
  };
}

/** Moves a file one place up or down. */
export function moveFileInProject(p: Project, fileId: string, by: -1 | 1): Project {
  const from = p.files?.findIndex((f) => f.id === fileId) ?? -1;
  const to = from + by;
  if (!p.files || from < 0 || to < 0 || to >= p.files.length) return p;
  const files = [...p.files];
  [files[from], files[to]] = [files[to], files[from]];
  return withFiles(p, files, groupByFile(p.structuredSegments ?? []));
}

export interface FileSummary {
  id: string;
  label: string;
  format: ImportedFileInfo['format'];
  segmentCount: number;
  confirmedCount: number;
  /** Share of confirmed segments; 100 only when all of them are. */
  percent: number;
}

export function summarizeFiles(p: Project, segments: readonly Segment[]): FileSummary[] {
  const files = projectFiles(p);
  const labels = fileLabels(files);
  const total = new Map<string, number>();
  const confirmed = new Map<string, number>();
  for (const s of segments) {
    const id = fileIdOf(s);
    total.set(id, (total.get(id) ?? 0) + 1);
    if (p.confirmedSegmentIds[s.id]) confirmed.set(id, (confirmed.get(id) ?? 0) + 1);
  }
  return files.map(({ id, info }) => {
    const segmentCount = total.get(id) ?? 0;
    const confirmedCount = confirmed.get(id) ?? 0;
    return {
      id,
      label: labels[id],
      format: info.format,
      segmentCount,
      confirmedCount,
      percent: segmentCount > 0 ? Math.floor((confirmedCount / segmentCount) * 100) : 0,
    };
  });
}

const BINARY_FORMATS = new Set(['docx', 'xlsx', 'pptx']);

export function isBinaryFormat(info: ImportedFileInfo): boolean {
  return BINARY_FORMATS.has(info.format);
}

/** Key of the original file in the session's memory store. */
export function assetKeyOf(info: ImportedFileInfo): string | undefined {
  return info.pptxAssetKey ?? info.xlsxAssetKey ?? info.docxAssetKey;
}

/** "a.docx" twice becomes "a.docx" and "a.docx (2)", so files can be told apart. */
export function fileLabels(files: readonly ProjectFile[]): Record<string, string> {
  const seen = new Map<string, number>();
  return Object.fromEntries(
    files.map(({ id, info }) => {
      const n = (seen.get(info.fileName) ?? 0) + 1;
      seen.set(info.fileName, n);
      return [id, n === 1 ? info.fileName : `${info.fileName} (${n})`];
    })
  );
}
