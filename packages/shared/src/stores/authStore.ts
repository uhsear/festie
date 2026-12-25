import { create, StateCreator } from 'zustand';
import { persist, PersistStorage, StorageValue } from 'zustand/middleware';
import { redeemDiscordCode } from '../services/oauth';
import { api, ApiClientError, setAuthToken, clearAuthToken, getApiBase, getAuthToken, renewSession } from '../services/api';
import { mapErrorToUserMessage } from '../services/errors';
import { readQueueRaw } from '../services/offlineQueue';
import { TRUSTED_MUTATION_HEADER } from '../constants/config';
import { AVATAR_COPY } from '../constants/accountFirstLoadCopy';
import { validateAvatarFile, type AvatarUploadFile } from '../utils/avatarFile';
import { getStorage, getSecureStorage, hasSecureStorage } from '../platform/storage';
import { resetAccountStores, resetAllStores } from './resetStores';
import { resetGuestSections } from './offlineReadinessStore';
import { claimNotificationPrefs } from './notificationPrefsStore';
import { claimInbox } from './inboxStore';
import { useFestivalDataStore } from './festivalDataStore';
import { useUIStore } from './uiStore';
import {
  User,
  LoginRequest,
  RegisterRequest,
  ChangePasswordRequest,
  CrewHandoverChoice,
  ForgotPasswordRequest,
  AvatarResponse,
  ProviderName,
  ProviderCredentialBody,
  ProviderSignInResult,
  ProviderSignupCompleteRequest,
} from '../types';

interface AuthState {
  user: User | null;
  userToken: string | null;
  isAdmin: boolean;
  isLoading: boolean;
  error: string | null;
  // Flips true once checkSession has run (success or failure). Consumers that
  // fire authenticated requests on mount should wait for this to avoid racing
  // hydrated-from-localStorage user state against /auth/me verification.
  sessionChecked: boolean;
  // True once /auth/me confirmed the user in this page load. Never persisted, unlike `user`, so it
  // tells a verified session from one rehydrated from storage; logout clears it.
  sessionVerified: boolean;
  /** The last account signed in on this device. It outlives the session, so its data never passes to another account. */
  ownerId: string | null;
  /** Counts sessions the server replaced behind the cookie, where `userToken` shows no change. Never persisted. */
  cookieRenewals: number;
}

interface AuthActions {
  login: (request: LoginRequest) => Promise<{ reactivated: boolean }>;
  register: (request: RegisterRequest) => Promise<{ emailVerificationSent: boolean }>;
  /** Neither provider action writes `error`; the caller maps the thrown error. */
  signInWithProvider: (provider: ProviderName, body: ProviderCredentialBody) => Promise<ProviderSignInResult>;
  /**
   * Trades the one-time code of a finished Discord sign-in flow for a session or a sign-up. The app passes the
   * verifier it holds; the web flow passes none (its flow cookie binds it). Tokens go through the secure adapter.
   */
  redeemDiscord: (code: string, verifier?: string) => Promise<ProviderSignInResult>;
  completeProviderSignup: (request: ProviderSignupCompleteRequest) => Promise<{ emailVerificationSent: boolean }>;
  logout: () => Promise<void>;
  refreshToken: () => Promise<void>;
  setUser: (user: User | null) => void;
  checkSession: () => Promise<boolean>;
  forgotPassword: (request: ForgotPasswordRequest) => Promise<void>;
  resetPassword: (request: { token: string; newPassword: string; confirmPassword: string }) => Promise<void>;
  /** Consumes the emailed token. Throws the API error so the confirm page can show why the link failed. */
  verifyEmail: (token: string) => Promise<{ email: string; sessionsRevoked: boolean }>;
  resendVerification: () => Promise<void>;
  /** `password` is omitted for a provider-only account, which confirms with a recent re-auth instead. */
  requestEmailChange: (email: string, password?: string) => Promise<string>;
  changePassword: (request: ChangePasswordRequest) => Promise<void>;
  updateDisplayName: (displayName: string) => Promise<void>;
  /** password is omitted for a provider-only account; the server then needs a recent provider re-auth. */
  deleteAccount: (password: string | undefined, crewHandover?: CrewHandoverChoice[]) => Promise<{ deletionDate: string | null }>;
  uploadAvatar: (file: AvatarUploadFile) => Promise<AvatarResponse>;
  removeAvatar: () => Promise<void>;
  /** Like the other account actions below, these leave `isLoading` and `error` alone; the caller maps the thrown error. */
  updatePaymentHandles: (h: { venmoHandle: string; cashappCashtag: string; paypalHandle: string }) => Promise<User>;
  setPublicSchedule: (on: boolean) => Promise<void>;
  changeEmail: (email: string, password?: string) => Promise<string | undefined>;
  setError: (error: string | null) => void;
}

