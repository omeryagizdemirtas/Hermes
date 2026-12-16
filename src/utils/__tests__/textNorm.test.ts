import { describe, expect, it } from 'vitest';
import {
  compareLocalized,
  findNormalizedWordMatches,
  isTurkicLang,
  normalizeForSearch,
  splitTextForHighlight,
} from '../textNorm';
import { computeTmDiffParts } from '../wordDiff';

describe('textNorm — Turkish İ/i/I/ı & language-aware Unicode normalization', () => {
  it('detects Turkic locales accurately', () => {
    expect(isTurkicLang('tr')).toBe(true);
    expect(isTurkicLang('TR')).toBe(true);
    expect(isTurkicLang('tr-TR')).toBe(true);
    expect(isTurkicLang('az')).toBe(true);
    expect(isTurkicLang('az-Latn')).toBe(true);
    expect(isTurkicLang('en')).toBe(false);
    expect(isTurkicLang('en-US')).toBe(false);
    expect(isTurkicLang(undefined)).toBe(false);
  });

  it('normalizes Turkish İ/i/I/ı and NFD combining dot identically to Rust', () => {
    expect(normalizeForSearch('İSTANBUL', 'tr')).toBe('istanbul');
    expect(normalizeForSearch('İSTANBUL', 'tr-TR')).toBe('istanbul');
    expect(normalizeForSearch('I\u0307STANBUL', 'tr')).toBe('istanbul');
    expect(normalizeForSearch('ISPARTA', 'tr')).toBe('ısparta');
    expect(normalizeForSearch('IĞDIR', 'tr')).toBe('ığdır');
    expect(normalizeForSearch('IĞDIR', 'az')).toBe('ığdır');
    expect(normalizeForSearch('  ÇİĞDEM   ŞEHİR\t\nIŞIK  ', 'tr')).toBe(
      'çiğdem şehir ışık'
    );
    expect(normalizeForSearch('ISPARTA', 'tr')).not.toBe(
      normalizeForSearch('İSPARTA', 'tr')
    );
  });

  it('preserves standard English casing without corrupting uppercase I', () => {
    expect(normalizeForSearch('INTERNET', 'en')).toBe('internet');
    expect(normalizeForSearch('I am here', 'en-US')).toBe('i am here');
    expect(normalizeForSearch('İstanbul', 'en')).toBe('istanbul');
    expect(normalizeForSearch('  Hello   World  ', 'en')).toBe('hello world');
  });

  it('highlights Turkish concordance queries accurately without false I/i collisions', () => {
    const chunksIst = splitTextForHighlight(
      'İSTANBUL ve ISPARTA rotası',
      'istanbul',
      'tr'
    );
    expect(chunksIst).toEqual([
      { text: 'İSTANBUL', matched: true },
      { text: ' ve ISPARTA rotası', matched: false },
    ]);

    const chunksIsp = splitTextForHighlight(
      'İSTANBUL ve ISPARTA rotası',
      'ısparta',
      'tr'
    );
    expect(chunksIsp).toEqual([
      { text: 'İSTANBUL ve ', matched: false },
      { text: 'ISPARTA', matched: true },
      { text: ' rotası', matched: false },
    ]);

    // Dotted "isparta" must NOT match dotless "ISPARTA" in Turkish mode
    const noFalseMatch = splitTextForHighlight(
      'ISPARTA gül bahçesi',
      'isparta',
      'tr'
    );
    expect(noFalseMatch).toEqual([
      { text: 'ISPARTA gül bahçesi', matched: false },
    ]);
  });

  it('matches Unicode whole-word glossary terms with Turkish İ/I precision', () => {
    const hits = findNormalizedWordMatches(
      'İSTANBUL ofisinde IĞDIR raporu incelendi',
      ['istanbul', 'ığdır'],
      'tr'
    );
    expect(hits).toHaveLength(2);
    expect('İSTANBUL ofisinde IĞDIR raporu incelendi'.slice(hits[0].start, hits[0].end)).toBe(
      'İSTANBUL'
    );
    expect('İSTANBUL ofisinde IĞDIR raporu incelendi'.slice(hits[1].start, hits[1].end)).toBe(
      'IĞDIR'
    );
  });

  it('sorts Turkish words using Intl.Collator and computes Turkish-safe word diffs', () => {
    const sorted = ['şeker', 'çam', 'ırmak', 'istanbul', 'çay'].sort((a, b) =>
      compareLocalized(a, b, 'tr')
    );
    expect(sorted.indexOf('çam')).toBeLessThan(sorted.indexOf('ırmak'));
    expect(sorted.indexOf('ırmak')).toBeLessThan(sorted.indexOf('istanbul'));
    expect(sorted.indexOf('istanbul')).toBeLessThan(sorted.indexOf('şeker'));

    // Case-only Turkish İ/I difference should be treated as equal in word diff
    const diff = computeTmDiffParts(
      'İSTANBUL şubesi raporu',
      'istanbul şubesi belgesi',
      'tr'
    );
    expect(diff).toEqual([
      { op: 'equal', text: 'istanbul' },
      { op: 'equal', text: 'şubesi' },
      { op: 'delete', text: 'raporu' },
      { op: 'insert', text: 'belgesi' },
    ]);
  });
});
