import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared';
import { useFestivalStore, followTodayOnResume } from '@festie/shared/stores';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { pickDefaultFestival } from '@festie/shared/utils';
import { PENDING_JOIN_KEY } from '../components/auth/invite';
import { probeSession } from '../lib/sessionProbe';
import { useToast } from '../lib/toastContext';

const REF_KEY = 'festie-ref';
const REF_PATTERN = /^[a-z0-9_-]{1,40}$/;
// The id goes into a request path, so only plain slug or UUID characters may through.
const LINKED_ID = /^[\w-]{1,64}$/;
const EDITOR_PATH = /^\/(admin|manage)(\/|$)/;

function stripJoinCrewParam() {
  const url = new URL(window.location.href);
  url.searchParams.delete('joinCrew');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

/** The ?festival= deep-link id, which this hook is the only reader of. On /admin and /manage the param is the festival being edited, not a link. */
function readLinkedId(): string | null {
  return EDITOR_PATH.test(window.location.pathname) ? null : new URLSearchParams(window.location.search).get('festival');
}

/** Drops only ?festival= so ?ref= and the rest survive. */
function stripFestivalParam() {
  const url = new URL(window.location.href);
  url.searchParams.delete('festival');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

/** Remembers an anonymous ?ref= source for sign-up counts. The first valid value wins. */
function captureRef() {
  try {
    const ref = new URLSearchParams(window.location.search).get('ref')?.toLowerCase();
    if (ref && REF_PATTERN.test(ref) && !sessionStorage.getItem(REF_KEY)) sessionStorage.setItem(REF_KEY, ref);
  } catch {
    /* sessionStorage unavailable */
  }
}

/** The ?ref= source captured on this visit, for the register request. */
export function readSignupRef(): string | undefined {
  try {
    return sessionStorage.getItem(REF_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Handles all festival/session/crew bootstrapping logic:
 * - Session check on mount
 * - Auto-load festivals + select first one
 * - Load crews when user logs in
 * - ?joinCrew=<code> deep-link handling: stages the code as `pendingJoinCode`
 *   for JoinCrewSheet to confirm -- it is never joined automatically without
 *   explicit user consent -- including the code a guest carried through sign-up
 * - ?ref=<source> capture for anonymous sign-up counts
 * - Re-fetch profiles on login
 *
 * `deferFestivals` holds the festival fetches back while a sign-in or sign-up page is shown, which has no use
 * for them; they run once, as soon as the visitor first leaves it.
 */
export function useFestivalLoader({ deferFestivals = false }: { deferFestivals?: boolean } = {}) {
  const navigate = useNavigate();
  const userId = useAuthStore((s) => s.user?.id);
  const loadFestivals = useFestivalStore((s) => s.loadFestivals);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  const currentFestivalId = useFestivalStore((s) => s.currentFestival?.id);
  const loadCrews = useCrewStore((s) => s.loadCrews);
  const { toast } = useToast();
  const joinAttemptedRef = useRef<string | null>(null);
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(null);
  // A deep link on a page that defers the fetches (/login?festival=...) is still honoured once the visitor leaves it.
  const landingLinkRef = useRef<string | null | undefined>(undefined);
  if (landingLinkRef.current === undefined) landingLinkRef.current = readLinkedId();
  // Latched: the hold ends once, so a later trip through a sign-in page does not refetch.
  const releasedRef = useRef(false);
  if (!deferFestivals) releasedRef.current = true;
  const holdFestivals = !releasedRef.current;

  useEffect(captureRef, []);

  // Check session once on mount. On web the httpOnly cookie is the session, so a
  // cookie-only session (no persisted user) must still be probed; a guest pays one 401.
  // Wait for zustand persist rehydration first so the probe cannot race it.
  useEffect(() => {
    let cancelled = false;
    const persist = (
      useAuthStore as unknown as {
        persist?: { hasHydrated: () => boolean; onFinishHydration: (cb: () => void) => () => void };
      }
    ).persist;
    const probe = () => {
      if (cancelled) return;
      // A guest page's route guard may have settled it already.
      const { user, sessionChecked } = useAuthStore.getState();
      if (!user && sessionChecked) return;
      probeSession().catch((err) => console.warn('Session check failed', err));
    };
    if (!persist || persist.hasHydrated()) {
      probe();
      return () => {
        cancelled = true;
      };
    }
    const unsub = persist.onFinishHydration(() => {
      unsub();
      probe();
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  // Auto-load festivals + select first one on boot (mirrors legacy init())
  useEffect(() => {
    if (holdFestivals) return;
    // ?festival=<id> from a public festival page, an email or a push; this hook is its only reader.
    const linkedId = landingLinkRef.current ?? readLinkedId();
    landingLinkRef.current = null;
    // A guest's cached festival is selected after the list anyway, and the cache already fills the screen, so
    // start its refresh beside the list. Offline it would only fail twice. A signed-in user's is refreshed by
    // the effect below, and a deep link keeps its own order.
    const authHydrated = (useAuthStore as unknown as { persist?: { hasHydrated: () => boolean } }).persist?.hasHydrated() ?? true;
    const earlyId =
      !linkedId && authHydrated && !useAuthStore.getState().user && navigator.onLine !== false
        ? useFestivalStore.getState().currentFestival?.id
        : undefined;
    if (earlyId) selectFestival(earlyId).catch((err) => console.warn('Festival select failed', err));
    loadFestivals()
      .then(() => {
        const fests = useFestivalStore.getState().festivals;
        if (linkedId) stripFestivalParam();
        const pickFallback = () => {
          const cached = useFestivalStore.getState().currentFestival;
          // Signed-in users revalidate in the effect below; guests would otherwise keep the cache forever.
          if (cached && !useAuthStore.getState().user && cached.id !== earlyId) {
            selectFestival(cached.id).catch((err) => console.warn('Festival select failed', err));
          }
          // A festival chosen while the list loaded (crew festival, push landing) keeps its place while its
          // select is in flight. An id whose select failed has no data: retry it, or pick a default if it is gone.
          const { currentFestivalId: chosenId, isLoading } = useFestivalStore.getState();
          if (fests.length === 0 || cached || (chosenId && isLoading)) return;
          const pick = fests.find((f) => f.id === chosenId) ?? pickDefaultFestival(fests);
          if (pick) selectFestival(pick.id).catch((err) => console.warn('Festival select failed', err));
        };
        if (linkedId && fests.some((f) => f.id === linkedId)) {
          selectFestival(linkedId).catch((err) => console.warn('Festival select failed', err));
          return;
        }
        // The list holds active festivals only, but GET /festivals/:id also serves an archived one (the
        // archived /f/ page links here). Open it; fall back to the default pick only if that load fails.
        if (linkedId && LINKED_ID.test(linkedId)) {
          selectFestival(linkedId).catch((err) => {
            console.warn('Linked festival select failed', err);
            pickFallback();
          });
          return;
        }
        pickFallback();
      })
      .catch((err) => console.warn('Festival list load failed', err));
  }, [loadFestivals, selectFestival, userId, holdFestivals]); // userId: refetch after sign-in/out, logout resets the stores

  // Tab back to the app on a later day: move the day tab to today (no fetch).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') followTodayOnResume();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Load crews whenever auth state transitions to logged-in
  useEffect(() => {
    if (userId) {
      loadCrews().catch((err) => console.warn('Crews load failed', err));
    }
  }, [userId, loadCrews]);

  // ?joinCrew=<inviteCode> deep-link handler. Validates the code's shape
  // (mirrors routes/crew-invites.ts:156's own check) and STAGES it for explicit
  // confirmation in JoinCrewSheet -- a bare link must never silently enroll a
  // logged-in visitor. A guest's code is stashed in sessionStorage across
  // sign-up/sign-in; once signed in it is read back here and staged. The server
  // creates the festival profile on join, so no festival context is awaited.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('joinCrew');

    if (!userId) {
      if (!raw || joinAttemptedRef.current === raw) return;
      try {
        sessionStorage.setItem(PENDING_JOIN_KEY, raw);
      } catch {
        /* sessionStorage unavailable */
      }
      joinAttemptedRef.current = raw;
      navigate({ to: '/register' });
      return;
    }

    let stashed: string | null = null;
    try {
      stashed = sessionStorage.getItem(PENDING_JOIN_KEY);
      sessionStorage.removeItem(PENDING_JOIN_KEY);
    } catch {
      /* sessionStorage unavailable */
    }
    const code = raw ?? stashed;
    // The guard only dedupes a live URL code. A stashed code was already removed
    // from storage, and the guest branch set the ref to that same code before
    // sign-up, so guarding it would drop the invite.
    if (!code || (raw && joinAttemptedRef.current === raw)) return;

    joinAttemptedRef.current = code;
    if (!/^[a-zA-Z0-9]{4,12}$/.test(code)) {
      stripJoinCrewParam();
      toast('Invalid invite link', 'error');
      return;
    }
    setPendingJoinCode(code);
  }, [userId, navigate, toast]);

  // Dismisses the pending join sheet, whether or not the join happened.
  const clearPendingJoin = () => {
    setPendingJoinCode(null);
    stripJoinCrewParam();
  };

  // Re-fetch festival profiles on login once a festival is selected
  useEffect(() => {
    if (userId && currentFestivalId && !holdFestivals) {
      selectFestival(currentFestivalId).catch((err) => console.warn('Festival select failed', err));
    }
  }, [userId, currentFestivalId, selectFestival, holdFestivals]);

  return { pendingJoinCode, clearPendingJoin };
}