type AuthStore = AuthState & AuthActions;

/** True for a network error, 429 or 5xx: not an auth verdict, so keep the session. */
export function isTransientAuthError(err: unknown): boolean {
  const e = err as { isNetworkError?: boolean; status?: number } | null;
  return (
    e != null &&
    (e.isNetworkError === true || (typeof e.status === 'number' && e.status !== 401 && e.status !== 403))
  );
}

export const PASSWORD_CHANGED_MESSAGE = 'Password changed. Other devices were signed out.';
export const ACCOUNT_REACTIVATED_MESSAGE = 'Welcome back. Your account deletion was cancelled.';
export const ACCOUNT_DELETION_EXPLAINER =
  'We delete your account 30 days after you ask. Sign in before then to cancel and keep your picks, notes and crews. After 30 days, everything is removed and cannot be recovered.';

export function accountDeletionNotice(deletionDate: string | null): string {
  const date = deletionDate ? new Date(deletionDate) : null;
  const when =
    date && !Number.isNaN(date.getTime())
      ? `on ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`
      : 'in 30 days';
  return `Your account will be deleted ${when}. Sign in before then to keep it.`;
}

// `userToken` is kept OUT of the regular (AsyncStorage / localStorage) blob and
// stored via the secure adapter (Keychain/Keystore on native) under this key.
// Shipped apps hold their session here: a new key name signs every phone out.
const SECURE_TOKEN_KEY = 'festie-secure-userToken';

/**
 * Run a secure-storage op but never let it hang or reject the persist
 * lifecycle: a stuck/absent Keychain (e.g. in Expo Go, where the native module
 * may not be present) would otherwise freeze cold-start hydration and leave the
 * app on the splash forever. Race against a short timeout and swallow errors,
 * returning `fallback` on any problem.
 */
function safeSecure<T>(op: () => Promise<T> | T, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const finish = (v: T) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    const timer = setTimeout(() => finish(fallback), 1500);
    Promise.resolve()
      .then(op)
      .then((v) => {
        clearTimeout(timer);
        finish(v);
      })
      .catch(() => {
        clearTimeout(timer);
        finish(fallback);
      });
  });
}

/**
 * Whether the client may persist a session credential at all.
 *
 * Only clients with a real OS-backed secure store (native/Expo, which call
 * `configureSecureStorage` at bootstrap) may -- the token lands in the
 * Keychain/Keystore, not plaintext.
 *
 * On the WEB no secure adapter is configured, so `getSecureStorage()` falls back
 * to localStorage and the session credential is the httpOnly cookie. Persisting
 * `userToken` to localStorage would write a fully replayable
 * session token to disk (read via `x-user-token`/Bearer), defeating the httpOnly
 * cookie (security review H4). So on web we keep the token in memory only and
 * re-establish the session from the cookie via `/auth/me` (checkSession) on
 * reload. Gating on `hasSecureStorage()` (not the api auth mode) keeps this
 * decision inside the platform layer and out of the heavily-mocked api module.
 */
function mayPersistCredentials(): boolean {
  return hasSecureStorage();
}

/**
 * Split PersistStorage. The non-credential state always persists to the regular
 * adapter. The credential (userToken) is persisted to the secure
 * adapter ONLY in bearer mode (native -- Keychain/Keystore). In cookie mode (web)
 * it is NEVER written to client storage and any stale entry is purged, so the
 * session is re-established from the httpOnly cookie via /auth/me on reload.
 *
 * getItem transparently merges the secure token back into the returned state in
 * bearer mode, so the AuthGate's onFinishHydration sees `userToken` unchanged.
 * Migration is automatic: an old blob that still carries a token is read
 * normally; the next setItem strips it from the blob (and, on web, drops it
 * instead of persisting it).
 */
