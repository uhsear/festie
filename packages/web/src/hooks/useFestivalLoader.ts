import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared';
import { api } from '@festie/shared/services/api';
import { useFestivalStore, followTodayOnResume } from '@festie/shared/stores';
import { selectedViewerFor } from '@festie/shared/stores/festivalDataStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { isValidInviteCode, pickDefaultFestival } from '@festie/shared/utils';
import type { Festival } from '@festie/shared/types';
import { PENDING_JOIN_KEY } from '../components/auth/invite';
import { probeSession } from '../lib/sessionProbe';
import { useToast } from '../lib/toastContext';

const REF_KEY = 'festie-ref';
const REF_PATTERN = /^[a-z0-9_-]{1,40}$/;
// The id goes into a request path, so only plain slug or UUID characters may through.
const LINKED_ID = /^[\w-]{1,64}$/;
const EDITOR_PATH = /^\/(admin|manage)(\/|$)/;
// A /set/<id> link names its own festival: the route finds it from the set.
const SET_LINK_PATH = /^\/set\/[^/]+/;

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

type LoadEntry = { promise: Promise<void>; doneAt: number | null; viewer: string };
const sharedLoads = new Map<string, LoadEntry>();
// A load that just finished still answers a repeat call, so the sign-in handoff and the effects of the shell it
// leads to (which run a moment later) ask the server once between them.
const SETTLED_REUSE_MS = 5000;

const viewerKey = () => useAuthStore.getState().user?.id ?? 'guest';

/**
 * One load per key. A repeat call shares the pending promise when `canJoin` accepts it (by default: the same
 * viewer started it, so a logout or an account switch never reuses the old answer); a settled one is reused only
 * while `stillLoaded` confirms the store still holds its result. A failed load is forgotten.
 */
function shareLoad(
  key: string,
  run: () => Promise<void>,
  stillLoaded: () => boolean = () => false,
  canJoin: (pending: LoadEntry) => boolean = (pending) => pending.viewer === viewerKey(),
): Promise<void> {
  const hit = sharedLoads.get(key);
  if (hit && (hit.doneAt === null ? canJoin(hit) : Date.now() - hit.doneAt < SETTLED_REUSE_MS && stillLoaded())) {
    return hit.promise;
  }
  const entry: LoadEntry = { promise: Promise.resolve(), doneAt: null, viewer: viewerKey() };
  entry.promise = run().then(
    () => {
      entry.doneAt = Date.now();
    },
    (err) => {
      if (sharedLoads.get(key) === entry) sharedLoads.delete(key);
      throw err;
    },
  );
  sharedLoads.set(key, entry);
  return entry.promise;
}

/**
 * Selects a festival once for every caller: the list effect, the profile effect, the sign-in handoff and the
 * /set/<id> link all ask for the same one within a moment.
 * A select the session probe overtook (started as a guest, finished as a user) is shared too, since the store reads
 * the user only after the festival request returns. If it fetched no profiles for the viewer now asking, this runs
 * it once more. A festival switch or a logout in between never shares: the pending select no longer holds its data.
 */
export function shareSelect(selectFestival: (id: string) => Promise<void>, festivalId: string): Promise<void> {
  const viewer = viewerKey();
  // A guest asks for the festival only, which any select provides. A user also needs their own profiles; null:
  // the store has not said whose it loaded, so there is nothing to contradict.
  const loadedForViewer = () => viewer === 'guest' || (selectedViewerFor(festivalId) ?? viewer) === viewer;
  const run = () =>
    shareLoad(
      `select:${festivalId}`,
      () => selectFestival(festivalId),
      () => {
        const s = useFestivalStore.getState();
        return s.currentFestival?.id === festivalId && s._cachedFestivalId === festivalId && loadedForViewer();
      },
      (pending) => {
        const current = useFestivalStore.getState().currentFestivalId;
        return (current == null || current === festivalId) && (pending.viewer === viewer || pending.viewer === 'guest');
      },
    );
  return run().then(() => (loadedForViewer() ? undefined : run()));
}

/** One festival-list request at a time per viewer: the list effect and /set/<id> both need it on a cold load. */
export const shareFestivalList = (loadFestivals: () => Promise<void>) => shareLoad('festivals', loadFestivals);

const shareLoadCrews = (loadCrews: () => Promise<void>) => shareLoad(`crews:${viewerKey()}`, loadCrews);

const PUBLIC_LIST_REUSE_MS = 5 * 60_000;
type PublicList = { at: number; promise: Promise<Festival[] | null>; list: Festival[] | null };
let publicList: PublicList | null = null;

/** The public festival list as a visitor sees it, kept off the stores. `list` stays null until it is read, or if it cannot be. */
function loadPublicList(): PublicList {
  if (publicList && Date.now() - publicList.at < PUBLIC_LIST_REUSE_MS) return publicList;
  const entry: PublicList = {
    at: Date.now(),
    list: null,
    promise: api
      .get<Festival[]>('/festivals')
      .then((list) => (Array.isArray(list) ? list : null))
      .catch(() => null),
  };
  publicList = entry;
  void entry.promise.then((list) => {
    entry.list = list;
    if (!list && publicList === entry) publicList = null;
  });
  return entry;
}

