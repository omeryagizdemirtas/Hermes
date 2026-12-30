// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GlossaryTerm, Termbase } from '../../types/qa';
import { DEFAULT_QA_EDITOR_SETTINGS } from '../../types/qa';
import { PROJECT_LIST, useGlossary } from '../useGlossary';
import { useProjects } from '../useProjects';
import { useTermbases } from '../useTermbases';

const term = (id: string, source: string, target: string): GlossaryTerm => ({
  id,
  source,
  target,
  domain: 'Genel',
});
const acme: Termbase = {
  id: 'tb-acme',
  name: 'Acme',
  sourceLang: 'EN',
  targetLang: 'TR',
  terms: [term('1', 'party', 'Taraf')],
};

let proj!: ReturnType<typeof useProjects>;
let glossary!: ReturnType<typeof useGlossary>;
let failWrites = false;
const showToast = vi.fn();
let root: Root;

function Harness() {
  const api = useTermbases(showToast);
  proj = useProjects({
    qaEditorSettings: DEFAULT_QA_EDITOR_SETTINGS,
    termbases: api.termbases,
    showToast,
  });
  glossary = useGlossary({ ...proj, termbasesApi: api, showToast });
  return null;
}

beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  failWrites = false;
  showToast.mockClear();
  const store = new Map([['hermes_termbases_v1', JSON.stringify([acme])]]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failWrites && k === 'hermes_termbases_v1') throw new Error('disk dolu');
        store.set(k, v);
      },
      removeItem: (k: string) => void store.delete(k),
    },
  });
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Harness />));
  await act(async () => {
    proj.updateActiveProject((p) => ({ ...p, sourceText: 'The party.', targetText: 'x' }));
    proj.updateProjectTerms(() => [term('1', 'fee', 'Ücret')]);
    glossary.setLinked('tb-acme', true);
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
});

it('typing in a segment does not rebuild the terms in force', async () => {
  const before = proj.glossaryTerms;
  expect(before.map((t) => t.target)).toEqual(['Ücret', 'Taraf']);
  await act(async () => proj.handleSegmentTargetChange(proj.segments[0].id, 'Taraf geldi.'));
  expect(proj.segments[0].target).toBe('Taraf geldi.');
  expect(proj.glossaryTerms).toBe(before);
});

it('keeps the terms where they are when the termbase cannot be written', async () => {
  failWrites = true;
  await act(async () => glossary.moveTerms(['1'], 'tb-acme'));
  expect(showToast).toHaveBeenCalledWith(expect.stringContaining('disk dolu'), 'error');
  expect(proj.projectTerms).toHaveLength(1);
  expect(glossary.termbases[0].terms).toHaveLength(1);

  failWrites = false;
  await act(async () => glossary.moveTerms(['1'], 'tb-acme'));
  expect(proj.projectTerms).toHaveLength(0);
  expect(glossary.termbases[0].terms.map((t) => t.target)).toEqual(['Ücret', 'Taraf']);
});

it('keeps both terms when two are added in a row', async () => {
  await act(async () => {
    const { id: _a, ...a } = term('', 'a', 'A');
    const { id: _b, ...b } = term('', 'b', 'B');
    await Promise.all([glossary.addTerm(a, 'tb-acme'), glossary.addTerm(b, 'tb-acme')]);
    await glossary.addTerm(a, PROJECT_LIST);
  });
  expect(glossary.termbases[0].terms).toHaveLength(3);
  expect(proj.projectTerms).toHaveLength(2);
  const stored = JSON.parse(localStorage.getItem('hermes_termbases_v1')!) as Termbase[];
  expect(stored[0].terms).toHaveLength(3);
});
