import { parseSharedPicksRef } from './sharedPicks';

const OWN_LINK = /^(?:https:\/\/festie\.us|festie:\/\/)\/*/i;

/**
 * Rewrite a web-only public path to the mobile screen that shows the same thing.
 * `/s/<token>` and `/s/u/<name>` are the server-rendered shared-picks pages, so they
 * open friend-picks; `/compare` is the web crew compare, which mobile calls
 * `/crew-compare`. Returns null for any other link, so the caller keeps it as is.
 * `/f/<slug>` and `/discord/<action>` pass through unchanged (null): expo-router opens `app/f/[slug]`
 * and `app/discord/[action]` directly.
 */
export function rewriteWebPathForApp(raw: string): string | null {
  if (raw.length > 2048) return null;
  const own = OWN_LINK.exec(raw);
  if (!own) return null;
  const rest = '/' + raw.slice(own[0].length);
  const cut = rest.search(/[?#]/);
  const pathname = cut < 0 ? rest : rest.slice(0, cut);
  const query = cut < 0 ? '' : rest.slice(cut);
  const parts = pathname.replace(/\/+$/, '').split('/').slice(1);
  if (parts[0] === 'compare' && parts.length === 1) return `/crew-compare${query}`;
  if (parts[0] !== 's') return null;
  const [, first = '', second = ''] = parts;
  const isVanity = first === 'u' && parts.length === 3;
  if (!isVanity && parts.length !== 2) return null;
  let ref: string | null;
  try {
    ref = parseSharedPicksRef(isVanity ? `u/${decodeURIComponent(second)}` : decodeURIComponent(first));
  } catch {
    return null;
  }
  return ref ? `/friend-picks?from=${encodeURIComponent(ref)}` : null;
}

const LINK_VIEW_TO_SCHEDULE = new Map<string, 'cards' | 'timeline'>([
  ['lineup', 'cards'],
  ['times', 'timeline'],
]);

/** Maps the `?view=` of a festival link to the schedule tab's view; anything else gives undefined. */
export function scheduleViewForLink(view: string | undefined): 'cards' | 'timeline' | undefined {
  return view === undefined ? undefined : LINK_VIEW_TO_SCHEDULE.get(view);
}

/** Finds a festival by slug in the lists in order. */
export function findFestivalBySlug<T extends { slug?: string | null }>(lists: readonly (readonly T[])[], slug: string): T | undefined {
  if (!slug) return undefined;
  for (const list of lists) {
    const hit = list.find((f) => f.slug === slug);
    if (hit) return hit;
  }
  return undefined;
}
