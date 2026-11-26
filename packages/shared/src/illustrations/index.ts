import * as svgs from './svgs';

/**
 * Empty and error art. `noPicks`, `noCrew` and `emptyList` are Open Peeps figures (CC0); the rest are
 * trails drawn from the Festie mark's geometry.
 */
export type IllustrationName =
  | 'noPicks'
  | 'noCrew'
  | 'emptyList'
  | 'offline'
  | 'loadError'
  | 'notFound'
  | 'emptyInbox'
  | 'emptyPicks'
  | 'emptyCrew';

/**
 * The accent token each art uses for its one coloured part: amber for held or offline, aqua only where
 * the user can act, null for single-ink art. Read the colour from `tokens.accent[...]`.
 */
export const illustrationAccent: Record<IllustrationName, 'amber' | 'aqua' | null> = {
  noPicks: null,
  noCrew: null,
  emptyList: null,
  offline: 'amber',
  loadError: 'aqua',
  notFound: 'aqua',
  emptyInbox: null,
  emptyPicks: 'aqua',
  emptyCrew: 'aqua',
};

/** The one illustration slot, in px. Web and mobile both draw into it. */
export const illustrationSlot = { width: 160, height: 112 } as const;

/** The SVG with `currentColor` set to `color` and the accent part set to `accent` (default: `color`). */
export function illustrationSvg(name: IllustrationName, color: string, accent: string = color): string {
  return svgs[name].replaceAll('currentColor', color).replaceAll('currentAccent', accent);
}

/** An `<img src>`-ready data URI. The web CSP already allows `data:` images. */
export function illustrationDataUri(name: IllustrationName, color: string, accent: string = color): string {
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(illustrationSvg(name, color, accent));
}
