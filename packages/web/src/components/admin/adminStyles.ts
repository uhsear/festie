import { buttonClasses } from '../ui/Button';
import { inputBase, inputCompact } from '../../lib/styles';

// These names stay until the last page that uses them has moved to the parts in components/ui. Until then they draw the same look.

// inputBase draws the 3:1 outline too. It is named here because a field of this file must never lose it.
export const INPUT_CLASS = `min-w-0 border-border-input ${inputBase}`;

export const COMPACT_INPUT_CLASS = `min-w-0 ${inputCompact}`;
export const SEARCH_INPUT_CLASS = INPUT_CLASS;

// Surface only: each caller adds its own padding.
export const PANEL_CLASS = 'bg-bg-card border border-border-edge rounded-xl';

export const smallButton = buttonClasses({
  variant: 'ghost',
  size: 'sm',
  className: 'bg-[var(--color-overlay-5)] text-text-primary hover:bg-text-primary/16',
});