type PersistedAuthState = Pick<AuthState, 'user' | 'userToken' | 'isAdmin' | 'ownerId'>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const orNull = (v: unknown) => (typeof v === 'string' ? v : null);

/** Storage is untrusted: keep each field only if it has the right shape, else use the store default. */
function sanitizePersisted(state: Record<string, unknown>): Partial<PersistedAuthState> {
  const { user } = state;
  const validUser = isRecord(user) && typeof user.id === 'string' && typeof user.username === 'string';
  return {
    user: validUser ? (user as unknown as User) : null,
    userToken: orNull(state.userToken),
    isAdmin: state.isAdmin === true,
    ownerId: orNull(state.ownerId),
  };
}

// persist writes on every set(), also for isLoading and error. On the web, a tab with nothing new to save would then
// overwrite the sign-in another tab saved. So this is the last blob this tab wrote, not what the storage holds now.
let lastSaved: string | null = null;

const defaultStorage: PersistStorage<PersistedAuthState> = {
  getItem: async (name) => {
    lastSaved = null;
    const raw = await Promise.resolve(getStorage().getItem(name));
    let parsed: { state?: Record<string, unknown> } | null = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }
    if (parsed && parsed.state) {
      if (mayPersistCredentials()) {
        const secureVal = await safeSecure(() => getSecureStorage().getItem(SECURE_TOKEN_KEY), null);
        // Prefer the secure value; otherwise keep whatever the (old) blob had
        // so a pre-migration install stays logged in until the next write.
        if (secureVal != null) parsed.state.userToken = secureVal;
      } else {
        // Web/cookie mode: never load a persisted credential. Drop any value
        // that an old blob carried, and purge any stale secure-store (=local
        // storage) entry written before this hardening.
        delete parsed.state.userToken;
        await safeSecure(() => getSecureStorage().removeItem(SECURE_TOKEN_KEY), undefined);
        // Another open tab can save the old user again. Without a saved user, the route guards wait for checkSession.
        if (await getStorage().getItem(LOGOUT_PENDING_KEY)) {
          parsed.state.user = null;
          parsed.state.isAdmin = false;
        }
      }
    }
    if (!parsed || !isRecord(parsed.state)) return null;
    return { ...parsed, state: sanitizePersisted(parsed.state) } as StorageValue<PersistedAuthState>;
  },
  setItem: async (name, value) => {
    const { userToken, ...state } = value.state; // never write the credential to the regular blob
    const raw = JSON.stringify({ ...value, state });
    // Native never skips: the blob holds no token, so a new token alone would not reach the secure store.
    if (!mayPersistCredentials() && raw === lastSaved) return;
    lastSaved = null;
    const written = getStorage().setItem(name, raw);
    // Set before the await, so a set() in the same tick compares with this write. A failed localStorage write threw above.
    lastSaved = raw;
    await written;
    // Web/cookie mode: do NOT persist the credential anywhere -- always remove.
    if (mayPersistCredentials() && typeof userToken === 'string' && userToken) {
      await safeSecure(() => getSecureStorage().setItem(SECURE_TOKEN_KEY, userToken), undefined);
    } else {
      await safeSecure(() => getSecureStorage().removeItem(SECURE_TOKEN_KEY), undefined);
    }
  },
  removeItem: async (name) => {
    lastSaved = null;
    await Promise.resolve(getStorage().removeItem(name));
    await safeSecure(() => getSecureStorage().removeItem(SECURE_TOKEN_KEY), undefined);
  },
};

// Counts logouts, so a /auth/me answer that outlives its session cannot restore it.
let _sessionEpoch = 0;

let _renewal: Promise<void> | null = null;

// Cookie mode only: set while the server still has to hear about a sign-out. Only the server can delete the httpOnly
// cookie, so without the flag the next page load would sign the old user in again. Its own key: resetAllStores keeps it.
const LOGOUT_PENDING_KEY = 'festie-logout-pending';

