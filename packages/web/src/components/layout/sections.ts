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

export function activeSection(pathname: string): AppSectionKey | null {
  const path = pathname.startsWith('/set/') ? '/set' : pathname;
  const hit = (Object.keys(SECTION_PATHS) as AppSectionKey[]).find((key) => SECTION_PATHS[key].includes(path));
  return hit ?? null;
}
