import { API_BASE, TRUSTED_MUTATION_HEADER } from '../constants/config';
import { useUIStore } from '../stores/uiStore';
import { canQueueOnEdgeError } from './errors';
import { ApiClientError } from './apiError';
import { FESTIVAL_ARCHIVED_CODE, noticeFestivalArchived } from './festivalArchive';
import { knownPickBody, legacyPickBody, withoutNewerPicks } from './pickDeltas';
import { enqueueMutation, drainQueue, rewriteQueued, leftAfterSent, forgetReplacedFailure, forgetSentPicks, madeAtOf } from './offlineQueue';
import { getOfflineQueue, type PendingEntry } from './offlineQueueRegistry';
import { describeMutation } from '../utils/mutationLabel';

type AuthMode = 'cookie' | 'bearer';

interface ApiOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  credentials?: RequestCredentials;
  /** Abort the request after this many ms (default 15000). */
  timeoutMs?: number;
  /**
   * Deterministic id used to coalesce/dedup this mutation in the offline queue.
   * Defaults to a per-resource key for PUT/PATCH/DELETE and a unique key for
   * POST (creates must stay distinct). Only consulted when the request is
   * routed to the offline queue.
   */
  clientId?: string;
  /** Human-readable label surfaced in failedSync if an offline write can't replay. */
  offlineLabel?: string;
  /**
   * Optimistic-create hook (offline POST only). When an offline POST is routed
   * into the write-queue, this is invoked AFTER the mutation is queued with the
   * synthetic optimistic result (`{ ...body, id: clientId, _optimistic: true }`)
   * so the caller can insert a placeholder into its store and render the new
   * entity immediately. Never called for online requests or for
   * PUT/PATCH/DELETE — those paths are unchanged. Optional; existing callers
   * are unaffected.
   */
  onOptimisticCreate?: (result: unknown) => void;
  _bypassOfflineQueue?: boolean;
  /** Set on the resend of a pick write without the sets the server refused (see knownPickBody). */
  _knownSetsOnly?: boolean;
  /** Receives the raw 2xx Response before the body is read (e.g. for its `Date` header). */
  onResponse?: (response: Response) => void;
  /** Return the whole `{ data, meta }` body instead of unwrapping `data`. */
  _envelope?: boolean;
  /** Return the response body as text instead of parsing JSON (e.g. the HTML export). */
  asText?: boolean;
}

let _apiBase = API_BASE;
let _authMode: AuthMode = 'cookie';
let _bearerToken: string | null = null;
let _onUnauthorized: (() => Promise<boolean>) | null = null;
let _refreshPromise: Promise<boolean> | null = null;
/** Counts ended sessions (either auth mode), so a request that outlives its session is not sent again or queued for the next one. */
let _sessionEnds = 0;
/** The last online writes that succeeded, so an older one that times out later is not queued over them. */
let _succeeded: PendingEntry[] = [];
/** Only writes made within one request timeout matter, so this is more than a person can make. */
const MAX_SUCCEEDED = 50;

export function setOnUnauthorized(handler: () => Promise<boolean>): void {
  _onUnauthorized = handler;
}

/** Renew the session through the platform's handler. Requests answered 401 meanwhile wait for this renewal. */
export async function renewSession(): Promise<boolean> {
  if (!_onUnauthorized) return false;
  _refreshPromise ??= _onUnauthorized().finally(() => {
    _refreshPromise = null;
  });
  return _refreshPromise;
}

export function getApiBase(): string {
  return _apiBase;
}

export function setAuthToken(token: string | null): void {
  // The session bearer token is held ONLY in module-local memory; the
  // Authorization header (bearer mode) is built from `_bearerToken` alone.
  // It is deliberately NOT mirrored onto any `window` global — a token
  // reachable from `window` would be readable by any XSS on the page and is
  // pure attack surface, since nothing ever reads it back.
  _bearerToken = token;
}

export function getAuthToken(): string | null {
  return _bearerToken;
}

