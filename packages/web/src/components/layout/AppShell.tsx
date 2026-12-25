import { useCallback, useEffect, useLayoutEffect, useRef, useState, Suspense, type ComponentType } from 'react';
import { Outlet, useLocation } from '@tanstack/react-router';
import { Loader } from 'lucide-react';
import { useAuthStore, useFestivalModeStore } from '@festie/shared';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useOffline } from '@festie/shared/hooks';
import { shouldShowVerifyEmailBanner } from '@festie/shared/utils';
import Header from './Header';
import BottomNav from './BottomNav';
import SubHeader from './SubHeader';
import { FESTIVAL_MODE_PATH, SUB_HEADER_MODE } from './sections';
import PageTransition from './PageTransition';
import RouteAnnouncer from './RouteAnnouncer';
import GuestFooter from './GuestFooter';
import Button from '../ui/Button';
import OfflineBanner from '../features/OfflineBanner';
import UpdatePrompt from '../features/UpdatePrompt';
import FestivalDayBanner from '../features/FestivalDayBanner';
import SosBanner from '../features/SosBanner';
import SosDock from './SosDock';
import AnnouncementBanner from '../features/AnnouncementBanner';
import ArchivedBanner from '../features/ArchivedBanner';
import LiveLocationSharing from '../crew/LiveLocationSharing';
import { isOnboardingCompleted, markOnboardingCompleted } from '../features/onboardingStorage';
import { readPendingInviteCode } from '../auth/invite';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { useIOSInstall } from '../../hooks/useIOSInstall';
import { useInboxRefresh } from '../../hooks/useInboxRefresh';
import { useScrollReset } from '../../hooks/useScrollReset';
import { OfflineQueueContext, useOfflineQueueBridge } from '../../hooks/useOfflineQueueBridge';
import { useFestivalLoader } from '../../hooks/useFestivalLoader';
import { useFestivalMode } from '../../hooks/useFestivalMode';
import { useOpeningCount } from '../../hooks/useReturnFocus';
import { prefetchMainRoutes } from '../../router';
import { cn } from '../../lib/utils';
import { SocketContext } from '../../lib/socketContext';
import { useThemeSync } from '../../lib/theme';
import { useToast } from '../../lib/toastContext';
import { createLazyMount } from '../../lib/lazyMount';

const authRoutes = ['/login', '/register', '/signup/finish', '/forgot-password', '/reset-password', '/verify-email', '/login/discord', '/discord/signin', '/discord/link'];

// Each overlay mounts only once something asks for it, so its chunk (the sheet drag, the focus helpers, the sheet body) stays off
// first paint. They then stay mounted so their exit animation and focus return still run.
const lazyDetailPanel = createLazyMount(() => import('../features/DetailPanel'));
const lazyIosInstall = createLazyMount(() => import('../features/IOSInstallDrawer'));
const lazyOnboarding = createLazyMount(() => import('../features/Onboarding'));
const lazyJoinCrew = createLazyMount(() => import('../crew/JoinCrewSheet'));
const lazyArtistSheet = createLazyMount(() => import('../features/ArtistSheetHost'));
// Only a person whose email is not confirmed ever sees this notice.
const lazyVerifyEmail = createLazyMount(() => import('../features/VerifyEmailBanner'));

// An invite link is the one overlay that must open with no visible wait, so start its chunk before the code is staged.
if (typeof window !== 'undefined' && readPendingInviteCode()) lazyJoinCrew.prefetch();

// The saved session, which the store reads after this module has run, says it first, and a sign-in later.
useAuthStore.subscribe(({ user }) => {
  if (shouldShowVerifyEmailBanner(user, false)) lazyVerifyEmail.prefetch();
});

const ROUTE_SLOW_MS = 8000;

// Centered branded loader for lazy-route chunk loads. Replaces the bare
// "Loading..." text the Suspense boundaries used to fall back to.
export function RouteFallback() {
  const offline = useUIStore((s) => s.offlineMode);
  // A lazy chunk that hangs never rejects, so the route error boundary cannot help: after a wait, say so.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), ROUTE_SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      className="flex flex-1 flex-col items-center justify-center gap-3 w-full min-h-[40vh] py-10 px-6 text-center"
      role="status"
      aria-live="polite"
    >
      <Loader className="w-8 h-8 animate-spin text-accent-aqua motion-reduce:animate-none" aria-hidden="true" />
      {offline ? (
        <p className="text-sm text-text-secondary">You&apos;re offline. Reconnect to open this page.</p>
      ) : slow ? (
        <>
          <p className="text-sm text-text-secondary">Still loading… Your connection may be slow.</p>
          <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </>
      ) : (
        <span className="sr-only">Loading…</span>
      )}
    </div>
  );
}

