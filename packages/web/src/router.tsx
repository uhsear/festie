import { safeReturnPath } from '@festie/shared/utils';
import { RootRoute, Route, Router, lazyRouteComponent as tanstackLazyRouteComponent, redirect } from '@tanstack/react-router';
import { Suspense, type ComponentType, type ReactElement } from 'react';
import { useAuthStore } from '@festie/shared';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import AppShell from './components/layout/AppShell';
import GuestFooter from './components/layout/GuestFooter';
import RouteErrorBoundary from './components/layout/RouteErrorBoundary';
import { closeForPageBack } from './hooks/usePageBackCloses';
import { leavePage } from './hooks/useScrollReset';
import { pageStayed, watchLeaving } from './lib/pageLeaving';
import { authReady, isAuthenticated, isAdmin, redirectIfSignedIn } from './routes/auth-guard';
import { parseAdminSearch } from './components/admin/useAdminSearch';
import SkeletonBlock, { SkeletonGroup } from './components/ui/Skeleton';
import WavingFlag from './components/ui/WavingFlag';
import CardsSkeleton from './components/ui/skeletons/CardsSkeleton';
import TimelineSkeleton from './components/ui/skeletons/TimelineSkeleton';
import FestivalModeSkeleton from './components/ui/skeletons/FestivalModeSkeleton';
import PicksSkeleton from './components/ui/skeletons/PicksSkeleton';
import CrewSkeleton from './components/ui/skeletons/CrewSkeleton';
import CrewPlanSkeleton from './components/ui/skeletons/CrewPlanSkeleton';
import AccountSkeleton from './components/ui/skeletons/AccountSkeleton';
import WrapSkeleton from './components/ui/skeletons/WrapSkeleton';
import {
  parseCrewTab,
  parseMeetingPointFocusId,
  parseMeetingPointPrefillSearch,
  type CrewTabKey,
  type MeetingPointPrefillSearch,
} from '@festie/shared/utils';

/**
 * Firefox cancels in-flight requests the moment a document navigation starts, so a route chunk still downloading
 * fails. TanStack's lazyRouteComponent answers a failed chunk with location.reload(), and that reload aborted the
 * navigation the visitor had just started (NS_BINDING_ABORTED). A chunk that fails while the page is leaving holds
 * its error: a page that leaves never sees it, and one that stays (a cancelled navigation) gets the usual reload
 * once it shows it stayed (see pageStayed for the signs and the fallback limit).
 */
export function holdChunkErrorWhileLeaving<T>(importer: () => Promise<T>): () => Promise<T> {
  return () => {
    const leaving = watchLeaving();
    return importer()
      .finally(leaving.stop)
      .catch(async (err: unknown) => {
        if (leaving.isLeaving()) await pageStayed();
        // TanStack knows a failed chunk by the start of its message. Offline its reload would end on the browser's own
        // error page, so the error starts with another word and RouteErrorBoundary shows it. TanStack keeps the error
        // and may draw it later, so each read asks for the signal again: once it is back, the usual reload runs.
        if (navigator.onLine === false) {
          const { message } = err as Error;
          Object.defineProperty(err, 'message', { get: () => (navigator.onLine === false ? `Offline: ${message}` : message) });
        }
        throw err;
      });
  };
}

export const lazyRouteComponent: typeof tanstackLazyRouteComponent = (importer, exportName) =>
  tanstackLazyRouteComponent(holdChunkErrorWhileLeaving(importer), exportName);

// Wrap a lazy component so React.Suspense shows a layout-matched skeleton
// while the chunk downloads — this replaces the previous single "Loading..."
// text fallback and eliminates the visible layout jolt when content arrives.
// `guestFooter` adds the legal footer to a sign-in page, inside the same boundary: it appears with the page
// and never beside the fallback, where it sat at the bottom of the screen and jumped when the page replaced it.
// It is as wide as the column of AuthLayout, so it starts below the FESTIE name. The message pages (Discord, verify-email) are wider and draw their own.
function GuestFooterForGuests() {
  const isGuest = useAuthStore((s) => !s.user);
  return isGuest ? <GuestFooter className="max-w-[420px]" /> : null;
}

function withSkeleton(LazyCmp: ComponentType, Skeleton: ComponentType, { guestFooter = false } = {}): () => ReactElement {
  return function SuspendedRoute() {
    return (
      <Suspense fallback={<Skeleton />}>
        <LazyCmp />
        {guestFooter && <GuestFooterForGuests />}
      </Suspense>
    );
  };
}

