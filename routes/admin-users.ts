// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
import type { AdminMountArgs } from '../lib/types/admin-ctx.js';
import { AUDIT_ACTIONS } from '../lib/audit-actions.js';
import { createAdminAuditWriter } from '../lib/audit-middleware.js';
import { revokeAppleForUser } from '../lib/oauth/revoke-user.js';
import { decodeCursor, encodeCursor, takePage } from '../lib/pagination.js';

/**
 * Admin user/role management routes
 * Extracted from routes/admin.js during the 2026-04-14 file-size split.
 * Mounts: /users, /users/:id (GET detail, DELETE), /users/:id/roles, /users/:id/reset-link, /users/:id/reset-password
 *
 * Called by routes/admin.js::createAdminRoutes() with { router, deps, ctx } where
 * ctx carries: adminWriteLimit, crypto, parsePageParams, enrichAuditEntries
 */
export default function mountAdminUserRoutes({ router, deps, ctx }: AdminMountArgs<'adminWriteLimit' | 'passwordResetRateLimit' | 'crypto' | 'parsePageParams' | 'enrichAuditEntries'>): void {
  const {
    config,
    log,
    checkPasswordPolicy,
    hashPassword,
    getUserById,
    invalidateUserSessions,
    disconnectUserSockets,
    removeAvatarFile,
    removeProfileSockets,
    setNoStore,
    sendSuccess,
    sendError,
    ErrorCodes,
    adminAuth,
    getRequestIp,
    buildAvatarUrl,
    io,
    emitter,
    stores,
    schemas,
    validate,
    validateQuery,
    validateParams,
    createAuditLog,
    invalidateUserCache,
    requireRecentAuth,
    hasRecentAuth,
  } = deps;
  const { adminWriteLimit, passwordResetRateLimit, crypto, parsePageParams, enrichAuditEntries } = ctx;

  const writeAdminAudit = createAdminAuditWriter({ stores, log, getRequestIp });

  function writeAudit(req: any, res: any, action: string, targetId: string, details: Record<string, unknown>) {
    return writeAdminAudit(req, res, { action, targetType: 'user', targetId, details });
  }

  // Mounted before requireRecentAuth. Records a refused attempt as a failure row named for the action, so the
  // audit trail does not fall back to a method-derived name such as 'users.deleted'. Awaited before the 403.
  function auditRefusedReauth(action: string) {
    return async (req: any, res: any, next: any) => {
      if (!hasRecentAuth(req)) {
        await writeAdminAudit(req, res, {
          action,
          targetType: 'user',
          targetId: req.params.id,
          details: { reason: 'reauth_required' },
          status: 'failure',
        });
      }
      return next();
    };
  }

  // ── GET /users — list users with roles and optional search ────────────
  router.get('/users', adminAuth, validateQuery(schemas.adminUserSearchQuery), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const search = req.validatedQuery.search ? req.validatedQuery.search.toLowerCase() : null;
      const { limit, cursor } = parsePageParams(req.query);
      // A cursor that does not decode to a time and an id starts over at page 1, as a cursor that does not decode always did.
      const decoded = decodeCursor(cursor);
      const at = typeof decoded?.value === 'string' ? Date.parse(decoded.value) : NaN;
      const after = !Number.isNaN(at) && typeof decoded?.id === 'string' ? { createdAt: new Date(at).toISOString(), id: decoded.id } : null;

      const { rows, total } = await stores.users.adminPage({ search, after, limit });
      const { items: pageUsers, nextCursor } = takePage<any>(rows, limit, (last) => encodeCursor({ value: last.createdAt, id: last.id }));
      const pageIds = pageUsers.map((u: any) => u.id);
      const [profileCounts, rolesByUser] = await Promise.all([
        stores.profiles.countsByUserIds(pageIds),
        stores.roles.getUserRolesBatch(pageIds),
      ]);

      const items = pageUsers.map((user: any) => ({
        id: user.id,
        username: user.username,
        email: user.email || null,
        emailVerified: Boolean(user.emailVerifiedAt),
        avatarUrl: buildAvatarUrl(user),
        createdAt: user.createdAt,
        profileCount: profileCounts.get(user.id)?.profileCount ?? 0,
        totalPicks: profileCounts.get(user.id)?.totalPicks ?? 0,
        roles: rolesByUser.get(user.id) || [],
      }));

      const pagination = { hasMore: nextCursor !== null, nextCursor, pageSize: limit, total };
      return sendSuccess(res, items, { pagination });
    } catch (error: any) {
      log.error('admin users load failed', { error: error.message });
      return sendError(res, 500, 'Failed to load users', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── GET /users/:id — read-only support view of one user ────────────
  // Every view is recorded first. If the record fails, no user data is sent.
  router.get('/users/:id', adminAuth, validateParams(schemas.genericIdParams), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const targetUserId = deps.sanitizeIdentifier(req.validatedParams.id, 100);
      if (!targetUserId) return sendError(res, 400, 'Invalid user ID', ErrorCodes.INVALID_INPUT);

      const user = await getUserById(targetUserId);
      if (!user) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

      try {
        await writeAdminAudit(req, res, {
          action: AUDIT_ACTIONS.USER_PRIVATE_DATA_VIEWED,
          targetType: 'user',
          targetId: targetUserId,
          details: { targetUsername: user.username },
          failClosed: true,
        });
      } catch (err: any) {
        log.error('admin user detail audit write failed', { targetUserId, error: err?.message });
        return sendError(
          res,
          500,
          "Couldn't record this view, so the details stay hidden. Try again.",
          ErrorCodes.INTERNAL_ERROR,
        );
      }

      const [roles, festivals, crews, lastActiveAt, activityRows] = await Promise.all([
        stores.roles.getUserRoles(targetUserId),
        stores.users.detailFestivals(targetUserId),
        stores.users.detailCrews(targetUserId),
        stores.users.lastActiveAt(targetUserId),
        stores.auditLog.listForUser(targetUserId, 20),
      ]);

      const toIso = (value: any) => (value ? new Date(value).toISOString() : null);
      return sendSuccess(res, {
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName || null,
          email: user.email || null,
          emailVerified: Boolean(user.emailVerifiedAt),
          createdAt: user.createdAt,
          lastActiveAt: toIso(lastActiveAt),
          roles,
          publicSchedule: user.publicSchedule === true,
        },
        festivals: festivals.map((row: any) => ({ ...row, joinedAt: toIso(row.joinedAt) })),
        crews: crews.map((row: any) => ({ ...row, joinedAt: toIso(row.joinedAt) })),
        activity: await enrichAuditEntries(activityRows),
      });
    } catch (error: any) {
      log.error('admin user detail failed', { error: error.message, targetUserId: req.validatedParams?.id });
      return sendError(res, 500, 'Failed to load user', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /users/:id/roles — grant a role to a user ────────────
  router.post(
    '/users/:id/roles',
    adminAuth,
    adminWriteLimit,
    auditRefusedReauth(AUDIT_ACTIONS.USER_ROLE_GRANTED),
    requireRecentAuth,
    validateParams(schemas.genericIdParams),
    validate(schemas.adminAddRole),
    async (req: any, res: any) => {
      try {
        const targetUserId = deps.sanitizeIdentifier(req.validatedParams.id, 100);
        if (!targetUserId) return sendError(res, 400, 'Invalid user ID', ErrorCodes.INVALID_INPUT);

        const { role } = req.validatedBody;
        const roleName = role.trim().toLowerCase();
        if (!['admin', 'user'].includes(roleName)) {
          return sendError(res, 400, 'Invalid role name', ErrorCodes.INVALID_INPUT);
        }

        const user = await getUserById(targetUserId);
        if (!user) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

        // Get the acting admin's userId from the request session
        const actorId = req.user?.userId || req.userId;
        if (!actorId) return sendError(res, 401, 'Unauthorized', ErrorCodes.AUTH_REQUIRED);

        const rolesBefore = [...(await stores.roles.getUserRoles(targetUserId))].sort();
        await stores.roles.grantRole(targetUserId, roleName, actorId);
        const updatedRoles = await stores.roles.getUserRoles(targetUserId);

        await writeAudit(req, res, AUDIT_ACTIONS.USER_ROLE_GRANTED, targetUserId, {
          role: roleName,
          targetUsername: user.username,
          changes: { roles: [rolesBefore, [...updatedRoles].sort()] },
        });

        log.warn('admin:role-grant', { targetUserId, targetUsername: user.username, role: roleName, actorId });
        return sendSuccess(res, { userId: targetUserId, username: user.username, roles: updatedRoles });
      } catch (error: any) {
        log.error('admin role grant failed', { error: error.message, targetUserId: req.validatedParams?.id });
        return sendError(res, 500, 'Failed to grant role', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── DELETE /users/:id/roles/:role — revoke a role from a user ────────────
  router.delete(
    '/users/:id/roles/:role',
    adminAuth,
    adminWriteLimit,
    auditRefusedReauth(AUDIT_ACTIONS.USER_ROLE_REVOKED),
    requireRecentAuth,
    validateParams(schemas.idRoleParams),
    async (req: any, res: any) => {
      try {
        const targetUserId = deps.sanitizeIdentifier(req.validatedParams.id, 100);
        if (!targetUserId) return sendError(res, 400, 'Invalid user ID', ErrorCodes.INVALID_INPUT);

        const roleName = req.validatedParams.role;

        const user = await getUserById(targetUserId);
        if (!user) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

        // Prevent revoking own admin role
        const actorId = req.user?.userId || req.userId;
        if (!actorId) return sendError(res, 401, 'Unauthorized', ErrorCodes.AUTH_REQUIRED);
        if (roleName === 'admin' && targetUserId === actorId) {
          return sendError(res, 400, 'Cannot revoke your own admin role', ErrorCodes.INVALID_INPUT);
        }

        const rolesBefore = [...(await stores.roles.getUserRoles(targetUserId))].sort();
        await stores.roles.revokeRole(targetUserId, roleName);
        const updatedRoles = await stores.roles.getUserRoles(targetUserId);

        await writeAudit(req, res, AUDIT_ACTIONS.USER_ROLE_REVOKED, targetUserId, {
          role: roleName,
          targetUsername: user.username,
          changes: { roles: [rolesBefore, [...updatedRoles].sort()] },
        });

        log.warn('admin:role-revoke', { targetUserId, targetUsername: user.username, role: roleName, actorId });
        return sendSuccess(res, { userId: targetUserId, username: user.username, roles: updatedRoles });
      } catch (error: any) {
        log.error('admin role revoke failed', { error: error.message, targetUserId: req.validatedParams?.id });
        return sendError(res, 500, 'Failed to revoke role', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // SECURITY: All admin mutations create audit log entries for compliance and security monitoring
  // AUDIT FIX (2026-04-14): `passwordResetRateLimit` added as outer gate. PUBLIC_ORIGIN
  // throw preserved from Agent E's earlier edit.
  router.post(
    '/users/:id/reset-link',
    adminAuth,
    adminWriteLimit,
    auditRefusedReauth(AUDIT_ACTIONS.USER_RESET_LINK_CREATED),
    requireRecentAuth,
    passwordResetRateLimit,
    validateParams(schemas.genericIdParams),
    async (req: any, res: any) => {
      try {
        const targetUserId = deps.sanitizeIdentifier(req.validatedParams.id, 100);
        if (!targetUserId) return sendError(res, 400, 'Invalid user ID', ErrorCodes.INVALID_INPUT);

        const user = await getUserById(targetUserId);
        if (!user) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

        if (!config.PUBLIC_ORIGIN) {
          throw new Error('PUBLIC_ORIGIN is required for password-reset email links');
        }

        // Generate a one-time reset token (stored in DB for cross-worker access)
        const resetToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');

        // Store reset token in password_reset_tokens (proper table for this purpose)
        const expiresAt = new Date(Date.now() + config.RESET_TOKEN_TTL);
        await stores.emailTokens.createAdminResetToken(targetUserId, tokenHash, expiresAt);

        const resetUrl = `${config.PUBLIC_ORIGIN}/reset/${resetToken}`;
        const auditLog = createAuditLog('admin_reset_link', 'admin', {
          targetUserId,
          targetUsername: user.username,
          ipAddress: getRequestIp(req),
        });
        log.warn('admin:reset-link', { ...auditLog });
        await writeAudit(req, res, AUDIT_ACTIONS.USER_RESET_LINK_CREATED, targetUserId, { targetUsername: user.username });
        return sendSuccess(res, { resetUrl, username: user.username, expiresAt: expiresAt.toISOString() });
      } catch (error: any) {
        log.error('admin reset-link failed', { error: error.message, targetUserId: req.validatedParams?.id });
        return sendError(res, 500, 'Failed to generate reset link', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // AUDIT FIX (2026-04-14): `passwordResetRateLimit` added to admin in-place
  // password reset as well — same per-email tier as /users/:id/reset-link.
  router.put(
    '/users/:id/reset-password',
    adminAuth,
    adminWriteLimit,
    auditRefusedReauth(AUDIT_ACTIONS.USER_PASSWORD_RESET),
    requireRecentAuth,
    passwordResetRateLimit,
    validateParams(schemas.genericIdParams),
    validate(schemas.resetPassword),
    async (req: any, res: any) => {
      try {
        const targetUserId = deps.sanitizeIdentifier(req.validatedParams.id, 100);
        if (!targetUserId) return sendError(res, 400, 'Invalid user ID', ErrorCodes.INVALID_INPUT);
        const { newPassword } = req.validatedBody;
        const pwError = checkPasswordPolicy(newPassword);
        if (pwError) {
          return sendError(res, 400, pwError, ErrorCodes.INVALID_INPUT);
        }

        // Get the user first
        const user = await getUserById(targetUserId);
        if (!user) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

        // Update password
        await stores.users.update(targetUserId, { passwordHash: await hashPassword(newPassword) });
        invalidateUserCache();
        const username = user.username;
        if (stores.loginFailures) await stores.loginFailures.reset(targetUserId);
        await invalidateUserSessions(targetUserId);
        // Revoke long-lived refresh tokens so a held token chain cannot
        // mint new sessions after the admin password reset (H2).
        if (stores.refreshTokens) await stores.refreshTokens.revokeAll(targetUserId);
        // Same as POST /auth/reset-password: a link requested before the recovery could take the account back.
        await stores.emailTokens.invalidatePendingEmailChanges(targetUserId, user.email ?? null);
        await stores.emailTokens.invalidateResetTokens(targetUserId);
        await disconnectUserSockets(targetUserId, io);
        const auditLog = createAuditLog('admin_reset_password', 'admin', {
          targetUserId,
          targetUsername: username,
          ipAddress: getRequestIp(req),
        });
        log.warn('admin:reset-password', { ...auditLog });
        await writeAudit(req, res, AUDIT_ACTIONS.USER_PASSWORD_RESET, targetUserId, { targetUsername: username });
        return sendSuccess(res, { success: true, username });
      } catch (error: any) {
        log.error('admin reset-password failed', { error: error.message, targetUserId: req.validatedParams?.id });
        return sendError(res, 500, 'Failed to reset password', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  router.delete(
    '/users/:id',
    adminAuth,
    adminWriteLimit,
    auditRefusedReauth(AUDIT_ACTIONS.USER_DELETED),
    requireRecentAuth,
    validateParams(schemas.genericIdParams),
    async (req: any, res: any) => {
      try {
        const targetUserId = deps.sanitizeIdentifier(req.validatedParams.id, 100);
        if (!targetUserId) return sendError(res, 400, 'Invalid user ID', ErrorCodes.INVALID_INPUT);

        // Prevent self-deletion
        const actorId = req.user?.userId || req.userId;
        if (targetUserId === actorId) {
          return sendError(res, 400, 'Cannot delete your own account', ErrorCodes.INVALID_INPUT);
        }

        // Verify user exists before proceeding
        const existingUser = await getUserById(targetUserId);
        if (!existingUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

        // Apple requires the revoke on delete. It runs first because the hard delete
        // cascades the identity rows away. Best effort: it never throws.
        await revokeAppleForUser(targetUserId, deps);

        // Delete profiles first — to capture them for socket cleanup
        const removedProfiles = (await stores.profiles.deleteByUserId(targetUserId)) as Array<{ id: string; userId: string; festivalId: string }>;

        // Hard-delete the user — admin deletions are permanent (no reactivation grace period)
        const removedUser = await (stores.users.hardDelete || stores.users.delete).call(stores.users, targetUserId);
        invalidateUserCache();
        if (!removedUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
        const auditLog = createAuditLog('admin_delete_user', 'admin', {
          targetUserId: removedUser.id,
          targetUsername: removedUser.username,
          ipAddress: getRequestIp(req),
        });
        log.warn('admin:delete-user', { ...auditLog });
        await writeAudit(req, res, AUDIT_ACTIONS.USER_DELETED, removedUser.id, {
          targetUsername: removedUser.username,
          profilesRemoved: (removedProfiles || []).length,
        });

        await removeAvatarFile(removedUser.avatarKey).catch(() => {});
        for (const profile of removedProfiles || []) {
          await removeProfileSockets(profile, io);
          emitter.profileDeleted({ festivalId: profile.festivalId, profileId: profile.id });
        }
        await invalidateUserSessions(targetUserId);
        // Revoke long-lived refresh tokens so a held token chain cannot
        // mint new sessions after the account is deleted (H2).
        if (stores.refreshTokens) await stores.refreshTokens.revokeAll(targetUserId);
        await disconnectUserSockets(targetUserId, io);
        return sendSuccess(res, { success: true });
      } catch (error: any) {
        log.error('admin delete-user failed', { error: error.message, targetUserId: req.validatedParams?.id });
        return sendError(res, 500, 'Failed to delete user', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );
}
