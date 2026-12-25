import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { Bell } from 'lucide-react';
import { useAuthStore, useFestivalStore, useUIStore } from '@festie/shared';
import { useInboxStore, selectInboxUnread } from '@festie/shared/stores/inboxStore';
import { APP_SECTIONS } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useSocketDownCue, SOCKET_DOWN_COPY } from '@festie/shared/hooks/useSocketDownCue';
import { INBOX_COPY, inboxBadgeLabel } from '@festie/shared/constants/inboxCopy';
import BrandWordmark from '../brand/BrandWordmark';
import { cn } from '@/lib/utils';
import UserMenu from './UserMenu';
import FestivalModeToggle from '../features/FestivalModeToggle';
import Button from '../ui/Button';
import DaylightToggle from '../features/DaylightToggle';
import CountBadge from '../ui/CountBadge';
import { crewTabName } from './crewTabName';
import { SECTION_HREF, activeSection } from './sections';
import { useAnswerFirst } from '../../hooks/useAnswerFirst';
import { useLineupHref } from '../../hooks/useLineupHref';
import { useCrewAttention } from '../../hooks/useCrewAttention';
import { useInstallPrompt } from '../../hooks/useInstallPrompt';
import { pressTab } from '../../hooks/useScrollReset';
import { postInstallEvent } from '../../lib/installAnalytics';

// The button only shows at 768px and wider; count it as shown there.
function trackInstallShown() {
  if (window.matchMedia('(min-width: 768px)').matches) postInstallEvent('shown');
}

/** True once the realtime socket should be up but has been down long enough to say so. */
function useHeaderSocketDownCue(): boolean {
  const user = useAuthStore((state) => state.user);
  const inFestival = useFestivalStore((state) => !!state.currentFestivalId && !!state.currentProfile);
  const offline = useUIStore((state) => state.offlineMode);
  const socketUp = useUIStore((state) => state.connected);
  // useSocket only joins with a festival and a profile; offline has its own bar.
  return useSocketDownCue(!!user && inFestival && !offline && !socketUp);
}