// The server clears the cookie in its reply to a sign-out, so a late reply would end a session opened meanwhile.
// The pending sign-out and every sign-in therefore run one at a time, across tabs too: they share the cookie and the
// flag. Without Web Locks the order holds in one tab only.
let _cookieTurn: Promise<unknown> = Promise.resolve();
function takeCookieTurn<T>(request: () => Promise<T>): Promise<T> {
  const turn = _cookieTurn.then((): Promise<T> => {
    if (typeof navigator === 'undefined' || !navigator.locks) return request();
    return navigator.locks.request('festie-session-cookie', request) as Promise<T>;
  });
  _cookieTurn = turn.catch(() => {});
  return turn;
}

const isSessionGone = (err: unknown) => (err as { status?: number } | null)?.status === 401;

/** Resolves false while the server still has not taken the sign-out. */
async function sendPendingLogout(): Promise<boolean> {
  if (!(await getStorage().getItem(LOGOUT_PENDING_KEY))) return true;
  try {
    await api.post('/auth/logout', {});
  } catch (err) {
    if (!isSessionGone(err)) return false;
  }
  await getStorage().removeItem(LOGOUT_PENDING_KEY);
  return true;
}

/** Every sign-in request goes through here. Once it opened a session, the old sign-out must never be sent. */
function signInAfterLogout<T>(signIn: () => Promise<T>): Promise<T> {
  if (mayPersistCredentials()) return signIn();
  return takeCookieTurn(async () => {
    await sendPendingLogout();
    const response = await signIn();
    if ((response as { user?: User }).user) await getStorage().removeItem(LOGOUT_PENDING_KEY);
    return response;
  });
}

