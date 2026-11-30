/**
 * Revoke Festie's Apple refresh tokens (T45). Apple requires it when an account
 * is deleted, and Festie also does it when the user unlinks Apple. Best effort:
 * a failure is logged and never blocks the unlink or the delete.
 */
import { open } from './secretbox';
import { AUDIT_ACTIONS } from '../audit-actions';

const RETRY_WAIT_MS = 2000;
// Under REQUEST_TIMEOUT_MS (30 s): the admin delete awaits the revoke inside a request.
const REVOKE_BUDGET_MS = 25_000;

/** Revoke one sealed Apple refresh token. Returns true when Apple accepted it. */
export async function revokeAppleToken(sealed: string, deps: any): Promise<boolean> {
  const { config, log, oauth } = deps;
  try {
    const refreshToken = open(sealed, config.OAUTH_TOKEN_KEY);
    if (await oauth.apple.revoke({ refreshToken, clientId: config.APPLE_BUNDLE_ID })) return true;
    // shortcut: the client id that issued the token is not stored, so a web-issued
    // token (Services ID) needs a second try; add a column if the dual try proves noisy.
    if (!config.APPLE_SERVICES_ID || config.APPLE_SERVICES_ID === config.APPLE_BUNDLE_ID) return false;
    return await oauth.apple.revoke({ refreshToken, clientId: config.APPLE_SERVICES_ID });
  } catch (err) {
    log.warn('oauth:apple-revoke-failed', { status: 0, error: (err as Error)?.name });
    return false;
  }
}

/**
 * Revoke every stored Apple refresh token of a user. Never throws.
 * A failed revoke is retried once after a short wait. A second failure writes an
 * audit row with the user id and the identity id, and no token. On a soft delete the
 * identity row stays, so support can revoke from it. On an admin hard delete the row
 * cascades away, so the audit row only records that the revoke failed.
 * The call returns after at most the budget even when Apple is unreachable; an
 * attempt still in flight then finishes in the background.
 */
export async function revokeAppleForUser(userId: string, deps: any): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const budget = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      deps.log.warn('oauth:apple-revoke-user-budget', { userId });
      resolve();
    }, deps.appleRevokeBudgetMs ?? REVOKE_BUDGET_MS);
  });
  try {
    await Promise.race([revokeAllTokens(userId, deps), budget]);
  } finally {
    clearTimeout(timer);
  }
}

async function revokeAllTokens(userId: string, deps: any): Promise<void> {
  try {
    const rows = await deps.stores.identities.appleTokensForUser(userId);
    for (const row of rows) {
      let revoked = await revokeAppleToken(row.appleRefreshTokenEnc, deps);
      if (!revoked) {
        await new Promise((resolve) => setTimeout(resolve, deps.appleRevokeRetryMs ?? RETRY_WAIT_MS));
        revoked = await revokeAppleToken(row.appleRefreshTokenEnc, deps);
      }
      if (revoked) continue;
      deps.log.warn('oauth:apple-revoke-user-failed', { userId, identityId: row.id });
      await recordFailedRevoke(userId, row.id, deps);
    }
  } catch (err) {
    deps.log.warn('oauth:apple-revoke-user-failed', { userId, error: (err as Error)?.message });
  }
}

async function recordFailedRevoke(userId: string, identityId: string, deps: any): Promise<void> {
  try {
    await deps.stores.auditLog?.insert({
      actorType: 'system',
      actorId: userId,
      action: AUDIT_ACTIONS.USER_APPLE_REVOKE_FAILED,
      targetType: 'user',
      targetId: userId,
      detailsJson: JSON.stringify({ identityId }),
      status: 'failure',
    });
  } catch (err) {
    deps.log.warn('oauth:apple-revoke-audit-failed', { userId, error: (err as Error)?.message });
  }
}
