import * as svgs from './svgs';
import type { IllustrationName } from './meta';

export { illustrationAccent, illustrationSlot, type IllustrationName } from './meta';

/** The SVG with `currentColor` set to `color` and the accent part set to `accent` (default: `color`). */
export function illustrationSvg(name: IllustrationName, color: string, accent: string = color): string {
  return svgs[name].replaceAll('currentColor', color).replaceAll('currentAccent', accent);
}

/** An `<img src>`-ready data URI. The web CSP already allows `data:` images. */
export function illustrationDataUri(name: IllustrationName, color: string, accent: string = color): string {
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(illustrationSvg(name, color, accent));
}
