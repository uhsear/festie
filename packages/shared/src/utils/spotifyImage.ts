/**
 * Artist photos are stored as Spotify's 320 px `ab6761610000e5eb` image. Every Festie surface that shows one
 * draws it at 80 px or less, so those surfaces ask for the 160 px `ab6761610000f178` variant (about a tenth of
 * the bytes). Anything else (album art, user avatars, other hosts) comes back unchanged. Use the same
 * function wherever an image is prefetched and wherever it renders, so both hit one cache key.
 */
export function spotifySmallImage(url: string): string;
export function spotifySmallImage(url: string | null | undefined): string | undefined;
export function spotifySmallImage(url: string | null | undefined): string | undefined {
  return url?.replace(/^(https:\/\/i\.scdn\.co\/image\/ab6761610000)e5eb/, '$1f178');
}
