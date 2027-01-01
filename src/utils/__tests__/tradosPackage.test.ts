// @vitest-environment jsdom
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { sdlxliff, tradosPackage, type PackageOptions } from '../../../e2e/fixtures-trados';
import type { Project } from '../../types/qa';
import { exportSdlXliffProject, importSdlXliffFile } from '../formats/agencyXliff';
import { addFilesToProject, removeFileFromProject } from '../projectFiles';
import { applySegmentsToProject, createProject } from '../projectModel';
import {
  buildReturnPackage,
  isTradosPackage,
  openTradosPackage,
  returnPackageState,
} from '../tradosPackage';

const open = async (options?: PackageOptions) =>
  openTradosPackage(
    new File([(await tradosPackage(options)) as BlobPart], 'Müşteri İşi.sdlppx')
  );

async function openProject(options?: PackageOptions): Promise<Project> {
  const { projects } = await open(options);
  const [first] = projects;
  const ids = first.payloads.map((_, i) => `f${i}`);
  return {
    ...addFilesToProject(createProject('x'), first.payloads, ids),
    tradosPackage: first.tradosPackage,
  };
}

const unzip = async (bytes: Uint8Array) => JSZip.loadAsync(bytes);
const parse = (xml: string) =>
  new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ''), 'application/xml');

describe('opening a Trados package', () => {
  it('knows its extension', () => {
    expect(isTradosPackage('İş.SDLPPX')).toBe(true);
    expect(isTradosPackage('is.sdlrpx')).toBe(false);
  });

  it('takes the newest target files, the languages and the note', async () => {
    const { projects, problems } = await open();
    expect(problems).toEqual([]);
    expect(projects).toHaveLength(1);
    const [p] = projects;
    expect([p.name, p.sourceLang, p.targetLang]).toEqual(['Müşteri İşi', 'EN', 'TR']);
    expect(p.payloads.map((f) => [f.importedFile.packagePath, f.segments.length])).toEqual([
      ['tr-TR\\Guide.docx.sdlxliff', 2],
      ['tr-TR\\Help.docx.sdlxliff', 1],
      // Nothing to translate, but it has to go back
      ['tr-TR\\Logo.docx.sdlxliff', 0],
    ]);
    expect(p.tradosPackage).toMatchObject({
      fileName: 'Müşteri İşi.sdlppx',
      comment: 'Cuma gününe',
      memoryCount: 1,
      termbaseCount: 0,
      referenceCount: 1,
    });
  });

  it('gives the memories, with the one made for the project last', async () => {
    const zip = await JSZip.loadAsync(await tradosPackage());
    zip.remove('Tm/Main.sdltm');
    zip.file('Tm/tr-TR/Job.sdltm', 'job');
    zip.file('Tm/Main.sdltm', 'main');
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const { projects } = await openTradosPackage(new File([bytes as BlobPart], 'a.sdlppx'));
    const { memories } = projects[0];
    expect(memories.map((m) => m.fileName)).toEqual(['Main.sdltm', 'Job.sdltm']);
    expect(new TextDecoder().decode(await memories[1].read())).toBe('job');
  });

  it('makes one project per target language', async () => {
    const { projects } = await open({ targets: ['tr-TR', 'de-DE'] });
    expect(projects.map((p) => [p.name, p.targetLang])).toEqual([
      ['Müşteri İşi (tr-TR)', 'TR'],
      ['Müşteri İşi (de-DE)', 'DE'],
    ]);
  });

  it('reports files it cannot read and opens the others', async () => {
    const { projects, problems } = await open({
      files: {
        'tr-TR\\Help.docx.sdlxliff': '<xliff>',
        'tr-TR\\Logo.docx.sdlxliff': null,
      },
    });
    expect(projects[0].payloads).toHaveLength(1);
    expect(problems.map((p) => p.fileName)).toEqual([
      'Help.docx.sdlxliff',
      'Logo.docx.sdlxliff',
    ]);
  });

  it('refuses what is not a package to translate', async () => {
    await expect(open({ type: 'ReturnPackage' })).rejects.toThrow('dönüş paketi');
    await expect(open({ targets: ['nb-NO'] })).rejects.toThrow('nb-NO');
    await expect(open({ targets: ['zh-TW'] })).rejects.toThrow('zh-TW');
    await expect(openTradosPackage(new File(['x'], 'a.sdlppx'))).rejects.toThrow('bozuk');
    const empty = await new JSZip().file('a.txt', 'x').generateAsync({ type: 'uint8array' });
    await expect(
      openTradosPackage(new File([empty as BlobPart], 'a.sdlppx'))
    ).rejects.toThrow('geçerli');
  });
});

