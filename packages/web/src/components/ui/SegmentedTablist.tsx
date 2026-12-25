import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useGlide } from '@/hooks/useGlide';
import { useHaptics } from '@/hooks/useHaptics';
import { useRovingTabs } from '@/hooks/useRovingTabs';
import { useScrollFade } from '@/hooks/useScrollFade';
import { revealInRow } from '@/lib/revealInRow';
import { cn } from '@/lib/utils';
import { CHIP, CHIP_CHOSEN, CHIP_REST } from './chipLook';
import { CHOSEN, SEGMENT, SEGMENT_REST, SEGMENT_THUMB, SEGMENT_TRACK } from './choiceLook';

interface SegmentedTablistProps<T extends string> {
  label: string;
  options: readonly { value: T; label: ReactNode }[];
  /** null while there is no answer yet: no part is chosen and no mark shows. */
  value: T | null;
  onChange: (value: T) => void;
  /** Id of the controlled panel. Each tab gets the id `${panelId}-tab-${value}` for the panel's aria-labelledby. */
  panelId: string;
  /** Takes the full width. When the words do not fit beside each other, the parts become chips that wrap. */
  wrap?: boolean;
  /** Takes the full width. When the parts do not fit, the track scrolls sideways and keeps the chosen part in view. */
  slide?: boolean;
  /** Container layout and surface classes. */
  className?: string;
  /** Per-tab layout classes. */
  tabClassName?: string;
}

/** The least room between two words. With less, two parts read as one sentence. */
const WORD_GAP = 8;

/** False when the words of a full-width track need more room than it has: large text, or a narrow phone. */
function useWordsFit(ref: RefObject<HTMLElement | null>, on: boolean) {
  const [fit, setFit] = useState(true);
  // On every render, because a label can change its words.
  useLayoutEffect(() => {
    const track = ref.current;
    if (!on || !track) return;
    const words = Array.from(track.querySelectorAll<HTMLElement>('[data-word]'));
    const check = () => {
      const need = words.reduce((sum, word) => sum + word.offsetWidth + WORD_GAP, 0);
      // A hidden track has no width and says nothing about the fit.
      if (track.clientWidth > 0) setFit(need <= track.clientWidth);
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(check);
    for (const el of [track, ...words]) observer.observe(el);
    return () => observer.disconnect();
  });
  return fit || !on;
}

export default function SegmentedTablist<T extends string>({
  label,
  options,
  value,
  onChange,
  panelId,
  wrap = false,
  slide = false,
  className,
  tabClassName,
}: SegmentedTablistProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  useRovingTabs(ref);
  useGlide(ref, value);
  const { select } = useHaptics();
  const chips = !useWordsFit(ref, wrap);
  const { ref: rowRef, el: row, canScrollLeft, canScrollRight } = useScrollFade<HTMLDivElement>();
  const overflows = canScrollLeft || canScrollRight;
  useLayoutEffect(() => {
    if (row) revealInRow(row, row.querySelector<HTMLElement>('[aria-selected="true"]'));
  }, [row, value, overflows]);

  const list = (
    <div
      ref={ref}
      role="tablist"
      aria-label={label}
      className={cn(
        wrap && 'flex w-full',
        slide ? 'relative isolate flex w-max min-w-full' : className,
        !slide && (chips ? 'flex-wrap gap-2' : SEGMENT_TRACK),
      )}
    >
      {!chips && <span className={SEGMENT_THUMB} aria-hidden="true" />}
      {options.map((o) => {
        const chosen = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            id={`${panelId}-tab-${o.value}`}
            aria-selected={chosen}
            aria-controls={panelId}
            // Not on a chip: the glide rule clears the fill of a marked part, and a chip has no thumb behind it.
            data-glide-on={chosen && !chips ? '' : undefined}
            onClick={() => {
              if (!chosen) select();
              onChange(o.value);
            }}
            // After tabClassName: a caller sets the layout of a part, never its look.
            // The inset ring comes after SEGMENT, which has an outer one: a track that scrolls would cut that.
            className={
              chips
                ? cn(CHIP, chosen ? CHIP_CHOSEN : CHIP_REST)
                : cn(
                    wrap ? 'flex-auto px-1' : 'px-3.5',
                    slide && 'flex-auto',
                    tabClassName,
                    SEGMENT,
                    slide && 'focus-visible:-outline-offset-2',
                    chosen ? CHOSEN : SEGMENT_REST,
                  )
            }
          >
            {wrap ? (
              <span data-word="" className="inline-flex items-center gap-1.5 whitespace-nowrap">
                {o.label}
              </span>
            ) : (
              o.label
            )}
          </button>
        );
      })}
    </div>
  );

  if (!slide) return list;
  return (
    <div className={cn('scroll-row min-w-0', SEGMENT_TRACK, canScrollLeft && 'fade-left', canScrollRight && 'fade-right', className)}>
      <div ref={rowRef} className="scroll-row-track scrollbar-hide overflow-x-auto rounded-full whitespace-nowrap">
        {list}
      </div>
    </div>
  );
}
