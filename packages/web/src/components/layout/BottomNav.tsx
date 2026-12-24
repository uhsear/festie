import React, { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { Map as MapIcon } from 'lucide-react';
import { useAuthStore } from '@festie/shared';
import { APP_SECTIONS, type AppSectionKey } from '@festie/shared/utils';
import { GUEST_PROMPT_COPY } from '@festie/shared/constants';
import { cn } from '../../lib/utils';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import { SECTION_HREF, activeSection } from './sections';
import { useAnswerFirst } from '../../hooks/useAnswerFirst';
import { useLineupHref } from '../../hooks/useLineupHref';
import { useCrewAttention } from '../../hooks/useCrewAttention';
import CountBadge from '../ui/CountBadge';
import { crewTabName } from './crewTabName';

// Per-tab chunk prefetchers. Called from onPointerDown so the tap-up navigation
// happens with the chunk already loaded — no chunk-load pause that made the
// first scroll after tab switch feel laggy.
const prefetchers: Record<string, () => Promise<unknown>> = {
  '/cards': () => import('../../routes/cards'),
  '/grid': () => import('../../routes/grid'),
  '/picks': () => import('../../routes/picks'),
  '/crew': () => import('../../routes/crew'),
  '/map': () => import('../../routes/map'),
  '/account': () => import('../../routes/account'),
};

/** Schedule icon — matches legacy createSvgIcon('cards') */
const ScheduleIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </svg>
);

/** Crew icon — people */
const CrewIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

/** Profile icon — user silhouette. Mobile needs a direct entry to /account
   because the header profile badge can get clipped off-screen at 390 px when
   the header utility strip (Install App) hogs .header-left width. */
const ProfileIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
);

const SECTION_ICON: Record<AppSectionKey, React.ReactNode> = {
  lineup: <ScheduleIcon />,
  myPlan: <CONCEPT_ICON.picks aria-hidden="true" />,
  crew: <CrewIcon />,
  map: <MapIcon aria-hidden="true" />,
  more: <ProfileIcon />,
};