// The first-visit walkthrough shows on the lineup only, never over the /set/:id deep link. /join and /u/:username are server pages, not SPA routes.
const onboardingRoutes = ['/', '/cards'];

// Routes whose content fills the shell (grid, timeline, map); a footer would shrink them.
const FILL_SHELL_PATHS = ['/grid', '/timeline', '/map'];

/** The set sheet. It reads the open set itself, so opening or closing it does not render the shell again. */
function SetSheet() {
  const detailSet = useUIStore((s) => s.detailSet);
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  const detailAutoSpotify = useUIStore((s) => s.detailAutoSpotify);
  const setDetailAutoSpotify = useUIStore((s) => s.setDetailAutoSpotify);

  // The set sheet keeps its last set while it slides away.
  const [lastDetailSet, setLastDetailSet] = useState(detailSet);
  if (detailSet && detailSet !== lastDetailSet) setLastDetailSet(detailSet);
  const shownSet = detailSet ?? lastDetailSet;
  const [detailOpening, keepDetailMount] = useOpeningCount(detailSet !== null);
  // The sheet records and clears it. A reopen during the exit skips the clearing, so each opening starts without one.
  const detailOpenerRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    detailOpenerRef.current = null;
  }, [detailOpening]);
  const closeDetailPanel = useCallback(() => {
    setDetailSet(null);
    setDetailAutoSpotify(false);
  }, [setDetailSet, setDetailAutoSpotify]);

  // detailSet is the copy taken when the sheet opened; the lineup holds the set as the organizer has it now.
  const detailId = detailSet?.id;
  const liveSet = useFestivalDataStore((s) => (shownSet ? s.sets.find((x) => x.id === shownSet.id) : undefined));
  // Read from currentFestival, which changes together with the sets: currentFestivalId changes before they load.
  const lineupFestivalId = useFestivalDataStore((s) => (s.sets.length > 0 ? s.currentFestival?.id : undefined));
  const { toast } = useToast();
  // The open set as last seen in a lineup. Only a set that was there can be removed: one from an API reply may never be.
  const seenInLineup = useRef<{ setId: string; festivalId: string } | null>(null);
  useEffect(() => {
    const seen = seenInLineup.current;
    if (!detailId) {
      seenInLineup.current = null;
    } else if (liveSet) {
      seenInLineup.current = lineupFestivalId ? { setId: detailId, festivalId: lineupFestivalId } : null;
    } else if (seen && seen.setId === detailId && seen.festivalId === lineupFestivalId) {
      seenInLineup.current = null;
      closeDetailPanel();
      toast(SET_SHEET_COPY.setLink.gone.message, 'info');
    }
  }, [detailId, liveSet, lineupFestivalId, closeDetailPanel, toast]);

  // A failed load also closes, so the next tap on a set tries again.
  const DetailPanel = lazyDetailPanel.useLazyMount(detailSet !== null, closeDetailPanel);
  if (!shownSet || !DetailPanel) return null;
  return (
    <DetailPanel
      key={detailOpening}
      open={detailSet !== null}
      set={liveSet ?? shownSet}
      autoOpenSpotify={detailAutoSpotify}
      onClose={closeDetailPanel}
      onCatch={() => {
        keepDetailMount();
        setDetailSet(shownSet);
      }}
      openerRef={detailOpenerRef}
    />
  );
}

/** The artist sheet, apart from the shell for the same reason as SetSheet. */
function ArtistSheet() {
  const isOpen = useArtistSheetStore((s) => s.isOpen);
  // A failed load also closes, so the next tap on an artist tries again.
  const ArtistSheetHost = lazyArtistSheet.useLazyMount(isOpen, () => useArtistSheetStore.getState().close());
  return ArtistSheetHost && <ArtistSheetHost />;
}