/** End the session. The web calls this too, although its credential is a cookie. */
export function clearAuthToken(): void {
  _bearerToken = null;
  _sessionEnds += 1;
  _succeeded = [];
}

function isMutatingMethod(method: string = 'GET'): boolean {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(method).toUpperCase());
}

/**
 * Conservative allowlist of paths whose mutations we can safely queue + replay
 * while offline. ONLY user-data writes that are idempotent-enough to replay on
 * reconnect: a profile's picks/notes/reminders, and the crew sub-resources a
 * festival-goer edits in the field. We NEVER queue auth/account/admin/session
 * flows (replaying a stale login is dangerous and meaningless offline) — those
 * fall through to a normal fetch that fails fast with a network error.
 */
const OFFLINE_ELIGIBLE_PATTERNS: RegExp[] = [
  // Profile picks / notes / reminders: PUT /profiles/:id
  /^\/profiles\//,
  // First pick offline: POST /profiles (join) with clientId POST:/profiles:join-<festivalId>. A replay is idempotent.
  /^\/profiles$/,
  // Join-by-code: POST /crews/join. Crew formation is a first-class offline op
  // (festivals = no signal); queue + replay it instead of dropping it. Distinct
  // from the /crews/:id/* sub-resource patterns below, which require a crew id
  // segment and so never match the bare /join path. Duplicate joins on replay
  // are rejected server-side, and a deterministic clientId keyed on the invite
  // code (set at the call site) collapses repeated taps into one queued write.
  /^\/crews\/join(\/|\?|$)/,
  // Crew sub-resources: /crews/:id/<resource>[/...]
  /^\/crews\/[^/]+\/meeting-points(\/|$)/,
  /^\/crews\/[^/]+\/polls(\/|$)/, // includes /polls/:id/vote
  /^\/crews\/[^/]+\/packing(\/|$)/, // includes /packing/:id (claim/edit/delete)
  /^\/crews\/[^/]+\/rides(\/|$)/, // includes /rides/:id (edit/delete)
  /^\/crews\/[^/]+\/expenses(\/|$)/,
  /^\/crews\/[^/]+\/home-base(\/|$)/,
  /^\/crews\/[^/]+\/reminders(\/|$)/,
  // M5: last-synced on-my-way / ETA. PUT with a deterministic clientId
  // (status-<crewId>-<userId>) collapses repeated offline toggles into the
  // latest, replay-safe write — captured offline, delivered on a signal blip.
  /^\/crews\/[^/]+\/status(\/|$)/,
  // T43: my per-day attendance answers. PUT replaces my full set, so a replay is safe.
  /^\/crews\/[^/]+\/days(\/|$)/,
  // Saw it / Skipped marks: PUT /ratings/:setId/caught with clientId caught-<userId>-<setId>.
  /^\/ratings\/[^/]+\/caught$/,
  // Rate / un-rate a set: POST (upsert, last write wins) and DELETE (no-op when absent)
  // on /ratings/:setId. Both replay safely; the call site sets clientId rate-<setId>.
  /^\/ratings\/[^/]+$/,
  // DELIBERATELY ABSENT: /crews/:id/sos, /sos/location, /sos/clear, /sos/seen and
  // /crews/:id/checkin (start and done), and /crews/:id/live-location (a queued
  // fix would replay a stale position hours later). An SOS must be ONLINE-ONLY, and so
  // must a check-in timer. Queuing it would let a "rescue" replay hours later when signal
  // returns — dangerous and misleading. The safe failure here is to TELL the
  // user ("No signal — we cannot tell if your SOS was sent. Use your phone or radio…"),
  // not to silently queue. Never say "not sent" here: only the answer may be lost.
  // These paths match none of the patterns above, so they already fall through
  // to a normal fetch that fails fast offline; this note guards against a future
  // dev "helpfully" adding them.
];

export function isOfflineEligible(path: string): boolean {
  // Strip any query string before matching.
  const p = path.split('?')[0] ?? path;
  return OFFLINE_ELIGIBLE_PATTERNS.some((re) => re.test(p));
}

