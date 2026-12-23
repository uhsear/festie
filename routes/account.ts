// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import crypto from 'crypto';

import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';

import { createPasswordResetRateLimit } from '../lib/rate-limiting';
import type { RouteDeps } from '../lib/types';
import type {
  displayNameChangeSchema,
  publicScheduleSchema,
  discordSharingSchema,
  accountDeleteSchema,
  paymentHandlesSchema,
  updateEmailSchema,
} from '../lib/schemas';
import { sendEmailChangeConfirmEmail, sendEmailChangeNoticeEmail, verifyEmailUrl } from '../lib/email';
import { commitAvatar } from '../lib/auth/avatar-commit';
import { revokeAppleForUser } from '../lib/oauth/revoke-user';
import type { Identity } from '../lib/db/stores/identities';
import { collectAuthoredRecords } from '../lib/account-export-records';
import { isoOrNull } from '../lib/db/connection';

/**
 * Collect all user data for GDPR export (exportVersion 1.2). Gathers the
 * account (email, display name, date of birth, payment handles, sharing
 * settings), profiles with picks, notes and reminders, device tokens, crews,
 * sessions with their device label, notification preferences, topic
 * subscriptions, linked Google and Apple sign-ins, and the
 * crew statuses the user has posted (with their stored location). Then the
 * records the user wrote (lib/account-export-records.ts): ratings, caught
 * sets, followed festivals, expenses, polls created, poll votes, packing
 * items, ride offers and seats, meeting points, crew activity, calendar feeds,
 * payment reminders sent, crew days and meet-up "I'll be there" taps.
 */
