import React from 'react';
import { FESTIE_ICON_VIEWBOX, festieIconParts } from '@festie/shared/brand/icons';
import { cn } from '../../lib/utils';

interface ClashHatchProps {
  className?: string;
  style?: React.CSSProperties;
}

/**
 * A diagonal-striped bar in the clash colour (2 px stripe, 3 px clear), for places where its size shows the
 * overlap. Callers size and place it; pair it with the minutes numeral. Decorative, so the clash text carries
 * the meaning.
 */
export default function ClashHatch({ className, style }: ClashHatchProps) {
  return (
    <span
      data-clash-hatch
      className={cn(
        'inline-block shrink-0 pointer-events-none [background:repeating-linear-gradient(135deg,var(--color-clash)_0_2px,transparent_2px_5px)]',
        className,
      )}
      style={style}
      aria-hidden="true"
    />
  );
}

/** The clash mark for chips, headings and lines: the same stripes as three whole bars. Decorative. */
export function ClashMark() {
  return (
    <svg
      data-clash-hatch
      className="w-4 h-4 shrink-0 pointer-events-none"
      width="24"
      height="24"
      viewBox={FESTIE_ICON_VIEWBOX}
      fill="none"
      stroke="var(--color-clash)"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {festieIconParts('clash').map((part) => (
        <path key={part.d} {...part} />
      ))}
    </svg>
  );
}