/** UUID for clientIds; falls back to a random hex string where crypto is absent. */
export function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** What an unsent write must still send after the newer writes that succeeded meanwhile, or null when nothing. */
function leftAfterSucceeded<T extends PendingEntry>(write: T): T | null {
  // By the time they were made: the answers can arrive in another order.
  const newer = _succeeded.filter((sent) => sent.createdAt > madeAtOf(write)).sort((a, b) => a.createdAt - b.createdAt);
  return newer.reduce<T | null>((left, sent) => left && leftAfterSent(sent, left), write);
}

/**
 * Enqueue a replay-safe mutation into the platform offline queue and return a
 * synthetic optimistic result so optimistic UIs don't throw. No gating — the
 * caller decides WHEN to queue (offline-up-front, or on a network failure). `startedAt`: the request left
 * the device then, so the server may already have run it, and an edit queued or sent since is newer and stays.
 */
async function enqueueOfflineMutation<T>(path: string, method: string, options: ApiOptions, startedAt?: number): Promise<T> {
  const maybeSent = startedAt === undefined ? undefined : true;
  // POST creates stay distinct; PUT/PATCH/DELETE coalesce per-resource.
  const clientId = options.clientId ?? (method === 'POST' ? `POST:${path}:${randomId()}` : `${method}:${path}`);
  const label = options.offlineLabel ?? describeMutation(method, path, options.body);
  const body = options.body;
  // apiRequest set this key for the call, so each queued version has its own and its replays dedup.
  const idempotencyKey = Object.entries(options.headers || {}).find(([k]) => k.toLowerCase() === 'idempotency-key')?.[1];

  const optimistic = { ...(body as object), id: clientId, _optimistic: true } as T;
  let showCreate = method === 'POST' ? options.onOptimisticCreate : undefined;
  // Let the caller render the new entity immediately (offline POST only).
  // Wrapped so a buggy callback can never break the queue/return contract.
  const showCreateOnce = () => {
    const show = showCreate;
    showCreate = undefined;
    try {
      show?.(optimistic);
    } catch {
      /* optimistic UI insert is best-effort; the write is already queued */
    }
  };

  const entry = { clientId, idempotencyKey, url: path, method, body, label, maybeSent, createdAt: startedAt ?? Date.now() };
  const left = startedAt === undefined ? entry : leftAfterSucceeded(entry);
  if (left) {
    const { createdAt: madeAt, ...write } = left;
    // Web PWA: hand off to the IndexedDB-backed bridge so the web + RN paths share
    // one durable queue surface per platform.
    const webQueue = getOfflineQueue();
    let stored: boolean;
    if (webQueue) {
      const storing = webQueue.queueMutation({ type: 'api', ...write, startedAt });
      // The web queue already holds a copy that survives a reload. Save the row in the same task, or a quick reload
      // shows "1 change waiting" without it.
      showCreateOnce();
      stored = (await storing) !== null;
    } else {
      // Native: offlineQueue only uses api inside functions, so the api <-> offlineQueue cycle is safe.
      stored = (await enqueueMutation({ ...write, method: write.method as 'POST' | 'PUT' | 'PATCH' | 'DELETE' }, startedAt)) !== false;
    }
    if (stored) {
      await forgetReplacedFailure({ ...write, wholeValue: options.clientId !== undefined });
      await dropOlderPicks(path, write.body, madeAt);
    }
  }
  showCreateOnce();

  if (method === 'POST') return optimistic;
  if (method === 'PUT' || method === 'PATCH') {
    return { ...(body as object), _optimistic: true } as T;
  }
  // DELETE
  return { ok: true, _optimistic: true } as T;
}

/**
 * Take the sets a pick write names out of the queued pick writes made before it, or a held one puts their old pick
 * back. An entry with no other set stays until this write is sent (leftAfterSent). Never throws.
 */
