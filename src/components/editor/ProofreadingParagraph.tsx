import { memo, useEffect, useRef } from 'react';
import { AlertCircle, AlertTriangle, Eye, Lock } from 'lucide-react';
import type { RevisionBaseline, Segment } from '../../types/qa';
import { joinBetween, readingParts } from '../../utils/documentFlow';
import { textDir } from '../../utils/scripts';
import { AtomicTargetEditor, type TargetEditorHandle } from './AtomicTargetEditor';
import { TaggedText } from './TaggedText';
import type { SegmentIssueCounts } from './types';

export interface ProofreadingParagraphProps {
  segments: Segment[];
  activeSegmentId: string | null;
  highlightedSegmentId: string | null;
  initialSelection: { start: number; end: number } | null;
  issuesBySegment: Map<string, SegmentIssueCounts>;
  baselines: Record<string, RevisionBaseline> | undefined;
  showSource: boolean;
  onToggleSource: () => void;
  sourceShortcut?: string;
  sourceLangIso: string;
  targetLangIso: string;
  spellCheckEnabled: boolean;
  compactTags: boolean;
  showInvisibles: boolean;
  onActivate: (segmentId: string, caret: number | null) => void;
  onClose: (segmentId: string) => void;
  onChange: (segmentId: string, target: string) => void;
  /** Leaving a sentence that was edited. */
  onCommit: (segmentId: string) => void;
  onKeyDown: (event: KeyboardEvent, segmentId: string) => boolean;
  onRecordCursor: (segmentId: string, start: number, end: number) => void;
  registerRowRef: (segmentId: string, el: HTMLDivElement | null) => void;
  registerEditorHandle: (
    segmentId: string,
    handle: TargetEditorHandle | null
  ) => void;
}

/** Offset in the segment text that was clicked, or null. */
function clickedOffset(x: number, y: number): number | null {
  const range = document.caretRangeFromPoint?.(x, y);
  const holder = range?.startContainer.parentElement?.closest('[data-start]');
  if (!range || !holder) return null;
  return Number(holder.getAttribute('data-start')) + range.startOffset;
}

interface SentenceProps {
  segment: Segment;
  isHighlighted: boolean;
  severity: 'critical' | 'warning' | null;
  isChanged: boolean;
  onActivate: ProofreadingParagraphProps['onActivate'];
}

/** A sentence in the running text; a click or Enter opens it for editing. */
const Sentence = memo(function Sentence({
  segment,
  isHighlighted,
  severity,
  isChanged,
  onActivate,
}: SentenceProps) {
  const isEmpty = !segment.target.trim();
  return (
    <span
      role="button"
      tabIndex={0}
      data-segment-target-id={segment.id}
      title={segment.locked ? `#${segment.index}, kilitli` : `#${segment.index}`}
      onClick={(e) => {
        // Selecting text (to search it with F3) is not a request to edit
        if (window.getSelection()?.toString()) return;
        onActivate(segment.id, clickedOffset(e.clientX, e.clientY));
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        onActivate(segment.id, null);
      }}
      className={`ui-transition cursor-text whitespace-pre-wrap rounded-xs hover:bg-subtle-hover ${
        isHighlighted ? 'bg-accent-row' : ''
      } ${
        isChanged
          ? 'underline decoration-accent-icon decoration-dotted decoration-2 underline-offset-4'
          : ''
      }`}
    >
      {isEmpty ? (
        <span className="rounded-xs bg-warning-soft px-1 text-ui text-warning-fg">
          Çeviri yok: #{segment.index}
        </span>
      ) : (
        readingParts(segment.target).map((part) => (
          <span
            key={part.start}
            data-start={part.start}
            className={part.isTag ? 'hermes-cm-tag' : undefined}
          >
            {part.text}
          </span>
        ))
      )}
      {severity === 'critical' && (
        <AlertCircle
          className="ml-0.5 inline h-3 w-3 align-super text-danger-icon"
          role="img"
          aria-label="QA hatası"
        />
      )}
      {severity === 'warning' && (
        <AlertTriangle
          className="ml-0.5 inline h-3 w-3 align-super text-warning-icon"
          role="img"
          aria-label="QA uyarısı"
        />
      )}
      {isChanged && <span className="sr-only"> (revizyonda değişti)</span>}
    </span>
  );
});

