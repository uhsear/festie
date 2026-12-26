import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { Building2, ChevronDown, Gauge, Loader, LogOut, Sparkles, WifiOff } from 'lucide-react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { ACCOUNT_COPY, ACCOUNT_SECTIONS, COPY } from '@festie/shared/constants';
import type { AccountSectionId } from '@festie/shared/constants';
import AccountIdentityCard from '../components/account/AccountIdentityCard';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import ProfileSection from '../components/account/ProfileSection';
import EmailSection from '../components/account/EmailSection';
import PaymentHandlesSection from '../components/account/PaymentHandlesSection';
import PasswordSection from '../components/account/PasswordSection';
import SignInMethodsSection from '../components/account/SignInMethodsSection';
import NotificationSection from '../components/account/NotificationSection';
import PublicScheduleSection from '../components/account/PublicScheduleSection';
import PrivacySection from '../components/account/PrivacySection';
import DevicesSection from '../components/account/DevicesSection';
import HelpSection from '../components/account/HelpSection';
import ThemeSection from '../components/account/ThemeSection';
import HapticsSection from '../components/account/HapticsSection';
import HistorySection from '../components/account/HistorySection';
import DataExportSection from '../components/account/DataExportSection';
import DangerZone from '../components/account/DangerZone';
import LowPowerToggle from '../components/features/LowPowerToggle';
import OfflineReadinessCard from '../components/features/OfflineReadinessCard';
import SignOutDialog from '../components/layout/SignOutDialog';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { unregisterPushOnSignOut } from '../hooks/usePushNotifications';

/** Input that can start a scroll. Assistive tech raises focusin, not wheel or keys. */
const USER_INPUT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'focusin'];

/**
 * Scrolls to a section, moves focus to it once, and re-pins it every 100 ms for 2 s, because sections above it fetch
 * after they mount and still shift the layout. Stops as soon as the user scrolls or focus moves. Returns the
 * stop function.
 */
function pinSection(id: string): () => void {
  const pin = () => document.getElementById(id)?.scrollIntoView();
  const stop = () => {
    window.clearInterval(timer);
    window.clearTimeout(timeout);
    USER_INPUT_EVENTS.forEach((e) => window.removeEventListener(e, stop));
  };
  pin();
  document.getElementById(id)?.focus({ preventScroll: true });
  const timer = window.setInterval(pin, 100);
  const timeout = window.setTimeout(stop, 2000);
  USER_INPUT_EVENTS.forEach((e) => window.addEventListener(e, stop, { passive: true }));
  return stop;
}

export default function AccountPage() {
  return (
    <RenderErrorBoundary name="account">
      <AccountPageInner />
    </RenderErrorBoundary>
  );
}

/**
 * Account screen — mirrors packages/mobile/app/(tabs)/account.tsx.
 *
 * Renders ACCOUNT_SECTIONS (@festie/shared) in order, the same list mobile
 * maps, so the two pages cannot drift. Each section renders as a small
 * uppercase `label`-role header above its body; an empty label renders no
 * header, and `adminOnly` sections show for admins only. The section
 * sub-components own their own Card chrome. Auth gate is unchanged.
 */
