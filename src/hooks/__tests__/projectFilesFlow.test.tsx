// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_QA_EDITOR_SETTINGS } from '../../types/qa';
import { useFileImport } from '../useFileImport';
import { useProjects } from '../useProjects';

let proj: ReturnType<typeof useProjects>;
let files: ReturnType<typeof useFileImport>;
let root: Root;
const showToast = vi.fn();
const syncQa = vi.fn();

function Harness() {
  proj = useProjects({ qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS, showToast });
  files = useFileImport({
    activeProject: proj.activeProject,
    sourceLang: proj.sourceLang,
    targetLang: proj.targetLang,
    updateActiveProject: proj.updateActiveProject,
    appendAndSelectProject: proj.appendAndSelectProject,
    onResetActiveQa: () => {},
    onHighlightSegment: proj.setHighlightedSegmentId,
    onSwitchToEditor: () => {},
    onAddFiles: (id, payloads) => proj.addFiles(id, payloads, syncQa),
    onImagesDropped: () => {},
    onMemoriesChanged: () => {},
    showToast,
  });
  return <input ref={files.fileImportInputRef} />;
}

function file(name: string, content: string): File {
  const bytes = new TextEncoder().encode(content);
  const made = new File([bytes], name);
  Object.defineProperty(made, 'arrayBuffer', { value: async () => bytes.slice().buffer });
  Object.defineProperty(made, 'text', { value: async () => content });
  return made;
}

const settle = () => act(async () => new Promise((r) => setTimeout(r, 20)));
async function pick(...picked: File[]) {
  await act(async () =>
    files.handleFileInputChange({
      target: { files: picked, value: '' },
    } as unknown as React.ChangeEvent<HTMLInputElement>)
  );
  await settle();
}
const sources = () => proj.segments.map((s) => s.source);
const names = () => proj.activeProject.files?.map((f) => f.info.fileName);

describe('opening several files', () => {
  beforeEach(async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    showToast.mockClear();
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(<Harness />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('opens a single file as before', async () => {
    await pick(file('a.json', '{"k":"One"}'));
    expect(files.pendingChoice).toBeNull();
    expect(proj.activeProject.importedFile?.fileName).toBe('a.json');
    expect(proj.activeProject.files).toBeUndefined();
  });

  it('collects files in one project, by name, and reports the unreadable one', async () => {
    await pick(
      file('10.json', '{"k":"Ten"}'),
      file('2.json', '{"k":"Two"}'),
      file('broken.json', '{')
    );
    expect(files.pendingChoice).toHaveLength(3);
    await act(async () => files.chooseImportMode('together'));
    await settle();
    expect(names()).toEqual(['2.json', '10.json']);
    expect(sources()).toEqual(['Two', 'Ten']);
    // An edit leaves the other files as they are, so only one is saved
    const other = proj.activeProject.structuredSegments![1];
    await act(async () => proj.handleSegmentTargetChange(proj.segments[0].id, 'İki'));
    expect(proj.activeProject.structuredSegments![1]).toBe(other);
    expect(files.problems.map((p) => p.fileName)).toEqual(['broken.json']);
    expect(files.problems[0].message).not.toBe('');
  });

  it('opens one project per file when asked to', async () => {
    await pick(file('a.json', '{"k":"One"}'), file('b.json', '{"k":"Two"}'));
    await act(async () => files.chooseImportMode('separate'));
    await settle();
    expect(proj.projects.map((p) => p.importedFile?.fileName)).toEqual(['a.json', 'b.json']);
  });

  it('asks once for all text files, and cancelling opens nothing', async () => {
    const texts = [file('a.txt', 'One. Two.'), file('b.txt', 'Three. Four.')];
    await pick(...texts);
    await act(async () => files.chooseImportMode('together'));
    await settle();
    expect(files.pendingTxtImport?.remaining).toBe(1);
    await act(async () => files.cancelTxtImport());
    await settle();
    expect(sources()).toEqual([]);

    await pick(...texts);
    await act(async () => files.chooseImportMode('together'));
    await settle();
    await act(async () => files.handleConfirmTxtImport('sentence', true));
    await settle();
    expect(files.pendingTxtImport).toBeNull();
    expect(sources()).toEqual(['One.', 'Two.', 'Three.', 'Four.']);
  });

  it('adds files to the open project and shows one file at a time', async () => {
    await pick(file('a.json', '{"k":"Save","l":"Open"}'));
    await act(async () => files.triggerAddFiles());
    await pick(file('b.json', '{"k":"Save"}'));
    expect(names()).toEqual(['a.json', 'b.json']);
    expect(proj.projects).toHaveLength(1);
    expect(syncQa).toHaveBeenCalled();
    const [a1, , b1] = proj.segments;
    expect(proj.highlightedSegmentId).toBe(b1.id);

    // Repeats stay inside the file that is shown
    const second = proj.activeProject.files![1].id;
    await act(async () => proj.handleSelectFile(second));
    expect(proj.viewSegments.map((s) => s.id)).toEqual([b1.id]);
    await act(async () => proj.handleSegmentTargetChange(b1.id, 'Kaydet'));
    await act(async () => proj.confirmSegmentWithPropagation(b1.id));
    expect(proj.segments.find((s) => s.id === a1.id)!.target).toBe('');

    // Going to a segment of another file shows all files again
    await act(async () => proj.handleFocusSegment(a1.id));
    expect(proj.activeFileId).toBeNull();
    // A translation confirmed in another file is not overwritten
    await act(async () => proj.handleSegmentTargetChange(a1.id, 'Sakla'));
    await act(async () => proj.confirmSegmentWithPropagation(a1.id));
    expect(proj.segments.find((s) => s.id === b1.id)!.target).toBe('Kaydet');

    await act(async () => proj.removeFile(second, syncQa));
    expect(proj.segments).toHaveLength(2);
  });

  it('fills repeats in the other files when all are shown', async () => {
    await pick(file('a.json', '{"k":"Save"}'), file('b.json', '{"k":"Save"}'));
    await act(async () => files.chooseImportMode('together'));
    await settle();
    await act(async () => proj.handleSegmentTargetChange(proj.segments[0].id, 'Kaydet'));
    await act(async () => proj.confirmSegmentWithPropagation(proj.segments[0].id));
    expect(proj.segments.map((s) => s.target)).toEqual(['Kaydet', 'Kaydet']);
  });

  it('clears only the targets of the shown file', async () => {
    await pick(file('a.json', '{"k":"One"}'), file('b.json', '{"k":"Two"}'));
    await act(async () => files.chooseImportMode('together'));
    await settle();
    const [a, b] = proj.segments;
    await act(async () => proj.handleSegmentTargetChange(a.id, 'Bir'));
    await act(async () => proj.handleSegmentTargetChange(b.id, 'İki'));
    await act(async () => proj.handleSelectFile(b.fileId!));
    await act(async () => proj.clearUnlockedTargets(() => {}));
    expect(proj.segments.map((s) => s.target)).toEqual(['Bir', '']);
  });
});
