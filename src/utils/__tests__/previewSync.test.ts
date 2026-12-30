import { describe, expect, it } from 'vitest';
import type { Segment } from '../../types/qa';
import {
  applyPreviewUpdate,
  diffPreview,
  toPreviewSegments,
  type PreviewDoc,
  type PreviewState,
} from '../previewSync';

const segments: Segment[] = Array.from({ length: 4 }, (_, i) => ({
  id: `s${i + 1}`,
  index: i + 1,
  lineGroup: i < 2 ? 1 : i,
  source: `Gizli kaynak ${i + 1}`,
  target: `Hedef ${i + 1}`,
  comment: 'iç not',
}));

const doc = (patch: Partial<PreviewDoc> = {}): PreviewDoc => ({
  projectId: 'p1',
  title: 'Proje',
  lang: 'tr-TR',
  theme: 'light',
  activeId: 's1',
  segments: toPreviewSegments(segments),
  ...patch,
});

const withTarget = (id: string, target: string) =>
  toPreviewSegments(segments.map((s) => (s.id === id ? { ...s, target } : s)));

/** Editor and preview in lockstep, as over the real channel. */
function run(docs: PreviewDoc[]) {
  let sent: PreviewState | null = null;
  let shown: PreviewState | null = null;
  const types: (string | null)[] = [];
  for (const next of docs) {
    const update = diffPreview(sent, next);
    types.push(update?.type ?? null);
    if (!update) continue;
    sent = { rev: update.rev, doc: next };
    const applied = applyPreviewUpdate(shown, structuredClone(update));
    if (applied === 'resync') throw new Error('unexpected resync');
    shown = applied;
  }
  return { types, shown: shown! };
}

describe('live preview contract', () => {
  it('ends with exactly what the editor has, whatever changed', () => {
    const last = doc({ theme: 'dark', title: 'Yeni ad', activeId: null, segments: withTarget('s2', '') });
    const { types, shown } = run([
      doc(),
      doc({ activeId: 's3' }),
      doc({ activeId: 's3', segments: withTarget('s3', 'Yeni') }),
      doc({ activeId: 's3', segments: withTarget('s3', 'Yeni') }),
      last,
    ]);
    expect(types).toEqual(['snapshot', 'patch', 'patch', null, 'patch']);
    expect(shown.doc).toEqual(last);
  });

  it('sends only the edited sentence and keeps the others identical', () => {
    const state = { rev: 1, doc: doc() };
    const update = diffPreview(state, doc({ segments: withTarget('s2', 'Yeni') }));
    expect(update).toEqual({ type: 'patch', rev: 2, targets: { s2: 'Yeni' } });
    const next = applyPreviewUpdate(state, update!) as PreviewState;
    expect(next.doc.segments[0]).toBe(state.doc.segments[0]);
    expect(next.doc.segments[1].target).toBe('Yeni');
  });

  it('starts over when the document itself changes', () => {
    const state = { rev: 7, doc: doc() };
    for (const next of [
      doc({ projectId: 'p2' }),
      doc({ segments: toPreviewSegments(segments.slice(1)) }),
      doc({ mdTemplate: '# {{__HERMES_MD_SLOT_1__}}' }),
      doc({ lang: 'de-DE' }),
    ]) {
      expect(diffPreview(state, next)).toMatchObject({ type: 'snapshot', rev: 8 });
    }
  });

  it('asks for a snapshot instead of showing text after a missed message', () => {
    const patch = { type: 'patch', rev: 3, targets: { s1: 'x' } } as const;
    expect(applyPreviewUpdate(null, patch)).toBe('resync');
    expect(applyPreviewUpdate({ rev: 1, doc: doc() }, patch)).toBe('resync');
    expect(applyPreviewUpdate({ rev: 2, doc: doc() }, patch)).not.toBe('resync');
  });

  it('never sends source text or notes', () => {
    const json = JSON.stringify(diffPreview(null, doc()));
    expect(json).not.toContain('Gizli kaynak');
    expect(json).not.toContain('iç not');
  });
});