export default function Header() {
  const user = useAuthStore((state) => state.user);
  const location = useLocation();
  const crewBadge = useCrewAttention();
  const unread = useInboxStore(selectInboxUnread);
  const unreadLabel = inboxBadgeLabel(unread);

  // Desktop nav tabs: the five shared sections. Guests skip More because the
  // "Sign in" button in the right section already covers it.
  const current = activeSection(location.pathname);
  const navigate = useNavigate();
  const { shown, answerLink } = useAnswerFirst(current);
  const lineupHref = useLineupHref();
  const desktopTabs = APP_SECTIONS.filter((section) => user || section.key !== 'more');

  // Realtime socket cue. Offline is the OfflineBanner's job, so this shows only when
  // the network is up and the live-updates socket has stayed down.
  const socketDown = useHeaderSocketDownCue();

  // Availability mirrors the captured install prompt so the button hides where
  // it would no-op (Firefox/Safari, or after a successful install).
  const [installAvailable, promptInstall] = useInstallPrompt(trackInstallShown);

  return (
    <header
      className={cn(
        'flex items-center justify-between shrink-0',
        'bg-[var(--color-bg-chrome)] backdrop-saturate-[180%] backdrop-blur-[var(--glass-blur-strong)]',
        'border-b border-border',
        'shadow-[0_1px_0_var(--color-overlay-1),0_4px_16px_var(--color-shade-7)]',
        // Above the page: the SOS hold hint opens below the header from lg.
        'z-(--z-dropdown)',
        /* safe-area + responsive padding */
        '[padding:14px_24px]',
        '[padding-top:max(14px,env(safe-area-inset-top))]',
        '[padding-left:max(24px,env(safe-area-inset-left))]',
        '[padding-right:max(24px,env(safe-area-inset-right))]',
        /* desktop: the right section is 56px tall for SOS, so 11px keeps the signed-in bar at 79px */
        'lg:[padding-top:max(11px,env(safe-area-inset-top))] lg:[padding-bottom:11px]',
        /* mobile: tighter padding + gap */
        'max-md:![padding:8px_12px] max-md:![padding-top:max(8px,env(safe-area-inset-top))]',
        'max-md:min-h-0 max-md:gap-4',
        // Pixel spacing, so a large browser font does not grow the buttons over the logo and push the account button off screen.
        'max-md:[--spacing:4px]',
        /* extra-small phones */
        'max-[480px]:![padding:6px_10px]',
        'max-[380px]:![padding:6px_10px] max-[380px]:!gap-[6px]',
        /* short landscape phones: trim the bar so the page keeps its height; the tab rail holds the right inset */
        'short:!py-0.5 rail:[padding-right:24px]',
      )}
    >
      {/* Left section: brand + util strip */}
      <div className={cn('flex items-center gap-3', 'max-md:min-w-0 max-md:overflow-hidden')}>
        <div className={cn('flex flex-col gap-2', 'max-md:gap-0', 'lg:flex-row lg:items-center lg:gap-4')}>
          <div
            className={cn(
              'flex items-center gap-2',
              /* logo link touch target */
              '[&_a]:inline-flex [&_a]:items-center [&_a]:min-h-11 [&_a]:py-1.5',
            )}
          >
            {/* Always mounted so screen readers announce the text when it fills in. */}
            <span role="status" className="flex items-center gap-2">
              {socketDown && (
                <>
                  <span
                    className="w-2 h-2 rounded-full shrink-0 bg-accent-amber shadow-[0_0_8px_var(--color-accent-amber)]"
                    aria-hidden="true"
                  />
                  <span className="type-caption text-accent-amber max-[480px]:sr-only lg:max-[1365px]:sr-only">{SOCKET_DOWN_COPY}</span>
                  {/* Short visible label at phone widths, and from lg to 1365px beside the tabs, so the cue is not colour alone. */}
                  <span className="type-caption text-accent-amber min-[481px]:hidden lg:max-[1365px]:inline whitespace-nowrap" aria-hidden="true">Live paused</span>
                </>
              )}
            </span>
            {/* Cap height 14 px, 76 px wide (docs/brand/README.md). At 390 px the right-hand controls leave 80 px, so the name takes back most of the gap after the status slot. The focus ring is inset where the left section clips its overflow. */}
            <Link to="/" aria-label="FESTIE home" className="text-[inherit] no-underline max-[480px]:-ml-1.5 max-md:focus-visible:![outline-offset:-2px]">
              <BrandWordmark height={20} />
            </Link>
          </div>
          <div
            className={cn(
              'flex gap-4 items-center',
              /* hidden on mobile (<768px) — Install app */
              'max-md:!hidden',
            )}
          >
            {/* Install app button — only rendered when a captured install prompt
                is available; hidden on Firefox/Safari and after install where it
                would silently no-op. */}
            {installAvailable && (
            <Button
              variant="utility"
              type="button"
              aria-label="Install app for Festie"
              title="Install app for Festie"
              data-testid="install-app-btn"
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <path d="M7 10l5 5 5-5" />
                  <path d="M12 15V3" />
                </svg>
              }
              onClick={async () => {
                const outcome = await promptInstall();
                if (outcome) postInstallEvent(outcome);
              }}
            >
              {/* Icon only from lg to xl, where the tabs and SOS share the row. */}
              <span className="lg:max-xl:hidden">Install app</span>
            </Button>
            )}
          </div>
        </div>

        {/* Primary nav tabs — desktop only (lg+). Tablet and mobile use the
            bottom nav (BottomNav is `max-lg:flex`), so the handoff is a clean
            single switch at the lg breakpoint: no double-nav, no gap. */}
        <nav aria-label="Main navigation" className="max-lg:hidden">
          <div className="hidden lg:flex gap-1 ml-6">
            {desktopTabs.map((tab) => {
              const href = tab.key === 'lineup' ? lineupHref : SECTION_HREF[tab.key];
              const badged = tab.key === 'crew' && crewBadge.label !== null;
              return (
                <Link
                  key={tab.key}
                  to={href}
                  onClick={(e) => {
                    pressTab(e, href);
                    answerLink(e, tab.key, () => navigate({ to: href }));
                  }}
                  aria-current={current === tab.key ? 'page' : undefined}
                  aria-label={badged ? crewTabName(tab.label, crewBadge.label) : undefined}
                  className={cn(
                    'relative inline-flex items-center min-h-11 px-4 max-xl:px-3 py-2 no-underline bg-transparent text-text-secondary text-[length:var(--font-size-14)] font-semibold rounded-sm',
                    'tracking-[0.3px]',
                    'hover:text-text-primary',
                    'border border-transparent',
                    shown === tab.key && 'bg-aqua-a12 text-accent-aqua !border-aqua-a2 !rounded-xl',
                  )}
                >
                  {/* The space keeps the visible text "Crew 3", not "Crew3", for Label in Name checks. */}
                  {badged ? `${tab.label} ` : tab.label}
                  {badged &&
                    // Over the tab's own padding, so a count never widens the pill and shifts Map and More.
                    (crewBadge.label === '' ? (
                      <span aria-hidden="true" className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-accent-aqua" />
                    ) : (
                      <CountBadge tone="solid" aria-hidden="true" className="absolute -top-1 -right-2 ring-2 ring-[var(--color-bg-primary)]">
                        {crewBadge.label}
                      </CountBadge>
                    ))}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Right section: festival mode + admin badge + profile badge + SOS. It never shrinks, so SOS stays on screen. */}
      <div
        className={cn(
          'flex items-center gap-5 shrink-0',
          // The same height with and without SOS, so the bar never jumps when a crew opens or an SOS goes live. Guests have no SOS.
          user ? 'lg:min-h-14' : 'lg:min-h-[50px]',
          'lg:max-xl:gap-3',
          'max-md:!gap-1.5 max-md:ml-auto',
          'max-[380px]:gap-3',
          /* hide ghost sm buttons on extra-small phones */
          'max-[380px]:[&_.btn-ghost.btn-sm]:hidden',
        )}
      >
        {user && (
          <Link
            to="/inbox"
            aria-label={unread > 0 ? INBOX_COPY.bellLabelUnread(unread) : INBOX_COPY.bellLabel}
            aria-current={location.pathname === '/inbox' ? 'page' : undefined}
            className={cn(
              'inline-flex items-center justify-center relative min-h-11 min-w-11 rounded-xl text-text-secondary hover:text-text-primary',
              'transition-[color,scale] duration-(--duration-med) ease-(--ease-out) press-scale',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
            )}
          >
            <Bell size={20} aria-hidden="true" />
            {unreadLabel && (
              <CountBadge
                tone="solid"
                aria-hidden="true"
                className="absolute top-0 right-0 ring-2 ring-[var(--color-bg-primary)] max-md:[--font-size-12:min(0.75rem,12px)]"
              >
                {unreadLabel}
              </CountBadge>
            )}
          </Link>
        )}
        <DaylightToggle />

        {/* Festival Mode toggle — flips store flag + navigates to /festival-mode */}
        <FestivalModeToggle />

        {/* User menu / profile badge — guests get an explicit Sign in entry
            instead (desktop hides BottomNav's Account path). */}
        {user ? (
          <UserMenu user={user} />
        ) : (
          <Link
            to="/login"
            search={{ next: location.pathname === '/p' ? '/p' : location.href }}
            className={cn(
              'inline-flex items-center justify-center min-h-11 min-w-11 px-4 rounded-xl no-underline whitespace-nowrap',
              'text-accent-aqua text-[length:var(--font-size-14)] font-semibold tracking-[0.3px]',
              'border border-accent-aqua/40 transition-colors duration-(--duration-med)',
              'hover:bg-aqua-a12 hover:border-accent-aqua/70',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
            )}
          >
            {COPY.auth.signIn}
          </Link>
        )}
        {/* SosDock puts the SOS button here from lg. */}
        <div id="sos-slot-top" className="max-lg:hidden empty:hidden" />
      </div>
    </header>
  );
}
