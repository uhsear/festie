// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { parsePageParams } from '../lib/pagination.js';
import { createWebPushSender, parseWebPushSubscription } from '../lib/notifications/webpush.js';
import type { RouteDeps } from '../lib/types';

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
    hashSessionToken,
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
      const { token, platform, deviceName, localRemindersFestivalId, localRemindersCoversUntil, linkSession } = req.validatedBody;
      if (!token.trim()) return sendError(res, 400, 'Invalid push token (empty)', ErrorCodes.INVALID_INPUT);
      const cleanDeviceName = deviceName ? sanitizeString(String(deviceName), DEVICE_NAME_MAX) : null;

      // Basic token format validation — reject obviously invalid tokens
      // eslint-disable-next-line no-control-regex
      if (/[\x00-\x1f]/.test(token)) {
        return sendError(res, 400, 'Token contains invalid characters', ErrorCodes.INVALID_INPUT);
      }
      // A web token is a PushSubscription the server will POST to: allowlisted hosts only.
      if (platform === 'web' && !parseWebPushSubscription(token)) {
        return sendError(
          res,
          400,
          "This browser's push subscription is not valid. Turn notifications off and on again.",
          ErrorCodes.INVALID_INPUT,
        );
      }

      // Check if token already exists for a different user (token hijacking prevention).
      // A token whose session has ended has no owner, so the next account on that phone can take it.
      const tokenOwner = await stores.deviceTokens.getTokenOwner(token);
      if (tokenOwner && tokenOwner.userId !== req.user.userId) {
        // Token belongs to another user — reject to prevent hijacking
        return sendError(res, 400, 'Invalid push token', ErrorCodes.INVALID_INPUT);
      }

      // Enforce per-user token cap. A token the user already has takes no new slot.
      const existing = await stores.deviceTokens.listByUser(req.user.userId);
      if (existing.length >= MAX_TOKENS_PER_USER && !existing.some((d: any) => d.token === token)) {
        const oldest = existing[existing.length - 1];
        await stores.deviceTokens.unregister(oldest.token, req.user.userId);
      }

      const id = createOpaqueId('dtoken');
      const registered = await stores.deviceTokens.register({
        id,
        userId: req.user.userId,
        token,
        platform,
        deviceName: cleanDeviceName,
        localRemindersFestivalId: localRemindersFestivalId ?? null,
        localRemindersCoversUntil: localRemindersCoversUntil ?? null,
        localRemindersPresent: localRemindersFestivalId !== undefined,
        sessionToken: linkSession || platform === 'web' ? hashSessionToken(req.userToken) : null,
      });
      if (registered === false) return sendError(res, 400, 'Invalid push token', ErrorCodes.INVALID_INPUT);
      log.info('device token registered', { userId: req.user.userId, platform, ip: getRequestIp(req) });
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
      // schemas.notificationPrefs is strict and checks every value; only an empty body still gets here.
      const patch = req.validatedBody;
      if (Object.keys(patch).length === 0) {
        return sendError(res, 400, 'No valid preference fields provided', ErrorCodes.INVALID_INPUT);
      }
      await stores.notificationPrefs.upsert({ ...patch, userId: req.user.userId });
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