async function dropOlderPicks(url: string, body: unknown, madeAt: number): Promise<void> {
  if (!(body as { pickDeltas?: unknown } | undefined)?.pickDeltas) return;
  try {
    await rewriteQueued((queued) => (madeAtOf(queued) >= madeAt ? queued : withoutNewerPicks(queued, { url, body }) ?? queued));
  } catch (err) {
    console.warn('offline queue: dropping replaced picks failed', err);
  }
}

/** Best-effort store flip into offline mode (banner + pre-emptive write queueing). */
function markOffline(): void {
  try {
    if (useUIStore.getState().offlineMode !== true) useUIStore.getState().setOfflineMode(true);
  } catch {
    /* store not ready */
  }
}

/**
 * A successful response from the NETWORK proves reachability. If we'd flipped
 * offline on a prior failure (e.g. a dead-but-"online" festival connection that
 * recovered), flip back and drain whatever queued in the meantime.
 *
 * Guards against false positives: a 200 is NOT reachability when the OS reports
 * offline (navigator.onLine === false), nor when it came from the service-worker
 * cache (only `/festivals` is runtime-cached StaleWhileRevalidate) — a cold
 * offline start fetches `/festivals` and gets a cached 200, which must not be
 * mistaken for a live connection. Nor is a response the server lets a client keep
 * (`max-age`, e.g. `/auth/providers`): the phone's HTTP cache answers it with no signal.
 */
function markOnlineAndDrain(path: string, response: Response): void {
  try {
    if (useUIStore.getState().offlineMode !== true) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (/\/festivals(\/|$|\?)/.test(path)) return;
    if (/max-age=[1-9]/.test(response.headers.get('cache-control') ?? '')) return;
    useUIStore.getState().setOfflineMode(false);
    const webQueue = getOfflineQueue();
    if (webQueue) {
      void webQueue.processQueue().catch(() => {});
    } else {
      void drainQueue().catch(() => {});
    }
  } catch {
    /* store not ready */
  }
}

/**
 * When offline (uiStore.offlineMode === true) and the path is replay-safe, route
 * a mutation into the offline queue instead of fetching. Returns the sentinel
 * `NOT_QUEUED` when the request should proceed to a normal fetch.
 */
const NOT_QUEUED = Symbol('not-queued');

async function maybeQueueOffline<T>(path: string, method: string, options: ApiOptions): Promise<T | typeof NOT_QUEUED> {
  if (!isMutatingMethod(method) || !isOfflineEligible(path)) return NOT_QUEUED;

  let offline: boolean;
  try {
    offline = useUIStore.getState().offlineMode === true;
  } catch {
    offline = false;
  }
  if (!offline) return NOT_QUEUED;

  try {
    return await enqueueOfflineMutation<T>(path, method, options);
  } catch (err) {
    // A storage failure must not escape raw: send online instead. Offline, that
    // fetch fails and surfaces the normal network error callers already map.
    console.warn('offline enqueue failed; sending online', err);
    return NOT_QUEUED;
  }
}

/**
 * An online write succeeded: drop the older queued and failed writes it replaces, or the next drain
 * or Try again puts their value back. Remember it for the older ones still on the wire (leftAfterSucceeded).
 * Both need an explicit clientId, because a body under the default `METHOD:path` key can be partial (one home
 * base field). Edits made after `startedAt` stay. An older replay already on the wire cannot be recalled.
 */
