/** The one "chosen" look: a green tint with aqua ink at night and dark ink in Daylight. */
export const CHOSEN = 'bg-bg-chosen text-text-chosen';

/** The track of a segmented control. Its line is drawn inside, so the control stays 44px high. */
export const SEGMENT_TRACK = 'relative isolate rounded-full ring-1 ring-inset ring-border-edge';

/** The sliding mark. */
export const SEGMENT_THUMB = 'glide-thumb bg-bg-chosen';

/** One part of a segmented control. Only `scale` moves, so a part that lights before its slow work never freezes halfway. */
export const SEGMENT =
  'inline-flex items-center justify-center gap-1.5 min-h-11 rounded-full text-sm font-semibold no-underline cursor-pointer transition-[scale] duration-(--duration-med) motion-reduce:!transition-none ease-(--ease-out) press-scale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

export const SEGMENT_REST = 'text-text-secondary hover:text-text-primary';
