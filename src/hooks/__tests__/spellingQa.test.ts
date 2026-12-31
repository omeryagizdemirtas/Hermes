// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enData from '../../spell/dictionaries/en.bin?inline';
import trData from '../../spell/dictionaries/tr.bin?inline';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_QA_EDITOR_SETTINGS,
  type LanguageCode,
  type Project,
  type QaEditorSettings,
} from '../../types/qa';
import { buildSegments } from '../../utils/segmenter';

vi.mock('../../spell/loadDictionary', async () => {
  const { SpellDictionary } = await import('../../spell/spellDictionary');
  const loaded = new Map<string, unknown>();
  return {
    getLoadedSpellDictionary: (l: string) => loaded.get(l),
    loadSpellDictionary: vi.fn(async (l: string) => {
      const data = await (await fetch(l === 'TR' ? trData : enData)).arrayBuffer();
      const dictionary = new SpellDictionary(data);
      loaded.set(l, dictionary);
      return dictionary;
    }),
  };
});
import { loadSpellDictionary } from '../../spell/loadDictionary';
import { useQaAndAi } from '../useQaAndAi';

let qa: ReturnType<typeof useQaAndAi>;
let project: Project;
let settings: QaEditorSettings;
let targetLang: LanguageCode;
let personalDictionary: string[];
let root: Root;
const noop = () => {};

function Harness() {
  qa = useQaAndAi({
    activeProject: project,
    segments: buildSegments(project.sourceText, project.targetText, 'line'),
    glossaryTerms: [],
    sourceLang: 'EN',
    targetLang,
    activeLocalOnly: true,
    aiSettings: DEFAULT_AI_SETTINGS,
    geminiKeyStatus: { hasKey: false, maskedHint: null },
    deeplKeyStatus: { hasKey: false, maskedHint: null },
    qaEditorSettings: settings,
    globalChecklistRules: [],
    personalDictionary,
    onSaveAiSettings: noop,
    updateActiveProject: (update) => {
      project = update(project);
    },
    applyAiTranslatedTarget: noop,
    handleFocusSegment: noop,
    openSettingsAtTab: noop,
    onOpenQaPanel: noop,
    showToast: noop,
  });
  return null;
}
const render = () =>
  act(async () => {
    root.render(createElement(Harness));
    // Reading a dictionary takes a few turns of the event loop
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
const run = async () => {
  await act(() => qa.handleRunQa());
  await render();
};
const misspelled = () =>
  qa.activeQa.issues.filter((i) => i.spelling && !i.applied).map((i) => i.spelling!.word);

beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  project = {
    id: 'p',
    name: 'P',
    sourceText: 'Save <b>changes</b>.\nEveryone waits.',
    targetText: 'Degisiklikleri <b>kaydedin</b>.\nHerkez bekliyor, herkez.',
    glossaryText: '',
    segmentationMode: 'line',
    confirmedSegmentIds: {},
    updatedAt: 1,
  };
  settings = { ...DEFAULT_QA_EDITOR_SETTINGS };
  vi.mocked(loadSpellDictionary).mockClear();
  targetLang = 'TR';
  personalDictionary = [];
  root = createRoot(document.createElement('div'));
});
afterEach(() => act(async () => root.unmount()));

describe('spelling in the QA report', () => {
  it('does not touch the dictionary until a check needs it', async () => {
    settings.checkSpelling = false;
    await render();
    await run();
    expect(misspelled()).toEqual([]);
    expect(loadSpellDictionary).not.toHaveBeenCalled();

    // Switched on afterwards: added to the existing report
    settings = { ...settings, checkSpelling: true };
    await render();
    expect(misspelled()).toEqual(['Degisiklikleri', 'Herkez', 'herkez']);
    expect(loadSpellDictionary).toHaveBeenCalledTimes(1);

    settings = { ...settings, checkSpelling: false };
    await render();
    expect(misspelled()).toEqual([]);
  });

  it('reports spelling as a minor finding with a stable ignore fingerprint', async () => {
    await render();
    await run();
    const issue = qa.activeQa.issues.find((i) => i.spelling)!;
    expect(issue).toMatchObject({ category: 'spelling', mqmSeverity: 'minor' });
    project = { ...project, ignoredQaFingerprints: { [issue.fingerprint!]: true } };
    await render();
    await run();
    expect(qa.activeQa.issues.find((i) => i.id === issue.id)?.ignored).toBe(true);
  });

  it('applies a correction to the current text', async () => {
    await render();
    await run();
    const issue = qa.activeQa.issues.find((i) => i.spelling?.word === 'Degisiklikleri')!;
    // Edited after the run
    project = {
      ...project,
      targetText: project.targetText.replace('kaydedin', 'hemen kaydedin'),
    };
    await render();
    act(() => qa.handleApplyFix(issue, issue.spelling!.suggestions[0]));
    await render();
    expect(project.targetText.split('\n')[0]).toBe(
      'Değişiklikleri <b>hemen kaydedin</b>.'
    );
    expect(misspelled()).toEqual(['Herkez', 'herkez']);
  });

  it('drops words added to the project or personal dictionary', async () => {
    await render();
    await run();
    project = { ...project, customDictionary: ['Degisiklikleri'] };
    await render();
    expect(misspelled()).toEqual(['Herkez', 'herkez']);
    personalDictionary = ['herkez'];
    await render();
    expect(misspelled()).toEqual([]);
    await run();
    expect(misspelled()).toEqual([]);
  });

  it('skips languages without a dictionary', async () => {
    targetLang = 'DE';
    await render();
    await run();
    expect(misspelled()).toEqual([]);
  });
});
