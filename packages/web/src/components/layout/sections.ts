import type { AppSectionKey } from '@festie/shared/utils';

export const SECTION_HREF: Record<AppSectionKey, string> = {
  lineup: '/cards',
  myPlan: '/picks',
  crew: '/crew',
  map: '/map',
  more: '/account',
};

const SECTION_PATHS: Record<AppSectionKey, readonly string[]> = {
  lineup: ['/', '/cards', '/timeline', '/grid', '/festival-mode', '/set'],
  myPlan: ['/picks', '/friend-picks'],
  crew: ['/crew', '/crew-plan', '/compare'],
  map: ['/map'],
  more: ['/account', '/wrap', '/admin', '/inbox', '/rate', '/caught', '/manage'],
};

export const FESTIVAL_MODE_PATH = '/festival-mode';

/**
 * What the sub-header shows per route: every filter, the day tabs, or the festival picker alone. Every screen scoped
 * to one festival carries the picker, so the festival it shows is never a guess. A route that is not listed has no
 * sub-header; /festival-mode is not listed because it gets a title bar instead.
 */
export const SUB_HEADER_MODE: Partial<Record<string, 'full' | 'day' | 'festival'>> = {
  '/': 'full',
  '/cards': 'full',
  '/timeline': 'full',
  '/grid': 'full',
  '/compare': 'day',
  '/wrap': 'festival',
  '/picks': 'festival',
  '/map': 'festival',
  '/caught': 'festival',
  '/rate': 'festival',
  '/crew-plan': 'festival',
};

export function activeSection(pathname: string): AppSectionKey | null {
  const path = pathname.startsWith('/set/') ? '/set' : pathname;
  const hit = (Object.keys(SECTION_PATHS) as AppSectionKey[]).find((key) => SECTION_PATHS[key].includes(path));
  return hit ?? null;
}
