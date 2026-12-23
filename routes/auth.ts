/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Authentication Routes
 * POST /register - Register new user (optional email for verification)
 * POST /verify-token - Get CSRF token for login form
 * POST /login - Authenticate user and set session cookie
 * POST /logout - Invalidate session and clear cookie
 * POST /change-password - Change password (authenticated)
 * POST /reauth - Re-enter the password, or a linked Google or Apple token, to open the 15-minute
 *   window for destructive actions
 * (Email routes split to email-auth.js: forgot-password, verify-email, resend-verification.
 *  The unverified-write POST /update-email was removed; POST /api/v1/account/email replaces it.)
 */

import crypto from 'crypto';
import type { Request, Response, Router } from 'express';
import { REAUTH_WINDOW_MS } from '../lib/app-context/session';
import {
  checkRegistrationConflicts,
  countSignupRef,
  createUserWithProfile,
  deviceOf,
  finishSignIn,
  issueRefreshToken,
  USERNAME_RULE_MESSAGE,
} from '../lib/auth/sign-in';
import { acceptProviderToken, ProviderRejection } from '../lib/oauth/accept';
// Request augmentation (validatedBody, user, userToken, …) now lives centrally
// in lib/types/request.ts. Importing the types barrel pulls in its global
// side-effect so this module sees the augmented Request.
import type {} from '../lib/types';
import type { RouteDeps } from '../lib/types';
import { clientIpKey } from '../lib/helpers/ip-key';

// Failed attempts count per (account, client IP): reaching MAX_LOGIN_FAILURES locks the account for that IP
// only. The account-wide total across all IPs locks every IP, and only at the higher LOGIN_GLOBAL_LOCK_FAILURES.
// A refresh token spent this recently is a racing tab or a retry, not a replay: refuse it, revoke nothing.
export const REFRESH_REUSE_GRACE_MS = 10_000;

// HMAC of the client IP (IPv6 reduced to its /64), keyed with SESSION_SECRET: the per-IP failure table never
// stores a raw address, and without the key the small IPv4 space cannot be brute-forced back out of it.
function ipKeyOf(req: Request, deps: RouteDeps) {
  return crypto.createHmac('sha256', String(deps.config.SESSION_SECRET)).update(clientIpKey(String(deps.getRequestIp(req)))).digest('hex');
}

/**
 * Count one failure against a counter (failures older than the lockout window stop counting) and lock it at the threshold.
 */
async function bumpFailureCounter(
  counter: { get: () => Promise<any>; reset: () => Promise<any>; record: () => Promise<any>; lock: (until: Date) => Promise<any> },
  threshold: number,
  deps: RouteDeps,
) {
  const { config } = deps;
  const prior = await counter.get();
  if (prior?.lastFailureAt && Date.now() - new Date(prior.lastFailureAt).getTime() > config.LOGIN_LOCKOUT_MS) {
    await counter.reset();
  }
  await counter.record();
  const failures = await counter.get();
  if (failures && failures.consecutiveFailures >= threshold) {
    await counter.lock(new Date(Date.now() + config.LOGIN_LOCKOUT_MS));
    return failures.consecutiveFailures as number;
  }
  return 0;
}

/**
 * Track a failed login attempt: increment metrics, record the per-(account, IP) failure and the account-wide
 * one, and lock the IP or the whole account when its threshold is reached.
 */
async function handleLoginFailure(user: any, ipKey: string, deps: RouteDeps) {
  const { stores, config, log, state } = deps;
  if (state?.metrics) {
    state.metrics.authFailures = (state.metrics.authFailures || 0) + 1;
  }
  if (user && stores.loginFailures) {
    const lf = stores.loginFailures;
    const ipLocked = await bumpFailureCounter(
      {
        get: () => lf.getIp(user.id, ipKey),
        reset: () => lf.resetIp(user.id, ipKey),
        record: () => lf.recordIp(user.id, ipKey),
        lock: (until) => lf.lockIp(user.id, ipKey, until),
      },
      config.MAX_LOGIN_FAILURES,
      deps,
    );
    if (ipLocked) log.warn('account locked for ip', { userId: user.id, failures: ipLocked });
    const globalLocked = await bumpFailureCounter(
      {
        get: () => lf.get(user.id),
        reset: () => lf.resetTotal(user.id),
        record: () => lf.record(user.id),
        lock: (until) => lf.lock(user.id, until),
      },
      config.LOGIN_GLOBAL_LOCK_FAILURES,
      deps,
    );
    if (globalLocked) log.warn('account locked', { userId: user.id, failures: globalLocked });
  }
}

