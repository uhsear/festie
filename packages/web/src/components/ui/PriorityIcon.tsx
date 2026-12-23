import type { LucideIcon } from 'lucide-react';
import { Star, Heart, Circle } from 'lucide-react';
import type { Priority } from '@festie/shared/types';
import { PRIORITY_SYMBOLS, type PrioritySymbolKey } from '@festie/shared/constants';

const ICONS: Record<PrioritySymbolKey, LucideIcon> = { star: Star, heart: Heart, circle: Circle };

/** Ink per priority for a word or glyph on a normal surface. Not for filled chips. */
export const PRIORITY_COLOR: Record<Priority, string> = {
  must: 'var(--color-priority-must)',
  'want-to-see': 'var(--color-priority-want)',
  maybe: 'var(--color-priority-maybe)',
};

export function priorityLucide(priority: Priority): LucideIcon {
  return ICONS[(PRIORITY_SYMBOLS[priority] ?? PRIORITY_SYMBOLS['want-to-see']).icon];
}

interface PriorityIconProps {
  priority: Priority;
  className?: string;
  /** Fill the glyph (active state). */
  filled?: boolean;
}

/** The single priority glyph for web: icon from the shared symbol set, decorative (pair it with a label). */
export default function PriorityIcon({ priority, className = 'w-4 h-4', filled = false }: PriorityIconProps) {
  const Icon = priorityLucide(priority);
  return <Icon className={className} fill={filled ? 'currentColor' : 'none'} aria-hidden="true" />;
}