export default function BottomNav() {
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const footerRef = useRef<HTMLDivElement>(null);
  const badge = useCrewAttention();

  // Drive --bottom-nav-h on :root so floating elements (e.g. the Timeline "Now"
  // FAB) can position themselves above the nav without hard-coding 88px. The
  // ResizeObserver fires whenever the nav height changes (safe-area insets shift
  // on orientation change, font-size zoom, etc.). Set to 0 on desktop where
  // BottomNav is hidden (lg+) so FABs fall back to their own lg: overrides, and
  // to 0 while the bar is a rail (taller than wide), which takes no room below.
  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize?.[0];
      const h = box?.blockSize ?? entries[0]?.contentRect?.height ?? 0;
      const w = box?.inlineSize ?? entries[0]?.contentRect?.width ?? 0;
      document.documentElement.style.setProperty('--bottom-nav-h', `${h > w ? 0 : h}px`);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--bottom-nav-h');
    };
  }, []);

  // All five sections stay visible for guests (parity with mobile's NativeTabs):
  // Picks/Crew gate in-place via GuestTeaser, and the More slot reads "Sign in"
  // and opens /login directly.
  const current = activeSection(location.pathname);
  const navigate = useNavigate();
  const { shown, answerLink } = useAnswerFirst(current);
  const lineupHref = useLineupHref();

  return (
    <div
      ref={footerRef}
      className={cn(
        // Shown on mobile AND tablet (<lg). Desktop (lg+) uses the header tabs
        // instead. Clean single handoff at lg — see Header's nav comment.
        // z-40: the SOS hold hint opens above the bar, over the grid's floating controls (z-30).
        'hidden max-lg:flex items-center flex-shrink-0 z-40',
        'bg-[var(--color-bg-chrome)] backdrop-saturate-[180%] backdrop-blur-[var(--glass-blur-strong)]',
        'border-t border-border',
        '[padding:6px_0_max(8px,env(safe-area-inset-bottom))]',
        '[padding-left:env(safe-area-inset-left)]',
        '[padding-right:env(safe-area-inset-right)]',
        'shadow-[0_-1px_0_var(--color-overlay-1),0_-4px_16px_var(--color-shade-6)]',
        // Held sideways: a rail down the right edge. The bar follows main in the DOM, so keyboard order stays visual order,
        // and SOS keeps its bottom-right corner. The home-indicator inset yields where the 276px of buttons need the height.
        'rail:fixed rail:inset-y-0 rail:right-0 rail:w-(--nav-rail-w) rail:flex-col rail:items-stretch rail:border-t-0 rail:border-l',
        'rail:p-0 rail:pr-[env(safe-area-inset-right)] rail:pb-[min(env(safe-area-inset-bottom),100dvh-276px)]',
        'print:hidden',
      )}
      data-bottom-nav
    >
      <nav className="flex justify-around flex-1 min-w-0 max-md:gap-0.5 rail:flex-col rail:gap-0" aria-label="Primary">
        {APP_SECTIONS.map((section) => {
          const href = section.key === 'lineup' ? lineupHref : SECTION_HREF[section.key];
          const isGuestTab = section.key === 'more' && !user;
          const label = isGuestTab ? GUEST_PROMPT_COPY.signIn : section.label;
          const target = {
            to: isGuestTab ? '/login' : href,
            search: isGuestTab ? { next: location.pathname === '/p' ? '/p' : location.href } : undefined,
          };
          const badged = section.key === 'crew' && badge.label !== null;
          const tabLabel = (
            <span
              className={cn(
                'max-w-full overflow-hidden text-ellipsis whitespace-nowrap',
                'max-[359px]:hidden',
                'short:hidden',
                badged && 'order-2',
              )}
            >
              {label}
            </span>
          );
          return (
            <Link
              key={section.key}
              {...target}
              // The route, not the pressed tab: components.css drops the page's side padding while Map is current.
              aria-current={current === section.key ? 'page' : undefined}
              aria-label={badged ? crewTabName(label, badge.label) : label}
              className={cn(
                'flex flex-col items-center gap-1 px-3 py-2',
                'bg-transparent text-text-muted type-micro no-underline',
                'rounded-sm min-h-11 min-w-0 flex-1 overflow-hidden',
                // Short landscape phones: icons only (the link keeps its aria-label) to give the page the height.
                'short:justify-center short:py-1',
                'transition-[scale] duration-(--duration-fast) motion-reduce:!transition-none ease-(--ease-out) press-scale',
                '[&_svg]:size-5 md:[&_svg]:size-6',
                'max-[480px]:px-[2px] max-[480px]:py-1.5 max-[480px]:gap-1',
                'max-[375px]:min-h-11 max-[375px]:px-1 max-[375px]:py-[5px]',
                'max-[359px]:justify-center max-[359px]:px-0 max-[359px]:py-1.5',
                shown === section.key && ['text-accent-aqua', '[&_svg]:fill-current/25'],
              )}
              onClick={(e) => answerLink(e, section.key, () => navigate(target))}
              onPointerEnter={() => prefetchers[href]?.().catch(() => {})}
              onPointerDown={() => prefetchers[href]?.().catch(() => {})}
            >
              {/* A badged tab puts the label first in the DOM and the icon above it with `order`, so the visible
                  text reads "Crew 3" in order for Label in Name (the aria-label starts with "Crew, 3"). */}
              {badged ? (
                <>
                  {tabLabel}{' '}
                  <span className="relative inline-flex order-1">
                    {SECTION_ICON[section.key]}
                    {badge.label === '' ? (
                      <span aria-hidden="true" className="absolute -top-1 -right-2 w-1.5 h-1.5 rounded-full bg-accent-aqua" />
                    ) : (
                      <CountBadge tone="solid" aria-hidden="true" className="absolute -top-0.5 left-full -ml-1.5 ring-2 ring-[var(--color-bg-primary)]">
                        {badge.label}
                      </CountBadge>
                    )}
                  </span>
                </>
              ) : (
                <>
                  {SECTION_ICON[section.key]}
                  {tabLabel}
                </>
              )}
            </Link>
          );
        })}
      </nav>
      {/* SosDock puts the SOS button here below lg. The negative margin lets it use the bar's own padding, so the bar keeps its height. */}
      <div id="sos-slot-bar" className="shrink-0 px-2 -my-1.5 rail:px-1 rail:my-0 empty:hidden" />
    </div>
  );
}
