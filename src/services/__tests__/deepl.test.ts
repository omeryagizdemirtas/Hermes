// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { preTranslateSegmentWithContext } from '../../engine/geminiPreTranslate';
import { DEFAULT_AI_SETTINGS, type Segment } from '../../types/qa';
import { protectTags, restoreTags, stripTags } from '../../utils/xmlPlaceholders';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('../tmService', async (original) => ({
  ...(await original<typeof import('../tmService')>()),
  isTauriRuntime: () => true,
}));

const seg = (index: number, source: string): Segment => ({
  id: `s${index}`,
  index,
  lineGroup: index,
  source,
  target: '',
});

const translate = (source: string, options = {}) =>
  preTranslateSegmentWithContext({
    segments: [seg(1, 'Open the <b>menu</b>.'), seg(2, source), seg(3, 'Then wait.')],
    segmentIndexInList: 1,
    memoryIds: [1],
    glossaryTerms: [{ id: 't', source: 'button', target: 'GİZLİ TERİM', domain: 'Genel' }],
    settings: { ...DEFAULT_AI_SETTINGS, preTranslateEngine: 'deepl' },
    sourceLang: 'EN',
    targetLang: 'TR',
    ...options,
  });

beforeEach(() => {
  invoke.mockReset();
});

describe('DeepL pre-translation', () => {
  it('sends only source sentences and puts the tags back in their new order', async () => {
    invoke.mockResolvedValue('A &amp; B: <x id="1"/> için <x id="0"/>düğmeye<x id="2"/> basın.');
    const result = await translate('A & B: press the <b>button {name}</b>.');
    expect(result.translation).toBe('A & B: {name} için <b>düğmeye</b> basın.');
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('deepl_translate', {
      req: {
        text: 'A &amp; B: press the <x id="0"/>button <x id="1"/><x id="2"/>.',
        isXml: true,
        context: 'Open the menu.\nThen wait.',
        sourceLang: 'EN',
        targetLang: 'TR',
        formality: null,
        localOnly: false,
      },
    });
  });

  it('asks for the variant and register of the target language', async () => {
    invoke.mockResolvedValue('5 < 6 & 7');
    const result = await translate('5 < 6 & 7', {
      sourceLang: 'TR',
      targetLang: 'EN',
      toneProfile: 'formal',
    });
    // No tags, so nothing is escaped on either way
    expect(result.translation).toBe('5 < 6 & 7');
    expect(invoke.mock.calls[0][1].req).toMatchObject({
      text: '5 < 6 & 7',
      isXml: false,
      targetLang: 'EN-US',
      formality: 'prefer_more',
    });
  });

  it('sends nothing for an NDA project, whatever the AI provider is', async () => {
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      provider: 'local',
      preTranslateEngine: 'deepl',
    } as const;
    await expect(translate('Secret.', { settings, localOnlyPolicy: true })).rejects.toThrow('NDA');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('passes on the reason of a failure', async () => {
    invoke.mockRejectedValue('DeepL karakter kotanız doldu.');
    await expect(translate('Hello.')).rejects.toThrow('kotanız doldu');
  });
});

it('protects every kind of tag', () => {
  for (const text of [
    'a [1]b[/1] c',
    'x < y <br/> %s %1$s \\n {{user}}',
    '{count, plural, one {# file} other {# files}}',
  ]) {
    const { text: xml, tags } = protectTags(text);
    expect(tags.length).toBeGreaterThan(0);
    expect(restoreTags(xml, tags)).toBe(text);
  }
  expect(restoreTags('kayıp <x id="7"/>', ['<b>'])).toBe('kayıp ');
  expect(stripTags('<b>Bold</b>  {0} text')).toBe('Bold text');
});
