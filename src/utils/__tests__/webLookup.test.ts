import { afterEach, describe, expect, it, vi } from 'vitest';
import { openWebLookup } from '../../services/webLookupService';
import {
  BUILTIN_WEB_SOURCES,
  DEFAULT_WEB_LOOKUP_SETTINGS,
  buildLookupUrl,
  cleanLookupQuery,
  normalizeWebLookupSettings,
  unsupportedReason,
  usableSources,
  validateUrlTemplate,
  wordAt,
  type WebSource,
} from '../webLookup';

const EN_TR = { source: 'EN', target: 'TR' } as const;
const builtin = (id: string) => BUILTIN_WEB_SOURCES.find((s) => s.id === id)!;
const custom = (urlTemplate: string): WebSource => ({
  id: 'x',
  name: 'X',
  urlTemplate,
  enabled: true,
});

describe('web lookup addresses', () => {
  it('builds the default sources for the language pair', () => {
    expect(BUILTIN_WEB_SOURCES.map((s) => s.name)).toEqual([
      'Tureng',
      'TDK',
      'Linguee',
      'IATE',
    ]);
    expect(buildLookupUrl(builtin('tureng'), 'power supply', EN_TR)).toBe(
      'https://tureng.com/tr/turkce-ingilizce/power%20supply'
    );
    expect(buildLookupUrl(builtin('tdk'), 'ağaç', EN_TR)).toBe(
      'https://sozluk.gov.tr/?ara=a%C4%9Fa%C3%A7'
    );
    expect(buildLookupUrl(builtin('iate'), 'law', EN_TR)).toBe(
      'https://iate.europa.eu/search/byUrl?term=law&sl=en&tl=tr'
    );
    expect(
      buildLookupUrl(builtin('linguee'), 'law', { source: 'EN', target: 'DE' })
    ).toBe('https://www.linguee.com/english-german/search?source=auto&query=law');
  });

  it('keeps the searched text inside its slot', () => {
    const url = new URL(
      buildLookupUrl(custom('https://a.test/s?q={query}&lang=tr'), 'a&lang=x#y {source}', EN_TR)!
    );
    expect(url.searchParams.get('q')).toBe('a&lang=x#y');
    expect(url.searchParams.get('lang')).toBe('tr');
    expect(url.hash).toBe('');

    const path = buildLookupUrl(custom('https://a.test/w/{query}'), '../../admin?x=1', EN_TR)!;
    expect(new URL(path).host).toBe('a.test');
    expect(path).toBe('https://a.test/w/..%2F..%2Fadmin%3Fx%3D1');
    // "$&" must not act as a replacement pattern
    expect(buildLookupUrl(custom('https://a.test/?q={query}'), '$& $1', EN_TR)).toBe(
      'https://a.test/?q=%24%26%20%241'
    );
  });

  it('rejects templates that would send text to the wrong place', () => {
    expect(validateUrlTemplate('https://a.test/?q={query}')).toBeNull();
    for (const bad of [
      'https://a.test/',
      'javascript:alert({query})',
      'file:///{query}',
      'https://{query}.a.test/',
      'https://a.test@{query}/',
      'https://user:pw@a.test/{query}',
      'a.test/{query}',
      'https:///{query}',
    ]) {
      expect(validateUrlTemplate(bad), bad).toEqual(expect.any(String));
      expect(buildLookupUrl(custom(bad), 'ev', EN_TR), bad).toBeNull();
    }
  });

  it('leaves sites without the language pair out of "open all"', () => {
    expect(usableSources(DEFAULT_WEB_LOOKUP_SETTINGS, EN_TR).map((s) => s.id)).toEqual([
      'tureng',
      'tdk',
      'iate',
    ]);
    const enDe = { source: 'EN', target: 'DE' } as const;
    expect(usableSources(DEFAULT_WEB_LOOKUP_SETTINGS, enDe).map((s) => s.id)).toEqual([
      'linguee',
      'iate',
    ]);
    expect(unsupportedReason(builtin('linguee'), EN_TR)).toContain('Türkçe');
  });
});

describe('what is searched', () => {
  it('drops tags and line breaks and limits the length', () => {
    expect(cleanLookupQuery('  <b>Güç</b>\n kaynağı {0} ')).toBe('Güç kaynağı');
    expect(cleanLookupQuery('<b></b>')).toBe('');
    expect(cleanLookupQuery('a'.repeat(500))).toHaveLength(200);
  });

  it('finds the word at the caret', () => {
    const text = "Yeni İstanbul'da e-posta var.";
    expect(wordAt(text, 8)).toBe('İstanbul');
    expect(wordAt(text, 5)).toBe('İstanbul');
    expect(wordAt(text, 13)).toBe('İstanbul');
    expect(wordAt(text, 20)).toBe('e-posta');
    expect(wordAt('a  b', 2)).toBe('');
    expect(wordAt('Pencereyi kapatın.', 18)).toBe('kapatın');
    expect(wordAt('(bkz. "ek").', 12)).toBe('ek');
    expect(wordAt('', 0)).toBe('');
  });
});

describe('saved sources', () => {
  it('keeps order and switches, restores built-ins and drops broken entries', () => {
    const { sources, openAllDirectly } = normalizeWebLookupSettings({
      sources: [
        { id: 'iate', enabled: false, name: 'Sahte', urlTemplate: 'https://evil.test/{query}' },
        { id: 'c1', name: ' Sesli ', urlTemplate: 'https://s.test/{query}', enabled: true },
        { id: 'c2', name: 'Bozuk', urlTemplate: 'javascript:{query}', enabled: true },
        null,
      ],
      openAllDirectly: true,
    });
    expect(sources.map((s) => s.id)).toEqual(['iate', 'c1', 'tureng', 'tdk', 'linguee']);
    expect(sources[0]).toMatchObject({ name: 'IATE', enabled: false });
    expect(sources[0].urlTemplate).toContain('iate.europa.eu');
    expect(sources[1]).toMatchObject({ name: 'Sesli', isCustom: true });
    expect(openAllDirectly).toBe(true);
    expect(normalizeWebLookupSettings(null)).toEqual(DEFAULT_WEB_LOOKUP_SETTINGS);
  });
});

describe('NDA mode', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never opens an address', async () => {
    const open = vi.fn();
    vi.stubGlobal('window', { open });
    await expect(openWebLookup(['https://a.test/?q=ev'], true)).rejects.toThrow(/NDA/);
    expect(open).not.toHaveBeenCalled();
    await openWebLookup(['https://a.test/?q=ev'], false);
    expect(open).toHaveBeenCalledWith('https://a.test/?q=ev', '_blank', 'noopener,noreferrer');
  });
});
