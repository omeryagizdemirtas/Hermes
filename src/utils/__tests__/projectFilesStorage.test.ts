import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportedFileInfo, Project } from '../../types/qa';

interface FileRow {
  project_id: string;
  file_id: string;
  info_json: string;
  segments_json: string;
}
/** What `projects.rs` keeps, and every call made to it. */
const db = vi.hoisted(() => ({
  projects: new Map<string, string>(),
  files: new Map<string, FileRow & { blob: string | null }>(),
  mainBlob: null as string | null,
  saves: [] as Array<Record<string, unknown>>,
  fail: false,
}));

interface Write {
  fileId: string;
  infoJson: string | null;
  segmentsJson: string | null;
  blobBase64: string | null;
}

vi.mock('../../services/tmService', () => ({ isTauriRuntime: () => true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === 'load_all_projects') {
      return {
        projects_json: [...db.projects.values()],
        files: [...db.files.values()],
        active_project_id: null,
      };
    }
    if (cmd !== 'save_project') return null;
    db.saves.push(args);
    if (db.fail) throw new Error('disk full');
    const id = args.id as string;
    db.projects.set(id, args.dataJson as string);
    if (args.blobBase64) db.mainBlob = args.blobBase64 as string;
    else if (args.clearBlob) db.mainBlob = null;
    const ids = args.fileIds as string[];
    for (const key of db.files.keys()) {
      if (!ids.includes(key)) db.files.delete(key);
    }
    for (const w of args.fileWrites as Write[]) {
      const old = db.files.get(w.fileId);
      db.files.set(w.fileId, {
        project_id: id,
        file_id: w.fileId,
        info_json: w.infoJson ?? old!.info_json,
        segments_json: w.segmentsJson ?? old!.segments_json,
        blob: w.blobBase64 ?? old?.blob ?? null,
      });
    }
    return null;
  },
}));

import { addFilesToProject, removeFileFromProject } from '../projectFiles';
import { applySegmentsToProject, createProject } from '../projectModel';
import {
  loadAllProjectsFromStorage,
  saveProjectToStorage,
  setDocxBinaryBuffer,
} from '../projectStorage';

function payload(info: ImportedFileInfo, ...sources: string[]) {
  const segments = sources.map((source, i) => ({
    id: `seg-${i + 1}`,
    index: i + 1,
    lineGroup: i,
    source,
    target: '',
  }));
  return {
    projectName: info.fileName,
    importedFile: info,
    segments,
    sourceText: sources.join('\n'),
    targetText: '',
  };
}

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const edit = (p: Project, segmentId: string, target: string) =>
  applySegmentsToProject(
    p,
    p.structuredSegments!.map((s) => (s.id === segmentId ? { ...s, target } : s))
  );
const writes = () => db.saves.at(-1)!.fileWrites as Write[];
const reload = async () => (await loadAllProjectsFromStorage(createProject)).projects[0];

let project: Project;

describe('saving a project with several files', () => {
  beforeEach(async () => {
    db.projects.clear();
    db.files.clear();
    db.mainBlob = null;
    db.saves.length = 0;
    db.fail = false;
    const key = (name: string) => `${name}-${Math.random()}`;
    const [mainKey, otherKey] = [key('docx'), key('xlsx')];
    setDocxBinaryBuffer(mainKey, bytes('MAIN'));
    setDocxBinaryBuffer(otherKey, bytes('OTHER'));
    project = addFilesToProject(
      createProject('P'),
      [
        payload({ format: 'docx', fileName: 'a.docx', docxAssetKey: mainKey }, 'One', 'Two'),
        payload({ format: 'xlsx', fileName: 'b.xlsx', xlsxAssetKey: otherKey }, 'Three'),
        payload({ format: 'json', fileName: 'c.json', originalPayload: '{"k":"Four"}' }, 'Four'),
      ],
      ['unused', 'x', 'j']
    );
    await saveProjectToStorage(project, 0);
  });

  it('comes back the same after a restart', async () => {
    const loaded = await reload();
    const plain = (p: Project) => JSON.parse(JSON.stringify(p));
    expect(plain(loaded)).toEqual(plain(project));
    expect(atob(db.mainBlob!)).toBe('MAIN');
    expect(atob(db.files.get('x')!.blob!)).toBe('OTHER');
    expect(db.projects.get(project.id)).not.toContain('Four');
  });

  it('writes only the file that was edited, and originals once', async () => {
    const edited = edit(project, 'x:seg-1', 'Üç');
    await saveProjectToStorage(edited, 0);
    expect(writes().map((w) => w.fileId)).toEqual(['x']);
    expect(writes()[0]).toMatchObject({ infoJson: null, blobBase64: null });
    expect(db.saves.at(-1)!.blobBase64).toBeNull();
    expect((await reload()).structuredSegments!.map((s) => s.target)).toEqual(['', '', 'Üç', '']);
    expect(atob(db.files.get('x')!.blob!)).toBe('OTHER');

    // Also after a restart, when nothing is in memory
    const loaded = await reload();
    await saveProjectToStorage(edit(loaded, 'j:seg-1', 'Dört'), 0);
    expect(writes().map((w) => w.fileId)).toEqual(['j']);
    expect(atob(db.mainBlob!)).toBe('MAIN');
  });

  it('writes an edit again when saving it failed', async () => {
    db.fail = true;
    const edited = edit(project, 'x:seg-1', 'Üç');
    await expect(saveProjectToStorage(edited, 0)).rejects.toThrow('disk full');
    db.fail = false;
    await saveProjectToStorage(edited, 0);
    expect(writes().map((w) => w.fileId)).toEqual(['x']);
  });

  it('keeps the original when a file is added to a single-file project', async () => {
    const single: Project = {
      ...createProject('S'),
      ...payload(project.files![0].info, 'One'),
      structuredSegments: payload(project.files![0].info, 'One').segments,
    };
    db.projects.clear();
    await saveProjectToStorage(single, 0);
    expect(db.saves.at(-1)).toMatchObject({ clearBlob: false, fileIds: [] });
    await saveProjectToStorage(
      addFilesToProject(single, [payload({ format: 'txt', fileName: 'n.txt' }, 'New')], ['n']),
      0
    );
    expect(db.saves.at(-1)).toMatchObject({ clearBlob: false, fileIds: ['main', 'n'] });
    expect(writes().map((w) => w.fileId)).toEqual(['main', 'n']);
    expect(atob(db.mainBlob!)).toBe('MAIN');
  });

  it('drops the stored files that were removed', async () => {
    await saveProjectToStorage(removeFileFromProject(project, 'main'), 0);
    expect([...db.files.keys()]).toEqual(['x', 'j']);
    expect(db.mainBlob).toBeNull();
    expect((await reload()).structuredSegments!.map((s) => s.source)).toEqual(['Three', 'Four']);
  });
});
