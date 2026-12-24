import { PRIORITY_OPTIONS, PRIORITY_SYMBOLS, type PrioritySymbolKey } from '@festie/shared/constants';
import type { Priority } from '@festie/shared/types';

// Drawings for the shared priority symbol keys. Same mark as web.
const MARK: Record<PrioritySymbolKey, 'must' | 'want' | 'maybe'> = { star: 'must', heart: 'want', circle: 'maybe' };

export function priorityMarkName(priority: Priority): 'must' | 'want' | 'maybe' {
  return MARK[PRIORITY_SYMBOLS[priority].icon];
}

/** Priority controls in display order: value, full label and short label. */
export const PRIORITY_BUTTONS: readonly { value: Priority; label: string; short: string }[] =
  PRIORITY_OPTIONS.map(({ value }) => ({
    value,
    label: PRIORITY_SYMBOLS[value].label,
    short: PRIORITY_SYMBOLS[value].short,
  }));
