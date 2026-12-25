/** The one "chosen" look: a green tint with aqua ink at night and dark ink in Daylight. */
export const CHOSEN = 'bg-bg-chosen text-text-chosen';

/** The track of a segmented control. Its line is drawn inside, so the control stays 44px high. */
export const SEGMENT_TRACK = 'relative isolate rounded-full ring-1 ring-inset ring-border-edge';

/** The sliding mark. `!` because the .glide-thumb rule in components.css sets the shorter time of a colour change. */
export const SEGMENT_THUMB = 'glide-thumb bg-bg-chosen duration-(--duration-slow)!';

/** One part of a segmented control. Only `scale` moves, so a part that lights before its slow work never freezes halfway. */
export const SEGMENT =
  'inline-flex items-center justify-center gap-1.5 min-h-11 rounded-full text-sm font-semibold no-underline cursor-pointer transition-[scale] duration-(--duration-med) motion-reduce:!transition-none ease-(--ease-out) press-scale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

export const SEGMENT_REST = 'text-text-secondary hover:text-text-primary';

/** A loose chip: the same tint, with an aqua line because no track holds it. Switched off, only a chosen one keeps a line. */
export const CHIP =
  'inline-flex shrink-0 items-center justify-center gap-2 min-h-11 max-w-full px-3.5 py-1 max-[359px]:px-3 rounded-full border text-sm font-semibold no-underline cursor-pointer transition-[color,background-color,border-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

export const CHIP_CHOSEN = `${CHOSEN} border-accent-aqua disabled:border-current forced-colors:border-[Highlight] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]`;

export const CHIP_REST = 'border-border-edge disabled:border-transparent text-text-primary hover:bg-[var(--color-overlay-3)]';