export default function AppShell() {
  const location = useLocation();
  // Runs on every route, including sign-in pages that render no Header, so a first visit follows the OS theme.
  useThemeSync();
  const isGuest = useAuthStore((s) => !s.user);

  // The notice pushes the page down, so it comes only together with a page: with the first one if its chunk is in by then,
  // else with the next one, never under a finger in between.
  const [[noticePage, VerifyEmailBanner], setNotice] = useState<[page?: string, notice?: ComponentType | null]>([]);
  if (noticePage !== location.pathname) setNotice([location.pathname, lazyVerifyEmail.ready()]);

  const isAuthRoute = authRoutes.includes(location.pathname);
  const subHeaderMode = SUB_HEADER_MODE[location.pathname];

  // Mirror low-power mode on <html> so CSS can stop the ambient animation loops.
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-low-power', lowPowerMode);
  }, [lowPowerMode]);

  // Mirror tab visibility so CSS can pause the ambient loops while the tab is hidden.
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => root.toggleAttribute('data-tab-hidden', document.hidden);
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  // --- Side-effect hooks ---
  useScrollReset(location.pathname);
  // useRealtimeSync owns the single shared socket; expose it via context so the
  // crew Live Location publisher can emit on it (no second connection). The
  // optional chaining tolerates the test mock that returns undefined.
  const realtime = useRealtimeSync() as ReturnType<typeof useRealtimeSync> | undefined;
  const socket = realtime?.socket ?? null;
  useOffline();
  usePushNotifications({ deferKeyUntilGranted: true });
  // Gated to a return visit (second session), 10s + 1 interaction, and a 30-day cooldown.
  const iosInstall = useIOSInstall();
  useInboxRefresh();
  const offlineQueue = useOfflineQueueBridge();
  const { pendingJoinCode, clearPendingJoin } = useFestivalLoader({ deferFestivals: isAuthRoute });
  const { showDayBanner } = useFestivalMode(location.pathname);

  // A ?joinCrew= link stages its code instead of enrolling the visitor outright;
  // this sheet is the consent step that completes it. Rendered in BOTH the auth-route
  // and main branches below because a guest's code is staged right after sign-up
  // while the user may still be on /register -- a sheet that never paints
  // there would leave the invite link silently doing nothing.
  const JoinCrewSheet = lazyJoinCrew.useLazyMount(pendingJoinCode !== null);
  const joinCrewSheet = JoinCrewSheet && <JoinCrewSheet code={pendingJoinCode} onClose={clearPendingJoin} />;

  const IOSInstallDrawer = lazyIosInstall.useLazyMount(iosInstall.shouldShow);
  // A returning visitor never sees the walkthrough, so its chunk never loads. The flag is read once: Replay intro reloads the page.
  // An invite link is decided here, on the first render, while ?joinCrew= is still in the URL: the join prompt is the
  // first run, so the walkthrough is skipped for good and its chunk never loads.
  const [walkthroughPending] = useState(() => {
    if (isOnboardingCompleted()) return false;
    if (readPendingInviteCode()) {
      markOnboardingCompleted();
      return false;
    }
    return true;
  });
  const Onboarding = lazyOnboarding.useLazyMount(walkthroughPending && onboardingRoutes.includes(location.pathname));

  // Signed-in users get the main-tab chunks once the page is idle, so switching tabs is instant. A guest's first
  // tap on a tab still preloads its chunk (BottomNav), so guests skip the roughly 200 KB of idle prefetch.
  useEffect(() => {
    return isGuest ? undefined : prefetchMainRoutes();
  }, [isGuest]);

  // Fetch the set sheet on idle so the first tap does not wait on the network.
  useEffect(() => {
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(lazyDetailPanel.prefetch, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(lazyDetailPanel.prefetch, 1000);
    return () => clearTimeout(id);
  }, []);

  // Pressing or focusing an artist name starts the artist sheet's chunk, so the sheet opens as soon as the click lands.
  useEffect(() => {
    const warm = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('.artist-name-btn')) lazyArtistSheet.prefetch();
    };
    document.addEventListener('pointerdown', warm, { capture: true, passive: true });
    document.addEventListener('focusin', warm, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', warm, { capture: true });
      document.removeEventListener('focusin', warm);
    };
  }, []);

  // Auth routes don't use app shell layout
  if (isAuthRoute) {
    return (
      <OfflineQueueContext.Provider value={offlineQueue}>
      <main
        id="main-content"
        tabIndex={-1}
        data-focus-sink
        className={cn(
          'auth-screen',
          /* min-h-dvh (not min-h-full): the parent chain has no explicit height,
             so min-h-full collapses to content height and justify-center becomes
             a no-op — dvh sizes against the viewport directly. */
          'flex flex-col items-center min-h-dvh overflow-y-auto text-center',
          'px-5 relative',
          '[padding-top:max(2.5rem,env(safe-area-inset-top,0px))]',
          'pb-10',
          /* On tall desktop viewports the card left ~55% dead space below when
             top-pinned; center it there while keeping the top-pinned safe-area
             behavior on short/mobile heights. */
          'lg:[@media(min-height:720px)]:justify-center',
        )}
      >
        <RouteAnnouncer />
        {/* Sign-in pages show the offline and update state too, before a submit fails with a generic error. */}
        <OfflineBanner />
        <UpdatePrompt />
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
        {/* The sign-in pages render their own footer (withSkeleton in router.tsx): beside the fallback it jumped down when the page replaced it. */}
        {joinCrewSheet}
      </main>
      </OfflineQueueContext.Provider>
    );
  }

  return (
    <SocketContext.Provider value={socket}>
      <OfflineQueueContext.Provider value={offlineQueue}>
      <div id="app">
        {/* Skip link -- WCAG 2.4.1 Bypass Blocks */}
        <a
          href="#main-content"
          className={cn(
            'skip-link',
            'absolute left-[-9999px] top-0 z-[var(--z-top)]',
            'bg-bg-primary text-accent-aqua px-4 py-2 underline font-semibold',
            'focus:left-[var(--space-4)] focus:top-[var(--space-4)]',
          )}
          onClick={(e) => {
            // No default jump: it would push a history entry and leave #main-content in the URL.
            e.preventDefault();
            const main = document.getElementById('main-content');
            if (main) {
              main.setAttribute('tabindex', '-1');
              main.focus({ preventScroll: false });
              main.scrollIntoView?.({ block: 'start' });
            }
          }}
        >
          Skip to main content
        </a>

        <RouteAnnouncer />
        <UpdatePrompt />
        {IOSInstallDrawer && <IOSInstallDrawer open={iosInstall.shouldShow} onClose={iosInstall.dismiss} />}
        {Onboarding && onboardingRoutes.includes(location.pathname) && <Onboarding suspended={!!pendingJoinCode} />}
        {joinCrewSheet}
        <Header />
        <OfflineBanner />
        {/* Guests have no crew, so no SOS or live share exists for them. A signed-in user gets both on the first render. */}
        {!isGuest && <SosBanner />}
        {!isGuest && <LiveLocationSharing />}
        {/* Most important first. Two show at most: .notices in components.css counts them. */}
        <div className="notices">
          <AnnouncementBanner />
          {VerifyEmailBanner && <VerifyEmailBanner />}
          {showDayBanner && <FestivalDayBanner />}
          <ArchivedBanner />
        </div>

        <div className="main-content flex flex-1 overflow-hidden flex-col">
          {(subHeaderMode || location.pathname === FESTIVAL_MODE_PATH) && (
            <SubHeader dayOnly={subHeaderMode === 'day'} festivalOnly={subHeaderMode === 'festival'} />
          )}

          <main
            id="main-content"
            tabIndex={-1}
            data-focus-sink
            aria-label="Main content"
            className={cn(
              'content-area',
              'flex-1 overflow-auto px-4 sm:px-6 py-4 short:pt-2',
              '[-webkit-overflow-scrolling:touch] [overscroll-behavior-y:contain]',
              // A focused control scrolls clear of a docked bar, with 6px for its focus ring.
              'scroll-pb-[calc(var(--sticky-bar-h,0px)+6px)]',
            )}
          >
            <Suspense fallback={<RouteFallback />}>
              <PageTransition>
                <Outlet />
                {/* Inside the wrapper so it flows after content taller than the viewport. */}
                {isGuest && !FILL_SHELL_PATHS.includes(location.pathname) && <GuestFooter />}
              </PageTransition>
            </Suspense>
          </main>
        </div>

        <BottomNav />
        {!isGuest && <SosDock />}
        <ArtistSheet />
        <SetSheet />
      </div>
      </OfflineQueueContext.Provider>
    </SocketContext.Provider>
  );
}
