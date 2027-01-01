import { describe, expect, it } from 'vitest';
import type { ImportedProjectPayload } from '../formats/shared';
import {
  describeFileLanguages,
  findLanguageCode,
  isOtherPair,
  pairForFiles,
  readXliffLanguages,
  type LanguagePair,
} from '../fileLanguages';

const EN_TR: LanguagePair = { sourceLang: 'EN', targetLang: 'TR' };
const payload = (source?: string, target?: string) =>
  ({ projectName: 'a', languages: { source, target } }) as ImportedProjectPayload;
const plain = { projectName: 'b' } as ImportedProjectPayload;

describe('languages named in a file', () => {
  it('reads XLIFF 1.2, a prefixed root and XLIFF 2.0', () => {
    expect(
      readXliffLanguages(
        `<xliff version="1.2"><file original="a > b.doc" source-language="en-US" target-language='de-DE'><body/></file></xliff>`
      )
    ).toEqual({ source: 'en-US', target: 'de-DE' });
    expect(readXliffLanguages('<x:xliff srcLang="en" trgLang="fr">')).toEqual({
      source: 'en',
      target: 'fr',
    });
    expect(readXliffLanguages('<xliff><file original="a"></file></xliff>')).toBeUndefined();
    // A name inside another attribute or element is not the file's language
    expect(
      readXliffLanguages('<xliff><file-info source-language="fr"/><file source-language="en"/></xliff>')
    ).toEqual({ source: 'en', target: undefined });
  });

  it('knows regional codes and refuses traditional Chinese', () => {
    expect(findLanguageCode('pt_BR')).toBe('PT');
    expect(findLanguageCode('zh-CN')).toBe('ZH');
    expect(findLanguageCode('zh-TW')).toBeUndefined();
    expect(findLanguageCode('gu-IN')).toBeUndefined();
  });

  it('takes the pair from the files, and the rest from the project', () => {
    expect(pairForFiles([plain], EN_TR)).toEqual(EN_TR);
    expect(pairForFiles([plain, payload('en-US', 'de-DE')], EN_TR)).toEqual({
      sourceLang: 'EN',
      targetLang: 'DE',
    });
    expect(pairForFiles([payload('de')], EN_TR)).toEqual({ sourceLang: 'DE', targetLang: 'TR' });
    expect(pairForFiles([payload('tr')], EN_TR)).toEqual({ sourceLang: 'TR', targetLang: 'EN' });
    expect(pairForFiles([payload('en-US', 'gu-IN')], EN_TR)).toEqual(EN_TR);
  });

  it('notices files in other languages', () => {
    expect(isOtherPair(plain, EN_TR)).toBe(false);
    expect(isOtherPair(payload('en-GB', 'tr'), EN_TR)).toBe(false);
    expect(isOtherPair(payload('en'), EN_TR)).toBe(false);
    expect(isOtherPair(payload('en', 'de'), EN_TR)).toBe(true);
    expect(isOtherPair(payload('en', 'gu-IN'), EN_TR)).toBe(true);
    expect(describeFileLanguages({ source: 'en-US', target: 'gu-IN' })).toBe(
      'İngilizce → gu-IN (desteklenmiyor)'
    );
  });
});