async function collectGdprData(
  userId: string,
  currentUser: {
    id: string;
    username: string;
    email?: string | null;
    displayName?: string | null;
    dateOfBirth?: string | null;
    venmoHandle?: string | null;
    cashappCashtag?: string | null;
    paypalHandle?: string | null;
    createdAt?: string;
    updatedAt?: string;
  },
  deps: RouteDeps,
) {
  const { stores, getProfiles, log } = deps;

  // GDPR dump is an open-ended, section-by-section accumulator over loosely
  // typed store rows; its shape is the export contract, not a domain type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const exportData: any = {
    exportDate: new Date().toISOString(),
    exportVersion: '1.2',
    user: {
      id: currentUser.id,
      username: currentUser.username,
      // Art. 20 required fields — personal identifiers
      email: currentUser.email ?? null,
      displayName: currentUser.displayName ?? null,
      dateOfBirth: currentUser.dateOfBirth ?? null,
      // Payment handles — user-authored, exported as-is (never tokenized)
      paymentHandles: {
        venmoHandle: currentUser.venmoHandle ?? null,
        cashappCashtag: currentUser.cashappCashtag ?? null,
        paypalHandle: currentUser.paypalHandle ?? null,
      },
      createdAt: currentUser.createdAt,
      updatedAt: currentUser.updatedAt,
    },
    profiles: [],
    deviceTokens: [],
  };

  // Sharing settings (063 public page, 075 last picks-link reset).
  try {
    const sharing = await stores.shareLinks.getStatus(userId);
    if (!sharing) throw new Error('user not found');
    exportData.user.sharing = {
      publicSchedule: sharing.publicSchedule,
      sharePicksDiscord: sharing.sharePicksDiscord === true,
      // When and under which consent text the current Discord grant was made; null while it is off.
      sharePicksDiscordAt: sharing.sharePicksDiscordAt ?? null,
      sharePicksDiscordCopyVersion: sharing.sharePicksDiscordCopyVersion ?? null,
      linksResetAt: sharing.linksResetAt,
    };
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'sharing', userId, error: (error as Error).message });
    // null, not false: a failed read must not tell the user their consent is off when it may be on.
    exportData.user.sharing = null;
  }

  // Get profiles for this user — use targeted query when available
  const userProfiles = stores?.profiles?.getByUserId
    ? await stores.profiles.getByUserId(userId)
    : (getProfiles ? await getProfiles() : []).filter((p: { userId: string }) => p.userId === userId);

  for (const profile of userProfiles) {
    exportData.profiles.push({
      id: profile.id,
      festivalId: profile.festivalId,
      name: profile.name,
      picks: profile.picks || {},
      notes: profile.notes || {},
      reminders: profile.reminders || {},
      interests: profile.interests || {},
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    });
  }

  // Get device tokens
  if (stores?.deviceTokens?.listByUser) {
    const tokens = (await stores.deviceTokens.listByUser(userId)) || [];
    exportData.deviceTokens = tokens.map((t: Record<string, unknown>) => ({
      id: t.id,
      platform: t.platform,
      deviceName: t.deviceName,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
    }));
  }

  // Get crew memberships
  if (stores?.crews?.listByUser) {
    try {
      const userCrews = await stores.crews.listByUser(userId);
      exportData.crews = (userCrews || []).map((c: Record<string, unknown>) => ({
        id: c.id,
        name: c.name,
        festivalId: c.festivalId,
        role: c.role,
        joinedAt: c.joinedAt,
      }));
    } catch (error) {
      log.warn('gdpr-export:partial-failure', { section: 'crews', userId, error: (error as Error).message });
      exportData.crews = [];
    }
  }

  // Get active sessions (exclude token hashes)
  if (stores?.sessions?.listUserSessions) {
    try {
      const sessions = await stores.sessions.listUserSessions(userId);
      exportData.sessions = sessions.map(
        (s: { createdAt: string | number; lastAccess: string | number; deviceLabel?: string | null }) => ({
          createdAt: new Date(s.createdAt).toISOString(),
          lastAccess: new Date(s.lastAccess).toISOString(),
          deviceLabel: s.deviceLabel ?? null,
        }),
      );
    } catch (error) {
      log.warn('gdpr-export:partial-failure', { section: 'sessions', userId, error: (error as Error).message });
      exportData.sessions = [];
    }
  }

  // Get notification preferences (GDPR: include all personal data)
  if (stores?.notificationPrefs?.get) {
    exportData.notificationPreferences = await stores.notificationPrefs.get(userId);
  }

  // Get topic subscriptions per festival (parallel instead of sequential)
  if (stores?.topicSubscriptions?.getForUser) {
    const results = await Promise.all(
      userProfiles.map(async (profile: { festivalId: string }) => {
        const subs = await stores.topicSubscriptions.getForUser(userId, profile.festivalId);
        return subs && Object.keys(subs).length > 0 ? { festivalId: profile.festivalId, subscriptions: subs } : null;
      }),
    );
    exportData.topicSubscriptions = results.filter(Boolean);
  }

  // Linked Google, Apple and Discord accounts. Never the encrypted Apple token.
  try {
    const identities: Identity[] = await stores.identities.listByUser(userId);
    // subject is the provider's id for the user; for Discord it is the id the bot API keys picks on.
    exportData.identities = identities.map((i) => ({
      provider: i.provider,
      subject: i.subject,
      email: i.email,
      createdAt: i.createdAt,
      lastUsedAt: i.lastUsedAt,
    }));
  } catch (error) {
    log.warn('gdpr-export:partial-failure', { section: 'identities', userId, error: (error as Error).message });
    exportData.identities = [];
  }

  // Members this user blocked and reports this user sent. Reports about the user are never exported,
  // so the export cannot reveal who reported them.
  if (stores?.moderation?.listBlocks) {
    try {
      exportData.blocks = await stores.moderation.listBlocks(userId, 1000);
    } catch (error) {
      log.warn('gdpr-export:partial-failure', { section: 'blocks', userId, error: (error as Error).message });
      exportData.blocks = [];
    }
    try {
      exportData.reportsSent = await stores.moderation.listReportsSent(userId);
    } catch (error) {
      log.warn('gdpr-export:partial-failure', { section: 'reportsSent', userId, error: (error as Error).message });
      exportData.reportsSent = [];
    }
  }

  // Get crew status snapshots the user has authored (M5 offline-sync snapshots),
  // with the stored status location: it persists and crewmates can see it.
  if (stores?.crewStatus?.listByUser) {
    try {
      const statuses = await stores.crewStatus.listByUser(userId);
      exportData.crewStatuses = (statuses || []).map((s: Record<string, unknown>) => ({
        crewId: s.crew_id,
        status: s.status ?? null,
        targetMeetingPointId: s.target_meeting_point_id ?? null,
        etaMinutes: s.eta_minutes ?? null,
        note: s.note ?? null,
        latitude: s.latitude ?? null,
        longitude: s.longitude ?? null,
        locationCapturedAt: isoOrNull(s.location_captured_at),
        updatedAt: s.updated_at ? new Date(s.updated_at as string).toISOString() : null,
      }));
    } catch (error) {
      log.warn('gdpr-export:partial-failure', { section: 'crewStatuses', userId, error: (error as Error).message });
      exportData.crewStatuses = [];
    }
  }

  Object.assign(exportData, await collectAuthoredRecords(stores.pool, userId, log));

  return exportData;
}