// Lazy load route components — import promises are cached, so exposing the
// import factories as named loaders lets us prefetch a chunk before the user
// taps its nav button. AppShell calls these on idle after first paint so
// /grid etc. are ready the moment the user switches tabs — no
// more "tab switch → wait for chunk → scroll feels laggy" pattern.
const loadCards = () => import('./routes/cards');
const loadPicks = () => import('./routes/picks');
const loadCrew = () => import('./routes/crew');
const loadCrewPlan = () => import('./routes/crew-plan');
const loadGrid = () => import('./routes/grid');
const loadFestivalMode = () => import('./routes/festival-mode');
const loadWrap = () => import('./routes/wrap');
const loadRate = () => import('./routes/rate');
const loadCaught = () => import('./routes/caught');
const loadAdmin = () => import('./routes/admin');
const loadManage = () => import('./routes/manage');
const loadLogin = () => import('./routes/login');
const loadRegister = () => import('./routes/register');
const loadFinishSignup = () => import('./routes/finish-signup');
const loadLoginDiscord = () => import('./routes/login-discord');
const loadDiscordEntry = () => import('./routes/discord-entry');
const loadForgot = () => import('./routes/forgot-password');
const loadReset = () => import('./routes/reset-password');
const loadVerifyEmail = () => import('./routes/verify-email');
const loadAccount = () => import('./routes/account');
const loadInbox = () => import('./routes/inbox');
const loadCompare = () => import('./routes/compare');
const loadSet = () => import('./routes/set');
const loadFriendPicks = () => import('./routes/friend-picks');
const loadPlanSnapshot = () => import('./routes/plan-snapshot');
const loadMap = () => import('./routes/map');
const loadNotFound = () => import('./routes/not-found');

// Generic minimal fallback for auth/admin routes — these chunks are tiny and
// a layout-matched skeleton isn't worth the bytes. Main-tab routes below get
// dedicated skeletons keyed to their real layout; single-column pages and the
// map get the two small fallbacks after it.
// Centered waving flag, the same shape as AppShell's RouteFallback, so a sign-in form never opens on a left-aligned card grid.
const MinimalFallback = () => (
  <div
    className="flex flex-1 items-center justify-center w-full min-h-[40vh] py-10"
    aria-busy="true"
    role="status"
    aria-live="polite"
  >
    <WavingFlag />
    <span className="sr-only">Loading…</span>
  </div>
);

// A phone's sign-in <main> holds the form and the guest footer. A fallback shorter than the page resizes <main> on the
// swap, so the register fallback holds the page's height (1243 px form + 76 px footer, measured at 412 px wide) and
// parks the flag where the brand lands. From lg the page is centred in the viewport, so the fallback centres the flag.
const RegisterFallback = () => (
  <div
    className="flex flex-1 items-start justify-center w-full min-h-[1319px] lg:items-center lg:min-h-[40vh]"
    aria-busy="true"
    role="status"
    aria-live="polite"
  >
    <WavingFlag />
    <span className="sr-only">Loading…</span>
  </div>
);

// The skeleton fills the page area, so the guest footer sits at the bottom, where the loaded page (also flex-1) keeps it.
const FestivalModeFallback = () => (
  <div className="flex flex-1 flex-col">
    <FestivalModeSkeleton />
  </div>
);

// Single-column pages (Rate, Caught, Inbox, Compare, Friend picks, Plan snapshot).
const SingleColumnFallback = () => (
  <SkeletonGroup className="max-w-[560px] mx-auto w-full space-y-3 py-4">
    <SkeletonBlock variant="header" />
    <SkeletonBlock variant="card" />
    <SkeletonBlock variant="card" />
  </SkeletonGroup>
);

// The map is a full-height canvas, so its fallback fills the page area instead of jumping from 200px.
const MapFallback = () => (
  <SkeletonGroup className="h-full min-h-[60dvh] w-full">
    <SkeletonBlock variant="card" className="h-full min-h-[60dvh] rounded-lg" />
  </SkeletonGroup>
);

