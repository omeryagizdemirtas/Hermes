import { describe, expect, it } from 'vitest';
import type { GlossaryTerm, Termbase } from '../../types/qa';
import { addToList, linkedTermbases, mergeTerms } from '../termbases';

const term = (source: string, target: string, forbidden = false): GlossaryTerm => ({
  id: 'term-1',
  source,
  target,
  domain: 'Genel',
  forbidden,
});
const base = (id: string, terms: GlossaryTerm[], targetLang: 'TR' | 'DE' = 'TR'): Termbase => ({
  id,
  name: id.toUpperCase(),
  sourceLang: 'EN',
  targetLang,
  terms,
});
const show = (own: GlossaryTerm[], ...linked: Termbase[]) =>
  mergeTerms(own, linked, 'EN', 'TR').map(
    (t) => `${t.forbidden ? '!' : ''}${t.source}=${t.target}@${t.termbase ?? '-'}`
  );

describe('shared termbases', () => {
  it('applies only linked termbases of the same language pair, in project order', () => {
    const all = [base('a', []), base('b', []), base('de', [], 'DE'), base('secret', [])];
    const ids = linkedTermbases(['b', 'gone', 'de', 'a'], all, 'EN', 'TR').map((t) => t.id);
    expect(ids).toEqual(['b', 'a']);
    expect(linkedTermbases(undefined, all, 'EN', 'TR')).toEqual([]);
  });

  it('lets the higher list decide, and keeps alternatives of one list', () => {
    const own = [term('Contract', 'Sözleşme')];
    expect(mergeTerms(own, [], 'EN', 'TR')).toBe(own);
    expect(
      show(
        own,
        base('acme', [term('contract', 'Mukavele'), term('Party', 'Taraf'), term('Party', 'Akit')]),
        base('gen', [term('party', 'Parti'), term('Fee', 'Ücret')])
      )
    ).toEqual(['Contract=Sözleşme@-', 'Party=Taraf@ACME', 'Party=Akit@ACME', 'Fee=Ücret@GEN']);
  });

  it('settles approved against forbidden by order', () => {
    const approves = base('acme', [term('Party', 'Akit')]);
    const forbids = base('gen', [term('Party', 'akit', true), term('', 'Akit', true)]);
    expect(show([], approves, forbids)).toEqual(['Party=Akit@ACME']);
    expect(show([], forbids, approves)).toEqual(['!Party=akit@GEN', '!=Akit@GEN']);
    // Forbidding another wording of the same source does not contradict anything
    expect(show([], approves, base('gen', [term('Party', 'Parti', true)]))).toHaveLength(2);
  });

  it('gives every term in force its own ID', () => {
    const ids = mergeTerms(
      [term('A', 'a')],
      [base('x', [term('B', 'b')]), base('y', [term('C', 'c')])],
      'EN',
      'TR'
    ).map((t) => t.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('adds a pair once and reports a contradicting one', () => {
    const list = [term('Party', 'Taraf'), term('Fee', 'Ücret')];
    const { terms, rejected } = addToList(
      list,
      [term('party', 'taraf'), term('Fee', 'ücret', true), term('New', 'Yeni')],
      'EN',
      'TR'
    );
    expect(terms.map((t) => t.source)).toEqual(['New', 'Party', 'Fee']);
    expect(rejected.map((t) => t.source)).toEqual(['Fee']);
  });
});