export default function createAccountRoutes(deps: RouteDeps) {
  const {
    express,
    log,
    userAuth,
    handleAvatarUpload,
    processAvatarUpload,
    runUserTask,
    getUserById,
    getUsers: _getUsers,
    removeAvatarFile,
    emitProfileIdentity,
    setNoStore,
    serializePublicUser,
    sanitizeString,
    sanitizeIdentifier,
    rateLimit,
    sendSuccess,
    sendError,
    ErrorCodes,
    schemas,
    validate,
    io,
    emitter,
    stores,
    invalidateUserCache,
  } = deps;

  // Fire-and-forget: a failed lookup must not become an unhandled rejection, which shuts the server down.
  const announceIdentity = (user: Parameters<typeof emitProfileIdentity>[0], ioServer: Parameters<typeof emitProfileIdentity>[1]) => {
    void Promise.resolve(emitProfileIdentity(user, ioServer)).catch((err: Error) =>
      log.warn('profile identity emit failed', { error: err.message }),
    );
  };

  const router = express.Router();

  // Per-recipient tier for POST /email — 3 verification mails per hour to any
  // one address, keyed on the normalized address rather than the caller, so no
  // number of accounts can point the mailer at one victim inbox. Reuses the
  // password-reset limiter factory (Redis-first, in-memory fallback) with a
  // distinct scope so the two buckets never collide.
  // The handler runs it after the password check, so a wrong password does not
  // consume the address budget: a signed-in user cannot lock out a chosen inbox.
  const emailChangeRecipientLimit = createPasswordResetRateLimit(deps.config, {
    log,
    sendError,
    ErrorCodes,
    redis: deps.redis,
    scope: 'email-change-to',
    message: 'Too many verification emails sent to this address. Try again later.',
  });

  // GDPR data exports: 1 per 24 hours per user. Redis holds the slot so the
  // limit covers every PM2 process and survives restarts. The slot is reserved
  // before collecting and released if the export fails, so a failure does not
  // use up the day. Without Redis, a per-process Map applies the same rules.
  // shortcut: the Redis-less fallback is per process; Redis is the multi-instance path and is already used when configured.
  const localExportReservations = new Map<string, number>();
  const EXPORT_RATE_LIMIT_MS = 24 * 60 * 60 * 1000; // 24 hours
  const MAX_EXPORT_RATE_ENTRIES = 1000;
  // The shared ioredis client applies REDIS_PREFIX itself (lib/redis.ts keyPrefix).
  const exportKey = (userId: string) => `export:${userId}`;

  function reserveLocalExport(userId: string): number {
    const last = localExportReservations.get(userId);
    if (last !== undefined && Date.now() - last < EXPORT_RATE_LIMIT_MS) return last + EXPORT_RATE_LIMIT_MS - Date.now();
    localExportReservations.delete(userId);
    localExportReservations.set(userId, Date.now());
    // Cap Map size with FIFO eviction
    if (localExportReservations.size > MAX_EXPORT_RATE_ENTRIES) {
      localExportReservations.delete(localExportReservations.keys().next().value as string);
    }
    return 0;
  }

  /** Returns 0 when the slot is reserved, else the ms until the next export is allowed. */
  async function reserveExport(userId: string): Promise<number> {
    const { redis } = deps;
    if (redis) {
      try {
        const key = exportKey(userId);
        if ((await redis.set(key, String(Date.now()), 'PX', EXPORT_RATE_LIMIT_MS, 'NX')) === 'OK') return 0;
        return Math.max(1, await redis.pttl(key));
      } catch (error) {
        log.warn('account:export-limit-fallback', { userId, error: (error as Error).message });
      }
    } else {
      log.warn('account:export-limit-fallback', { userId, error: 'redis unavailable' });
    }
    return reserveLocalExport(userId);
  }

  async function releaseExport(userId: string) {
    localExportReservations.delete(userId);
    if (!deps.redis) return;
    try {
      await deps.redis.del(exportKey(userId));
    } catch (error) {
      log.warn('account:export-limit-release-failed', { userId, error: (error as Error).message });
    }
  }

  // Password users re-enter their password. A provider-only account has none, so
  // it needs a recent re-auth (POST /auth/reauth with a provider token) instead.
  // Returns true when it already sent the refusal.
  async function refuseUnconfirmed(
    req: Request,
    res: Response,
    passwordHash: string | null | undefined,
    password: string | undefined,
    wrongStatus: number,
  ): Promise<boolean> {
    if (!passwordHash) {
      if (deps.hasRecentAuth(req)) return false;
      sendError(res, 403, 'Confirm it is you to continue.', ErrorCodes.REAUTH_REQUIRED);
      return true;
    }
    if (!password) {
      sendError(res, 400, 'Password confirmation required', ErrorCodes.MISSING_FIELD);
      return true;
    }
    if (await deps.verifyPassword(password, passwordHash)) return false;
    await new Promise((resolve) => setTimeout(resolve, 100));
    sendError(res, wrongStatus, 'That password is not correct.', ErrorCodes.PASSWORD_INCORRECT);
    return true;
  }

  // ── POST /avatar — upload avatar ──────────────────────────────────────
  router.post(
    '/avatar',
    userAuth,
    rateLimit(10, 'avatar-upload'),
    handleAvatarUpload,
    async (req: Request, res: Response) => {
      try {
        if (!req.file?.buffer) return sendError(res, 400, 'Avatar image is required', ErrorCodes.MISSING_FIELD);
        const processed = await processAvatarUpload(req.file.buffer);
        const updatedUser = await commitAvatar(req.user.userId, processed, deps);

        if (!updatedUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
        deps.invalidateUserCache();
        announceIdentity(updatedUser, io);
        setNoStore(res);
        return sendSuccess(res, { user: serializePublicUser(updatedUser) });
      } catch (error) {
        const e = error as { statusCode?: number; message: string; detail?: string };
        if (e.statusCode) {
          log.warn('avatar image rejected', { error: e.message, detail: e.detail });
          return sendError(res, e.statusCode, e.message, ErrorCodes.INVALID_INPUT);
        }
        log.error('avatar upload failed', { error: e.message });
        return sendError(res, 400, 'Failed to process avatar image', ErrorCodes.INVALID_INPUT);
      }
    },
  );

  // ── DELETE /avatar — remove avatar ────────────────────────────────────
  router.delete('/avatar', userAuth, rateLimit(60, 'avatar-delete'), async (req: Request, res: Response) => {
    try {
      const updatedUser = await runUserTask(req.user.userId, async () => {
        const currentUser = await getUserById(req.user.userId);
        if (!currentUser) return null;
        const avatarKey = currentUser.avatarKey;
        const committedUser = await stores.users.update(req.user.userId, {
          avatarKey: null,
          avatarVersion: null,
          avatarUpdatedAt: null,
        });
        await removeAvatarFile(avatarKey).catch(() => {});
        return committedUser;
      });

      if (!updatedUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      deps.invalidateUserCache();
      announceIdentity(updatedUser, io);
      setNoStore(res);
      return sendSuccess(res, { user: serializePublicUser(updatedUser) });
    } catch (error) {
      log.error('avatar delete failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to remove avatar', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── PUT|PATCH /display-name — change the editable display name ─────────
  // The username is the immutable @handle and is NOT user-editable (only
  // admins can rename via the admin tools). display_name is the friendly name
  // shown across crews/account; clients fall back to @username when it's unset.
  const updateDisplayName = async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const { displayName } = req.validatedBody as z.infer<typeof displayNameChangeSchema>;
      const cleanDisplayName = sanitizeString(displayName, 50);
      if (!cleanDisplayName) {
        return sendError(res, 400, 'Display name must be 1-50 characters', ErrorCodes.INVALID_INPUT);
      }

      const currentUser = await getUserById(req.user.userId);
      if (!currentUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

      const result = await stores.users.update(req.user.userId, { displayName: cleanDisplayName });
      if (!result) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      invalidateUserCache();

      announceIdentity(result, io);
      return sendSuccess(res, { user: serializePublicUser(result) });
    } catch (error) {
      log.error('display name change failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to change display name', ErrorCodes.INTERNAL_ERROR);
    }
  };
  router.put(
    '/display-name',
    userAuth,
    rateLimit(10, 'display-name-change'),
    validate(schemas.displayNameChange),
    updateDisplayName,
  );
  router.patch(
    '/display-name',
    userAuth,
    rateLimit(10, 'display-name-change'),
    validate(schemas.displayNameChange),
    updateDisplayName,
  );

  // ── PUT|PATCH /payment-handles — set Venmo / Cash App / PayPal handles ─
  // Used to build prefilled settle-up deep links. Each field is independently
  // optional: only the provided keys are updated; an explicit empty string
  // clears that handle (stored as NULL). The Zod schema reduces a pasted URL or
  // a leading '@'/'$' to the bare handle; this route only maps empty to NULL.
  const HANDLE_KEYS = ['venmoHandle', 'cashappCashtag', 'paypalHandle'] as const;

  // Older clients resend all three handles. Drop any equal to the stored value so a
  // legacy handle saved under looser rules does not block an edit to another one.
  const dropUnchangedHandles = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') return next();
      const stored = await getUserById(req.user.userId);
      if (stored) {
        for (const key of HANDLE_KEYS) {
          const sent = body[key];
          if (typeof sent === 'string' && sent.trim() === (stored[key] ?? '')) delete body[key];
        }
      }
      return next();
    } catch (error) {
      log.error('payment handles lookup failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to update payment handles', ErrorCodes.INTERNAL_ERROR);
    }
  };

  const updatePaymentHandles = async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const body = req.validatedBody as z.infer<typeof paymentHandlesSchema>;

      const clean = (raw: string | undefined): string | null | undefined => {
        if (raw === undefined) return undefined; // not provided → leave unchanged
        return raw.length > 0 ? raw : null;
      };

      const fields: Record<string, string | null> = {};
      const venmo = clean(body.venmoHandle);
      const cashapp = clean(body.cashappCashtag);
      const paypal = clean(body.paypalHandle);
      if (venmo !== undefined) fields.venmoHandle = venmo;
      if (cashapp !== undefined) fields.cashappCashtag = cashapp;
      if (paypal !== undefined) fields.paypalHandle = paypal;

      if (Object.keys(fields).length === 0) {
        return sendError(res, 400, 'No payment handles provided', ErrorCodes.INVALID_INPUT);
      }

      const currentUser = await getUserById(req.user.userId);
      if (!currentUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

      const result = await stores.users.update(req.user.userId, fields);
      if (!result) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      invalidateUserCache();

      return sendSuccess(res, { user: serializePublicUser(result) });
    } catch (error) {
      log.error('payment handles update failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to update payment handles', ErrorCodes.INTERNAL_ERROR);
    }
  };
  router.put(
    '/payment-handles',
    userAuth,
    rateLimit(10, 'payment-handles-change'),
    dropUnchangedHandles,
    validate(schemas.paymentHandles),
    updatePaymentHandles,
  );
  router.patch(
    '/payment-handles',
    userAuth,
    rateLimit(10, 'payment-handles-change'),
    dropUnchangedHandles,
    validate(schemas.paymentHandles),
    updatePaymentHandles,
  );

  // ── PUT|PATCH /public-schedule — opt in/out of the public /u/:username page
  const updatePublicSchedule = async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const { publicSchedule } = req.validatedBody as z.infer<typeof publicScheduleSchema>;
      const result = await stores.users.update(req.user.userId, { publicSchedule });
      if (!result) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      invalidateUserCache();
      return sendSuccess(res, { user: serializePublicUser(result) });
    } catch (error) {
      log.error('public schedule update failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to update public schedule', ErrorCodes.INTERNAL_ERROR);
    }
  };
  router.put('/public-schedule', userAuth, rateLimit(20, 'public-schedule'), validate(schemas.publicSchedule), updatePublicSchedule);
  router.patch('/public-schedule', userAuth, rateLimit(20, 'public-schedule'), validate(schemas.publicSchedule), updatePublicSchedule);

  // ── GET|PUT /discord-sharing — consent to show picks to the Discord bot (/clash)
  router.get('/discord-sharing', userAuth, rateLimit(60, 'discord-sharing-read'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const status = await stores.shareLinks.getStatus(req.user.userId);
      if (!status) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      return sendSuccess(res, { enabled: status.sharePicksDiscord === true });
    } catch (error) {
      log.error('discord sharing read failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to load Discord sharing', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.put('/discord-sharing', userAuth, rateLimit(20, 'discord-sharing'), validate(schemas.discordSharing), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const { enabled, copyVersion } = req.validatedBody as z.infer<typeof discordSharingSchema>;
      // The record holds the text the client showed. A client that sends none leaves it NULL, never the server's current version.
      const shownVersion = copyVersion ?? null;
      if (!(await stores.users.setDiscordSharing(req.user.userId, enabled, shownVersion))) {
        // Turning it off never conflicts, so a miss there is a missing user.
        const exists = enabled ? await stores.users.getById(req.user.userId) : null;
        if (enabled && exists) return sendError(res, 409, 'Link your Discord account first.', ErrorCodes.CONFLICT);
        return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      }
      invalidateUserCache();
      // eslint-disable-next-line require-atomic-updates -- res is request-scoped
      res.locals.auditDetail = enabled ? { enabled, copyVersion: shownVersion } : { enabled };
      log.info('account:discord-sharing', { userId: req.user.userId, enabled });
      return sendSuccess(res, { enabled });
    } catch (error) {
      log.error('discord sharing update failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to update Discord sharing', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /stop-sharing — turn off the public page and clear status locations
  // Payment handles and picks links are left alone; the client stops live
  // location itself. Each cleared status row is re-broadcast with the same
  // payload as PUT /crews/:crewId/status so open crew screens drop the pin.
  router.post('/stop-sharing', userAuth, rateLimit(10, 'stop-sharing'), async (req: Request, res: Response) => {
    const userId = req.user.userId;
    try {
      setNoStore(res);
      const user = await stores.users.update(userId, { publicSchedule: false, sharePicksDiscord: false });
      if (!user) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      invalidateUserCache();

      // Every row is cleared, but only crews the user still belongs to hear about it:
      // clients add unknown rows, so a left crew would see the member's status again.
      const cleared: Array<{ crew_id: string; still_member: boolean }> =
        await stores.crewStatus.clearLocationsForUser(userId);
      // Members this user blocked never get their status, as in PUT /crews/:crewId/status.
      const blockedIds: string[] = cleared.length ? await stores.moderation.blockedIds(userId) : [];
      for (const { still_member: stillMember, ...status } of cleared) {
        if (stillMember) emitter.toCrew(status.crew_id, 'crew:status-updated', { crewId: status.crew_id, status }, blockedIds);
      }

      log.info('account:stop-sharing', { userId, clearedStatusLocations: cleared.length });
      return sendSuccess(res, { user: serializePublicUser(user), clearedStatusLocations: cleared.length });
    } catch (error) {
      log.error('account stop-sharing failed', { error: (error as Error).message, userId });
      return sendError(res, 500, "Couldn't stop sharing. Try again.", ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /share-link/:festivalId — revocable picks link for one festival ─
  router.post('/share-link/:festivalId', userAuth, rateLimit(20, 'share-link'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const festivalId = sanitizeIdentifier(req.params.festivalId);
      if (!festivalId) return sendError(res, 400, 'Invalid festival ID', ErrorCodes.INVALID_INPUT);
      const profile = await stores.profiles.readByUserAndFestival(req.user.userId, festivalId);
      const token = profile ? await stores.shareLinks.getOrCreateToken(profile.id) : null;
      if (!token) {
        return sendError(res, 404, 'Pick a set at this festival first, then share your picks.', ErrorCodes.NOT_FOUND);
      }
      return sendSuccess(res, { token });
    } catch (error) {
      log.error('share link failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to create share link', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── GET /sharing — public page status and last link reset ──────────────
  router.get('/sharing', userAuth, rateLimit(60, 'sharing-status'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const status = await stores.shareLinks.getStatus(req.user.userId);
      if (!status) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      const newest = status.publicSchedule ? await stores.shareLinks.newestProfile(req.user.userId) : null;
      // Left out (never []) when the query fails, so clients fall back to local data
      // instead of showing a false "None". Never the coordinates.
      let statusLocations: Array<{ crewId: string; crewName: string; capturedAt: string | null }> | undefined;
      try {
        const rows: Array<{ crew_id: string; crew_name: string; location_captured_at: unknown }> =
          await stores.crewStatus.listLocationsForUser(req.user.userId);
        statusLocations = rows.map((r) => ({
          crewId: r.crew_id,
          crewName: r.crew_name,
          capturedAt: isoOrNull(r.location_captured_at),
        }));
      } catch (error) {
        log.warn('sharing status locations failed', { error: (error as Error).message, userId: req.user.userId });
      }
      return sendSuccess(res, {
        publicSchedule: status.publicSchedule,
        sharePicksDiscord: status.sharePicksDiscord === true,
        publicFestival: newest ? { id: newest.festivalId, name: newest.festivalName } : null,
        linksResetAt: status.linksResetAt,
        ...(statusLocations ? { statusLocations } : {}),
      });
    } catch (error) {
      log.error('sharing status failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to load sharing status', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /sharing/reset — stop every picks link and calendar feed sent ──
  router.post('/sharing/reset', userAuth, rateLimit(5, 'share-reset'), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const linksResetAt = await stores.shareLinks.resetForUser(req.user.userId);
      log.info('account:share-links-reset', { userId: req.user.userId });
      return sendSuccess(res, { linksResetAt });
    } catch (error) {
      log.error('share links reset failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, "Couldn't reset your links. Try again.", ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /email — request a change of the account email address ────────
  // Shaped on POST /api/v1/auth/change-password (routes/auth.ts) and on
  // DELETE / below: current-password re-auth, scoped rate limit, Zod body.
  //
  // The security-critical difference from the removed POST /api/v1/auth/update-email
  // is that the submitted address is NEVER written to `users` here. It lives
  // only in the hashed, single-use, expiring `email_verification_tokens` row
  // until POST /api/v1/auth/verify-email promotes it via `updateUserEmail`, so a
  // stolen session cannot move the login identity on request alone. The address
  // currently on file is notified that a change was requested, by a sender that
  // opts out of the dedup guard so the alert cannot be suppressed. When that
  // address is verified, the notice carries a single-use password-reset link
  // ("This wasn't me"): a reset cancels the pending change and signs out every
  // device. An unverified address gets no link, so no recovery path widens.
  //
  // Two rate-limit tiers: `rateLimit(3, 'email-change')` caps how often one
  // account may ask; `emailChangeRecipientLimit` caps how much Festie-branded
  // mail any one address can be made to receive, across all accounts.
  //
  // A taken address returns 400 ALREADY_EXISTS rather than a fake success. The
  // generic-success posture was measured and did not hold: the taken branch
  // slept 200-500ms while the accepted branch finished in ~38ms, so the two
  // were perfectly separable by timing. POST /api/v1/auth/register leaks the
  // same fact unauthenticated with no password, so hiding it behind a
  // session + password challenge protected nothing and cost the user a
  // success message for a request that did nothing.
  router.post(
    '/email',
    userAuth,
    rateLimit(3, 'email-change'),
    validate(schemas.updateEmail),
    async (req: Request, res: Response) => {
      // Success body never echoes the submitted address back.
      const acceptedMsg = 'Verification link sent. Your login email changes only when you open it.';
      try {
        setNoStore(res);
        const { email, password } = req.validatedBody as z.infer<typeof updateEmailSchema>;
        // `checkEmailExists` / `findUserByEmail` compare LOWER(email) against an
        // already-lowercased parameter, so normalise before both the check and
        // the token insert or the uniqueness check silently misses.
        const cleanEmail = email.trim().toLowerCase();

        const currentUser = await getUserById(req.user.userId);
        if (!currentUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

        if (await refuseUnconfirmed(req, res, currentUser.passwordHash, password, 400)) return undefined;

        // The limiter answers 429 itself and never calls next, so a finished response means refused.
        const underLimit = await new Promise<boolean>((resolve) => {
          res.once('finish', () => resolve(false));
          void emailChangeRecipientLimit(req, res, () => resolve(true));
        });
        if (!underLimit) return undefined;

        if (await stores.emailTokens.checkEmailExists(cleanEmail, req.user.userId)) {
          log.warn('account:email-change-rejected', { userId: req.user.userId, reason: 'address-unavailable' });
          return sendError(res, 400, 'Email address already in use', ErrorCodes.ALREADY_EXISTS);
        }

        const verifyToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(verifyToken).digest('hex');
        // Single transaction, taken under a row lock on the user: supersede the
        // pending change tokens and issue the replacement together. The
        // unlocked invalidate-then-insert pair let two parallel requests both
        // return 200 and leave two live links for two different addresses.
        // `currentUser.email` is spared so an unclicked signup or resend token
        // for the address already on file is not collateral damage.
        await stores.emailTokens.replaceVerificationToken(
          req.user.userId,
          tokenHash,
          cleanEmail,
          deps.config.EMAIL_VERIFY_TOKEN_TTL_HOURS,
          currentUser.email ?? null,
        );

        const verifyUrl = verifyEmailUrl(deps.config, verifyToken);
        const confirmSent = await sendEmailChangeConfirmEmail({
          to: cleanEmail,
          username: currentUser.username,
          verifyUrl,
          config: deps.config,
          log,
        });
        // Outside production an unset key is the normal dev and test setup: sendEmail already logged the skip.
        const mailOptional = !deps.config.RESEND_API_KEY && deps.config.NODE_ENV !== 'production';
        if (!confirmSent && !mailOptional) {
          // The caller is authenticated and supplied the address, so an error reveals nothing.
          // A retry supersedes the stored token; the security notice is not sent for a change that has no link.
          log.warn('account:email-change-send-failed', { userId: req.user.userId });
          return sendError(
            res,
            503,
            'Could not send the verification email. Try again in a few minutes.',
            ErrorCodes.SERVICE_UNAVAILABLE,
          );
        }

        // Notify the address on file so a user whose session was stolen finds
        // out. The sender opts out of the idempotency guard — see lib/email.ts.
        // The reset token lives as long as the change link. Other reset tokens
        // are left alone: a forgot-password link in flight must keep working.
        if (currentUser.email) {
          let resetUrl: string | undefined;
          if (currentUser.emailVerifiedAt) {
            const resetToken = crypto.randomBytes(32).toString('hex');
            const resetHash = crypto.createHash('sha256').update(resetToken).digest('hex');
            await stores.emailTokens.createResetToken(
              req.user.userId,
              resetHash,
              deps.config.EMAIL_VERIFY_TOKEN_TTL_HOURS,
            );
            resetUrl = `${deps.config.PUBLIC_ORIGIN}/reset-password?token=${resetToken}`;
          }
          await sendEmailChangeNoticeEmail({ to: currentUser.email, resetUrl, config: deps.config, log });
        }

        log.info('account:email-change-requested', { userId: req.user.userId });
        return sendSuccess(res, { message: acceptedMsg });
      } catch (error) {
        log.error('account email change failed', { error: (error as Error).message, userId: req.user.userId });
        return sendError(res, 500, 'Failed to request email change', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── DELETE / — soft-delete account (30-day grace period) ──────────────
  router.delete(
    '/',
    userAuth,
    rateLimit(5, 'account-delete'),
    validate(schemas.accountDelete),
    async (req: Request, res: Response) => {
      try {
        const { password, crewHandover } = req.validatedBody as z.infer<typeof accountDeleteSchema>;

        const { invalidateUserSessions, disconnectUserSockets, getRequestIp } = deps;
        const currentUser = await getUserById(req.user.userId);
        if (!currentUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

        // Already soft-deleted?
        if (currentUser.deletedAt) {
          return sendError(res, 400, 'Account is already scheduled for deletion', ErrorCodes.INVALID_INPUT);
        }

        if (await refuseUnconfirmed(req, res, currentUser.passwordHash, password, 403)) return undefined;

        // An organization needs an owner, and only Festie can add one. Deleting the last owner would orphan it.
        const lastOwnerOf = (await stores.organizations?.lastOwnerOrganizationNames(req.user.userId)) ?? [];
        if (lastOwnerOf.length > 0) {
          return sendError(
            res,
            409,
            `You are the only owner of ${lastOwnerOf.join(', ')}. Contact support@festie.us to transfer ownership before you delete your account.`,
            ErrorCodes.LAST_ORG_OWNER,
          );
        }

        // Soft-delete: set deleted_at and hide the profiles. Picks and notes stay
        // until the 30-day purge, so a sign-in before then restores them.
        // Sessions, refresh tokens and device tokens go now.
        // Retry once on deadlock (PG 40P01) — concurrent test cleanup can trigger this.
        // Owned crews are handed over first, so a failure there deletes nothing,
        // and a retry finds no owned crew with members left to hand over.
        const handedOver: Array<{ crewId: string; newOwnerId: string }> = [];
        // Also collected across attempts: a retry does not get back rows the first attempt deleted.
        const removedProfiles: Array<{ id: string; festivalId: string }> = [];
        const performSoftDelete = async () => {
          if (stores.crews) {
            handedOver.push(...(await stores.crews.handOverOwnedCrews(req.user.userId, crewHandover ?? [])));
          }
          await stores.users.update(req.user.userId, { deletedAt: new Date().toISOString() });
          invalidateUserCache();
          await invalidateUserSessions(req.user.userId);
          if (stores.refreshTokens) await stores.refreshTokens.revokeAll(req.user.userId);
          if (stores.deviceTokens) await stores.deviceTokens.deleteByUser(req.user.userId);
          if (stores.profiles) {
            const removed = await stores.profiles.deleteByUserId(req.user.userId, { reason: 'account-deleted', keepPicks: true });
            removedProfiles.push(...((removed ?? []) as typeof removedProfiles));
          }
          await disconnectUserSockets(req.user.userId, io);
        };
        try {
          await performSoftDelete();
        } catch (err) {
          if ((err as { code?: string }).code === '40P01') {
            await performSoftDelete();
          } else {
            throw new Error('Account soft-delete failed', { cause: err });
          }
        }
        for (const profile of removedProfiles) {
          try {
            emitter.profileDeleted({ festivalId: profile.festivalId, profileId: profile.id });
          } catch (err) {
            // The account is already deleted, so a failed announcement must not answer 500.
            log.warn('account:soft-delete announce failed', { error: (err as Error).message, profileId: profile.id });
          }
        }

        log.info('account:soft-delete', {
          userId: req.user.userId,
          username: currentUser.username,
          ip: getRequestIp(req),
          crewsHandedOver: handedOver.length,
        });
        deps.clearUserSessionCookie(res);
        const deletionDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        // Same text as accountDeletionNotice() in @festie/shared authStore.
        const deletionDay = deletionDate.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
        const sent = sendSuccess(res, {
          success: true,
          message: `Your account will be deleted on ${deletionDay}. Sign in before then to keep it.`,
          deletionDate: deletionDate.toISOString(),
          handedOver,
        });
        // Apple requires the revoke on delete. It runs after the response: two Apple
        // client ids with a retry can outlast the request timeout, and the identity
        // rows stay, so a sign-in with Apple inside the 30 days restores the account.
        // Best effort, never throws. A restart before it finishes loses the revoke and its
        // audit row; the identity rows stay, so the tokens can still be revoked later.
        void revokeAppleForUser(req.user.userId, deps);
        return sent;
      } catch (error) {
        log.error('account soft-delete failed', { error: (error as Error).message, userId: req.user.userId });
        return sendError(res, 500, 'Failed to delete account', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── GET /export — GDPR data export ────────────────────────────────────────
  router.get('/export', userAuth, rateLimit(10, 'account-export'), async (req: Request, res: Response) => {
    let reserved = false;
    try {
      const userId = req.user.userId;

      const currentUser = await getUserById(userId);
      if (!currentUser) return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);

      // Rate limit: 1 export per 24 hours
      const retryMs = await reserveExport(userId);
      if (retryMs > 0) {
        const nextAvailable = new Date(Date.now() + retryMs);
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil(retryMs / 1000))));
        return sendError(res, 429, 'You can download your data once a day. Try again later.', ErrorCodes.RATE_LIMITED, {
          retryAt: nextAvailable.toISOString(),
        });
      }
      reserved = true;

      const exportData = await collectGdprData(userId, currentUser, deps);

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `festie-data-${timestamp}.json`;
      // The body is the user's full PII dump — never cache it (browser disk
      // cache / shared machine / intermediary proxy).
      setNoStore(res);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      log.info('account:gdpr-export', { userId, username: currentUser.username });
      return sendSuccess(res, exportData);
    } catch (error) {
      if (reserved) await releaseExport(req.user.userId);
      log.error('account export failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to export data', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}
