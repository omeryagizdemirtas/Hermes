import { FileCode2, KeyRound } from 'lucide-react';
import { HighlightedSourceText } from '../HighlightedSourceText';
import type { SegmentRowProps } from './types';

type SegmentSourceCellProps = Pick<
  SegmentRowProps,
  | 'segment'
  | 'compiledGlossary'
  | 'showInvisibles'
  | 'compactTags'
  | 'onInsertTerm'
  | 'onInsertTag'
>;

/** Source text with its file context (key path, unit ID, developer notes). */
export function SegmentSourceCell({
  segment,
  compiledGlossary,
  showInvisibles,
  compactTags,
  onInsertTerm,
  onInsertTag,
}: SegmentSourceCellProps) {
  return (
    <div
      data-segment-source-id={segment.id}
      className="min-w-0 break-words px-1 py-1 text-[14.5px] font-normal leading-[var(--hm-editor-line-height)] text-fg"
    >
      {(segment.meta?.keyPath ||
        segment.meta?.unitId ||
        segment.meta?.poPluralIndex !== undefined) && (
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          {segment.meta?.keyPath && (
            <span className="inline-flex items-center gap-1 rounded-xs border border-warning-border bg-warning-soft px-1.5 py-0.5 font-mono text-xs text-warning-fg">
              <KeyRound className="h-3 w-3" aria-hidden="true" />
              {segment.meta.keyPath}
            </span>
          )}
          {segment.meta?.unitId && (
            <span className="inline-flex items-center gap-1 rounded-xs border border-success-border bg-success-soft px-1.5 py-0.5 font-mono text-xs text-success-fg">
              <FileCode2 className="h-3 w-3" aria-hidden="true" />
              {segment.meta.unitId}
            </span>
          )}
          {segment.meta?.poPluralIndex !== undefined && (
            <span className="inline-flex items-center rounded-xs border border-accent-border bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-fg">
              Çoğul [{segment.meta.poPluralIndex}]
            </span>
          )}
        </div>
      )}
      {segment.meta?.poDeveloperComment && (
        <div
          title="Geliştirici bağlam notu (.po / .pot — salt-okunur)"
          className="mb-1.5 rounded-xs border border-info-border bg-info-soft/70 px-2 py-1 text-xs leading-snug text-info-fg"
        >
          <span className="font-semibold">Geliştirici notu:</span>{' '}
          {segment.meta.poDeveloperComment}
        </div>
      )}
      {segment.meta?.resxComment && (
        <div
          title="Kaynak bağlam notu (.resx — salt-okunur)"
          className="mb-1.5 rounded-xs border border-info-border bg-info-soft/70 px-2 py-1 text-xs leading-snug text-info-fg"
        >
          <span className="font-semibold">RESX bağlam notu:</span>{' '}
          {segment.meta.resxComment}
        </div>
      )}
      <div>
        {segment.source ? (
          <HighlightedSourceText
            text={segment.source}
            targetText={segment.target}
            compiledGlossary={compiledGlossary}
            segmentId={segment.id}
            showInvisibles={showInvisibles}
            compactTags={compactTags}
            onInsertTerm={onInsertTerm}
            onInsertTag={onInsertTag}
          />
        ) : (
          <span className="italic text-fg-subtle">
            (Boş kaynak segment)
          </span>
        )}
      </div>
    </div>
  );
}