/**
 * Warms the festival list the sign-in handoff needs for a visitor with no remembered festival. The sign-in page
 * calls it when a field gains focus, so it adds nothing before the page's load event.
 */
export function prefetchFestivalList(): void {
  // A remembered festival or a deep link is opened without the list.
  if (navigator.onLine === false || useFestivalStore.getState().currentFestivalId || readLinkedId()) return;
  loadPublicList();
}

/** Opens the festival the shell would open for a visitor who just signed in. */
function openFestivalForSignIn(isAdmin: boolean) {
  if (readLinkedId()) return;
  const { selectFestival, currentFestivalId, guestPicks, guestInterests } = useFestivalStore.getState();
  if (Object.keys(guestPicks ?? {}).length > 0 || Object.keys(guestInterests ?? {}).length > 0) return;
  const warn = (err: unknown) => console.warn('Festival select failed', err);
  if (currentFestivalId) {
    shareSelect(selectFestival, currentFestivalId).catch(warn);
    return;
  }
  if (isAdmin || navigator.onLine === false) return;
  const open = (list: Festival[] | null) => {
    // The visitor may have chosen a festival, or left, while the list loaded.
    if (!list || !useAuthStore.getState().user || useFestivalStore.getState().currentFestivalId) return;
    const pick = pickDefaultFestival(list);
    if (pick) shareSelect(selectFestival, pick.id).catch(warn);
  };
  const entry = loadPublicList();
  // A list that is already here is used in this call: a promise callback would queue behind the renders below.
  if (entry.list) open(entry.list);
  else void entry.promise.then(open);
}

/**
 * Called by the sign-in page the moment the login request succeeds, so the festival, its profiles and the crews
 * start loading without waiting for the shell to render. The effects below then find the work in flight.
 * It leaves the festival to those effects, in their own order, when a deep link, an admin's unpublished list or a
 * guest's picks (merged by the sign-in itself) make that order matter.
 */
export function startSignedInHandoff(): void {
  const { user, isAdmin } = useAuthStore.getState();
  if (!user) return;
  // The festival goes first: its request leaves in this call, ahead of the renders the crews state change queues.
  openFestivalForSignIn(isAdmin);
  shareLoadCrews(useCrewStore.getState().loadCrews).catch((err) => console.warn('Crews load failed', err));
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
      // A guest page's route guard may have settled it already, or confirmed a cookie-only user a moment ago.
      const { user, sessionChecked, sessionVerified } = useAuthStore.getState();
      if (user ? sessionVerified : sessionChecked) return;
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
    if (earlyId) shareSelect(selectFestival, earlyId).catch((err) => console.warn('Festival select failed', err));
    const onSetLink = SET_LINK_PATH.test(window.location.pathname);
    shareFestivalList(loadFestivals)
      .then(() => {
        const fests = useFestivalStore.getState().festivals;
        if (linkedId) stripFestivalParam();
        const pickFallback = () => {
          const cached = useFestivalStore.getState().currentFestival;
          // Signed-in users revalidate in the effect below; guests would otherwise keep the cache forever.
          if (cached && !useAuthStore.getState().user && cached.id !== earlyId) {
            shareSelect(selectFestival, cached.id).catch((err) => console.warn('Festival select failed', err));
          }
          // A festival chosen while the list loaded (crew festival, push landing) keeps its place while its
          // select is in flight. An id whose select failed has no data: retry it, or pick a default if it is gone.
          const { currentFestivalId: chosenId, isLoading } = useFestivalStore.getState();
          if (fests.length === 0 || cached || (chosenId && isLoading)) return;
          // The /set/<id> route opens the festival of its set, and the default one if it finds none.
          if (onSetLink && !chosenId) return;
          const pick = fests.find((f) => f.id === chosenId) ?? pickDefaultFestival(fests);
          if (pick) shareSelect(selectFestival, pick.id).catch((err) => console.warn('Festival select failed', err));
        };
        if (linkedId && fests.some((f) => f.id === linkedId)) {
          shareSelect(selectFestival, linkedId).catch((err) => console.warn('Festival select failed', err));
          return;
        }
        // The list holds active festivals only, but GET /festivals/:id also serves an archived one (the
        // archived /f/ page links here). Open it; fall back to the default pick only if that load fails.
        if (linkedId && LINKED_ID.test(linkedId)) {
          shareSelect(selectFestival, linkedId).catch((err) => {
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
      shareLoadCrews(loadCrews).catch((err) => console.warn('Crews load failed', err));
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
    if (!isValidInviteCode(code)) {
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

  // Re-fetch festival profiles on login once a festival is selected. A select made straight on the store (the
  // picker, a crew invite) already fetched them for this user, so its new id does not load the festival again.
  useEffect(() => {
    if (userId && currentFestivalId && !holdFestivals && selectedViewerFor(currentFestivalId) !== userId) {
      shareSelect(selectFestival, currentFestivalId).catch((err) => console.warn('Festival select failed', err));
    }
  }, [userId, currentFestivalId, selectFestival, holdFestivals]);

  return { pendingJoinCode, clearPendingJoin };
}
