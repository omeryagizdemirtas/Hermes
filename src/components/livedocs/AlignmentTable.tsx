import { useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  FoldVertical,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { LanguageCode } from '../../types/qa';
import {
  isCompletePair,
  lengthRatio,
  needsCheck,
  splitPoint,
  type AlignEdit,
  type AlignRow,
  type AlignSide,
} from '../../utils/liveAlign';
import { textDir } from '../../utils/scripts';
import { getLangIso } from '../../utils/projectModel';

interface AlignmentTableProps {
  rows: AlignRow[];
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  /** Without it the pairs can only be read. */
  onEdit?: (edit: AlignEdit) => void;
}

const SIDES: { side: AlignSide; label: string }[] = [
  { side: 'source', label: 'Kaynak' },
  { side: 'target', label: 'Hedef' },
];

const COLUMNS = 'grid grid-cols-[56px_minmax(0,1fr)_minmax(0,1fr)_64px]';

/** Sentence pairs side by side; long documents render only what is on screen. */
export function AlignmentTable({
  rows,
  sourceLang,
  targetLang,
  onEdit,
}: AlignmentTableProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastJumpRef = useRef(-1);
  const flagged = useMemo(() => {
    if (!onEdit) return new Set<number>();
    const ratio = lengthRatio(rows);
    return new Set(rows.flatMap((row, i) => (needsCheck(row, ratio) ? [i] : [])));
  }, [rows, onEdit]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 66,
    getItemKey: (index) => rows[index]?.id ?? index,
    overscan: 8,
  });

  const jumpToNextFlagged = () => {
    const all = [...flagged];
    const next = all.find((i) => i > lastJumpRef.current) ?? all[0];
    if (next === undefined) return;
    lastJumpRef.current = next;
    virtualizer.scrollToIndex(next, { align: 'center' });
    requestAnimationFrame(() =>
      scrollRef.current
        ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
        ?.focus({ preventScroll: true })
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {onEdit && (
        <div className="flex min-h-8 items-center gap-3 pb-1 text-ui text-fg-secondary">
          {flagged.size > 0 ? (
            <>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <AlertTriangle
                  className="h-3.5 w-3.5 text-warning-icon"
                  aria-hidden="true"
                />
                {flagged.size} satırı kontrol edin
              </span>
              <button
                type="button"
                onClick={jumpToNextFlagged}
                className="hm-btn hm-btn-sm"
              >
                <ArrowDown aria-hidden="true" />
                Sıradakine git
              </button>
            </>
          ) : (
            <span>Eksik ya da şüpheli satır yok.</span>
          )}
        </div>
      )}
      <div
        className={`${COLUMNS} border-b border-line px-1 py-1.5 text-meta font-medium text-fg-muted`}
      >
        <span>#</span>
        <span className="px-2">Kaynak ({sourceLang})</span>
        <span className="px-2">Hedef ({targetLang})</span>
        <span />
      </div>
      <div
        ref={scrollRef}
        data-testid="alignment-rows"
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            const number = item.index + 1;
            const isFlagged = flagged.has(item.index);
            return (
              <div
                key={item.key}
                ref={virtualizer.measureElement}
                data-index={item.index}
                data-testid="alignment-row"
                role="group"
                tabIndex={-1}
                aria-label={`${number}. çift${isFlagged ? ', kontrol edin' : ''}`}
                className={`${COLUMNS} group/row absolute left-0 top-0 w-full border-b border-line-subtle px-1 py-1.5 hover:bg-subtle ${
                  isFlagged ? 'bg-warning-soft' : ''
                }`}
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <span className="flex items-start gap-1 pt-1 text-meta tabular-nums text-fg-muted">
                  {number}
                  {isFlagged && (
                    <span
                      title={
                        isCompletePair(row)
                          ? 'Uzunluklar ya da sayılar uyuşmuyor'
                          : 'Bir taraf boş: bu satır kaydedilmez'
                      }
                    >
                      <AlertTriangle
                        className="h-3.5 w-3.5 text-warning-icon"
                        aria-hidden="true"
                      />
                    </span>
                  )}
                </span>
                {SIDES.map(({ side, label }) => {
                  const text = row[side];
                  return (
                    <div key={side} className="min-w-0 px-2">
                      <p
                        lang={getLangIso(side === 'source' ? sourceLang : targetLang)}
                        dir={textDir(side === 'source' ? sourceLang : targetLang)}
                        className="break-words text-body text-fg"
                      >
                        {text || <span className="text-fg-muted">(boş)</span>}
                      </p>
                      {onEdit && (
                        <div className="ui-transition flex h-6 items-center gap-0.5 opacity-0 focus-within:opacity-100 group-hover/row:opacity-100">
                          <button
                            type="button"
                            disabled={Boolean(text) && item.index === 0}
                            onClick={() =>
                              onEdit({ type: 'shift-up', index: item.index, side })
                            }
                            aria-label={`${label} ${number}: yukarı kaydır`}
                            title={
                              text
                                ? 'Üst satıra ekle, altındakileri yukarı kaydır'
                                : 'Boşluğu kapat, altındakileri yukarı kaydır'
                            }
                            className="hm-btn hm-btn-icon hm-btn-sm"
                          >
                            <ArrowUp aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={!text}
                            onClick={() =>
                              onEdit({ type: 'shift-down', index: item.index, side })
                            }
                            aria-label={`${label} ${number}: aşağı kaydır`}
                            title="Buraya boşluk bırak, bunu ve altındakileri aşağı kaydır"
                            className="hm-btn hm-btn-icon hm-btn-sm"
                          >
                            <ArrowDown aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={splitPoint(text) === null}
                            onClick={() =>
                              onEdit({ type: 'split', index: item.index, side })
                            }
                            aria-label={`${label} ${number}: böl`}
                            title="İkiye böl, ikinci yarıyı alt satıra kaydır"
                            className="hm-btn hm-btn-icon hm-btn-sm"
                          >
                            <Scissors aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {onEdit && (
                  <div className="ui-transition flex items-start justify-end gap-0.5 opacity-0 focus-within:opacity-100 group-hover/row:opacity-100">
                    <button
                      type="button"
                      disabled={item.index === rows.length - 1}
                      onClick={() => onEdit({ type: 'merge', index: item.index })}
                      aria-label={`${number}. çifti alttakiyle birleştir`}
                      title="Alttaki çiftle birleştir"
                      className="hm-btn hm-btn-icon hm-btn-sm"
                    >
                      <FoldVertical aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEdit({ type: 'remove', index: item.index })}
                      aria-label={`${number}. çifti çıkar`}
                      title="Çifti çıkar"
                      className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
