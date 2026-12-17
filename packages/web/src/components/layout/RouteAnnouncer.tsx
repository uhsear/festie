import { useEffect, useRef, useState } from 'react';
import { useLocation } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores';
import { INBOX_COPY } from '@festie/shared/constants';

const ROUTE_TITLES: Record<string, { page: string; festival: boolean }> = {
  '/': { page: 'Schedule', festival: true },
  '/cards': { page: 'Schedule', festival: true },
  '/timeline': { page: 'Timeline', festival: true },
  '/grid': { page: 'Grid', festival: true },
  '/picks': { page: 'My picks', festival: true },
  '/crew': { page: 'Crew', festival: true },
  '/crew-plan': { page: 'Crew plan', festival: true },
  '/compare': { page: 'Compare schedules', festival: true },
  '/festival-mode': { page: 'Now & Next', festival: true },
  '/wrap': { page: 'Wrap', festival: true },
  '/account': { page: 'Account', festival: false },
  '/me': { page: 'Account', festival: false },
  '/admin': { page: 'Admin', festival: false },
  '/manage': { page: 'Manage festivals', festival: false },
  '/map': { page: 'Map', festival: true },
  '/rate': { page: 'Rate sets', festival: true },
  '/caught': { page: 'What you caught', festival: true },
  '/inbox': { page: INBOX_COPY.title, festival: false },
  '/friend-picks': { page: 'Friend picks', festival: true },
  '/p': { page: 'Shared picks', festival: false },
  '/signup/finish': { page: 'Finish sign-up', festival: false },
  '/reset-password': { page: 'Reset password', festival: false },
  '/verify-email': { page: 'Confirm email', festival: false },
  '/login': { page: 'Sign in', festival: false },
  '/login/discord': { page: 'Sign in with Discord', festival: false },
  '/discord/signin': { page: 'Sign in with Discord', festival: false },
  '/discord/link': { page: 'Link Discord', festival: false },
  '/register': { page: 'Create account', festival: false },
  '/forgot-password': { page: 'Forgot password', festival: false },
};

// These routes set their own title once their data loads (owner name, festival), so the announcer must not overwrite it.
const OWN_TITLE_PATHS = new Set(['/p', '/friend-picks']);

export function routeTitle(pathname: string): { page: string; festival: boolean } {
  if (pathname.startsWith('/set/')) return { page: 'Set', festival: true };
  return ROUTE_TITLES[pathname] ?? { page: 'Page not found', festival: false };
}

/** Sets the tab title per route and announces route changes to screen readers. Focus moves in router.tsx (onResolved), not here. */
export default function RouteAnnouncer() {
  const { pathname } = useLocation();
  const festivalName = useFestivalStore((s) => s.currentFestival?.name);
  const [message, setMessage] = useState('');
  const firstRun = useRef(true);

  useEffect(() => {
    if (OWN_TITLE_PATHS.has(pathname)) return;
    const { page, festival } = routeTitle(pathname);
    document.title = festival && festivalName ? `${page} · ${festivalName} · Festie` : `${page} · Festie`;
  }, [pathname, festivalName]);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const { page, festival } = routeTitle(pathname);
    const text = festival && festivalName ? `${page}, ${festivalName}` : page;
    // Clear first: an identical string (/cards then /) would not change the DOM, so nothing would be read.
    setMessage('');
    const raf = requestAnimationFrame(() => setMessage(text));
    return () => cancelAnimationFrame(raf);
  }, [pathname, festivalName]);

  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