// Prefetched routes keep their lazyRouteComponent handle so prefetchMainRoutes can
// preload() them: a preloaded route renders without suspending, where React.lazy
// suspended once even with the chunk cached and hit the 300ms fallback throttle.
const cardsLazy = lazyRouteComponent(loadCards);
const picksLazy = lazyRouteComponent(loadPicks);
const crewLazy = lazyRouteComponent(loadCrew);
const gridLazy = lazyRouteComponent(loadGrid);
const festivalModeLazy = lazyRouteComponent(loadFestivalMode);
const wrapLazy = lazyRouteComponent(loadWrap);
const accountLazy = lazyRouteComponent(loadAccount);

const CardsView = withSkeleton(cardsLazy, CardsSkeleton);
const PicksView = withSkeleton(picksLazy, PicksSkeleton);
const CrewView = withSkeleton(crewLazy, CrewSkeleton);
const CrewPlanView = withSkeleton(lazyRouteComponent(loadCrewPlan), CrewPlanSkeleton);
const GridView = withSkeleton(gridLazy, TimelineSkeleton);
const FestivalModeView = withSkeleton(festivalModeLazy, FestivalModeFallback);
const WrapView = withSkeleton(wrapLazy, WrapSkeleton);
const RateView = withSkeleton(lazyRouteComponent(loadRate), SingleColumnFallback);
const CaughtView = withSkeleton(lazyRouteComponent(loadCaught), SingleColumnFallback);
const AccountPage = withSkeleton(accountLazy, AccountSkeleton);
const InboxView = withSkeleton(lazyRouteComponent(loadInbox), SingleColumnFallback);
const CompareView = withSkeleton(lazyRouteComponent(loadCompare), SingleColumnFallback);
const FriendPicksView = withSkeleton(lazyRouteComponent(loadFriendPicks), SingleColumnFallback);
const SetDeepLinkView = withSkeleton(lazyRouteComponent(loadSet), CardsSkeleton);
const PlanSnapshotView = withSkeleton(lazyRouteComponent(loadPlanSnapshot), SingleColumnFallback);
const MapView = withSkeleton(lazyRouteComponent(loadMap), MapFallback);
const NotFoundPage = withSkeleton(lazyRouteComponent(loadNotFound), MinimalFallback);
const AdminPanel = withSkeleton(lazyRouteComponent(loadAdmin), MinimalFallback);
const ManagePage = withSkeleton(lazyRouteComponent(loadManage), MinimalFallback);
const LoginPage = withSkeleton(lazyRouteComponent(loadLogin), MinimalFallback, { guestFooter: true });
const RegisterPage = withSkeleton(lazyRouteComponent(loadRegister), RegisterFallback, { guestFooter: true });
const FinishSignupPage = withSkeleton(lazyRouteComponent(loadFinishSignup), MinimalFallback, { guestFooter: true });
const LoginDiscordPage = withSkeleton(lazyRouteComponent(loadLoginDiscord), MinimalFallback);
const DiscordSigninPage = withSkeleton(lazyRouteComponent(loadDiscordEntry, 'DiscordSigninPage'), MinimalFallback);
const DiscordLinkPage = withSkeleton(lazyRouteComponent(loadDiscordEntry, 'DiscordLinkPage'), MinimalFallback);
const ForgotPasswordPage = withSkeleton(lazyRouteComponent(loadForgot), MinimalFallback, { guestFooter: true });
const ResetPasswordPage = withSkeleton(lazyRouteComponent(loadReset), MinimalFallback, { guestFooter: true });
const VerifyEmailPage = withSkeleton(lazyRouteComponent(loadVerifyEmail), MinimalFallback);

const PREFETCH_QUIET_MS = 1000;
const PREFETCH_MAX_WAIT_MS = 10_000;

/**
 * Prefetch all authenticated main-tab chunks. AppShell calls it for a signed-in user only, so the
 * chunks never compete with the first paint: it waits for the window load event, then for a quiet
 * network (no new resource finished for a second), then for an idle callback. Each import() is cached
 * by the bundler, so calling it again later is a no-op. Returns a function that cancels a pending run.
 */