describe('return package', () => {
  it('sends every file back to its place, with the task finished', async () => {
    const project = await openProject();
    const segments = project.structuredSegments!.map((s, i) =>
      i === 0 ? { ...s, target: '<g id="7">Kapağı</g> aç.' } : s
    );
    const done = {
      ...applySegmentsToProject(project, segments),
      confirmedSegmentIds: { ...project.confirmedSegmentIds, [segments[0].id]: true },
    };
    const result = await buildReturnPackage(done, segments);
    expect(result).toMatchObject({
      fileName: 'Müşteri İşi.sdlrpx',
      fileCount: 3,
      warnings: [],
    });
    // Trados warns about names that are not marked as UTF-8 and about folder entries
    const { content } = result;
    const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
    const end = content.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(4);
    let at = view.getUint32(end + 16, true);
    for (let i = 0; i < 4; i++) {
      expect(view.getUint16(at + 8, true) & 0x0800).toBeTruthy();
      expect(view.getUint16(view.getUint32(at + 42, true) + 6, true) & 0x0800).toBeTruthy();
      at += 46 + [28, 30, 32].reduce((sum, o) => sum + view.getUint16(at + o, true), 0);
    }
    const zip = await unzip(content);
    expect(Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name).sort()).toEqual([
      'Demo.sdlproj',
      'tr-TR/Guide.docx.sdlxliff',
      'tr-TR/Help.docx.sdlxliff',
      'tr-TR/Logo.docx.sdlxliff',
    ]);

    const guide = await zip.file('tr-TR/Guide.docx.sdlxliff')!.async('uint8array');
    expect([...guide.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const xml = new TextDecoder().decode(guide);
    expect(xml).toMatch(/^<\?xml version="1\.0"/);
    expect(xml).toContain('<mrk mtype="seg" mid="1"><g id="7">Kapağı</g> aç.</mrk></target>');
    const [first, second] = parse(xml).getElementsByTagNameNS('*', 'seg');
    expect([first.getAttribute('conf'), first.getAttribute('origin')]).toEqual([
      'Translated',
      'interactive',
    ]);
    // Untouched: still the match and the sign-off the agency sent
    expect([second.getAttribute('conf'), second.getAttribute('percent')]).toEqual([
      'ApprovedSignOff',
      '100',
    ]);

    const root = parse(await zip.file('Demo.sdlproj')!.async('string')).documentElement;
    expect(root.getAttribute('PackageType')).toBe('ReturnPackage');
    expect(root.getAttribute('Guid')).toBe('project-1');
    expect(root.getAttribute('PackageGuid')).not.toBe('package-1');
    expect(root.getAttribute('PackageCreatedBy')).toBe('cevirmen');
    // Trados looks for every listed file, so the list must match what is inside
    const listed = [...root.getElementsByTagName('LanguageFile')].map((f) =>
      [...f.getElementsByTagName('FileVersion')].at(-1)!.getAttribute('PhysicalPath')
    );
    expect(listed).toEqual([
      'tr-TR\\Guide.docx.sdlxliff',
      'tr-TR\\Help.docx.sdlxliff',
      'tr-TR\\Logo.docx.sdlxliff',
    ]);
    const [task, ...otherTasks] = root.getElementsByTagName('ManualTask');
    expect(otherTasks).toHaveLength(0);
    expect(task.getAttribute('Status')).toBe('Completed');
    expect(
      [...task.getElementsByTagName('TaskFile')].every(
        (f) => f.getAttribute('Completed') === 'true'
      )
    ).toBe(true);
  });

  it('takes a removed file off the list', async () => {
    const project = removeFileFromProject(await openProject(), 'f1');
    const { content, fileCount } = await buildReturnPackage(project, project.structuredSegments!);
    expect(fileCount).toBe(2);
    const zip = await unzip(content);
    expect(zip.file('tr-TR/Help.docx.sdlxliff')).toBeNull();
    const doc = parse(await zip.file('Demo.sdlproj')!.async('string'));
    expect(doc.getElementsByTagName('TaskFile')).toHaveLength(2);
    expect(doc.getElementsByTagName('ProjectFile')).toHaveLength(2);
  });

  it('counts what is unfinished, and files added later', async () => {
    const project = await openProject();
    const { projects } = await open();
    const extra = projects[0].payloads[1];
    const { packagePath: _path, ...info } = extra.importedFile;
    const more = addFilesToProject(project, [{ ...extra, importedFile: info }], ['new']);
    expect(returnPackageState(more, more.structuredSegments!)).toEqual({
      empty: 2,
      unconfirmed: 0,
      otherFiles: 1,
    });
  });

  it('only works on a project from a package', async () => {
    await expect(buildReturnPackage(createProject('x'), [])).rejects.toThrow('Trados paketinden');
  });
});

describe('where an SDLXLIFF translation comes from', () => {
  async function edit(attrs: string, status?: 'machine_draft', inner = '') {
    const file = new File([sdlxliff('tr-TR', [['1', 'Open it.', 'Aç.', attrs, inner]])], 'a.sdlxliff');
    const payload = await importSdlXliffFile(file);
    const segments = payload.segments.map((s) => ({ ...s, target: 'Onu aç.', ...(status && { status }) }));
    let xml = '';
    await exportSdlXliffProject(
      {
        ...createProject('x'),
        importedFile: payload.importedFile,
        confirmedSegmentIds: status ? {} : { [segments[0].id]: true },
      },
      segments,
      { save: async (_n, content) => ((xml = String(content)), { saved: true }) }
    );
    return parse(xml).getElementsByTagNameNS('*', 'seg')[0];
  }

  it('moves a replaced match into prev-origin and withdraws the sign-off', async () => {
    const seg = await edit(
      'conf="ApprovedSignOff" origin="tm" origin-system="Main" percent="100" text-match="Source"',
      undefined,
      '<sdl:value key="created_by">agency</sdl:value><sdl:value key="SegmentIdentityHash">abc=</sdl:value>'
    );
    expect(seg.getAttribute('conf')).toBe('Translated');
    expect(seg.getAttribute('origin')).toBe('interactive');
    for (const name of ['percent', 'origin-system', 'text-match']) {
      expect(seg.hasAttribute(name)).toBe(false);
    }
    const [prev, identity] = seg.children;
    expect(prev.nodeName).toBe('sdl:prev-origin');
    expect([prev.getAttribute('origin'), prev.getAttribute('percent')]).toEqual(['tm', '100']);
    expect(prev.textContent).toBe('agency');
    expect(identity.getAttribute('key')).toBe('SegmentIdentityHash');
  });

  it('does not nest a second interactive edit', async () => {
    const seg = await edit('conf="Draft" origin="interactive"');
    expect(seg.children).toHaveLength(0);
  });

  it('says so when a machine draft was never confirmed', async () => {
    const seg = await edit('conf="Draft"', 'machine_draft');
    expect([seg.getAttribute('origin'), seg.getAttribute('conf')]).toEqual(['mt', 'Draft']);
  });
});