async function dropReplacedWrites(url: string, method: string, options: ApiOptions, startedAt: number): Promise<void> {
  if (options._bypassOfflineQueue || !isMutatingMethod(method) || !isOfflineEligible(url)) return;
  const { clientId = `${method}:${url}`, body } = options;
  const wholeValue = options.clientId !== undefined;
  const sent = { clientId, url, method, body, createdAt: startedAt };
  if (wholeValue && !clientId.startsWith('POST:')) _succeeded = [..._succeeded, sent].slice(-MAX_SUCCEEDED);
  try {
    const { pendingSync, failedSync } = useUIStore.getState();
    // On the web, another tab can have queued a write that this tab did not count.
    if (wholeValue && (pendingSync > 0 || getOfflineQueue())) {
      const dropping = rewriteQueued((queued) => {
        const left = leftAfterSent(sent, queued);
        // This answer can be late: the stars or status of a newer write that succeeded before it still win.
        return left && left !== queued ? leftAfterSucceeded(left) : left;
      });
      // Do not hold every online save for a browser database that is slow to answer.
      if (pendingSync > 0) await dropping;
      else dropping.catch((err: unknown) => console.warn('offline queue: dropping a replaced write failed', err));
    }
    if (failedSync.length > 0) await forgetSentPicks(sent);
    // A failed create stays: its queued children need its own replay to learn the real id.
    if (!clientId.startsWith('POST:') && failedSync.length > 0) await forgetReplacedFailure({ clientId, url, method, body, wholeValue });
  } catch (err) {
    console.warn('offline queue: dropping a replaced write failed', err);
  }
}

// ApiClientError lives in ./apiError, a leaf module: offlineQueue imports it there,
// because reading it through this module's api <-> offlineQueue cycle crashed Expo web.
export { ApiClientError } from './apiError';

// Error-classification helpers live in ./errors (type-only dependency on this
// module) so store tests that mock '../services/api' don't clobber them.
export { isApiClientError, parseRetryAfterMs, mapErrorToUserMessage, isResetLinkExpired, isPasswordIncorrect, isEdgeUnavailable, verifyEmailFailure } from './errors';

