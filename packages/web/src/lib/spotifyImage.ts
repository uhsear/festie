/**
 * Artist photos are stored as Spotify's 640 px `ab6761610000e5eb` image. Every Festie surface that shows one
 * draws it at 80 px or less, so those surfaces ask for a smaller variant (about a tenth of the bytes): the
 * 160 px `ab6761610000f178` up to 40 css px, and the 320 px `ab67616100005174` above that. A 3x phone draws a
 * 56 css px photo on 168 device px, which the 160 px variant would upscale. Anything else (album art, user
 * avatars, other hosts) comes back unchanged. Prefetch and render use this one function so both hit one cache
 * key. packages/web/src/lib and packages/mobile/lib each keep a copy: festie-shared is at its size budget.
 */
const SPOTIFY_160 = 'f178';
const SPOTIFY_320 = '5174';
/** Largest render size (css px) that still looks sharp on the 160 px variant at 3x. */
const MAX_160_CSS_PX = 40;

export function spotifySmallImage(url: string, cssPx?: number): string;
export function spotifySmallImage(url: string | null | undefined, cssPx?: number): string | undefined;
export function spotifySmallImage(url: string | null | undefined, cssPx = 0): string | undefined {
  const variant = cssPx > MAX_160_CSS_PX ? SPOTIFY_320 : SPOTIFY_160;
  return url?.replace(/^(https:\/\/i\.scdn\.co\/image\/ab6761610000)e5eb/, `$1${variant}`);
}

/** `DownloadDeps.prefetchImage` for the offline download: warms each variant that the screens render. */
export async function prefetchSmallImage(url: string): Promise<void> {
  if (typeof fetch !== 'function') return;
  // The Avatar sites use the 160 px variant; the set detail header (56 px and up) uses the 320 px one.
  const variants = new Set([spotifySmallImage(url), spotifySmallImage(url, MAX_160_CSS_PX + 1)]);
  await Promise.all([...variants].map((u) => fetch(u, { mode: 'no-cors' })));
}
