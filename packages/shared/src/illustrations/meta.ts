// Metadata only: no svgs import, so the web first-paint chunk can use it without the art. See index.ts.

/**
 * Empty and error art. `emptyList` is an Open Peeps figure (CC0); the rest are trails
 * drawn from the Festie mark's geometry.
 */
export type IllustrationName =
  | 'emptyList'
  | 'offline'
  | 'loadError'
  | 'notFound';

/**
 * The accent token each art uses for its one coloured part: amber for held or offline, aqua only where
 * the user can act, null for single-ink art. Read the colour from `tokens.accent[...]`.
 */
export const illustrationAccent: Record<IllustrationName, 'amber' | 'aqua' | null> = {
  emptyList: null,
  offline: 'amber',
  loadError: 'aqua',
  notFound: 'aqua',
};

/** The one illustration slot, in px. Web and mobile both draw into it. */
export const illustrationSlot = { width: 160, height: 112 } as const;
