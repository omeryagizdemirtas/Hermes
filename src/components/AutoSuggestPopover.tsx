import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AutoSuggestItem,
} from '../utils/autoSuggest';
import type { CaretViewportCoords } from '../utils/caretCoords';

interface AutoSuggestPopoverProps {
  items: AutoSuggestItem[];
  activeIndex: number;
  coords: CaretViewportCoords | null;
  onSelect: (item: AutoSuggestItem) => void;
  onHoverIndex: (index: number) => void;
  onDismiss: () => void;
}

const POPOVER_GAP = 6;
const VIEWPORT_MARGIN = 12;

export function AutoSuggestPopover({
  items,
  activeIndex,
  coords,
  onSelect,
  onHoverIndex,
  onDismiss,
}: AutoSuggestPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Measure actual popover size and clamp / flip cleanly within viewport bounds
  useLayoutEffect(() => {
    if (!coords || items.length === 0) {
      setPos(null);
      return;
    }

    const el = popoverRef.current;
    const width = el?.offsetWidth || 288;
    const height = el?.offsetHeight || Math.min(280, items.length * 36 + 32);

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = coords.left;
    if (left + width > vw - VIEWPORT_MARGIN) {
      left = vw - width - VIEWPORT_MARGIN;
    }
    left = Math.max(VIEWPORT_MARGIN, left);

    const spaceBelow = vh - coords.bottom - POPOVER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = coords.top - POPOVER_GAP - VIEWPORT_MARGIN;

    let top: number;
    if (spaceBelow < height && spaceAbove >= Math.min(height, spaceBelow + 24)) {
      // Flip above the caret when near the bottom edge
      top = Math.max(VIEWPORT_MARGIN, coords.top - height - POPOVER_GAP);
    } else {
      top = Math.min(coords.bottom + POPOVER_GAP, vh - height - VIEWPORT_MARGIN);
      top = Math.max(VIEWPORT_MARGIN, top);
    }

    setPos({ left, top });
  }, [coords, items.length]);

  // Keep keyboard-selected row visible if list scrolls
  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  // Close popover if user clicks outside or scrolls the page
  useEffect(() => {
    if (!coords || items.length === 0) return;

    const handleScroll = (e: Event) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      onDismiss();
    };
    const handleResize = () => onDismiss();

    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [coords, items.length, onDismiss]);

  if (!coords || items.length === 0) return null;

  const safeIndex = Math.max(0, Math.min(activeIndex, items.length - 1));
  const styleLeft = pos ? pos.left : Math.max(VIEWPORT_MARGIN, coords.left);
  const styleTop = pos ? pos.top : coords.bottom + POPOVER_GAP;

  return createPortal(
    <div
      ref={popoverRef}
      role="listbox"
      aria-label="Otomatik tamamlama önerileri"
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left: `${styleLeft}px`,
        top: `${styleTop}px`,
      }}
      className="hm-menu z-[70] w-72 max-w-[calc(100vw-24px)]"
    >
      <div className="max-h-60 overflow-y-auto">
        {items.map((item, idx) => {
          const isActive = idx === safeIndex;
          const highlightLen = Math.min(item.matchLength, item.text.length);
          const matchedPart =
            highlightLen > 0 ? item.text.slice(0, highlightLen) : '';
          const restPart =
            highlightLen > 0 ? item.text.slice(highlightLen) : item.text;
          const isMono =
            item.category === 'tag' ||
            item.category === 'number' ||
            item.category === 'link';

          return (
            <button
              key={item.id}
              ref={isActive ? activeItemRef : null}
              type="button"
              role="option"
              aria-selected={isActive}
              onMouseDown={(e) => {
                // Keep focus inside textarea and insert immediately without blur race
                e.preventDefault();
                e.stopPropagation();
                onSelect(item);
              }}
              onMouseEnter={() => onHoverIndex(idx)}
              className={`hm-menu-item justify-between ${
                isActive ? 'bg-accent-soft hover:bg-accent-soft' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-ui leading-snug ${
                    isMono ? 'font-mono' : 'font-medium'
                  }`}
                >
                  {matchedPart && (
                    <span className="font-semibold text-accent-fg">
                      {matchedPart}
                    </span>
                  )}
                  <span>{restPart}</span>
                </div>
                {item.sourceHint && (
                  <div className="truncate text-meta leading-tight text-fg-muted">
                    {item.sourceHint}
                  </div>
                )}
              </div>

              <span className="shrink-0 text-meta text-fg-muted">
                {item.badgeLabel}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-1 border-t border-line-subtle px-2 pb-0.5 pt-1.5 text-micro text-fg-muted">
        ↑↓ gezin · Tab veya Enter ekler · Esc kapatır
      </div>
    </div>,
    document.body
  );
}