function AccountPageInner() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const logout = useAuthStore((s) => s.logout);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  // True from the tap until the question shows: it first looks for a check-in timer.
  const [asking, setAsking] = useState(false);
  // A rail jump mounts every section first: the ones above the target would otherwise mount during the scroll and push it away.
  const [mountAll, setMountAll] = useState(false);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const festival = useFestivalStore((s) => s.currentFestival);

  useEffect(() => {
    // Keep the hash so /delete-account's link lands on the danger zone after sign-in.
    if (!user) navigate({ to: '/login', search: { next: `/account${window.location.hash}` } }).catch(() => {});
  }, [user, navigate]);
  // The public /delete-account page links to /account#danger and the inbox to /account#notifications. useScrollReset
  // leaves a hash target alone.
  const hasUser = !!user;
  // The section that the URL names. From the router, so a menu row pressed on this page moves to its section too.
  const hashTarget = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (!hasUser || !hashTarget) return;
    return pinSection(hashTarget);
  }, [hasUser, hashTarget]);
  if (!user) return null;

  const handleSignOut = async () => {
    setConfirmSignOut(false);
    try {
      await unregisterPushOnSignOut();
      await logout();
    } catch (e) {
      console.error('Logout failed:', e);
    }
    await navigate({ to: '/login' });
  };

  const visibleSections = ACCOUNT_SECTIONS.filter((s) => !('adminOnly' in s) || isAdmin);
  // The rail lists every labelled section, so it cannot drift from the page.
  const railSections = visibleSections.filter((s) => s.label);

  const body: Record<AccountSectionId, React.ReactNode> = {
    account: (
      <>
        <div id="profile" tabIndex={-1} data-focus-sink>
          <ProfileSection user={user} />
          <EmailSection />
          <PaymentHandlesSection />
        </div>
        <div id="sign-in" tabIndex={-1} data-focus-sink>
          <LazyMount eager={mountAll || hashTarget === 'sign-in'}>
            <PasswordSection />
            <SignInMethodsSection />
            <DevicesSection />
          </LazyMount>
        </div>
      </>
    ),
    notifications: <NotificationSection />,
    privacy: (
      <>
        <PrivacySection />
        <PublicScheduleSection />
      </>
    ),
    offline: (
      <>
        {festival ? (
          <OfflineReadinessCard festivalId={festival.id} festivalName={festival.name} className="mb-4 py-2" />
        ) : null}
        <LowPowerToggle />
        <DataExportSection />
      </>
    ),
    appearance: (
      <>
        <ThemeSection />
        <HapticsSection />
      </>
    ),
    festivals: (
      <>
        {!!user.organizations?.length && (
          <Link
            to="/manage"
            className="flex items-center gap-3 border-b border-border-light py-3 min-h-11 hover:bg-surface-hover"
          >
            <Building2 className="h-5 w-5 text-accent-aqua" aria-hidden="true" />
            <span className="flex flex-col">
              <span className="text-sm font-semibold text-text-primary">{ACCOUNT_COPY.manageTitle}</span>
              <span className="text-xs text-text-secondary">{ACCOUNT_COPY.manageHint}</span>
            </span>
          </Link>
        )}
        <Link
          to="/wrap"
          className="flex items-center gap-3 border-b border-border-light py-3 min-h-11 hover:bg-surface-hover"
        >
          <Sparkles className="h-5 w-5 text-accent-aqua" aria-hidden="true" />
          <span className="flex flex-col">
            <span className="text-sm font-semibold text-text-primary">{COPY.wrap.name}</span>
            <span className="text-xs text-text-secondary">{COPY.wrap.hint}</span>
          </span>
        </Link>
        <HistorySection />
      </>
    ),
    help: <HelpSection />,
    admin: (
      <Link
        to="/admin"
        className="flex items-center gap-3 border-b border-border-light py-3 min-h-11 hover:bg-surface-hover"
      >
        <Gauge className="w-5 h-5 shrink-0 text-accent-aqua" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-text-primary">{ACCOUNT_COPY.adminTitle}</span>
          <span className="block text-xs text-text-muted">{ACCOUNT_COPY.adminHint}</span>
        </span>
      </Link>
    ),
    signOut: (
      <>
        <button
          type="button"
          onClick={() => {
            if (confirmSignOut) return;
            setConfirmSignOut(true);
            setAsking(true);
          }}
          aria-disabled={asking || undefined}
          aria-busy={asking || undefined}
          className="flex w-full items-center gap-3 border-b border-border-light py-3 min-h-11 text-sm font-semibold text-text-danger hover:bg-surface-hover"
        >
          <LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />
          {COPY.auth.signOut}
          {asking && (
            <>
              <Loader className="ml-auto size-5 shrink-0 animate-spin" aria-hidden="true" />
              <span className="sr-only">, loading</span>
            </>
          )}
        </button>
        <SignOutDialog open={confirmSignOut} onOpenChange={setConfirmSignOut} onSignOut={handleSignOut} onReady={() => setAsking(false)} />
      </>
    ),
    danger: <DangerZone />,
  };

  return (
    <div className="bg-bg-primary">
      <div className="max-w-[600px] lg:max-w-[60rem] mx-auto pb-6 space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
        {/* This column stretches to the height of the settings, which is what lets the rail stay sticky. */}
        <div className="space-y-4 lg:space-y-2 min-w-0">
          <h1 className="text-xl font-display font-bold text-text-primary">{ACCOUNT_COPY.title}</h1>

          <AccountIdentityCard />

          <SectionRail sections={railSections} onBeforeJump={() => flushSync(() => setMountAll(true))} />
        </div>
        <div className="space-y-4 min-w-0 lg:[&_form]:max-w-[480px]">
          {offlineMode ? (
            <p
              id={ACCOUNT_COPY.offlineNoteId}
              role="status"
              className="flex items-center gap-2 rounded-lg border border-border-light bg-bg-card px-3 py-2 text-sm text-text-secondary"
            >
              <WifiOff className="h-4 w-4 shrink-0 text-accent-amber" aria-hidden="true" />
              {ACCOUNT_COPY.offlineNote}
            </p>
          ) : null}

          {visibleSections.map((s) => (
            <Section key={s.id} id={s.id} label={s.label} lazy={LAZY_SECTIONS.has(s.id)} eager={mountAll || s.id === hashTarget}>
              {body[s.id]}
            </Section>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Labeled section wrapper: a small uppercase `label`-role header above the
 * section body. Mirrors the mobile `sectionLabel` type style. An empty label
 * renders the body with no header.
 */
function Section({
  id,
  label,
  lazy,
  eager,
  children,
}: {
  id: string;
  label: string;
  lazy: boolean;
  eager: boolean;
  children: React.ReactNode;
}) {
  return (
    <div id={id} tabIndex={-1} data-focus-sink className="scroll-mt-4 space-y-3">
      {label ? (
        <h2 className="px-1 text-xs font-semibold text-text-secondary uppercase tracking-[.8px]">{label}</h2>
      ) : null}
      {lazy ? <LazyMount eager={eager}>{children}</LazyMount> : children}
    </div>
  );
}

// The first screen is the identity card, profile, email and payment. These sections sit below it, and most of them fetch
// when they mount, so each waits until it is near the viewport. The links, sign-out row and admin row fetch nothing.
const LAZY_SECTIONS: ReadonlySet<string> = new Set([
  'notifications',
  'privacy',
  'offline',
  'appearance',
  'festivals',
  'help',
  'danger',
]);
// How far below the viewport a section starts to mount, so it is ready before the user scrolls to it.
const LAZY_MARGIN = '600px 0px';
const LAZY_PLACEHOLDER_HEIGHT = 160;

/** The nearest ancestor that scrolls vertically, or null for the viewport. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'auto' || overflowY === 'scroll') return p;
  }
  return null;
}

/**
 * Mounts its children when they come within LAZY_MARGIN of the viewport, or at once for `eager` (a deep-link target,
 * or every section after a rail jump) and when IntersectionObserver is missing. An empty box holds a height until then.
 * It adds no wrapper after mounting, so the children stay direct children of the section.
 */
function LazyMount({ eager, children }: { eager: boolean; children: React.ReactNode }) {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  const holder = useRef<HTMLDivElement>(null);
  const mounted = eager || near;
  useEffect(() => {
    const el = holder.current;
    if (mounted || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      // The page scrolls inside the main area, which clips the section, so a viewport root would ignore the margin.
      { root: scrollParent(el), rootMargin: LAZY_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [mounted]);
  if (!mounted) return <div ref={holder} aria-hidden="true" style={{ minHeight: LAZY_PLACEHOLDER_HEIGHT }} />;
  return <>{children}</>;
}

type RailSection = { id: string; label: string };

/**
 * The id of the section for aria-current, and a function to call after a jump to one. That is the topmost section on
 * screen, in page order, or the one the user jumped to until they scroll: a page that ends too soon cannot bring a
 * section near its end to the top.
 */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState<string | null>(null);
  const jumped = useRef<{ id: string; userInput: boolean } | null>(null);
  // An address with a section (/account#help) is a jump to it, also when only the hash changes on this page.
  const hash = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (!hash) return;
    jumped.current = { id: hash, userInput: false };
    // An unknown name keeps the mark of now: nothing moves, so nothing would set it again before a scroll.
    if (document.getElementById(hash)) setActive(hash);
  }, [hash]);
  const key = ids.join('|');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const sectionIds = key.split('|');
    const visible = new Set<string>();
    // The app scrolls inside the main area, not the window.
    const first = document.getElementById(sectionIds[0] ?? '');
    const scroller = first && scrollParent(first);
    const update = () => {
      if (jumped.current && sectionIds.includes(jumped.current.id)) return setActive(jumped.current.id);
      // The last section is short, so at the page bottom it never reaches the top band; pick it then.
      const { scrollTop, clientHeight, scrollHeight } = scroller ?? document.documentElement;
      const atBottom = scrollHeight > clientHeight && scrollTop + clientHeight >= scrollHeight - 2;
      // At the top, the first section can start below the band.
      setActive(atBottom ? (sectionIds.at(-1) ?? null) : (sectionIds.find((id) => visible.has(id)) ?? sectionIds[0] ?? null));
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        update();
      },
      // A jump lands a section 16px below the top edge (scroll-mt-4), where the one above still touches that edge
      // and counts as visible. The band starts between the two.
      { root: scroller, rootMargin: '-8px 0px -60% 0px' },
    );
    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    // The jump itself scrolls, and so does content that loads after it. Only a scroll after user input ends the jump.
    // The pin moves focus to the section itself, which is not the user's input.
    const onInput = (e: Event) => {
      if (!jumped.current) return;
      if (e.type === 'focusin' && e.target === document.getElementById(jumped.current.id)) return;
      jumped.current.userInput = true;
    };
    const onScroll = () => {
      if (jumped.current?.userInput) jumped.current = null;
      update();
    };
    const scrollTarget = scroller ?? window;
    scrollTarget.addEventListener('scroll', onScroll, { passive: true });
    USER_INPUT_EVENTS.forEach((e) => window.addEventListener(e, onInput, { passive: true }));
    return () => {
      scrollTarget.removeEventListener('scroll', onScroll);
      USER_INPUT_EVENTS.forEach((e) => window.removeEventListener(e, onInput));
      observer.disconnect();
    };
  }, [key]);
  const markJump = (id: string) => {
    jumped.current = { id, userInput: false };
    setActive(id);
  };
  return [active, markJump] as const;
}

function SectionRail({ sections, onBeforeJump }: { sections: readonly RailSection[]; onBeforeJump: () => void }) {
  const [active, markJump] = useActiveSection(sections.map((s) => s.id));
  const stopPin = useRef<(() => void) | null>(null);
  useEffect(() => () => stopPin.current?.(), []);
  const jump = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    // Close the <lg menu first so its height is gone before the scroll lands.
    e.currentTarget.closest('details')?.removeAttribute('open');
    onBeforeJump();
    stopPin.current?.();
    stopPin.current = pinSection(id);
    // After the pin, whose focus move is not the user's.
    markJump(id);
  };
  const list = (
    <ul className="m-0 list-none space-y-1 p-0">
      {sections.map((r) => (
        <li key={r.id}>
          <a
            href={`#${r.id}`}
            onClick={(e) => jump(e, r.id)}
            aria-current={active === r.id ? 'location' : undefined}
            className={`flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold hover:bg-surface-hover ${
              active === r.id
                ? 'bg-surface-hover text-text-primary'
                : r.id === 'danger'
                  ? 'text-text-danger'
                  : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {r.label}
          </a>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <nav aria-label="Account sections" className="hidden lg:block sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto">
        {list}
      </nav>
      <details className="group mb-4 lg:hidden rounded-xl border border-border-light bg-bg-card">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between px-3 text-sm font-semibold text-text-secondary">
          {ACCOUNT_COPY.railJump}
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <nav aria-label="Jump to a section" className="px-1 pb-2">
          {list}
        </nav>
      </details>
    </>
  );
}
