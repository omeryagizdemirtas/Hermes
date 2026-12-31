import { HighlightedSourceText } from '../HighlightedSourceText';
import { textDir } from '../../utils/scripts';
import type { SegmentRowProps } from './types';

type SegmentSourceCellProps = Pick<
  SegmentRowProps,
  | 'segment'
  | 'compiledGlossary'
  | 'showInvisibles'
  | 'compactTags'
  | 'onInsertTerm'
  | 'onInsertTag'
> & { langIso: string };

/** Source text with its file context (key path, unit ID, developer notes). */
export function SegmentSourceCell({
  segment,
  langIso,
  compiledGlossary,
  showInvisibles,
  compactTags,
  onInsertTerm,
  onInsertTag,
}: SegmentSourceCellProps) {
  const contextLabel = [
    segment.meta?.keyPath,
    // Unit IDs that only repeat the row number add nothing
    segment.meta?.unitId !== String(segment.index)
      ? segment.meta?.unitId
      : undefined,
    segment.meta?.poPluralIndex !== undefined
      ? `Çoğul [${segment.meta.poPluralIndex}]`
      : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      data-segment-source-id={segment.id}
      className="hm-text min-w-0 break-words px-1 py-[5px] text-fg"
    >
      {/* File context sits on the first line's right edge, so it costs no row height */}
      {contextLabel && (
        <span className="float-right mb-0.5 ml-3 max-w-[45%] truncate font-mono text-micro leading-[inherit] text-fg-subtle" title={contextLabel}>
          {contextLabel}
        </span>
      )}
      {segment.meta?.poDeveloperComment && (
        <div
          title="Geliştirici bağlam notu (.po / .pot — salt-okunur)"
          className="mb-1 text-meta text-fg-muted"
        >
          <span className="font-medium text-fg-secondary">Geliştirici notu:</span>{' '}
          {segment.meta.poDeveloperComment}
        </div>
      )}
      {segment.meta?.resxComment && (
        <div
          title="Kaynak bağlam notu (.resx — salt-okunur)"
          className="mb-1 text-meta text-fg-muted"
        >
          <span className="font-medium text-fg-secondary">RESX bağlam notu:</span>{' '}
          {segment.meta.resxComment}
        </div>
      )}
      <div lang={langIso} dir={textDir(langIso)}>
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
