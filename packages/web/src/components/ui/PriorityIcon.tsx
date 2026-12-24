import { FESTIE_ICON_VIEWBOX, festieIconParts } from '@festie/shared/brand/icons';
import type { Priority } from '@festie/shared/types';
import { PRIORITY_SYMBOLS, type PrioritySymbolKey } from '@festie/shared/constants';

const MARKS: Record<PrioritySymbolKey, 'must' | 'want' | 'maybe'> = { star: 'must', heart: 'want', circle: 'maybe' };

/** Ink per priority for a word or glyph on a normal surface. Not for filled chips. */
export const PRIORITY_COLOR: Record<Priority, string> = {
  must: 'var(--color-priority-must)',
  'want-to-see': 'var(--color-priority-want)',
  maybe: 'var(--color-priority-maybe)',
};

interface PriorityIconProps {
  priority: Priority;
  className?: string;
  /** Solid means this is your pick. Outline means you can pick it. */
  filled?: boolean;
}

/** The single priority mark for web, the same drawing as the phone: decorative (pair it with a label). */
export default function PriorityIcon({ priority, className = 'w-4 h-4', filled = false }: PriorityIconProps) {
  const mark = MARKS[(PRIORITY_SYMBOLS[priority] ?? PRIORITY_SYMBOLS['want-to-see']).icon];
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox={FESTIE_ICON_VIEWBOX}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ strokeWidth: 'var(--icon-stroke, 1.75)' }}
      data-mark={mark}
      aria-hidden="true"
    >
      {festieIconParts(mark).map((part) => (
        <path key={part.d} d={part.d} />
      ))}
    </svg>
  );
}