async function apiRequest<T>(path: string, options: ApiOptions = {}, _isRetry = false, startedAt = Date.now()): Promise<T> {
  const method = String(options.method || 'GET').toUpperCase();

  // Fix a per-call Idempotency-Key before the first send, so a write that timed out
  // but reached the server is re-queued under the SAME key. The replay then dedups
  // instead of creating a POST twice, or putting an old PUT/PATCH/DELETE back over a
  // newer change from another device. The key is random, not the clientId: a
  // deterministic clientId (join code, settle amount, one per resource) would make the
  // server replay a cached result for a different write within its TTL. A bare UUID:
  // the server ignores keys over 128 characters, and crew-scoped clientIds alone reach ~100.
  // Only POST gets a generated clientId: on the other verbs a set clientId means "whole value" (dropReplacedWrites).
  if (!_isRetry && !options._bypassOfflineQueue && isMutatingMethod(method) && isOfflineEligible(path)) {
    const clientId = options.clientId ?? (method === 'POST' ? `POST:${path}:${randomId()}` : undefined);
    const headers = options.headers || {};
    const hasKey = Object.keys(headers).some((k) => k.toLowerCase() === 'idempotency-key');
    options = { ...options, clientId, headers: hasKey ? headers : { ...headers, 'Idempotency-Key': randomId() } };
  }

  // Offline write path: when offline AND the path is replay-safe, queue the
  // mutation and return a synthetic optimistic result instead of fetching. This
  // is the ONLY new code path — when online or path-ineligible, behavior below
  // is 100% unchanged. (Skipped on the 401-refresh retry to avoid re-queuing.)
  if (!_isRetry && !options._bypassOfflineQueue) {
    const queued = await maybeQueueOffline<T>(path, method, options);
    if (queued !== NOT_QUEUED) return queued;
  }

  const headers = { ...(options.headers || {}) };
  // Read with the token below: this request belongs to the session that is open now.
  const sessionEnds = _sessionEnds;
  const sentToken = _bearerToken;
  const sameSession = () => sessionEnds === _sessionEnds;

  if (
    isMutatingMethod(method) &&
    !headers[TRUSTED_MUTATION_HEADER] &&
    !headers[TRUSTED_MUTATION_HEADER.toLowerCase()]
  ) {
    headers[TRUSTED_MUTATION_HEADER] = '1';
  }

  if (_authMode === 'bearer') {
    if (_bearerToken && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${_bearerToken}`;
    }
    // Tell the server this is a native bearer-mode client so auth responses
    // include the session + refresh tokens in the body (the web cookie client
    // must NOT receive them — H4). Sent on every request including login/
    // register, which have no Authorization header yet.
    if (!headers['X-Festie-Client']) {
      headers['X-Festie-Client'] = 'native';
    }
  }

  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  // Abort the request after a bounded time so a dead/hanging network can never
  // leave a caller (e.g. checkSession gating the app splash) waiting forever —
  // a stalled fetch becomes a network error the caller can handle.
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 15000;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const { asText, ...fetchOptions } = options;
    const response = await fetch(`${_apiBase}${path}`, {
      credentials: _authMode === 'cookie' ? 'same-origin' : 'omit',
      signal: controller.signal,
      // With no network, Firefox answers from its HTTP cache with an old list. The stores would take that as fresh and
      // drop the unsent rows, so let the request fail there as it does in the other browsers.
      ...(typeof navigator !== 'undefined' && navigator.onLine === false ? { cache: 'no-store' as const } : {}),
      ...fetchOptions,
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      if (response.status === 401 && !_isRetry && sameSession()) {
        // The server ends the old session as it renews it, so the session check can fail while the new token is on its way.
        if (path === '/auth/me') await _refreshPromise?.catch(() => false);
        // Sent before the stored token was restored, or with one that has been renewed since: that is no verdict
        // on the session. Renewing again here would end the session under the other requests on the wire.
        if (_bearerToken && _bearerToken !== sentToken && sameSession()) return apiRequest<T>(path, options, true, startedAt);
      }
      if (response.status === 401 && _onUnauthorized && !_isRetry && sameSession() && !path.includes('/auth/')) {
        const refreshed = await renewSession();
        if (refreshed && sameSession()) {
          return apiRequest<T>(path, options, true, startedAt);
        }
      }

      // The edge answered for a dead origin (tunnel down, origin restarting): not a verdict on the
      // write, so an eligible mutation queues for replay like a network failure instead of being lost.
      if (!_isRetry && !options._bypassOfflineQueue && sameSession() && isOfflineEligible(path) && canQueueOnEdgeError(response.status, method)) {
        markOffline();
        try {
          return await enqueueOfflineMutation<T>(path, method, options, startedAt);
        } catch {
          /* fall through to surface the HTTP error */
        }
      }

      const errorBody = await response.json().catch(() => ({ data: null, error: { message: response.statusText } }));
      const errInfo = errorBody.error || {};
      const error = new ApiClientError(
        errInfo.message || errorBody.message || 'Request failed',
        response.status,
        errInfo.code || errorBody.code || undefined,
        response.headers.get('Retry-After') || undefined,
        undefined,
        errInfo && typeof errInfo === 'object' ? (errInfo as Record<string, unknown>) : undefined,
      );
      // The festival was archived since this client loaded it: tell the app so it shows the festival read-only.
      if (error.code === FESTIVAL_ARCHIVED_CODE) {
        const refused = error.details?.festivalId;
        noticeFestivalArchived(typeof refused === 'string' ? refused : undefined);
      }
      // A server that predates the deltas rejects the write. Resend it once as a whole-map write: the
      // body's legacyPicks or the local map, plus this write's deltas. The retry needs a new Idempotency-Key: the server cached the 400 under the old
      // one. The key is derived, not random, so a replay that falls back again dedups on the server.
      // A pick write that names a removed set is refused whole, so it goes out once more without that set.
      const isUpdate = method === 'PUT' || method === 'PATCH';
      const legacyBody = isUpdate ? legacyPickBody(path, options.body, error) : null;
      const knownBody = isUpdate && !options._knownSetsOnly ? knownPickBody(options.body, error) : null;
      const resendBody = legacyBody ?? knownBody;
      if (resendBody && sameSession()) {
        const sent = options.headers || {};
        const keyName = Object.keys(sent).find((k) => k.toLowerCase() === 'idempotency-key');
        const retryHeaders = keyName ? { ...sent, [keyName]: `${sent[keyName]}:${legacyBody ? 'legacy' : 'known'}` } : sent;
        // legacyPickBody returns null for a whole-map body and _knownSetsOnly stops a second trim, so this cannot loop. It may still queue.
        return apiRequest<T>(
          path,
          { ...options, body: resendBody, headers: retryHeaders, _knownSetsOnly: options._knownSetsOnly || !legacyBody },
          _isRetry,
          startedAt,
        );
      }
      throw error;
    }

    // Before the drain below, which would send them.
    await dropReplacedWrites(path, method, options, startedAt);

    // Reachability confirmed (from the network) — recover from a prior
    // false-offline and drain. Guards inside reject cached/offline false 200s.
    markOnlineAndDrain(path, response);
    options.onResponse?.(response);

    if (asText) return (await response.text()) as T;

    // The server answered, so an unparseable body is a server fault, not a network failure.
    const body = await response.json().catch((e: unknown) => {
      // A body stream cut mid-read is a network failure; only a parse error is a server fault.
      if (!(e instanceof Error && e.name === 'SyntaxError')) throw e;
      throw new ApiClientError('Unexpected server response. Try again.', response.status);
    });
    if (options._envelope) return body as T;
    if (body !== null && typeof body === 'object' && 'data' in body && 'error' in body) {
      return body.data as T;
    }
    return body as T;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof ApiClientError) {
      throw error;
    }

    // Network failure (fetch rejected or timed out). If this was a replay-safe
    // mutation, the device is effectively offline even if offlineMode wasn't set
    // up-front — the festival case: a cold start, or a connection that is
    // navigator.onLine===true but dead/congested. Capture the write into the
    // queue instead of losing it, and flip the store offline so the banner shows
    // and subsequent writes pre-emptively queue.
    if (!_isRetry && !options._bypassOfflineQueue && sameSession() && isMutatingMethod(method) && isOfflineEligible(path)) {
      markOffline();
      try {
        return await enqueueOfflineMutation<T>(path, method, options, startedAt);
      } catch {
        /* fall through to surface the network error */
      }
    }

    const isAbort = error instanceof Error && error.name === 'AbortError';
    const networkError = new ApiClientError(
      isAbort ? 'Request timed out' : error instanceof Error ? error.message : 'Network request failed',
      0,
      undefined,
      undefined,
      true,
    );
    throw networkError;
  }
}

export const api = {
  async get<T>(path: string, options: ApiOptions = {}): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'GET' });
  },

  /** GET that keeps the `meta` block (paging cursors, totals). */
  async getEnvelope<T>(path: string, options: ApiOptions = {}): Promise<{ data: T; meta: Record<string, unknown> }> {
    const body = await apiRequest<{ data: T; meta?: Record<string, unknown> }>(path, {
      ...options,
      method: 'GET',
      _envelope: true,
    });
    return { data: body.data, meta: body.meta ?? {} };
  },

  async post<T>(path: string, body?: unknown, options: ApiOptions = {}): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'POST', body });
  },

  async put<T>(path: string, body?: unknown, options: ApiOptions = {}): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'PUT', body });
  },

  async patch<T>(path: string, body?: unknown, options: ApiOptions = {}): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'PATCH', body });
  },

  async delete<T>(path: string, options: ApiOptions = {}): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'DELETE' });
  },
};

/**
 * One-call configuration for mobile / non-browser environments.
 *
 * ```ts
 * configureApi({ baseUrl: 'https://festie.us/api/v1', authMode: 'bearer' });
 * ```
 */
export function configureApi(options: {
  baseUrl?: string;
  authMode?: AuthMode;
  onUnauthorized?: () => Promise<boolean>;
}): void {
  if (options.baseUrl !== undefined) {
    _apiBase = options.baseUrl;
  }
  if (options.authMode !== undefined) {
    _authMode = options.authMode;
  }
  if (options.onUnauthorized !== undefined) {
    _onUnauthorized = options.onUnauthorized;
  }
}
