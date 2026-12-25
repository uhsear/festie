/**
 * ICS Smart Sync — subscribable calendar URL.
 *
 * POST /api/v1/calendar-sync/:festivalId — generate/retrieve sync token (auth required)
 * GET  /cal/:token.ics — public ICS feed (no auth, token-based)
 */

import { Router } from 'express';
import { buildVCalendar, buildIcsEventsFromPicks } from '../lib/helpers/ics-builder.js';

const SEQUENCE_EPOCH_MS = Date.UTC(2026, 0, 1);

export default function createCalendarSyncRoutes(deps: any) {
  const router = Router();
  const { stores, userAuth, sendSuccess, sendError, ErrorCodes, log, sanitizeIdentifier, config, rateLimit } = deps;
  const writeLimit = rateLimit(10, 'calendar-sync');

  // Generate or retrieve calendar sync token
  router.post('/calendar-sync/:festivalId', userAuth, writeLimit, async (req: any, res: any) => {
    try {
      const festivalId = sanitizeIdentifier(req.params.festivalId);
      if (!festivalId) return sendError(res, 400, 'Invalid festival ID', ErrorCodes.INVALID_INPUT);

      const profiles = await stores.profiles.readByUserAndFestival(req.user.userId, festivalId);
      const profile = profiles?.[0] || (Array.isArray(profiles) ? null : profiles);
      if (!profile) return sendError(res, 404, 'No profile for this festival', ErrorCodes.NOT_FOUND);

      const token = await stores.calendarTokens.getOrCreate({
        userId: req.user.userId,
        festivalId,
        profileId: profile.id,
      });

      const origin = config.PUBLIC_ORIGIN || 'http://localhost:4000';
      const url = `${origin}/cal/${token.id}.ics`;
      return sendSuccess(res, { url, tokenId: token.id });
    } catch (err: any) {
      log.error('calendar sync token failed', { error: err.message });
      return sendError(res, 500, 'Failed to create sync URL', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}

/**
 * Subscribable ICS endpoint — mounted directly on app, not under /api/v1.
 * No auth required; uses token for lookup.
 */
export function createCalendarFeedRoute(deps: any) {
  const { stores, getFestivalById, log, config, rateLimit } = deps;
  const feedRouter = Router();
  const feedLimit = rateLimit(30, 'calendar-feed');

  // Envelope exception (see lib/response.ts).
  // NOTE: This feed route intentionally does NOT use the sendError/sendSuccess
  // JSON-envelope helpers that the /api/v1 POST route above uses. It serves a
  // public ICS (text/calendar) feed consumed by calendar clients — Google
  // Calendar, Apple Calendar, etc. — not a JSON API. Both the success body and
  // the error bodies are therefore plain text: a JSON error envelope would only
  // confuse a subscribing client and break graceful failure. Error paths are
  // kept as short plain-text messages with an explicit text/plain content type
  // so the response shape is consistent and unambiguous across this route.
  const GONE_MESSAGE = 'This calendar is no longer available. Subscribe again from Festie: Picks, then Add to calendar.';
  feedRouter.get('/cal/:token.ics', feedLimit, async (req: any, res: any) => {
    try {
      const tokenId = req.params.token;
      if (!tokenId || tokenId.length > 50 || !/^[a-zA-Z0-9_-]+$/.test(tokenId)) {
        return res.status(400).type('text/plain').send(GONE_MESSAGE);
      }

      const token = await stores.calendarTokens.getByToken(tokenId);
      if (!token) return res.status(404).type('text/plain').send(GONE_MESSAGE);

      // Cached read: a poll no longer rebuilds the whole festival from the DB. Edits invalidate the cache.
      const festival = await getFestivalById(token.festival_id);
      if (!festival) return res.status(404).type('text/plain').send(GONE_MESSAGE);

      const profile = await stores.profiles.getById(token.profile_id);
      if (!profile) return res.status(404).type('text/plain').send(GONE_MESSAGE);

      const origin = (config.PUBLIC_ORIGIN || 'localhost').replace(/^https?:\/\//, '');

      // The default Must See lead lives in the notification preferences, not on the profile row.
      const mustSeeLead = (await stores.notificationPrefs?.get(token.user_id))?.mustSeeReminderMinutes;
      const events = buildIcsEventsFromPicks(festival, { ...profile, mustSeeLead }, origin);

      // SEQUENCE and DTSTAMP follow the newest edit of the festival or the picks, so an unchanged feed
      // is byte-stable and a poll does not mark every event as revised.
      const editedMs = Math.max(Date.parse(festival.updatedAt) || 0, Date.parse(profile.updatedAt) || 0);
      // Seconds since 2026-01-01 keep SEQUENCE inside RFC 5545's 32-bit INTEGER until 2094. The floor sits above
      // the 0-9999 values an earlier build sent, so a feed with no edit time still reads as newer.
      const sequence = Math.max(10000, Math.floor((editedMs - SEQUENCE_EPOCH_MS) / 1000));
      const dtstamp = editedMs ? new Date(editedMs).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '') : undefined;
      for (const event of events) {
        (event as any).sequence = sequence;
        if (dtstamp) (event as any).dtstamp = dtstamp;
      }

      const ics = buildVCalendar(events, {
        calendarName: `${festival.name} · My picks`,
        extraHeaders: [
          // Refresh hint for calendar clients
          'X-PUBLISHED-TTL:PT15M',
          'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
        ],
      });

      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.send(ics);
    } catch (err: any) {
      log.error('calendar feed failed', { error: err.message });
      return res.status(500).type('text/plain').send('Calendar error. Try again later.');
    }
  });

  return feedRouter;
}
