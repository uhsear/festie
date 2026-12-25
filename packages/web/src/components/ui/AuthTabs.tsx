import { Link } from '@tanstack/react-router';
import { AUTH_COPY } from '@festie/shared/constants';
import { cn } from '../../lib/utils';
import { CHOSEN, SEGMENT, SEGMENT_REST, SEGMENT_TRACK } from './choiceLook';

interface AuthTabsProps {
  /** Which auth screen is active — its segment renders as a non-navigating current tab. */
  active: 'login' | 'register';
}

const TABS = [
  { key: 'login', label: AUTH_COPY.signIn, to: '/login' },
  { key: 'register', label: AUTH_COPY.createAccount, to: '/register' },
] as const;

/**
 * Shared auth-method tab strip for the login/register screens, drawn as the same
 * segmented control as ScheduleViewSwitcher. The active segment is a
 * current-page button; the inactive one is a router Link so the auth method swaps in one hop.
 */
export default function AuthTabs({ active }: AuthTabsProps) {
  return (
    <nav className={cn(SEGMENT_TRACK, 'z-[1] flex mb-6 w-full max-w-[360px]')} aria-label="Authentication method">
      {TABS.map((tab) => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            to={tab.to}
            search={true}
            aria-current={isActive ? 'page' : undefined}
            className={cn('flex-1 px-3 text-center', SEGMENT, isActive ? cn(CHOSEN, 'cursor-default active:scale-none') : SEGMENT_REST)}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
