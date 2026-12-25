import React, { useLayoutEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useScrollFade } from '../../hooks/useScrollFade';
import { revealInRow } from '../../lib/revealInRow';
import { cn } from '../../lib/utils';

/** The chosen state of the three kinds of ChoiceChip. */
const CHOSEN_CHIP = '[aria-pressed="true"], [aria-checked="true"], [aria-current="page"]';

interface ScrollRowProps {
  /** The group's accessible name. */
  label: string;
  /** Classes for the outer wrapper, which owns layout (order, width, flex). */
  className?: string;
  /** Classes for the scroller, which carries role="group". */
  trackClassName?: string;
  /** Change it to scroll the chosen chip fully into view. */
  selectedKey?: string | number;
  children: React.ReactNode;
}

/**
 * A horizontal chip row that scrolls when its chips do not fit, with an edge fade and a
 * chevron on each side that has hidden chips. Both cues update as the row scrolls.
 */
export default function ScrollRow({ label, className, trackClassName, selectedKey, children }: ScrollRowProps) {
  const { ref, el, canScrollLeft, canScrollRight } = useScrollFade<HTMLDivElement>();
  // Flips only when the row starts or stops overflowing (first layout, a folded panel opening, a resize), never on a user scroll.
  const overflows = canScrollLeft || canScrollRight;

  useLayoutEffect(() => {
    if (el && selectedKey !== undefined) revealInRow(el, el.querySelector<HTMLElement>(CHOSEN_CHIP));
  }, [el, selectedKey, overflows]);

  const chevron = 'pointer-events-none absolute top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary';
  return (
    <div className={cn('scroll-row relative min-w-0', canScrollLeft && 'fade-left', canScrollRight && 'fade-right', className)}>
      <div
        ref={ref}
        role="group"
        aria-label={label}
        className={cn('scroll-row-track hover-scroll overflow-x-auto scrollbar-hide', trackClassName)}
      >
        {children}
      </div>
      {canScrollLeft && <ChevronLeft aria-hidden="true" data-testid="scroll-more-left" className={cn(chevron, 'left-0')} />}
      {canScrollRight && <ChevronRight aria-hidden="true" data-testid="scroll-more-right" className={cn(chevron, 'right-0')} />}
    </div>
  );
}
