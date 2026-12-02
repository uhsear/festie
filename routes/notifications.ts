// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { parsePageParams } from '../lib/pagination.js';
import { createWebPushSender, parseWebPushSubscription } from '../lib/notifications/webpush.js';
import type { RouteDeps } from '../lib/types';

// The core categories, the M3 re-engagement opt-outs and the finer crew types.
const BOOLEAN_PREF_KEYS = [
  'crewUpdates',
  'setReminders',
  'scheduleChanges',
  'lineupDrops',
  'crewReformed',
  'wrapReady',
  'crewMeetingPoints',
  'crewPolls',
  'crewMoney',
  'crewRides',
  'crewNudges',
] as const;

export default function createNotificationRoutes(deps: RouteDeps) {
  const {
    express,
    config,
    log,
    stores,
    userAuth,
    setNoStore,
    sanitizeString,
    sanitizeIdentifier,
    createOpaqueId,
    getRequestIp,
    sendSuccess,
    sendError,
    ErrorCodes,
    schemas,
    validate,
    rateLimit,
  } = deps;
  const router = express.Router();
  const rl = (max: any, name: any) => rateLimit(max, name);

  // ── Validation helpers ──────────────────────────────────────────────
  const ALLOWED_PLATFORMS = new Set(['web', 'ios', 'android']);
  const DND_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const TOKEN_MIN_LENGTH = 20;
  const TOKEN_MAX_LENGTH = 4096;
  const DEVICE_NAME_MAX = 60;
  const MAX_TOKENS_PER_USER = 10;
  const webPush = createWebPushSender(config, log);

  // ── GET /vapid-key — public VAPID key for browser push subscriptions ─
  router.get('/vapid-key', rl(60, 'notif-vapid'), (_req: any, res: any) => {
    // 200 with a null key, not 404: the browser logs every 404 as a console error on a server without push.
    if (!webPush) return sendSuccess(res, { publicKey: null });
    res.set('Cache-Control', 'public, max-age=3600');
    return sendSuccess(res, { publicKey: webPush.publicKey });
  });

  // ── POST /token — register a device push token ──────────────────────
  // Rate limit routed through the shared Redis-backed `rl()` helper so limits
  // apply cluster-wide (in-memory limits under PM2 cluster mode multiply the
  // effective cap by the worker count).
  router.post('/token', userAuth, rl(5, 'notif-token-reg'), validate(schemas.pushToken), async (req: any, res: any) => {
    try {
      const { token, platform, deviceName, localRemindersFestivalId, localRemindersCoversUntil } = req.validatedBody;
      if (!token || typeof token !== 'string' || token.length < TOKEN_MIN_LENGTH || token.length > TOKEN_MAX_LENGTH) {
        return sendError(res, 400, 'Invalid push token', ErrorCodes.INVALID_INPUT);
      }
      if (!token.trim()) return sendError(res, 400, 'Invalid push token (empty)', ErrorCodes.INVALID_INPUT);
      const cleanPlatform = String(platform || 'web').toLowerCase();
      if (!ALLOWED_PLATFORMS.has(cleanPlatform)) {
        return sendError(res, 400, 'Invalid platform (web, ios, android)', ErrorCodes.INVALID_INPUT);
      }
      const cleanDeviceName = deviceName ? sanitizeString(String(deviceName), DEVICE_NAME_MAX) : null;

      // Basic token format validation — reject obviously invalid tokens
      // eslint-disable-next-line no-control-regex
      if (/[\x00-\x1f]/.test(token)) {
        return sendError(res, 400, 'Token contains invalid characters', ErrorCodes.INVALID_INPUT);
      }
      // A web token is a PushSubscription the server will POST to: allowlisted hosts only.
      if (cleanPlatform === 'web' && !parseWebPushSubscription(token)) {
        return sendError(
          res,
          400,
          "This browser's push subscription is not valid. Turn notifications off and on again.",
          ErrorCodes.INVALID_INPUT,
        );
      }

      // Check if token already exists for a different user (token hijacking prevention)
      const tokenOwner = await stores.deviceTokens.getTokenOwner(token);
      if (tokenOwner && tokenOwner.userId !== req.user.userId) {
        // Token belongs to another user — reject to prevent hijacking
        return sendError(res, 400, 'Invalid push token', ErrorCodes.INVALID_INPUT);
      }

      // Enforce per-user token cap
      const existing = await stores.deviceTokens.listByUser(req.user.userId);
      if (existing.length >= MAX_TOKENS_PER_USER) {
        const oldest = existing[existing.length - 1];
        await stores.deviceTokens.unregister(oldest.token, req.user.userId);
      }

      const id = createOpaqueId('dtoken');
      await stores.deviceTokens.register({
        id,
        userId: req.user.userId,
        token,
        platform: cleanPlatform,
        deviceName: cleanDeviceName,
        localRemindersFestivalId: localRemindersFestivalId ?? null,
        localRemindersCoversUntil: localRemindersCoversUntil ?? null,
        localRemindersPresent: localRemindersFestivalId !== undefined,
      });
      log.info('device token registered', { userId: req.user.userId, platform: cleanPlatform, ip: getRequestIp(req) });
      return sendSuccess(res, { success: true, id });
    } catch (error: any) {
      if (error.message && error.message.includes('UNIQUE')) {
        // Token already exists — return success without leaking constraint info
        return sendSuccess(res, { success: true });
      }
      log.error('register device token failed', { error: error.message });
      return sendError(res, 500, 'Failed to register device token', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── DELETE /token — unregister a device push token ──────────────────
  router.delete(
    '/token',
    userAuth,
    rl(10, 'notif-token-del'),
    validate(schemas.deleteToken),
    async (req: any, res: any) => {
      try {
        const { token } = req.validatedBody;
        if (!token || typeof token !== 'string') {
          return sendError(res, 400, 'Token required', ErrorCodes.MISSING_FIELD);
        }
        // unregister already scopes by userId — only deletes tokens owned by this user
        await stores.deviceTokens.unregister(token, req.user.userId);
        log.info('device token unregistered', { userId: req.user.userId, ip: getRequestIp(req) });
        return sendSuccess(res, { success: true });
      } catch (error: any) {
        log.error('unregister device token failed', { error: error.message });
        return sendError(res, 500, 'Failed to unregister device token', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── GET /prefs — get notification preferences ───────────────────────
  router.get('/prefs', userAuth, rl(120, 'notif-prefs-get'), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const prefs = await stores.notificationPrefs.get(req.user.userId);
      return sendSuccess(res, prefs);
    } catch (error: any) {
      log.error('get notification prefs failed', { error: error.message });
      return sendError(res, 500, 'Failed to get preferences', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /read — mark notifications as read (reset badge count) ─
  router.post('/read', userAuth, rl(60, 'notif-read'), validate(schemas.markRead), async (req: any, res: any) => {
    try {
      const { festivalId } = req.validatedBody;
      if (festivalId) {
        // Reset counts for a specific festival
        const cleanId = sanitizeIdentifier(festivalId, 100);
        if (!cleanId) return sendError(res, 400, 'Invalid festival ID', ErrorCodes.INVALID_INPUT);
        await stores.notificationCounts.reset(req.user.userId, cleanId);
      } else {
        // Reset all counts for this user
        await stores.notificationCounts.resetAll(req.user.userId);
      }
      return sendSuccess(res, { success: true, badgeCount: 0 });
    } catch (error: any) {
      log.error('mark notifications read failed', { error: error.message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to mark notifications as read', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── GET /unread — get current unread counts ────────────────────────
  router.get('/unread', userAuth, rl(120, 'notif-unread'), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const counts = await stores.notificationCounts.getByUser(req.user.userId);
      const total = counts.reduce((sum: any, c: any) => sum + (c.unreadUpdates || 0), 0);
      return sendSuccess(res, {
        total,
        byFestival: counts.map((c: any) => ({
          festivalId: c.festivalId,
          updates: c.unreadUpdates || 0,
        })),
      });
    } catch (error: any) {
      log.error('get unread counts failed', { error: error.message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to get unread counts', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── GET /history — the in-app inbox: one row per notification, newest first ──
  router.get('/history', userAuth, rl(60, 'notif-history'), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const { limit } = parsePageParams(req.query, { defaultSize: 25, maxSize: 100 });
      const notifications = await stores.notificationLog.listInbox(req.user.userId, limit);
      return sendSuccess(res, notifications, { pagination: { pageSize: limit } });
    } catch (error: any) {
      log.error('get notification history failed', { error: error.message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to get notification history', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── PUT|PATCH /prefs — update notification preferences ──────────────
  async function updatePrefs(req: any, res: any) {
    try {
      const body = req.validatedBody;
      // Reject requests with unknown fields to prevent abuse
      const allowedKeys = new Set<string>([
        ...BOOLEAN_PREF_KEYS,
        'mustSeeReminderMinutes',
        'dndStart',
        'dndEnd',
        'dndTimeZone',
      ]);
      const bodyKeys = Object.keys(body);
      if (bodyKeys.some((key) => !allowedKeys.has(key))) {
        return sendError(res, 400, 'Invalid preference fields', ErrorCodes.INVALID_INPUT);
      }
      const update: any = {};

      for (const key of BOOLEAN_PREF_KEYS) {
        if (body[key] !== undefined) {
          update[key] = body[key] ? 1 : 0;
        }
      }

      // Lead minutes (5/10/15/30/60) are already validated by schemas.notificationPrefs; null turns it off.
      if (body.mustSeeReminderMinutes !== undefined) {
        update.mustSeeReminderMinutes = body.mustSeeReminderMinutes ?? null;
      }

      // DND window: Simple HH:MM format prevents notifications during sleep/quiet hours
      if (body.dndStart !== undefined) {
        if (body.dndStart === null || body.dndStart === '') {
          update.dndStart = null;
        } else if (DND_TIME_RE.test(body.dndStart)) {
          update.dndStart = body.dndStart;
        } else {
          return sendError(res, 400, 'dndStart must be HH:MM (24h)', ErrorCodes.INVALID_INPUT);
        }
      }
      if (body.dndEnd !== undefined) {
        if (body.dndEnd === null || body.dndEnd === '') {
          update.dndEnd = null;
        } else if (DND_TIME_RE.test(body.dndEnd)) {
          update.dndEnd = body.dndEnd;
        } else {
          return sendError(res, 400, 'dndEnd must be HH:MM (24h)', ErrorCodes.INVALID_INPUT);
        }
      }

      // Zone is already IANA-validated by schemas.notificationPrefs.
      if (body.dndTimeZone !== undefined) {
        update.dndTimeZone = body.dndTimeZone || null;
      }

      if (Object.keys(update).length === 0) {
        return sendError(res, 400, 'No valid preference fields provided', ErrorCodes.INVALID_INPUT);
      }

      // Merge with existing prefs since upsert does full INSERT OR REPLACE
      const current = (await stores.notificationPrefs.get(req.user.userId)) || {};
      const booleans: any = {};
      for (const key of BOOLEAN_PREF_KEYS) {
        booleans[key] = update[key] !== undefined ? update[key] : (current[key] ?? true);
      }
      await stores.notificationPrefs.upsert({
        userId: req.user.userId,
        ...booleans,
        mustSeeReminderMinutes:
          update.mustSeeReminderMinutes !== undefined
            ? update.mustSeeReminderMinutes
            : (current.mustSeeReminderMinutes ?? null),
        dndStart: update.dndStart !== undefined ? update.dndStart : (current.dndStart ?? null),
        dndEnd: update.dndEnd !== undefined ? update.dndEnd : (current.dndEnd ?? null),
        dndTimeZone: update.dndTimeZone !== undefined ? update.dndTimeZone : (current.dndTimeZone ?? null),
      });
      const prefs = await stores.notificationPrefs.get(req.user.userId);
      log.info('notification prefs updated', { userId: req.user.userId, ip: getRequestIp(req) });
      return sendSuccess(res, prefs);
    } catch (error: any) {
      log.error('update notification prefs failed', { error: error.message });
      return sendError(res, 500, 'Failed to update preferences', ErrorCodes.INTERNAL_ERROR);
    }
  }
  router.put('/prefs', userAuth, rl(20, 'notif-prefs'), validate(schemas.notificationPrefs), updatePrefs);
  router.patch('/prefs', userAuth, rl(20, 'notif-prefs'), validate(schemas.notificationPrefs), updatePrefs);

  // #29: Topic-based subscriptions per festival (reminders removed per Finding #36)
  const ALLOWED_TOPICS = new Set(['crew', 'schedule']);

  // GET /topics/:festivalId — get topic subscriptions for a festival
  router.get('/topics/:festivalId', userAuth, rl(120, 'notif-topics-get'), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const festivalId = sanitizeIdentifier(req.params.festivalId, 100);
      if (!festivalId) return sendError(res, 400, 'Invalid festival ID', ErrorCodes.INVALID_INPUT);
      // Verify user is a member of this festival
      const profile = await stores.profiles.readByUserAndFestival?.(req.user.userId, festivalId);
      if (!profile) return sendError(res, 403, 'Not a member of this festival', ErrorCodes.FORBIDDEN);
      const subs = (await stores.topicSubscriptions?.getForUser(req.user.userId, festivalId)) || {};
      // Default all topics to true if no explicit preference
      const result: any = {};
      for (const topic of ALLOWED_TOPICS) {
        result[topic] = subs[topic] !== undefined ? subs[topic] : true;
      }
      return sendSuccess(res, result);
    } catch (error: any) {
      log.error('get topic subs failed', { error: error.message });
      return sendError(res, 500, 'Failed to get subscriptions', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // PUT /topics/:festivalId — update topic subscriptions
  router.put(
    '/topics/:festivalId',
    userAuth,
    rl(30, 'notif-topics'),
    validate(schemas.topicSubscription),
    async (req: any, res: any) => {
      try {
        const festivalId = sanitizeIdentifier(req.params.festivalId, 100);
        if (!festivalId) return sendError(res, 400, 'Invalid festival ID', ErrorCodes.INVALID_INPUT);
        // Verify user is a member of this festival
        const profile = await stores.profiles.readByUserAndFestival?.(req.user.userId, festivalId);
        if (!profile) return sendError(res, 403, 'Not a member of this festival', ErrorCodes.FORBIDDEN);
        const body = req.validatedBody;
        const changes = Object.entries(body).filter(([topic]) => ALLOWED_TOPICS.has(topic));
        if (changes.length === 0) {
          return sendError(res, 400, 'No valid topics provided', ErrorCodes.INVALID_INPUT);
        }
        // Write the per-topic rows concurrently rather than serially awaiting
        // each (N is tiny — at most the ALLOWED_TOPICS set).
        await Promise.all(
          changes.map(([topic, subscribed]) =>
            stores.topicSubscriptions?.setSubscription(req.user.userId, festivalId, topic, subscribed as boolean),
          ),
        );
        const updated: any = Object.fromEntries(changes);
        log.info('topic subscriptions updated', { userId: req.user.userId, festivalId, changes: Object.keys(updated) });
        return sendSuccess(res, updated);
      } catch (error: any) {
        log.error('update topic subs failed', { error: error.message });
        return sendError(res, 500, 'Failed to update subscriptions', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
