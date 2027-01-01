import { beforeEach, expect, it, vi } from 'vitest';
import { preTranslateSegmentWithContext } from '../../engine/geminiPreTranslate';
import { runGeminiQa } from '../../engine/geminiQa';
import { invokeLlmSemanticQa, invokeLlmTranslate } from '../../services/llmService';
import { DEFAULT_AI_SETTINGS, type Segment } from '../../types/qa';

vi.mock('../../services/llmService', () => ({
  invokeLlmTranslate: vi.fn(),
  invokeLlmSemanticQa: vi.fn(),
}));

const SOURCE = 'For <g id="5">proper</g> ventilation<x id="16"/>, keep the top free.';

const translate = (source: string, answer: string) => {
  vi.mocked(invokeLlmTranslate).mockResolvedValue({ translation: answer });
  return preTranslateSegmentWithContext({
    segments: [{ id: 's', index: 1, lineGroup: 0, source, target: '' }],
    segmentIndexInList: 0,
    memoryIds: [],
    glossaryTerms: [],
    settings: DEFAULT_AI_SETTINGS,
    sourceLang: 'EN',
    targetLang: 'DE',
  }).then((r) => r.translation);
};

const fixFor = async (suggestedFix: string) => {
  const segment = { id: 's', index: 1, lineGroup: 0, source: SOURCE, target: SOURCE } as Segment;
  vi.mocked(invokeLlmSemanticQa).mockResolvedValue({
    issues: [
      {
        segmentIndex: 1,
        category: 'mistranslation',
        severity: 'critical',
        title: 't',
        description: 'd',
        suggestedFix,
      },
    ],
  });
  const [issue] = await runGeminiQa([segment], [], DEFAULT_AI_SETTINGS, 'EN', 'DE');
  return issue.suggestedFix;
};

beforeEach(() => vi.clearAllMocks());

it('sends tags without double quotes and restores them in the translation', async () => {
  const answer = "Für <g id='5'>gute</g> Belüftung<x id='16'/> oben \"frei\" lassen.";
  expect(await translate(SOURCE, answer)).toBe(
    'Für <g id="5">gute</g> Belüftung<x id="16"/> oben "frei" lassen.'
  );
  const { prompt } = vi.mocked(invokeLlmTranslate).mock.calls[0][0];
  expect(prompt).toContain("ventilation<x id='16'/>,");
  expect(prompt).not.toContain('id="');
});

it('leaves tags alone that come back unchanged or have single quotes themselves', async () => {
  expect(await translate(SOURCE, 'Gute<x id="16"/>')).toBe('Gute<x id="16"/>');
  const own = `<a href='x'>A</a> <a href="x">B</a>`;
  expect(await translate(own, own)).toBe(own);
});

it('rejects a translation that stops inside a tag', async () => {
  await expect(translate(SOURCE, 'Achten Sie auf Belüftung<x id=')).rejects.toThrow(
    /çeviri metni üretmedi/
  );
  expect(await translate('a <b', 'x <b')).toBe('x <b');
  expect(await translate('Temperature < 5', 'Temperatur < 5')).toBe('Temperatur < 5');
});

it('treats the fixes of the AI review the same way', async () => {
  expect(await fixFor("Gute<x id='16'/> Luft")).toBe('Gute<x id="16"/> Luft');
  expect(vi.mocked(invokeLlmSemanticQa).mock.calls[0][0].prompt).toContain("<x id='16'/>");
  expect(await fixFor('Gute Luft<x id=')).toBeUndefined();
});
