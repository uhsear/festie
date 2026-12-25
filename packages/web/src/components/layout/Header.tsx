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
        'flex items-center justify-between gap-2 shrink-0 bg-bg-primary border-b border-border',
        // 60px, and 72px from lg, with the hairline and below the notch.
        'min-h-[calc(60px+env(safe-area-inset-top,0px))] lg:min-h-[calc(72px+env(safe-area-inset-top,0px))]',
        'pt-[env(safe-area-inset-top)] pl-[max(16px,env(safe-area-inset-left))] pr-[max(8px,env(safe-area-inset-right))]',
        'lg:pl-[max(24px,env(safe-area-inset-left))] lg:pr-[max(16px,env(safe-area-inset-right))]',
        // Above the page: the SOS hold hint opens below the header from lg.
        'z-(--z-dropdown)',
        // Pixel spacing, so a large browser font does not grow the buttons over the logo and push the account button off screen.
        'max-lg:[--spacing:4px]',
        // At the largest text sizes "Sign in" goes to a second row instead of off the screen.
        !user && 'max-md:flex-wrap',
        /* short landscape phones: trim the bar so the page keeps its height; the tab rail holds the right inset */
        'short:min-h-12 rail:pr-2',
      )}
    >
      {/* Left section: name, notice, tabs */}
      {/* The drawing of the name has 3 px of air before the F, so the margin puts the F on the page's edge. */}
      <div className="-ml-[3px] flex min-w-0 items-center max-md:overflow-hidden">
        {/* Cap height 15 px (docs/brand/README.md). The focus ring is inset where the left section clips its overflow. */}
        <Link
          to="/"
          aria-label="FESTIE home"
          className="inline-flex min-h-11 shrink-0 items-center py-1.5 text-[inherit] no-underline max-md:focus-visible:![outline-offset:-2px]"
        >
          <BrandWordmark height={22} />
        </Link>
        {/* Always mounted so screen readers announce the text when it fills in. */}
        <span role="status" className="flex min-w-0 items-center gap-1.5 not-empty:ml-2">
          {socketDown && (
            <>
              {/* A hollow dot: the inner disc is the ground of the header. */}
              <span className="grid size-2.5 shrink-0 place-items-center rounded-full bg-accent-amber" aria-hidden="true">
                <span className="size-1.5 rounded-full bg-bg-primary" />
              </span>
              <span className="type-caption text-accent-amber max-[480px]:sr-only lg:max-[1365px]:sr-only">{SOCKET_DOWN_COPY}</span>
              {/* Short visible label at phone widths, and from lg to 1365px beside the tabs, so the cue is not colour alone. */}
              <span className="type-caption text-accent-amber min-[481px]:hidden lg:max-[1365px]:inline" aria-hidden="true">Live paused</span>
            </>
          )}
        </span>

        {/* Primary nav tabs — desktop only (lg+). Tablet and mobile use the
            bottom nav (BottomNav is `max-lg:flex`), so the handoff is a clean
            single switch at the lg breakpoint: no double-nav, no gap. */}
        <nav aria-label="Main navigation" className="max-lg:hidden shrink-0">
          <div className="hidden lg:flex gap-1 ml-8">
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
                    'relative inline-flex min-h-11 items-center rounded-full border border-transparent px-3.5 text-sm font-semibold no-underline',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
                    shown === tab.key
                      ? // The chosen ink is aqua on the dark ground and near black on the light one.
                        "border-accent-aqua bg-bg-chosen text-accent-aqua [[data-theme='daylight']_&]:text-text-chosen"
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {/* The space keeps the visible text "Crew 3", not "Crew3", for Label in Name checks. */}
                  {badged ? `${tab.label} ` : tab.label}
                  {badged &&
                    // Over the tab's own padding, so a count never widens the pill and shifts Map and More.
                    (crewBadge.label === '' ? (
                      <span aria-hidden="true" className="absolute top-2 right-1.5 size-2 rounded-full bg-accent-aqua" />
                    ) : (
                      <CountBadge aria-hidden="true" className="absolute -top-1 -right-2 ring-2 ring-[var(--color-bg-primary)]">
                        {crewBadge.label}
                      </CountBadge>
                    ))}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Right section: bell or sun, Now & Next, face or "Sign in", SOS. It never shrinks, so SOS stays on screen. */}
      <div className="ml-auto flex shrink-0 items-center gap-1 lg:gap-2">
        {/* Only while the browser offers an install: Firefox and Safari never do, and none does after the install. */}
        {installAvailable && (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-label="Install app for Festie"
            title="Install app for Festie"
            data-testid="install-app-btn"
            className="max-md:hidden"
            icon={
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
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
        {user ? (
          <Link
            to="/inbox"
            aria-label={unread > 0 ? INBOX_COPY.bellLabelUnread(unread) : INBOX_COPY.bellLabel}
            aria-current={location.pathname === '/inbox' ? 'page' : undefined}
            className={cn(
              'relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-[var(--color-overlay-5)] hover:text-text-primary',
              'transition-[color,background-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
            )}
          >
            <Bell size={20} aria-hidden="true" />
            {unreadLabel && (
              <CountBadge
                aria-hidden="true"
                className="absolute top-0 right-0 ring-2 ring-[var(--color-bg-primary)] max-md:[--font-size-12:min(0.75rem,12px)]"
              >
                {unreadLabel}
              </CountBadge>
            )}
          </Link>
        ) : (
          // A member has this switch in the account menu.
          <DaylightToggle />
        )}

        {/* The notice of the live updates needs the room of the words on a phone. */}
        <FestivalModeToggle compact={socketDown} />

        {/* Account menu. Guests get an explicit Sign in entry instead (desktop hides BottomNav's Account path). */}
        {user ? (
          <UserMenu user={user} />
        ) : (
          <Link
            to="/login"
            search={{ next: location.pathname === '/p' ? '/p' : location.href }}
            className={cn(
              'inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-full border border-accent-aqua/70 px-3 min-[375px]:px-3.5',
              'text-sm font-semibold text-text-primary no-underline',
              'transition-[border-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale hover:border-accent-aqua',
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
