import type { Segment } from '../types/qa';

/**
 * What the editor window and the live preview window tell each other.
 *
 * The preview starts with `ready` and gets a `snapshot`. After that the editor
 * sends a `patch` with only what changed. Every message carries a revision; a
 * preview that missed one answers `ready` again instead of showing wrong text.
 */
export interface PreviewSegment
  extends Pick<Segment, 'id' | 'index' | 'target' | 'lineGroup'> {
  meta?: Pick<
    NonNullable<Segment['meta']>,
    'exportGroupId' | 'mdSlotId' | 'joinWithPrev'
  >;
}

export interface PreviewDoc {
  projectId: string;
  title: string;
  lang: string;
  theme: 'light' | 'dark';
  mdTemplate?: string;
  activeId: string | null;
  segments: PreviewSegment[];
}

export type PreviewUpdate =
  | { type: 'snapshot'; rev: number; doc: PreviewDoc }
  | {
      type: 'patch';
      rev: number;
      targets?: Record<string, string>;
      activeId?: string | null;
      theme?: PreviewDoc['theme'];
      title?: string;
    };

/** `hello`: the editor (re)started. `bye`: it is closing, the preview must close too. */
export type ToPreview = PreviewUpdate | { type: 'hello' } | { type: 'bye' };
export type ToEditor = { type: 'ready' } | { type: 'closed' };

export interface PreviewState {
  rev: number;
  doc: PreviewDoc;
}

export function toPreviewSegments(segments: readonly Segment[]): PreviewSegment[] {
  return segments.map(({ id, index, target, lineGroup, meta }) => ({
    id,
    index,
    target,
    lineGroup,
    meta: meta && {
      exportGroupId: meta.exportGroupId,
      mdSlotId: meta.mdSlotId,
      joinWithPrev: meta.joinWithPrev,
    },
  }));
}

function sameLayout(a: PreviewDoc, b: PreviewDoc): boolean {
  return (
    a.projectId === b.projectId &&
    a.lang === b.lang &&
    a.mdTemplate === b.mdTemplate &&
    a.segments.length === b.segments.length &&
    a.segments.every((s, i) => {
      const t = b.segments[i];
      return (
        s.id === t.id &&
        s.index === t.index &&
        s.lineGroup === t.lineGroup &&
        s.meta?.exportGroupId === t.meta?.exportGroupId &&
        s.meta?.mdSlotId === t.meta?.mdSlotId &&
        s.meta?.joinWithPrev === t.meta?.joinWithPrev
      );
    })
  );
}

/** The smallest message that turns `prev` into `next`; null when nothing changed. */
export function diffPreview(
  prev: PreviewState | null,
  next: PreviewDoc
): PreviewUpdate | null {
  const rev = (prev?.rev ?? 0) + 1;
  if (!prev || !sameLayout(prev.doc, next)) {
    return { type: 'snapshot', rev, doc: next };
  }
  const { doc } = prev;
  const changed = next.segments.filter((s, i) => s.target !== doc.segments[i].target);
  const patch: PreviewUpdate = { type: 'patch', rev };
  if (changed.length > 0) {
    patch.targets = Object.fromEntries(changed.map((s) => [s.id, s.target]));
  }
  if (next.activeId !== doc.activeId) patch.activeId = next.activeId;
  if (next.theme !== doc.theme) patch.theme = next.theme;
  if (next.title !== doc.title) patch.title = next.title;
  return Object.keys(patch).length > 2 ? patch : null;
}

/** Preview side. `resync` means a message was missed: ask for a snapshot. */
export function applyPreviewUpdate(
  state: PreviewState | null,
  update: PreviewUpdate
): PreviewState | 'resync' {
  if (update.type === 'snapshot') return { rev: update.rev, doc: update.doc };
  if (!state || update.rev !== state.rev + 1) return 'resync';
  const { targets, activeId, theme, title } = update;
  const { doc } = state;
  return {
    rev: update.rev,
    doc: {
      ...doc,
      activeId: activeId === undefined ? doc.activeId : activeId,
      theme: theme ?? doc.theme,
      title: title ?? doc.title,
      // Untouched segments keep their identity, so their paragraphs do not re-render
      segments: targets
        ? doc.segments.map((s) =>
            Object.hasOwn(targets, s.id) ? { ...s, target: targets[s.id] } : s
          )
        : doc.segments,
    },
  };
}
