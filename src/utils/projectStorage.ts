import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../services/tmService';
import type { ImportedFileInfo, Project, Segment } from '../types/qa';
import { assetKeyOf, isBinaryFormat, MAIN_FILE_ID, segmentsOfFile } from './projectFiles';
import { arrayBufferToBase64, base64ToArrayBuffer } from './downloadUtils';

export const PROJECT_STORAGE_KEYS = {
  projects: 'hermes_projects_v2',
  activeProjectId: 'hermes_active_project_id',
} as const;

const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

interface LoadedProjectsPayload {
  projects_json: string[];
  files?: Array<{
    project_id: string;
    file_id: string;
    info_json: string;
    segments_json: string;
  }>;
  active_project_id: string | null;
}

interface ProjectBlobPayload {
  file_name: string;
  mime_type: string;
  data_base64: string;
}

export interface LoadedProjectsResult {
  projects: Project[];
  activeProjectId: string;
}

// In-memory store for DOCX binary archives (avoids re-reading SQLite during the active session)
const docxBinaryMemoryStore = new Map<string, ArrayBuffer>();

// Tracks docxAssetKeys already persisted to SQLite project_blobs so keystroke autosaves never re-send binary payloads
const persistedBlobAssetKeys = new Set<string>();

export function setDocxBinaryBuffer(
  assetKey: string,
  buffer: ArrayBuffer
): void {
  docxBinaryMemoryStore.set(assetKey, buffer);
}

export function getDocxBinaryBuffer(assetKey: string): ArrayBuffer | undefined {
  return docxBinaryMemoryStore.get(assetKey);
}

export function deleteDocxBinaryBuffer(assetKey: string): void {
  docxBinaryMemoryStore.delete(assetKey);
  persistedBlobAssetKeys.delete(assetKey);
}

/** The originals of Office files are stored as bytes, not inside the JSON. */
function withoutBinaryPayload(info: ImportedFileInfo): ImportedFileInfo {
  if (!isBinaryFormat(info) || info.originalPayload === undefined) return info;
  const { originalPayload: _omitted, ...rest } = info;
  return rest;
}

/** Forgets the original of a file that is no longer in any project. */
export function forgetFileAsset(info: ImportedFileInfo): void {
  const key = assetKeyOf(info);
  if (key) deleteDocxBinaryBuffer(key);
}

interface BlobWrite {
  base64: string;
  mimeType: string;
  assetKey?: string;
}

/** The original of an Office file, unless the database already has it. */
function unsavedBlob(info: ImportedFileInfo): BlobWrite | null {
  if (!isBinaryFormat(info)) return null;
  const assetKey = assetKeyOf(info);
  if (assetKey && persistedBlobAssetKeys.has(assetKey)) return null;
  const mimeType =
    info.format === 'xlsx'
      ? XLSX_MIME_TYPE
      : info.format === 'pptx'
        ? PPTX_MIME_TYPE
        : DOCX_MIME_TYPE;
  const buffer = assetKey ? docxBinaryMemoryStore.get(assetKey) : undefined;
  if (buffer) {
    return { base64: arrayBufferToBase64(buffer), mimeType, assetKey };
  }
  return info.originalPayload
    ? { base64: info.originalPayload, mimeType, assetKey }
    : null;
}

/** What the database holds of each file, so a save only sends what changed. */
interface StoredFile {
  info: ImportedFileInfo;
  segments: readonly Segment[];
}
const storedFiles = new Map<string, Map<string, StoredFile>>();

const sameSegments = (a: readonly Segment[], b: readonly Segment[]) =>
  a.length === b.length && a.every((s, i) => s === b[i]);

