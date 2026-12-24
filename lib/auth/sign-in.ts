/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Account creation and the sign-in tail shared by the password routes
 * (routes/auth.ts) and provider sign-in (routes/oauth.ts).
 */

import type { Request, Response } from 'express';
import { sendVerificationEmail, verifyEmailUrl } from '../email';
import { TOS_VERSION } from '../constants';
import { mintEmailToken } from '../crypto-auth';
import { DELETED_USER_ID } from '../db/stores/users';
import { describeDevice } from '../helpers/device-label';
import type {} from '../types';

export const USERNAME_RULE_MESSAGE = 'Username must be 2-30 characters (letters, numbers, spaces, hyphens, underscores)';

/**
 * Create a new user, link orphan festival profiles, and optionally send
 * a verification email. Returns the created user record.
 *
 * `emailVerified` (provider sign-up, T45): the provider already verified the
 * address, so it is stamped verified and no verification email is sent.
 *
 * Callers are responsible for session creation and HTTP response.
 */
export async function createUserWithProfile(userData: any, deps: any) {
  const { cleanUsername, passwordHash, newUserId, cleanEmail, dateOfBirth, emailVerified = false } = userData;
  const { stores, config, log, invalidateUserCache } = deps;

  // Create user in database
  const user = await stores.users.create({
    id: newUserId,
    username: cleanUsername,
    passwordHash,
    email: cleanEmail || null,
    dateOfBirth: dateOfBirth || null,
    createdAt: new Date().toISOString(),
    tosAcceptedAt: new Date().toISOString(),
    tosVersion: TOS_VERSION,
    ...(emailVerified && cleanEmail ? { emailVerifiedAt: new Date().toISOString() } : {}),
  });
  invalidateUserCache();

  // Auto-link orphan profiles that match the new username (single batch query)
  await stores.profiles.claimOrphanProfiles(user.id, cleanUsername);

  // Send verification email if an unverified email was provided
  if (cleanEmail && !emailVerified) {
    try {
      const { token: verifyToken, hash: tokenHash } = mintEmailToken();
      await stores.emailTokens.createVerificationToken(
        user.id,
        tokenHash,
        cleanEmail,
        config.EMAIL_VERIFY_TOKEN_TTL_HOURS,
      );
      const verifyUrl = verifyEmailUrl(config, verifyToken);
      await sendVerificationEmail({ to: cleanEmail, username: cleanUsername, verifyUrl, config, log });
    } catch (emailErr: any) {
      log.error('register:verify-email-send-failed', { error: emailErr.message, userId: user.id });
      // Don't fail registration if email send fails
    }
  }

  return user;
}

/**
 * Issue a refresh token for mobile clients and persist it.
 * Returns the raw refresh token string, or null if refresh tokens are disabled.
 */
export async function issueRefreshToken(userId: string, sessionToken: string, deps: any, familyId: string) {
  const { stores, config, createOpaqueId } = deps;
  if (!stores.refreshTokens) return null;
  const { hashSessionToken: hashToken } = deps;
  const refreshToken = createOpaqueId('rt');
  await stores.refreshTokens.create({
    token: hashToken(refreshToken),
    userId,
    sessionToken: hashToken(sessionToken),
    expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL),
    familyId,
  });
  return refreshToken;
}

/**
 * H4: only the native (bearer-mode) client receives session and refresh tokens
 * in the response body: it has no cookie jar and authenticates with the
 * Authorization header. The web (cookie-mode) client gets the httpOnly cookie
 * and must NOT receive a replayable token in the body.
 *
 * Mobile builds send X-Festie-Client. For backward compatibility a missing
 * Origin header also signals native: RN fetch omits Origin, browsers send it.
 */
export function isNativeClient(req: Request): boolean {
  return req.get('x-festie-client') === 'native' || !req.get('origin');
}

export function deviceOf(req: Request) {
  return describeDevice(req.get('user-agent'), isNativeClient(req));
}

/** True when any user row, soft-deleted or not, holds the username (CITEXT, so case-insensitive). */
export async function usernameTaken(username: string, stores: any): Promise<boolean> {
  const { rows } = await stores.pool.query('SELECT 1 FROM users WHERE username = $1', [username]);
  return rows.length > 0;
}

/**
 * Anonymous ?ref= sign-up count (migration 070): a day and a ref, nothing that
 * identifies the person. A counting failure is logged and never fails sign-up.
 * Shared by /register and provider sign-up.
 */
export async function countSignupRef(ref: string | undefined, deps: any) {
  if (!ref) return;
  try {
    await deps.stores.pool.query(
      `INSERT INTO signup_ref_counts (day, ref, signups) VALUES (CURRENT_DATE, $1, 1)
       ON CONFLICT (day, ref) DO UPDATE SET signups = signup_ref_counts.signups + 1`,
      [ref],
    );
  } catch (error: any) {
    deps.log.warn('signup ref count failed', { error: error.message });
  }
}

/**
 * Username and capacity checks shared by /register and provider sign-up.
 * Returns the error message, or null. The email check runs only when an
 * email is passed.
 */
export async function checkRegistrationConflicts(cleanUsername: string, cleanEmail: string | null, deps: any) {
  const { stores, config } = deps;
  // users.username is unique across soft-deleted rows too, so check them as well.
  const [taken, userCount] = await Promise.all([usernameTaken(cleanUsername, stores), stores.users.countActive()]);
  if (taken) return 'Username already taken';
  if (userCount >= config.MAX_USERS) return 'Maximum users reached';

  if (cleanEmail && (await stores.users.emailInUse(cleanEmail))) return 'Email address already in use';
  return null;
}

/**
 * The shared tail of a successful sign-in (password /login and provider
 * sign-in): reactivate a soft-deleted account, open a session, set the
 * cookie, issue a refresh token and send the user with roles.
 */
export async function finishSignIn(
  req: Request,
  res: Response,
  user: any,
  deps: any,
  { status = 200, extra = {} }: { status?: number; extra?: Record<string, unknown> } = {},
) {
  const { stores, log, invalidateUserCache, createUserSession, setNoStore, setUserSessionCookie } = deps;
  if (user.id === DELETED_USER_ID) {
    return deps.sendError(res, 401, 'Wrong username, email or password.', deps.ErrorCodes.INVALID_CREDENTIALS);
  }
  const reactivated = Boolean(user.deletedAt);
  if (reactivated) {
    try {
      await stores.users.reactivate(user.id);
    } catch (error: any) {
      // The email index covers live rows only, so a newer account may have taken the address.
      if (error?.code !== '23505' || error.constraint !== 'idx_users_email') throw error;
      return deps.sendError(
        res,
        409,
        'The email address of this account now belongs to another account, so it cannot be restored here. Write to support@festie.us.',
        deps.ErrorCodes.CONFLICT,
      );
    }
    const restoredProfiles = await stores.profiles.restoreByUserId(user.id);
    invalidateUserCache();
    log.info('account:reactivated', { userId: user.id, username: user.username, restoredProfiles });
  }

  const familyId = deps.createOpaqueId('rtf');
  const token = await createUserSession(user.id, user.username, deviceOf(req), null, familyId);
  setNoStore(res);
  setUserSessionCookie(res, token);
  const refreshToken = await issueRefreshToken(user.id, token, deps, familyId);

  const { serializePublicUser, sendSuccess } = deps;
  const roles = await stores.roles.getUserRoles(user.id);
  res.status(status);
  return sendSuccess(res, {
    ...extra,
    user: serializePublicUser(user),
    ...(isNativeClient(req) ? { token, refreshToken } : {}),
    roles,
    ...(reactivated ? { reactivated: true } : {}),
  });
}