const authStore: StateCreator<AuthStore> = (set, get) => ({
  user: null,
  userToken: null,
  isAdmin: false,
  isLoading: false,
  error: null,
  sessionChecked: false,
  sessionVerified: false,
  ownerId: null,
  cookieRenewals: 0,

  login: async (request: LoginRequest) => {
    set({ isLoading: true, error: null });
    try {
      const response = await signInAfterLogout(() =>
        api.post<{ user: User; token?: string; roles?: string[]; reactivated?: boolean }>('/auth/login', request),
      );
      const { user, token, roles } = response;
      if (token) {
        setAuthToken(token);
      }
      const isAdmin = roles?.includes('admin') || user.isAdmin || false;
      set({
        user: { ...user, isAdmin },
        userToken: token || null,
        isAdmin,
        isLoading: false,
      });
      void useFestivalDataStore.getState().mergeGuestPicks().catch(() => {});
      return { reactivated: response.reactivated === true };
    } catch (err) {
      const message = mapErrorToUserMessage(err, "Couldn't sign in. Try again.");
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  register: async (request: RegisterRequest) => {
    set({ isLoading: true, error: null });
    try {
      const response = await signInAfterLogout(() =>
        api.post<{ user: User; token?: string; emailVerificationSent?: boolean }>('/auth/register', request),
      );
      const { user, token } = response;
      if (token) {
        setAuthToken(token);
      }
      set({
        user,
        userToken: token || null,
        isLoading: false,
      });
      void useFestivalDataStore.getState().mergeGuestPicks().catch(() => {});
      return { emailVerificationSent: response.emailVerificationSent ?? false };
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Registration failed');
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  signInWithProvider: async (provider, body) => {
    const response = await signInAfterLogout(() =>
      api.post<
        | { status: 'signed-in'; user: User; token?: string; roles?: string[]; reactivated?: boolean }
        | Extract<ProviderSignInResult, { status: 'needs-signup' }>
      >(`/auth/oauth/${provider}`, body),
    );
    if (response.status === 'needs-signup') return response;
    const { user, token, roles } = response;
    if (token) setAuthToken(token);
    const isAdmin = roles?.includes('admin') || user.isAdmin || false;
    set({ user: { ...user, isAdmin }, userToken: token || null, isAdmin });
    void useFestivalDataStore.getState().mergeGuestPicks().catch(() => {});
    return { status: 'signed-in', reactivated: response.reactivated === true };
  },

  redeemDiscord: async (code, verifier) => {
    const response = await signInAfterLogout(() => redeemDiscordCode(code, verifier));
    if (response.status === 'needs-signup') return response;
    if (response.status !== 'signed-in') throw new Error('Unexpected Discord sign-in result');
    const { user, token, roles } = response;
    if (token) setAuthToken(token);
    const isAdmin = roles?.includes('admin') || user.isAdmin || false;
    set({ user: { ...user, isAdmin }, userToken: token || null, isAdmin });
    void useFestivalDataStore.getState().mergeGuestPicks().catch(() => {});
    return { status: 'signed-in', reactivated: response.reactivated === true };
  },

  completeProviderSignup: async (request) => {
    const response = await signInAfterLogout(() =>
      api.post<{ user: User; token?: string; emailVerificationSent?: boolean }>('/auth/oauth/complete', request),
    );
    const { user, token } = response;
    if (token) setAuthToken(token);
    set({ user, userToken: token || null });
    void useFestivalDataStore.getState().mergeGuestPicks().catch(() => {});
    return { emailVerificationSent: response.emailVerificationSent ?? false };
  },

  logout: async () => {
    _sessionEpoch++;
    set({ isLoading: true, error: null });
    // The answer to a renewal holds the session to end, and arriving later it would put a token back.
    if (_renewal) await _renewal.catch(() => {});
    try {
      await api.post('/auth/logout', {});
    } catch (err) {
      // Server call failed -- proceed with local cleanup regardless.
      if (!mayPersistCredentials() && !isSessionGone(err)) {
        await safeSecure(() => getStorage().setItem(LOGOUT_PENDING_KEY, '1'), undefined);
      }
    }
    clearAuthToken();
    set({
      user: null,
      userToken: null,
      isAdmin: false,
      isLoading: false,
      // A check this logout overtakes returns early and leaves the flag to us.
      sessionChecked: true,
      sessionVerified: false,
    });
    resetAllStores();
    // Web only: purge the service-worker API cache so a shared-device account
    // switch can't repaint the previous user's cached responses. No-op on RN /
    // Node where the CacheStorage global is absent.
    if (typeof caches !== 'undefined') {
      caches.delete('api-cache').catch(() => {});
    }
  },

  refreshToken: () => {
    const renew = async () => {
      try {
        // The server ends the old session whether or not its answer arrives, so wait longer for it than for a read.
        const response = await api.post<{ token: string }>('/auth/refresh', {}, { timeoutMs: 30_000 });
        const { token } = response;
        if (token) {
          setAuthToken(token);
          set({ userToken: token });
        }
      } catch (err) {
        // Only 401/403 end the session. A network error, 429 or 5xx must not sign
        // the user out (the web handler would also wipe the offline queue).
        if (!isTransientAuthError(err)) {
          clearAuthToken();
          set({ user: null, userToken: null });
        }
        throw err;
      }
    };
    // Shared by the api client and the socket: a second renewal would send the token the first one ended.
    _renewal ??= renew().finally(() => {
      _renewal = null;
    });
    return _renewal;
  },

  setUser: (user: User | null) => {
    set({ user, isAdmin: user?.isAdmin || false });
  },

  checkSession: async (): Promise<boolean> => {
    // Bearer clients (native) carry the session in a header, which is the only credential
    // checkSession has to verify. With no token and no persisted user, /auth/me can only
    // answer 401, so settle the same state without the request. Cookie mode (web) is
    // excluded: an httpOnly cookie is invisible here.
    const s = get();
    if (mayPersistCredentials() && !getAuthToken() && !s.userToken && !s.user) {
      clearAuthToken();
      set({ user: null, isAdmin: false, userToken: null, sessionChecked: true, sessionVerified: false });
      return false;
    }
    const epoch = _sessionEpoch;
    if (!mayPersistCredentials() && getStorage().getItem(LOGOUT_PENDING_KEY) && !(await takeCookieTurn(sendPendingLogout))) {
      // The cookie still opens the old session, so /auth/me would sign that user back in.
      clearAuthToken();
      set({ user: null, isAdmin: false, userToken: null, sessionChecked: true, sessionVerified: false });
      return false;
    }
    try {
      const response = await api.get<{
        user: User;
        roles?: string[];
        pendingEmail?: string | null;
        organizations?: User['organizations'];
        organizerPlatform?: boolean;
      }>('/auth/me');
      // A logout while the request was out: its answer belongs to the session that ended.
      if (epoch !== _sessionEpoch) return false;
      if (response && response.user) {
        const isAdmin = response.roles?.includes('admin') || response.user.isAdmin || false;
        set({
          user: { ...response.user, isAdmin, pendingEmail: response.pendingEmail ?? null, ...(response.organizations?.length ? { organizations: response.organizations } : {}), ...(response.organizerPlatform === undefined ? {} : { organizerPlatform: response.organizerPlatform }) },
          isAdmin,
          sessionChecked: true,
          sessionVerified: true,
        });
        void useFestivalDataStore.getState().mergeGuestPicks().catch(() => {});
        return true;
      }
      // Authenticated probe succeeded but returned no user -- genuinely logged out.
      clearAuthToken();
      set({ user: null, isAdmin: false, userToken: null, sessionChecked: true, sessionVerified: false });
      return false;
    } catch (err) {
      if (epoch !== _sessionEpoch) return false;
      // A transient network failure (e.g. offline cold start) must NOT log the
      // user out -- preserve the persisted session and let a later reconnect /
      // foreground re-verify. Only a genuine auth failure (non-network, e.g.
      // 401) clears the session + the in-memory bearer token. Duck-typed on the
      // ApiClientError shape so it survives module mocks / realm boundaries.
      // A rate limit (429) or server error (5xx, e.g. a deploy restart) is not
      // an auth verdict either: only 401/403 mean the session is gone.
      const transient = isTransientAuthError(err);
      if (transient) {
        set({ sessionChecked: true });
        return false;
      }
      clearAuthToken();
      set({ user: null, isAdmin: false, userToken: null, sessionChecked: true, sessionVerified: false });
      return false;
    }
  },

  forgotPassword: async (request: ForgotPasswordRequest) => {
    set({ isLoading: true, error: null });
    try {
      await api.post('/auth/forgot-password', request);
      set({ isLoading: false });
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Request failed');
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  resetPassword: async (request) => {
    // No isLoading/error writes: the caller maps the thrown error, so it cannot leak onto other screens.
    await api.post('/auth/reset-password', request);
    // The server revoked every session for the account, so the local copy is stale.
    if (get().user) await get().logout();
  },

  verifyEmail: async (token) => {
    const result = await api.post<{ verified: true; email: string; sessionsRevoked: boolean }>('/auth/verify-email', { token });
    // A moved login address revoked every session; otherwise refresh the signed-in user's verified flag.
    if (get().user) {
      if (result.sessionsRevoked) await get().logout();
      else await get().checkSession();
    }
    return { email: result.email, sessionsRevoked: result.sessionsRevoked };
  },

  resendVerification: async () => {
    const email = get().user?.email;
    set({ isLoading: true, error: null });
    try {
      await api.post('/auth/resend-verification', {});
      set({ isLoading: false });
      if (email) useUIStore.setState({ verificationSent: { email, at: Date.now() } });
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Failed to resend verification email');
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  requestEmailChange: async (email: string, password?: string) => {
    const res = await api.post<{ message?: string }>('/account/email', { email: email.trim(), password });
    return res?.message ?? '';
  },

  changePassword: async (request: ChangePasswordRequest) => {
    set({ isLoading: true, error: null });
    try {
      const res = await api.post<{ token?: string }>('/auth/change-password', request);
      // The server revokes every session and issues a fresh token to native clients.
      if (res?.token) {
        setAuthToken(res.token);
        set({ userToken: res.token });
      } else {
        // The server closed this tab's socket with the old session; useSocket opens one with the new cookie.
        set((s) => ({ cookieRenewals: s.cookieRenewals + 1 }));
      }
      set({ isLoading: false });
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Change password failed');
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  updateDisplayName: async (displayName: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await api.put<{ user: User }>('/account/display-name', { displayName });
      set((s) => ({
        user: s.user ? { ...s.user, name: res.user.name ?? displayName } : null,
        isLoading: false,
      }));
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Display name update failed');
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  deleteAccount: async (password: string | undefined, crewHandover?: CrewHandoverChoice[]) => {
    set({ isLoading: true, error: null });
    try {
      const res = await api.delete<{ deletionDate?: string | null }>('/account/', {
        body: {
          ...(password !== undefined ? { password } : {}),
          ...(crewHandover?.length ? { crewHandover } : {}),
        },
      });
      // logout() clears the token and resets all stores, matching web's flow.
      await get().logout();
      return { deletionDate: res?.deletionDate ?? null };
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Account deletion failed');
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  uploadAvatar: async (file: AvatarUploadFile) => {
    const invalid = validateAvatarFile(file);
    if (invalid) throw new Error(invalid);
    // Capture the previous avatarUrl up front so we can roll back on failure
    // and avoid leaving a stale/broken URL in the store.
    const previousAvatarUrl = get().user?.avatarUrl;
    set({ isLoading: true, error: null });
    try {
      const formData = new FormData();
      // Expo's fetch accepts a Blob or a part with bytes(); the RN { uri } part is rejected.
      formData.append('avatar', file as Blob);
      const headers: Record<string, string> = {
        [TRUSTED_MUTATION_HEADER]: '1',
      };
      const bearer = getAuthToken();
      if (bearer) {
        headers['Authorization'] = `Bearer ${bearer}`;
      }
      let response: Response;
      try {
        response = await fetch(`${getApiBase()}/account/avatar`, {
          method: 'POST',
          credentials: bearer ? 'omit' : 'same-origin',
          headers,
          body: formData,
        });
      } catch (fetchErr) {
        // Keep the real cause in the log; only a transport failure maps to the offline copy.
        console.warn('uploadAvatar fetch failed', fetchErr);
        if (!isTransportError(fetchErr)) throw new Error(AVATAR_COPY.uploadFailed);
        throw new ApiClientError(
          'You appear to be offline — check your connection and try again.',
          0,
          undefined,
          null,
          true,
        );
      }
      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as {
          error?: { message?: string; code?: string };
        } | null;
        throw new ApiClientError(
          errBody?.error?.message ?? AVATAR_COPY.uploadFailed,
          response.status,
          errBody?.error?.code,
        );
      }
      // This uses raw fetch (not the api client), so the server envelope
      // { data, error } is NOT auto-unwrapped -- pull the user out of data.
      // The serialized user exposes the new avatar as `avatarUrl`.
      const body = (await response.json()) as { data: AvatarResponse } | AvatarResponse;
      const result: AvatarResponse =
        body && typeof body === 'object' && 'data' in body
          ? (body as { data: AvatarResponse }).data
          : (body as AvatarResponse);
      const newAvatarUrl = result.user?.avatarUrl;
      set((state) => ({
        user: state.user ? { ...state.user, avatarUrl: newAvatarUrl } : null,
        isLoading: false,
      }));
      return result;
    } catch (err) {
      // Roll back any partial avatar change to the previous value.
      set((state) => ({
        user: state.user ? { ...state.user, avatarUrl: previousAvatarUrl } : null,
        error: mapErrorToUserMessage(err, 'Avatar upload failed'),
        isLoading: false,
      }));
      throw err;
    }
  },

  removeAvatar: async () => {
    set({ isLoading: true, error: null });
    try {
      // api.delete unwraps the envelope to { user }. Clear avatarUrl locally
      // (the server now returns the user with avatarUrl null).
      await api.delete('/account/avatar');
      set((state) => ({
        user: state.user ? { ...state.user, avatarUrl: undefined } : null,
        isLoading: false,
      }));
    } catch (err) {
      const message = mapErrorToUserMessage(err, 'Remove avatar failed');
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  updatePaymentHandles: async (h) => {
    // Send only the handles that changed, so a legacy value the user never opened is not re-validated.
    const stored = get().user;
    const body: Partial<typeof h> = {};
    for (const key of ['venmoHandle', 'cashappCashtag', 'paypalHandle'] as const) {
      const next = h[key].trim();
      if (next !== (stored?.[key] ?? '')) body[key] = next;
    }
    const res = await api.put<{ user: User }>('/account/payment-handles', body);
    set((s) => ({
      user: s.user
        ? {
            ...s.user,
            venmoHandle: res.user?.venmoHandle ?? null,
            cashappCashtag: res.user?.cashappCashtag ?? null,
            paypalHandle: res.user?.paypalHandle ?? null,
          }
        : null,
    }));
    return res.user;
  },

  setPublicSchedule: async (on: boolean) => {
    const res = await api.put<{ user?: { publicSchedule?: boolean } }>('/account/public-schedule', {
      publicSchedule: on,
    });
    set((s) => ({
      user: s.user ? { ...s.user, publicSchedule: res.user?.publicSchedule ?? on } : null,
    }));
  },

  changeEmail: async (email: string, password?: string) => {
    const res = await api.post<{ message?: string }>('/account/email', { email, password });
    return res?.message;
  },

  setError: (error: string | null) => {
    set({ error });
  },
});

/** fetch rejects with a TypeError (or a network-worded Error) when no response arrived. */
function isTransportError(err: unknown): boolean {
  return err instanceof TypeError || (err instanceof Error && /network|failed to fetch|offline|timed out/i.test(err.message));
}

export const useAuthStore = create<AuthStore>()(
  persist(authStore, {
    name: 'festie-auth',
    storage: defaultStorage,
    partialize: (state) => ({
      user: state.user,
      userToken: state.userToken,
      isAdmin: state.isAdmin,
      ownerId: state.ownerId,
    }),
  }),
);

const DAY_MS = 86_400_000;
// Half of the 30 days that a session lasts in production (SESSION_TTL).
const RENEW_AFTER_MS = 15 * DAY_MS;
const RENEWAL_CHECK_KEY = 'festie-session-renewal-check';

/**
 * For the phone app, each time it comes to the front: a session ends a fixed time after it began, even with daily use,
 * so renew it past half its life. Looks at most once a day. The server ends the old session as it renews it, so a lost
 * answer costs the sign-in and, with it, unsent changes: those go first, and the request for the session's age shows
 * that the connection works.
 */
export async function renewAgingSession(): Promise<void> {
  const { userToken } = useAuthStore.getState();
  if (!userToken || useUIStore.getState().pendingSync > 0) return;
  try {
    const checkedAt = Number(await getStorage().getItem(RENEWAL_CHECK_KEY));
    if (Math.abs(Date.now() - checkedAt) < DAY_MS) return;
    const sessions = await api.get<{ createdAt: string; lastAccess: string; current: boolean }[]>('/auth/sessions');
    // Read the saved queue too: at a cold start `pendingSync` is still 0, and a write can fail while the request is out.
    // Before the check is noted, so that the next foreground looks again.
    if ((await readQueueRaw()).length > 0 || useUIStore.getState().pendingSync > 0) return;
    await getStorage().setItem(RENEWAL_CHECK_KEY, String(Date.now()));
    const session = sessions.find((s) => s.current);
    // Signed out or renewed while the request was out.
    if (!session || useAuthStore.getState().userToken !== userToken) return;
    // This request moved lastAccess to now, so the age does not depend on the clock of the phone.
    if (Date.parse(session.lastAccess) - Date.parse(session.createdAt) > RENEW_AFTER_MS) await renewSession();
  } catch (err) {
    console.warn('session renewal failed; the next check is in a day at most', err);
  }
}

// Another open tab still sends the old cookie, so do not wait for the next page load. React Native has `window` but no addEventListener.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('online', () => void takeCookieTurn(sendPendingLogout));
}

// A session can end without logout (a 401), which skips resetAllStores. Every sign-in path sets `user`, and this runs
// inside that set(), so the old account's queue is gone before a drain or mergeGuestPicks can use the new token.
// A blob from before `ownerId` gets it here too, when the saved user loads.
useAuthStore.subscribe(({ user, ownerId }) => {
  if (!user || user.id === ownerId) return;
  if (ownerId) resetAccountStores();
  useAuthStore.setState({ ownerId: user.id });
});

// `sessionChecked` keeps a cold-start rehydration (null -> persisted user) from counting as a guest signing in.
useAuthStore.subscribe((state, prev) => {
  if (prev.sessionChecked && !prev.user && state.user) resetGuestSections();
});

// The saved prefs and inbox carry their own owner, because their storage can answer after the sign-in.
useAuthStore.subscribe((state) => {
  if (!state.user) return;
  claimNotificationPrefs(state.user.id);
  claimInbox(state.user.id);
});
