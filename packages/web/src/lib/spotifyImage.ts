/**
 * Artist photos are stored as Spotify's 640 px `ab6761610000e5eb` image. Every Festie surface that shows one
 * draws it at 80 px or less, so those surfaces ask for the 160 px `ab6761610000f178` variant (about a tenth of
 * the bytes). Spotify's 320 px variant is `ab67616100005174`. Anything else (album art, user avatars, other
 * hosts) comes back unchanged. Prefetch and render use this one function so both hit one cache key.
 * packages/web/src/lib and packages/mobile/lib each keep a copy: festie-shared is at its size budget.
 */
export function spotifySmallImage(url: string): string;
export function spotifySmallImage(url: string | null | undefined): string | undefined;
export function spotifySmallImage(url: string | null | undefined): string | undefined {
  return url?.replace(/^(https:\/\/i\.scdn\.co\/image\/ab6761610000)e5eb/, '$1f178');
}

/** `DownloadDeps.prefetchImage` for the offline download: warms the small variant that the screens render. */
export async function prefetchSmallImage(url: string): Promise<void> {
  if (typeof fetch !== 'function') return;
  await fetch(spotifySmallImage(url), { mode: 'no-cors' });
}
