import { CHOSEN } from './choiceLook';

// Apart from choiceLook, which the first page loads: no chip stands there.

/** A loose chip: the same tint, with an aqua line because no track holds it. Switched off, only a chosen one keeps a line. */
export const CHIP =
  'inline-flex shrink-0 items-center justify-center gap-2 min-h-11 max-w-full px-3.5 py-1 max-[359px]:px-3 rounded-full border text-sm font-semibold no-underline cursor-pointer transition-[color,background-color,border-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

export const CHIP_CHOSEN = `${CHOSEN} border-accent-aqua disabled:border-current`;

export const CHIP_REST = 'border-border-edge disabled:border-transparent text-text-primary hover:bg-[var(--color-overlay-3)]';