/** The sentence being edited, with the full tag protection of the grid editor. */
function ActiveSentence({
  segment,
  ...p
}: ProofreadingParagraphProps & { segment: Segment }) {
  const isLocked = Boolean(segment.locked);
  const isDirtyRef = useRef(false);
  const commitRef = useRef(() => {});
  commitRef.current = () => {
    if (!isDirtyRef.current) return;
    isDirtyRef.current = false;
    p.onCommit(segment.id);
  };
  // Also covers leaving without a blur: a shortcut, another page
  useEffect(() => () => commitRef.current(), []);

  return (
    <div
      ref={(el) => p.registerRowRef(segment.id, el)}
      data-testid="proofreading-active"
      className="my-1.5"
    >
      <AtomicTargetEditor
        segmentId={segment.id}
        value={segment.target}
        sourceText={segment.source}
        readOnly={isLocked}
        spellCheck={p.spellCheckEnabled}
        lang={p.targetLangIso}
        placeholder="Çeviriyi buraya yazın"
        compactTags={p.compactTags}
        showInvisibles={p.showInvisibles}
        ariaLabel={`Hedef segment ${segment.index}`}
        ariaAutocomplete="none"
        surfaceClassName="border-accent-border bg-input text-fg focus-within:border-accent-icon"
        autoFocus
        initialSelection={p.initialSelection}
        onChange={(next, caret) => {
          if (isLocked) return;
          if (next !== segment.target.replace(/\r\n?/g, '\n')) {
            isDirtyRef.current = true;
          }
          p.onChange(segment.id, next);
          p.onRecordCursor(segment.id, caret, caret);
        }}
        onSelectionChange={(start, end) =>
          p.onRecordCursor(segment.id, start, end)
        }
        onBlur={() => commitRef.current()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            p.onClose(segment.id);
            return true;
          }
          return p.onKeyDown(event, segment.id);
        }}
        onRegisterHandle={(handle) => p.registerEditorHandle(segment.id, handle)}
      />
      {p.showSource && (
        <p
          data-testid="source-peek"
          data-segment-source-id={segment.id}
          lang={p.sourceLangIso}
          dir={textDir(p.sourceLangIso)}
          className="mt-1 whitespace-pre-wrap border-s-2 border-line ps-2.5 text-body text-fg-secondary"
        >
          <TaggedText
            text={segment.source}
            sourceText={segment.source}
            compactTags={p.compactTags}
            showInvisibles={p.showInvisibles}
          />
        </p>
      )}
      <div dir="ltr" className="mt-0.5 flex items-center gap-2 text-meta text-fg-muted">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={p.onToggleSource}
          aria-pressed={p.showSource}
          title={`Bu cümlenin kaynağı${p.sourceShortcut ? ` (${p.sourceShortcut})` : ''}`}
          className="hm-btn hm-btn-sm"
        >
          <Eye aria-hidden="true" />
          {p.showSource ? 'Kaynağı gizle' : 'Kaynağı göster'}
        </button>
        <span className="tabular-nums">#{segment.index}</span>
        {isLocked && (
          <span className="inline-flex items-center gap-1">
            <Lock className="h-3 w-3" aria-hidden="true" />
            Kilitli
          </span>
        )}
      </div>
    </div>
  );
}

/** One paragraph of the target document in Son Okuma. */
export function ProofreadingParagraph(props: ProofreadingParagraphProps) {
  const { segments, activeSegmentId, issuesBySegment, baselines } = props;
  return (
    <div
      lang={props.targetLangIso}
      dir={textDir(props.targetLangIso)}
      className="hm-doc mx-auto w-full max-w-[72ch] px-6 py-2 text-fg"
    >
      {segments.map((segment, i) => {
        if (segment.id === activeSegmentId) {
          return <ActiveSentence key={segment.id} {...props} segment={segment} />;
        }
        const counts = issuesBySegment.get(segment.id);
        return (
          <span key={segment.id}>
            {i > 0 && joinBetween(segments[i - 1], segment)}
            <Sentence
              segment={segment}
              isHighlighted={segment.id === props.highlightedSegmentId}
              severity={
                counts?.critical ? 'critical' : counts?.warning ? 'warning' : null
              }
              isChanged={Boolean(baselines?.[segment.id])}
              onActivate={props.onActivate}
            />
          </span>
        );
      })}
    </div>
  );
}