/**
 * Compute the opaque session identifier (SHA-256 of token hash, first 16 hex chars).
 */
function computeSessionOpaqueId(tokenHash: string) {
  return crypto.createHash('sha256').update(tokenHash).digest('hex').slice(0, 16);
}

/**
 * Disconnect sockets belonging to a user whose session token hash matches
 * `targetTokenHash`, emitting a revocation event before disconnecting.
 */
async function disconnectSessionSockets(userId: string, targetTokenHash: string, reason: string, deps: RouteDeps) {
  const { io, hashSessionToken: hashToken, fetchRevocationSockets } = deps;
  for (const socket of await fetchRevocationSockets(io)) {
    if (socket.data?.userId === userId) {
      const socketTokenHash = socket.data.userSessionToken ? hashToken(socket.data.userSessionToken) : null;
      if (socketTokenHash === targetTokenHash) {
        socket.emit('session:revoked', { reason });
        socket.disconnect(true);
      }
    }
  }
}

export default function createAuthRoutes(deps: RouteDeps): Router {
  const {
    express,
    config,
    log,
    sanitizeString,
    validateUsername,
    checkPasswordPolicy,
    hashPassword,
    verifyPassword,
    createUserSession,
    validateUserSession,
    invalidateUserSessions,
    resolveRequestToken,
    setNoStore,
    setUserSessionCookie,
    clearUserSessionCookie,
    userAuth,
    getUserById,
    getUsers: _getUsers,
    disconnectUserSockets,
    createOpaqueId,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    io,
    DUMMY_PASSWORD_HASH,
    schemas,
    validate,
    stores,
    invalidateUserCache,

    _pool,
    _state,
    _hashSessionToken,
    _createAuditLog,
    _getRequestIp,
  } = deps;

  const router = express.Router();

  async function validateRegistrationInput(body: any) {
    const { username, password, confirmPassword, email: rawEmail } = body;
    const cleanUsername = sanitizeString(username);
    if (!validateUsername(cleanUsername)) {
      return { error: USERNAME_RULE_MESSAGE };
    }
    const pwError = checkPasswordPolicy(password, { username: cleanUsername, email: rawEmail });
    if (pwError) {
      return { error: pwError };
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return { error: 'Passwords do not match' };
    }
    return { cleanUsername, cleanEmail: rawEmail ? String(rawEmail).trim().toLowerCase() : null };
  }

  router.post(
    '/register',
    rateLimit(5, 'register', { keyFromBody: (req: any) => req.body?.username }),
    validate(schemas.register),
    async (req: Request, res: Response) => {
      try {
        const validated = await validateRegistrationInput(req.validatedBody as any);
        if (validated.error) return sendError(res, 400, validated.error, ErrorCodes.INVALID_INPUT);
        const { cleanUsername, cleanEmail } = validated;

        const conflict = await checkRegistrationConflicts(cleanUsername!, cleanEmail!, deps);
        if (conflict) {
          const code = conflict === 'Maximum users reached' ? ErrorCodes.MAX_LIMIT_REACHED : ErrorCodes.ALREADY_EXISTS;
          return sendError(res, 400, conflict, code);
        }

        const passwordHash = await hashPassword((req.validatedBody as any).password);
        const newUserId = createOpaqueId('user');
        const dateOfBirth = (req.validatedBody as any).dateOfBirth;
        const user = await createUserWithProfile({ cleanUsername, passwordHash, newUserId, cleanEmail, dateOfBirth }, deps);
        await countSignupRef((req.validatedBody as any).ref, deps);

        const familyId = createOpaqueId('rtf');
        const token = await createUserSession(user.id, user.username, deviceOf(req), null, familyId);
        setNoStore(res);
        setUserSessionCookie(res, token);
        const refreshToken = await issueRefreshToken(user.id, token, deps, familyId);

        const { serializePublicUser } = deps;
        const _roles = await stores.roles.getUserRoles(user.id);
        res.status(201);
        // H4: only the native (bearer-mode) client receives the session +
        // refresh tokens in the body — it has no cookie jar and authenticates
        // with the Authorization header. The web (cookie-mode) client gets the
        // httpOnly cookie set above and must NOT receive a replayable token in
        // the body. The mobile shared api-layer flags itself via X-Festie-Client.
        // Native bearer clients get body tokens; web cookie clients don't. New
        // mobile builds send X-Festie-Client; for backward-compat, a missing
        // Origin header also signals native (RN fetch omits Origin; browsers
        // always send it), so this is safe to deploy before the mobile OTA lands.
        const wantsBodyTokens = req.get('x-festie-client') === 'native' || !req.get('origin');
        return sendSuccess(res, {
          user: serializePublicUser(user),
          ...(wantsBodyTokens ? { token, refreshToken } : {}),
          emailVerificationSent: !!cleanEmail,
        });
      } catch (error: any) {
        // getByUsername skips accounts in their deletion window, but the unique
        // index still holds the name (and a concurrent sign-up can race the check).
        if (error?.code === '23505') {
          const email = String(error.constraint ?? '').includes('email');
          return sendError(res, 409, email ? 'Email address already in use' : 'That username is taken.', ErrorCodes.ALREADY_EXISTS);
        }
        log.error('register failed', { error: error.message });
        return sendError(res, 500, 'Registration failed', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Usernames cannot contain '@', so an '@' means sign-in by email. An active
  // account wins; otherwise a soft-deleted one inside its 30-day window.
  async function resolveLoginUser(username: string) {
    const ident = String(username).trim();
    if (ident.includes('@')) {
      const email = ident.toLowerCase();
      return (await stores.users.getByEmail(email)) ?? stores.users.findDeletedByEmail(email);
    }
    return (await stores.users.getByUsername(ident)) ?? stores.users.findDeletedByUsername(ident);
  }

  // Locked when the whole account is locked, or when this client IP is. Both answer identically.
  async function checkAccountLockout(user: any, ipKey: string, res: Response) {
    if (!user) return false;
    const now = Date.now();
    const lockedUntilMs = [await stores.loginFailures?.get(user.id), await stores.loginFailures?.getIp(user.id, ipKey)]
      .map((row) => (row?.lockedUntil ? new Date(row.lockedUntil).getTime() : 0))
      .filter((until) => until > now);
    if (lockedUntilMs.length > 0) {
      const retryAfterSec = Math.ceil((Math.max(...lockedUntilMs) - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      sendError(res, 423, 'Account temporarily locked due to too many failed attempts', ErrorCodes.ACCOUNT_LOCKED);
      return true;
    }
    return false;
  }

  router.post('/login', rateLimit(10, 'login', { keyFromBody: (req: any) => req.body?.username }), validate(schemas.login), async (req: Request, res: Response) => {
    try {
      const { username, password } = req.validatedBody as any;
      if (!username || !password) {
        return sendError(res, 400, 'Username and password required', ErrorCodes.MISSING_FIELD);
      }
      const user = await resolveLoginUser(username);
      const ipKey = ipKeyOf(req, deps);

      if (await checkAccountLockout(user, ipKey, res)) return;

      // Account-wide cap across all IPs. It must not undercut the per-IP lock: one IP may not shut an account out.
      if (user && !deps.consumeUserAuthRateLimit(user.id, deps.config.LOGIN_GLOBAL_LOCK_FAILURES)) {
        const jitter = 100 + Math.floor(Math.random() * 100);
        return setTimeout(
          () => sendError(res, 429, 'Too many login attempts for this account', ErrorCodes.RATE_LIMITED),
          jitter,
        );
      }

      // The dummy compare keeps timing equal, but a user without a password hash
      // (Google or Apple sign-in only) must never pass a password login.
      const passwordValid = await verifyPassword(String(password), user?.passwordHash || DUMMY_PASSWORD_HASH);
      if (!user || !user.passwordHash || !passwordValid) {
        await handleLoginFailure(user, ipKey, deps);
        const jitter = 500 + Math.floor(Math.random() * 1000);
        log.warn('authentication failed', { username: user ? user.username : 'unknown', ip: req.ip });
        return setTimeout(
          () => sendError(res, 401, 'Wrong username, email or password.', ErrorCodes.INVALID_CREDENTIALS),
          jitter,
        );
      }

      if (stores.loginFailures) {
        await stores.loginFailures.resetTotal(user.id);
        await stores.loginFailures.resetIp(user.id, ipKey);
      }

      return await finishSignIn(req, res, user, deps);
    } catch (error: any) {
      log.error('login failed', { error: error.message });
      return sendError(res, 500, 'Login failed', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Shared by /verify and /me: look up the user and their roles, or null when the user is gone.
  async function loadUserWithRoles(userId: string) {
    const user = await getUserById(userId);
    if (!user) return null;
    const roles = await deps.stores.roles.getUserRoles(userId);
    return { user, roles };
  }

  router.post('/verify', rateLimit(30, 'verify-token'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const { token } = resolveRequestToken(req, 'x-user-token', config.USER_SESSION_COOKIE);
      const session = await validateUserSession(token);
      if (!session) return sendError(res, 401, 'Invalid or expired session', ErrorCodes.AUTH_REQUIRED);
      const found = await loadUserWithRoles(session.userId);
      if (!found) return sendError(res, 401, 'User not found', ErrorCodes.AUTH_REQUIRED);
      return sendSuccess(res, { valid: true, user: deps.serializePublicUser(found.user), roles: found.roles });
    } catch (error: any) {
      log.error('verify failed', { error: error.message });
      return sendError(res, 500, 'Verify failed', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // GET /me — mobile-friendly current user endpoint (same lookup as verify, richer response, GET)
  router.get('/me', userAuth, rateLimit(120, 'get-me'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const found = await loadUserWithRoles(req.user.userId);
      if (!found) return sendError(res, 401, 'User not found', ErrorCodes.AUTH_REQUIRED);
      const { user, roles } = found;
      const { serializePublicUser, stores: depStores } = deps;
      // Read only, for the account menu link to /manage. Claiming a pending membership happens in GET /manage/me.
      // With the platform off there is no /manage to link to, so skip the query and tell the client to hide the tab.
      const organizerPlatform = config.ORGANIZER_PLATFORM_ENABLED === true;
      const [profiles, pendingEmail, organizations] = await Promise.all([
        depStores.profiles.getByUserId
          ? depStores.profiles.getByUserId(req.user.userId)
          : deps.getProfiles().then((all: any[]) => all.filter((p) => p.userId === req.user.userId)),
        depStores.emailTokens.getPendingEmailChange(user.id, user.email ?? null),
        organizerPlatform ? depStores.organizations.listForUser(user.id) : [],
      ]);
      return sendSuccess(res, {
        user: serializePublicUser(user),
        roles,
        organizations: organizations.map(({ id, name, role, status, verified }: any) => ({ id, name, role, status, verified })),
        organizerPlatform,
        festivals: profiles.map((p: any) => ({ festivalId: p.festivalId, profileId: p.id })),
        pendingEmail,
      });
    } catch (error: any) {
      log.error('get user failed', { error: error.message });
      return sendError(res, 500, 'Failed to get user info', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.post('/logout', rateLimit(10, 'logout'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const { token } = resolveRequestToken(req, 'x-user-token', config.USER_SESSION_COOKIE);

      const { hashSessionToken } = deps;
      if (token) {
        await stores.sessions.deleteUserSession(hashSessionToken(token));
        const disconnectSessionTokens = deps.disconnectSessionTokens;
        await disconnectSessionTokens([token], io);
      }
      clearUserSessionCookie(res);
      return sendSuccess(res, { success: true });
    } catch (error: any) {
      log.error('logout failed', { error: error.message });
      return sendError(res, 500, 'Logout failed', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Token refresh — exchange a valid session for a fresh token (mobile apps)
  router.post('/refresh', userAuth, rateLimit(20, 'session-refresh'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      // Issue the new session first so a DB failure cannot leave the client with none
      const { disconnectSessionTokens } = deps;
      const token = await createUserSession(req.user.userId, req.user.username, deviceOf(req), req.userToken ?? null);
      // The renewed session inherits its family id inside the create transaction; the old session's refresh tokens die with it
      if (req.userToken) {
        // Disconnect sockets still using the old token to prevent stale connections
        await disconnectSessionTokens([req.userToken], io);
      }
      setUserSessionCookie(res, token);
      const { serializePublicUser } = deps;
      const user = await getUserById(req.user.userId);
      if (!user) return sendError(res, 401, 'User not found', ErrorCodes.AUTH_REQUIRED);
      // H4: native bearer client gets the new token in the body (no cookie jar);
      // web cookie client relies on the refreshed httpOnly cookie set above.
      // Native bearer clients get body tokens; web cookie clients don't. New
      // mobile builds send X-Festie-Client; for backward-compat, a missing
      // Origin header also signals native (RN fetch omits Origin; browsers
      // always send it), so this is safe to deploy before the mobile OTA lands.
      const wantsBodyTokens = req.get('x-festie-client') === 'native' || !req.get('origin');
      return sendSuccess(res, { user: serializePublicUser(user), ...(wantsBodyTokens ? { token } : {}) });
    } catch (error: any) {
      log.error('token refresh failed', { error: error.message });
      return sendError(res, 500, 'Token refresh failed', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // A refresh token that was already rotated and is presented again may be a stolen copy. Past the grace
  // window, revoke every token and session of its family; inside it, a racing tab is refused and nothing else changes.
  async function revokeFamilyOnReuse(hashedToken: string) {
    const rotated = await stores.refreshTokens.findRotated(hashedToken);
    if (!rotated) return;
    if (rotated.ageMs <= REFRESH_REUSE_GRACE_MS) {
      log.warn('auth:refresh-race', { userId: rotated.userId });
      return;
    }
    const sessionHashes = await stores.refreshTokens.revokeFamily(rotated.familyId);
    // The family id of a pre-migration token is its own token hash, so log a digest, never the id itself.
    const familyId = crypto.createHash('sha256').update(rotated.familyId).digest('hex').slice(0, 16);
    log.warn('auth:refresh-reuse', { userId: rotated.userId, familyId });
    if (sessionHashes.length === 0) return;
    const revoked = new Set(sessionHashes);
    for (const socket of await deps.fetchRevocationSockets(io)) {
      const sessionToken = socket.data?.userSessionToken;
      if (socket.data?.userId === rotated.userId && sessionToken && revoked.has(deps.hashSessionToken(sessionToken))) {
        socket.emit('session:revoked', { reason: 'refresh-token-reuse' });
        socket.disconnect(true);
      }
    }
  }

  // ── POST /refresh-token — exchange refresh token for new session + new refresh token ──
  router.post(
    '/refresh-token',
    rateLimit(20, 'refresh-token'),
    validate(schemas.refreshToken),
    async (req: Request, res: Response) => {
      try {
        setNoStore(res);
        const { refreshToken: incomingRefreshToken } = req.validatedBody as any;
        if (!stores.refreshTokens) {
          return sendError(res, 501, 'Refresh tokens not supported', ErrorCodes.INTERNAL_ERROR);
        }

        const { hashSessionToken: hashToken } = deps;
        const hashedToken = hashToken(incomingRefreshToken);
        const stored = await stores.refreshTokens.validate(hashedToken);
        if (!stored) {
          await revokeFamilyOnReuse(hashedToken);
          return sendError(res, 401, 'Invalid or expired refresh token', ErrorCodes.TOKEN_EXPIRED);
        }

        // Spend the old token atomically before minting anything: of two
        // concurrent calls with one token, only one wins the claim.
        const claimed = await stores.refreshTokens.claim(hashedToken);
        if (!claimed) {
          // Lost a race, or the token was replayed a moment ago: the grace window decides which.
          await revokeFamilyOnReuse(hashedToken);
          return sendError(res, 401, 'Invalid or expired refresh token', ErrorCodes.TOKEN_EXPIRED);
        }

        const user = await getUserById(claimed.userId);
        if (!user) {
          return sendError(res, 401, 'User not found', ErrorCodes.AUTH_REQUIRED);
        }

        // Issue new session token
        const newSessionToken = await createUserSession(user.id, user.username, deviceOf(req), null, stored.familyId);
        setUserSessionCookie(res, newSessionToken);

        const newRefreshToken = createOpaqueId('rt');
        await stores.refreshTokens.create({
          token: hashToken(newRefreshToken),
          userId: user.id,
          sessionToken: hashToken(newSessionToken),
          expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL),
          familyId: stored.familyId,
        });

        const { serializePublicUser } = deps;
        const _roles = await stores.roles.getUserRoles(user.id);
        // H4: body tokens only for the native bearer client; the web cookie
        // client gets the rotated httpOnly cookie set above.
        // Native bearer clients get body tokens; web cookie clients don't. New
        // mobile builds send X-Festie-Client; for backward-compat, a missing
        // Origin header also signals native (RN fetch omits Origin; browsers
        // always send it), so this is safe to deploy before the mobile OTA lands.
        const wantsBodyTokens = req.get('x-festie-client') === 'native' || !req.get('origin');
        return sendSuccess(res, {
          user: serializePublicUser(user),
          ...(wantsBodyTokens ? { token: newSessionToken, refreshToken: newRefreshToken } : {}),
        });
      } catch (error: any) {
        log.error('refresh-token failed', { error: error.message });
        return sendError(res, 500, 'Token refresh failed', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── GET /sessions — list active sessions for current user ─────────────
  // Session management: Justified. Users need control over active sessions for security on shared devices.
  // Especially important for festival-goer accounts which may be accessed by friends.
  router.get('/sessions', userAuth, rateLimit(60, 'get-sessions'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);

      const { hashSessionToken: hashToken } = deps;
      const sessions = await stores.sessions.listUserSessions(req.user.userId);
      const currentTokenHash = req.userToken ? hashToken(req.userToken) : null;
      const items = sessions.map((s: any) => ({
        id: computeSessionOpaqueId(s.token),
        createdAt: new Date(s.createdAt).toISOString(),
        lastAccess: new Date(s.lastAccess).toISOString(),
        current: s.token === currentTokenHash,
        device: s.deviceLabel ?? null,
      }));
      return sendSuccess(res, items);
    } catch (error: any) {
      log.error('list sessions failed', { error: error.message });
      return sendError(res, 500, 'Failed to list sessions', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── DELETE /sessions/:id — revoke a specific session ──────────────────
  router.delete('/sessions/:id', userAuth, rateLimit(10, 'del-session'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);

      const { hashSessionToken: hashToken } = deps;
      const sessionId = req.params.id as string;
      if (!sessionId || sessionId.length !== 16 || !/^[a-f0-9]+$/i.test(sessionId)) {
        return sendError(res, 400, 'Invalid session ID', ErrorCodes.INVALID_INPUT);
      }

      const sessions = await stores.sessions.listUserSessions(req.user.userId);
      const target = sessions.find((s: any) => computeSessionOpaqueId(s.token) === sessionId);
      if (!target) return sendError(res, 404, 'Session not found', ErrorCodes.NOT_FOUND);

      const currentTokenHash = req.userToken ? hashToken(req.userToken) : null;
      if (target.token === currentTokenHash) {
        return sendError(res, 400, 'Cannot revoke current session. Use /logout instead.', ErrorCodes.INVALID_INPUT);
      }

      await stores.sessions.deleteUserSession(target.token);
      await disconnectSessionSockets(req.user.userId, target.token, 'Session revoked by user', deps);

      log.info('session:revoked', { userId: req.user.userId, sessionId });
      return sendSuccess(res, { success: true });
    } catch (error: any) {
      log.error('revoke session failed', { error: error.message });
      return sendError(res, 500, 'Failed to revoke session', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── DELETE /sessions — revoke all sessions except current ─────────────
  router.delete('/sessions', userAuth, rateLimit(5, 'del-all-sessions'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const { hashSessionToken: hashToken } = deps;
      const currentTokenHash = req.userToken ? hashToken(req.userToken) : null;

      // Notify other sockets before invalidateUserSessions disconnects them (it spares the current session)
      for (const socket of await deps.fetchRevocationSockets(io)) {
        if (socket.data?.userId === req.user.userId) {
          const socketTokenHash = socket.data.userSessionToken ? hashToken(socket.data.userSessionToken) : null;
          if (socketTokenHash !== currentTokenHash) {
            socket.emit('session:revoked', { reason: 'All other sessions revoked' });
          }
        }
      }
      await invalidateUserSessions(req.user.userId, req.userToken);

      log.info('sessions:revoke-all', { userId: req.user.userId });
      return sendSuccess(res, { success: true });
    } catch (error: any) {
      log.error('revoke all sessions failed', { error: error.message });
      return sendError(res, 500, 'Failed to revoke sessions', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.post(
    '/change-password',
    userAuth,
    rateLimit(5, 'change-password'),
    validate(schemas.changePassword),
    async (req: Request, res: Response) => {
      try {
        const { currentPassword, newPassword, confirmPassword } = req.validatedBody as any;
        if (!currentPassword || !newPassword || !confirmPassword) {
          return sendError(res, 400, 'Current and new password required', ErrorCodes.MISSING_FIELD);
        }
        const user = await getUserById(req.user.userId);
        if (!user) {
          return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
        }
        const pwError = checkPasswordPolicy(newPassword, { username: user.username, email: user.email });
        if (pwError) {
          return sendError(res, 400, pwError, ErrorCodes.INVALID_INPUT);
        }
        if (newPassword !== confirmPassword) {
          return sendError(res, 400, 'New passwords do not match', ErrorCodes.INVALID_INPUT);
        }

        // Hash new password outside the write lock to minimize lock time
        const newPasswordHash = await hashPassword(newPassword);

        // Verify current password first
        if (!(await verifyPassword(currentPassword, user.passwordHash))) {
          return sendError(res, 400, 'Your current password is not correct.', ErrorCodes.PASSWORD_INCORRECT);
        }

        // Update password in database
        await stores.users.update(req.user.userId, { passwordHash: newPasswordHash });
        invalidateUserCache();
        // Replace this session first, in one transaction: its push tokens move to the new one, and a failure
        // below cannot leave the old session usable. Then end every other session, so none outlives the change.
        let token;
        try {
          token = await createUserSession(
            req.user.userId,
            req.user.username,
            deviceOf(req),
            req.userToken,
            createOpaqueId('rtf'),
          );
        } catch (error) {
          // The password has changed but nothing replaced the old sessions: end them all, each on its own.
          const ended = await Promise.allSettled([
            invalidateUserSessions(req.user.userId),
            stores.refreshTokens?.revokeAll(req.user.userId),
          ]);
          for (const r of ended) {
            if (r.status === 'rejected') log.error('change-password cleanup failed', { error: r.reason?.message });
          }
          throw error;
        }
        await invalidateUserSessions(req.user.userId, token);
        // Also revoke long-lived refresh tokens so a held token chain cannot
        // mint new sessions after the credential change (H2).
        if (stores.refreshTokens) await stores.refreshTokens.revokeAll(req.user.userId);
        // The email-change security notice tells the owner to change their
        // password. That advice only works if it also revokes the pending
        // change link the attacker minted, so do it here beside the other
        // revocations. `user.email` is spared so an unclicked signup or resend
        // token for the address already on file survives.
        await stores.emailTokens.invalidatePendingEmailChanges(req.user.userId, user.email ?? null);
        await disconnectUserSockets(req.user.userId, io, token);
        setNoStore(res);
        setUserSessionCookie(res, token);
        // H4: body token only for the native bearer client (see login).
        const wantsBodyTokens = req.get('x-festie-client') === 'native' || !req.get('origin');
        return sendSuccess(res, { success: true, ...(wantsBodyTokens ? { token } : {}) });
      } catch (error: any) {
        log.error('change-password failed', { error: error.message });
        return sendError(res, 500, 'Failed to change password', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Stamp the current session as freshly re-authenticated. requireRecentAuth
  // (lib/app-context/session.ts) lets destructive admin actions through for
  // the next 15 minutes. A rotated session token starts without the stamp.
  router.post(
    '/reauth',
    userAuth,
    rateLimit(5, 'reauth'),
    validate(schemas.reauth),
    async (req: Request, res: Response) => {
      try {
        const body = req.validatedBody as any;
        const user = await getUserById(req.user.userId);
        if (!user) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
        if ('provider' in body) {
          // A fresh token from a Google or Apple account linked to this user (T45).
          const { claims } = await acceptProviderToken(body.provider, body, deps);
          const identity = await stores.identities.findBySubject(body.provider, claims.subject);
          if (identity?.userId !== user.id) {
            return sendError(res, 403, 'That account is not linked to you.', ErrorCodes.IDENTITY_NOT_LINKED);
          }
        } else if (!(await verifyPassword(body.password, user.passwordHash))) {
          // A provider-only user has no password hash and lands here too.
          return sendError(res, 403, 'That password is not right. Try again.', ErrorCodes.PASSWORD_INCORRECT);
        }
        const { hashSessionToken: hashToken } = deps;
        await stores.sessions.markReauthenticated(hashToken(req.userToken));
        setNoStore(res);
        return sendSuccess(res, { reauthUntil: new Date(Date.now() + REAUTH_WINDOW_MS).toISOString() });
      } catch (error: any) {
        if (error instanceof ProviderRejection) return sendError(res, error.status, error.message, error.code);
        log.error('reauth failed', { error: error.message });
        return sendError(res, 500, 'Failed to confirm password', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