/** The stored project and its file rows, put together again. */
function joinStoredFiles(
  project: Project,
  rows: NonNullable<LoadedProjectsPayload['files']>
): Project {
  if (!project.files) return project;
  const stored = new Map<string, StoredFile>();
  const files = project.files.map(({ id }) => {
    const row = rows.find((r) => r.project_id === project.id && r.file_id === id);
    if (!row) throw new Error(`Eksik dosya: ${id}`);
    const info = JSON.parse(row.info_json) as ImportedFileInfo;
    stored.set(id, { info, segments: JSON.parse(row.segments_json) as Segment[] });
    return { id, info };
  });
  storedFiles.set(project.id, stored);
  const segments = files.flatMap((f) => stored.get(f.id)!.segments);
  return {
    ...project,
    files,
    structuredSegments: segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function readLocalProjects(): {
  projects: Project[];
  activeProjectId: string | null;
} | null {
  try {
    const raw = localStorage.getItem(PROJECT_STORAGE_KEYS.projects);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Project[];
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const activeProjectId = localStorage.getItem(
      PROJECT_STORAGE_KEYS.activeProjectId
    );
    return { projects: parsed, activeProjectId };
  } catch {
    return null;
  }
}

export function loadProjectsSyncFallback(
  createDefaultProject: (name: string) => Project
): LoadedProjectsResult {
  const local = readLocalProjects();
  if (local) {
    const activeProjectId = local.projects.some(
      (p) => p.id === local.activeProjectId
    )
      ? (local.activeProjectId as string)
      : local.projects[0].id;
    return {
      projects: local.projects,
      activeProjectId,
    };
  }

  const initial = createDefaultProject('Proje 1');
  return {
    projects: [initial],
    activeProjectId: initial.id,
  };
}

export async function saveProjectToStorage(
  project: Project,
  sortOrder?: number
): Promise<void> {
  if (!isTauriRuntime()) return;

  const { files } = project;
  const mainInfo = files
    ? files.find((f) => f.id === MAIN_FILE_ID)?.info
    : project.importedFile;
  const mainBlob = mainInfo ? unsavedBlob(mainInfo) : null;
  const assetKeys = [mainBlob?.assetKey];

  const before = storedFiles.get(project.id);
  const after = new Map<string, StoredFile>();
  const fileWrites = (files ?? []).flatMap(({ id, info }) => {
    const segments = segmentsOfFile(project.structuredSegments ?? [], id);
    after.set(id, { info, segments });
    const old = before?.get(id);
    const infoChanged = old?.info !== info;
    const segmentsChanged = !old || !sameSegments(old.segments, segments);
    if (!infoChanged && !segmentsChanged) return [];
    const blob = infoChanged && id !== MAIN_FILE_ID ? unsavedBlob(info) : null;
    assetKeys.push(blob?.assetKey);
    return {
      fileId: id,
      infoJson: infoChanged ? JSON.stringify(withoutBinaryPayload(info)) : null,
      segmentsJson: segmentsChanged ? JSON.stringify(segments) : null,
      blobBase64: blob?.base64 ?? null,
    };
  });

  const serializable = files
    ? {
        ...project,
        // Everything else about the files is in their own rows
        files: files.map(({ id }) => ({ id })),
        structuredSegments: undefined,
        sourceText: '',
        targetText: '',
      }
    : project.importedFile
      ? { ...project, importedFile: withoutBinaryPayload(project.importedFile) }
      : project;

  await invoke('save_project', {
    id: project.id,
    name: project.name,
    dataJson: JSON.stringify(serializable),
    updatedAt: project.updatedAt || Date.now(),
    sortOrder: sortOrder ?? null,
    blobBase64: mainBlob?.base64 ?? null,
    blobFileName: mainBlob ? mainInfo!.fileName : null,
    blobMimeType: mainBlob?.mimeType ?? null,
    clearBlob: !mainInfo || !isBinaryFormat(mainInfo),
    fileIds: files?.map((f) => f.id) ?? [],
    fileWrites,
  });

  if (files) storedFiles.set(project.id, after);
  else storedFiles.delete(project.id);
  for (const key of assetKeys) if (key) persistedBlobAssetKeys.add(key);
}

export async function saveProjectsOrderToStorage(
  projectIds: string[],
  activeProjectId: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('save_projects_order', {
    projectIds,
    activeProjectId,
  });
}

export async function deleteProjectFromStorage(
  projectId: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('delete_project', { projectId });
  storedFiles.delete(projectId);
}

export async function loadProjectBlob(
  projectId: string,
  fileId: string = MAIN_FILE_ID
): Promise<ArrayBuffer | null> {
  if (!isTauriRuntime()) return null;
  const payload = await invoke<ProjectBlobPayload | null>('load_project_blob', {
    projectId,
    fileId,
  });
  if (!payload?.data_base64) return null;
  return base64ToArrayBuffer(payload.data_base64);
}

export async function loadAllProjectsFromStorage(
  createDefaultProject: (name: string) => Project
): Promise<LoadedProjectsResult> {
  if (!isTauriRuntime()) {
    return loadProjectsSyncFallback(createDefaultProject);
  }

  const payload = await invoke<LoadedProjectsPayload>('load_all_projects');
  const parsedProjects: Project[] = [];

  for (const rawJson of payload.projects_json) {
    try {
      const proj = JSON.parse(rawJson) as Project;
      if (proj && typeof proj.id === 'string') {
        parsedProjects.push(joinStoredFiles(proj, payload.files ?? []));
      }
    } catch {
      // skip malformed rows rather than crashing startup
    }
  }

  if (parsedProjects.length > 0) {
    const activeProjectId = parsedProjects.some(
      (p) => p.id === payload.active_project_id
    )
      ? (payload.active_project_id as string)
      : parsedProjects[0].id;
    return {
      projects: parsedProjects,
      activeProjectId,
    };
  }

  // Brand-new workspace: seed initial project in SQLite
  const initial = createDefaultProject('Proje 1');
  await saveProjectToStorage(initial, 0);
  await saveProjectsOrderToStorage([initial.id], initial.id);

  return {
    projects: [initial],
    activeProjectId: initial.id,
  };
}

/**
 * Browser (web dev) fallback persistence.
 * Never swallows quota/storage errors silently — throws a user-facing Turkish error.
 */
export function saveProjectsToLocalStorage(
  projects: Project[],
  activeProjectId: string
): void {
  try {
    localStorage.setItem(
      PROJECT_STORAGE_KEYS.projects,
      JSON.stringify(projects)
    );
    localStorage.setItem(PROJECT_STORAGE_KEYS.activeProjectId, activeProjectId);
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 ||
        err.code === 1014);

    if (isQuota) {
      throw new Error(
        'Tarayıcı yerel depolama (localStorage) kotası doldu — proje kaydedilemedi. Büyük projeler için masaüstü (SQLite) sürümünü kullanın veya eski sekmeleri temizleyin.'
      );
    }
    throw new Error(
      err instanceof Error
        ? `Proje yerel depolamaya kaydedilemedi: ${err.message}`
        : 'Proje yerel depolamaya kaydedilemedi.'
    );
  }
}
