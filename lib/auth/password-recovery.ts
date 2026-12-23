/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Set a new password on a recovered account and revoke every other way in
 * (POST /auth/reset-password and the admin PUT /users/:id/reset-password).
 * Change-password does not use this: it keeps the caller's own session.
 */

export async function resetPasswordForRecovery(user: { id: string; email?: string | null }, newPassword: string, deps: any) {
  const { stores, io, hashPassword, invalidateUserCache, invalidateUserSessions, disconnectUserSockets } = deps;

  await stores.users.update(user.id, { passwordHash: await hashPassword(newPassword) });
  invalidateUserCache();
  if (stores.loginFailures) await stores.loginFailures.reset(user.id);
  await invalidateUserSessions(user.id);
  // Revoke long-lived refresh tokens so a held token chain cannot
  // mint new sessions after the password reset (H2).
  if (stores.refreshTokens) await stores.refreshTokens.revokeAll(user.id);
  // A recovery reset must also kill any pending email-change link: the
  // user who needs a reset is exactly the user whose session may already
  // have requested a change to an attacker's address.
  await stores.emailTokens.invalidatePendingEmailChanges(user.id, user.email ?? null);
  // Retire every other outstanding reset link too, e.g. a "This wasn't me"
  // link alongside a forgot-password one: either could reset again.
  await stores.emailTokens.invalidateResetTokens(user.id);
  await disconnectUserSockets(user.id, io);
}