export function prefetchMainRoutes() {
  const routes = [cardsLazy, gridLazy, festivalModeLazy, picksLazy, crewLazy, accountLazy, wrapLazy];
  const run = () => {
    routes.forEach((r) => r.preload?.()?.catch(() => {}));
    loadMap().catch(() => {});
    import('./components/crew/crew-map/mapLibrary').then((m) => m.warmMapLibre()).catch(() => {});
    import('./components/crew/crew-map/FestivalMap').catch(() => {});
    import('./components/crew/crew-map/MapDock').catch(() => {});
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;
  let cancelled = false;
  const resourceCount = () => performance.getEntriesByType('resource').length;
  const start = () => {
    const startedAt = Date.now();
    let seen = resourceCount();
    const poll = () => {
      if (cancelled) return;
      const now = resourceCount();
      // The cap keeps a page that never goes quiet (a long poll, a stream) from waiting forever.
      if (now !== seen && Date.now() - startedAt < PREFETCH_MAX_WAIT_MS) {
        seen = now;
        timer = setTimeout(poll, PREFETCH_QUIET_MS);
        return;
      }
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(run, { timeout: 2000 });
      else run();
    };
    timer = setTimeout(poll, PREFETCH_QUIET_MS);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener('load', start);
    clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}

// Root route with AppShell layout
const rootRoute = new RootRoute({
  component: AppShell,
});

// Shared by /wrap, /rate and /caught: a festival id from a push or history link, or nothing.
const festivalSearch = (s: Record<string, unknown>): { festival?: string } => ({
  festival: typeof s.festival === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(s.festival) ? s.festival : undefined,
});

// ── Public routes (guests can browse the schedule) ──────────────────
const indexRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/',
  // /cards is the canonical lineup URL (tab href, post-login target); one URL keeps bookmarks and analytics together.
  beforeLoad: () => {
    throw redirect({ to: '/cards', search: true });
  },
});

const cardsRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/cards',
  component: CardsView,
});

const timelineRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/timeline',
  // Web has one grid; old /timeline links and the mobile deep-link shim land on it.
  beforeLoad: () => {
    throw redirect({ to: '/grid', search: true });
  },
});

const picksRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/picks',
  component: PicksView,
  // No guest guard: guests pick on this device, and /picks shows them
  // <GuestPicksBanner/> to sign up (parity with the always-visible nav tabs).
});

const gridRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/grid',
  component: GridView,
});

const festivalModeRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/festival-mode',
  component: FestivalModeView,
});

const wrapRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/wrap',
  component: WrapView,
  validateSearch: festivalSearch,
  // No guest guard: /wrap renders <GuestTeaser mode="wrap"/> in place for
  // unauthenticated visitors. The wrap queries wait for a user, so a guest sends no request.
});

const rateRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/rate',
  component: RateView,
  validateSearch: festivalSearch,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
  },
});

const caughtRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/caught',
  component: CaughtView,
  validateSearch: festivalSearch,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
  },
});

// ── Auth routes ─────────────────────────────────────────────────────
const loginRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
  validateSearch: (s: Record<string, unknown>): { next?: string; reset?: true; expired?: true } => {
    // `next` is always returned: the router spreads the raw search under the validated one, so omitting it would leave the unchecked value in place.
    return {
      next: safeReturnPath(s.next) ?? undefined,
      ...(s.reset === 1 || s.reset === '1' || s.reset === true ? { reset: true as const } : {}),
      ...(s.expired === 1 || s.expired === '1' || s.expired === true ? { expired: true as const } : {}),
    };
  },
  beforeLoad: ({ search }) => redirectIfSignedIn(search.next),
});

// Signed-in users land here too: the same callback serves link and re-auth flows, so there is no redirectIfSignedIn.
const loginDiscordRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/login/discord',
  component: LoginDiscordPage,
  validateSearch: (s: Record<string, unknown>): { code?: string; next?: string; popup?: true } => ({
    code: typeof s.code === 'string' ? s.code : undefined,
    next: safeReturnPath(s.next) ?? undefined,
    ...(s.popup === 1 || s.popup === '1' ? { popup: true as const } : {}),
  }),
});

// Targets of the header buttons in the Discord server.
const discordSigninRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/discord/signin',
  component: DiscordSigninPage,
});

const discordLinkRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/discord/link',
  component: DiscordLinkPage,
  beforeLoad: async () => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: '/discord/link' } });
  },
});

const registerRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/register',
  component: RegisterPage,
  pendingComponent: RegisterFallback,
  validateSearch: (s: Record<string, unknown>): { next?: string } => {
    return { next: safeReturnPath(s.next) ?? undefined };
  },
  beforeLoad: ({ search }) => redirectIfSignedIn(search.next),
});

const finishSignupRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/signup/finish',
  component: FinishSignupPage,
  beforeLoad: () => redirectIfSignedIn(),
});

const forgotPasswordRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  component: ForgotPasswordPage,
  validateSearch: (s: Record<string, unknown>): { expired?: true } =>
    s.expired === 1 || s.expired === '1' || s.expired === true ? { expired: true } : {},
});

// Signed-in users may open this: the reset link works from any session.
const resetPasswordRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  component: ResetPasswordPage,
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s.token === 'string' ? { token: s.token } : {},
});

// The emailed confirmation link lands here. It needs a button press: a GET alone never consumes the token.
const verifyEmailRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/verify-email',
  component: VerifyEmailPage,
  validateSearch: (s: Record<string, unknown>): { token?: string } =>
    typeof s.token === 'string' ? { token: s.token } : {},
});

// ── Protected routes (redirect to /login if not authenticated) ──────
const crewRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/crew',
  component: CrewView,
  // mp* prefill the add form from a map place; mp focuses one meeting point on the Find tab.
  validateSearch: (
    search: Record<string, unknown>,
  ): { sos?: string; crew?: string; tab?: CrewTabKey; start?: 'create' | 'join'; mp?: string } & Partial<MeetingPointPrefillSearch> => {
    const out: { sos?: string; tab?: CrewTabKey; start?: 'create' | 'join'; mp?: string } & Partial<MeetingPointPrefillSearch> = {};
    if (typeof search.sos === 'string') out.sos = search.sos;
    if (search.start === 'create' || search.start === 'join') out.start = search.start;
    const tab = parseCrewTab(search.tab);
    if (tab) out.tab = tab;
    // The router spreads the raw search under this result, so a dropped param must come back as an explicit undefined.
    const prefill = parseMeetingPointPrefillSearch(search);
    return {
      ...out,
      crew: typeof search.crew === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(search.crew) ? search.crew : undefined,
      mp: parseMeetingPointFocusId(search.mp) ?? undefined,
      mpLat: prefill?.mpLat,
      mpLng: prefill?.mpLng,
      mpLabel: prefill?.mpLabel,
      mpLocation: prefill?.mpLocation,
      mpStage: prefill?.mpStage,
    };
  },
  // No guest guard: /crew renders <GuestTeaser mode="crew"/> in place for
  // unauthenticated visitors (parity with the always-visible nav tabs).
});

// /map — full-page map. Public: guests see stages and amenities; crew layers
// render inside the route only for a signed-in user with an active crew.
const mapRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/map',
  component: MapView,
  validateSearch: (s: Record<string, unknown>): { focusStage?: string; sos?: string } => {
    const id = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length <= 100 ? value : null);
    const [focusStage, sos] = [id(s.focusStage), id(s.sos)];
    return { ...(focusStage && { focusStage }), ...(sos && { sos }) };
  },
});

// /crew-plan — one-screen offline-native "what's my crew's plan" digest.
const crewPlanRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/crew-plan',
  component: CrewPlanView,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
  },
});

const accountRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/account',
  component: AccountPage,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
  },
});

const inboxRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/inbox',
  component: InboxView,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
  },
});

// /compare — side-by-side schedule compare with your crew.
// Ported from the legacy `renderCrewSchedule` view in public/views/crew.js.
const compareRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/compare',
  component: CompareView,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
  },
});

// /me — convenience alias so direct visits / old bookmarks land on the
// account page instead of "Not Found".
const meRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/me',
  beforeLoad: async () => {
    throw redirect({ to: '/account' });
  },
});

// /set/:setId — shareable artist deep link. Resolves the set's festival, opens
// its detail panel, then drops the user on the schedule (see routes/set.tsx).
const setRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/set/$setId',
  component: SetDeepLinkView,
});

// /p#<snapshot> — read-only page a phone camera opens from a plan QR. Public:
// no beforeLoad, so signed-out visitors see it.
const planSnapshotRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/p',
  component: PlanSnapshotView,
});

// /friend-picks?from=<ref> - compare a shared picks link with your own and add from it. Public:
// signed-out visitors see the friend's list with a log-in banner (routes/friend-picks.tsx).
const friendPicksRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/friend-picks',
  component: FriendPicksView,
  validateSearch: (s: Record<string, unknown>): { from?: string } => ({
    from: typeof s.from === 'string' ? s.from : undefined,
  }),
});

const adminRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/admin',
  component: AdminPanel,
  validateSearch: parseAdminSearch,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
    if (!isAdmin()) throw redirect({ to: '/' });
  },
});

// /manage: the festivals of the signed-in user's organizations. Any signed-in user may open it; the server
// answers with their organizations only, and a user with none sees the plain "not part of an organization" text.
const manageRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/manage',
  component: ManagePage,
  validateSearch: parseAdminSearch,
  beforeLoad: async ({ location }) => {
    await authReady();
    if (!isAuthenticated()) throw redirect({ to: '/login', search: { next: location.href } });
  },
});

// Route tree
const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  loginDiscordRoute,
  discordSigninRoute,
  discordLinkRoute,
  registerRoute,
  finishSignupRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  verifyEmailRoute,
  cardsRoute,
  timelineRoute,
  picksRoute,
  crewRoute,
  crewPlanRoute,
  mapRoute,
  gridRoute,
  festivalModeRoute,
  wrapRoute,
  rateRoute,
  caughtRoute,
  accountRoute,
  inboxRoute,
  meRoute,
  compareRoute,
  setRoute,
  planSnapshotRoute,
  friendPicksRoute,
  adminRoute,
  manageRoute,
]);

// True while the browser's Back or Forward starts a navigation. The listener must stand above the router: the router adds its
// own when it is made, and the window calls the two in that order. It is not router.history.subscribe, because a router
// whose history has a subscriber does not load by itself before it is mounted.
let throughHistory = false;
window.addEventListener('popstate', () => {
  // When a page with unsaved changes refuses a Back, the history steps forward again to the page that is still open. The
  // router ignores that step, so counting it would make the next link look like a Back.
  const { pathname, search, hash } = window.location;
  throughHistory = router.history.location.href !== pathname + search + hash;
});

// Router instance
export const router = new Router({
  routeTree,
  notFoundMode: 'root',
  defaultNotFoundComponent: NotFoundPage,
  // Per-route Suspense fallbacks above handle the chunk-load skeleton; this
  // default only fires for beforeLoad redirects + route-level pending states.
  defaultPendingComponent: MinimalFallback,
  defaultPendingMs: 200,
  defaultErrorComponent: RouteErrorBoundary,
});

// ── Route-change focus management (WCAG 2.4.3) ─────────────────────
// After each navigation, move focus to the page h1 (else #main-content) so screen-reader
// users land at the start of the new page instead of staying on the
// link/button they clicked. Uses two rAFs to let lazy-loaded route
// components mount before focusing (mirrors AppShell scroll-reset).
// Seed with the current path so the initial page load (which resolves once at
// startup) doesn't yank focus to #main-content — only genuine in-app
// navigations, where nextPath differs from the seeded path, move focus.
let lastPath = router.state.location.pathname;
let focusedBefore: Element | null = null;
router.subscribe('onBeforeNavigate', ({ fromLocation, toLocation, pathChanged, hrefChanged }) => {
  focusedBefore = document.activeElement;
  leavePage(pathChanged ? fromLocation?.pathname : undefined, toLocation, throughHistory);
  // A Back that a page with unsaved changes refused also comes here, with the address unchanged.
  if (throughHistory && hrefChanged) {
    // This Back changed the page, so an open set panel, artist sheet, account menu, festival picker or list of failed
    // changes must not stay on top of it. useBackCloses has the Back that does not. Not every overlay closes: a staged
    // crew invite or a typed SOS message would be lost.
    const { setDetailSet, setDetailAutoSpotify } = useUIStore.getState();
    setDetailSet(null);
    setDetailAutoSpotify(false);
    useArtistSheetStore.getState().close();
    closeForPageBack();
  }
  throughHistory = false;
});
router.subscribe('onResolved', () => {
  const nextPath = router.state.location.pathname;
  if (nextPath === lastPath) return;
  lastPath = nextPath;
  const before = focusedBefore;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const main = document.getElementById('main-content');
      // The new page already placed focus itself (for example /picks#clashes): keep it.
      const placed = document.activeElement;
      if (main && placed !== before && placed !== document.body && main.contains(placed)) return;
      if (main) {
        // The page's h1 names the new page; <main> has no accessible name. Fall back to <main> before the route mounts.
        const target = main.querySelector<HTMLElement>('h1') ?? main;
        // tabIndex=-1 allows focus without adding to tab order
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    });
  });
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
