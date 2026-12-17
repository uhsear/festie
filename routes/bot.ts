/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Bot API for the Festie Discord bot, mounted at /api/v1/bot. Service-to-service only.
 * GET /discord-links  - every active Discord link and its picks-sharing consent (role sync)
 * GET /picks          - picks of 2 to 5 Discord ids at one festival (/clash); answered only for a caller who shares
 *
 * Every request must come from loopback with no proxy headers (as GET /internal/metrics-json does) and carry
 * X-Festie-Bot-Key. Only the SHA-256 of the key is configured (DISCORD_BOT_API_KEY_SHA256). With no valid
 * hash the whole router answers 404. Responses never carry an email, a username or a Festie user id.
 */

import crypto from 'crypto';
import type { NextFunction, Request, Response, Router } from 'express';
import type { RouteDeps } from '../lib/types';

type PickStatus = 'ok' | 'not_linked' | 'not_sharing' | 'no_profile';
type CallerStatus = 'ok' | 'not_linked' | 'not_sharing';

export default function createBotRoutes(deps: RouteDeps): Router {
  const { express, log, stores, config, rateLimit, validateQuery, schemas, sendSuccess, sendError, ErrorCodes, setNoStore } = deps;
  const router = express.Router();

  // 404 while the feature is off, so a probe learns nothing. Reads the config per request.
  router.use((_req: Request, res: Response, next: NextFunction) => {
    const hash = String(config.DISCORD_BOT_API_KEY_SHA256 || '');
    if (!/^[0-9a-f]{64}$/.test(hash)) return sendError(res, 404, 'Not found', ErrorCodes.NOT_FOUND);
    return next();
  });

  // Before the key check, so a key guesser is throttled too.
  router.use(rateLimit(60, 'bot-api'));

  router.use((req: Request, res: Response, next: NextFunction) => {
    // The raw TCP peer cannot be spoofed with X-Forwarded-For. cloudflared connects from loopback but always adds
    // forwarding headers; the bot sends none.
    const ip = req.socket?.remoteAddress || '';
    const isLocal = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    const proxied = Boolean(req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for']);
    if (!isLocal || proxied) return sendError(res, 403, 'Localhost only', ErrorCodes.FORBIDDEN);

    // Compare fixed-length digests: timingSafeEqual throws on unequal lengths.
    const sent = req.headers['x-festie-bot-key'];
    const expected = Buffer.from(config.DISCORD_BOT_API_KEY_SHA256, 'hex');
    const digest = crypto.createHash('sha256').update(typeof sent === 'string' ? sent : '').digest();
    if (typeof sent !== 'string' || !crypto.timingSafeEqual(digest, expected)) {
      return sendError(res, 401, 'Unauthorized', ErrorCodes.AUTH_REQUIRED);
    }
    setNoStore(res);
    return next();
  });

  router.get('/discord-links', async (_req: Request, res: Response) => {
    try {
      const links = await stores.identities.listDiscordLinks();
      log.info('bot:discord-links', { count: links.length });
      return sendSuccess(res, { links });
    } catch (error) {
      log.error('bot discord-links failed', { error: (error as Error).message });
      return sendError(res, 500, 'Failed to load Discord links', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.get('/picks', validateQuery(schemas.botPicksQuery), async (req: Request, res: Response) => {
    const { festivalId, discordIds, callerDiscordId } = req.validatedQuery as {
      festivalId: string;
      discordIds: string[];
      callerDiscordId: string;
    };
    try {
      if (!(await stores.festivals.isPublishedAndActive(festivalId))) {
        return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
      }
      const rows = await stores.identities.discordPickState(festivalId, [...new Set([...discordIds, callerDiscordId])]);
      const byId = new Map(rows.map((r) => [r.discordId, r]));
      const caller = byId.get(callerDiscordId);
      const callerLinked = Boolean(caller?.active);
      // Consent is reciprocal: only a caller who linked Discord and shares their own picks sees anyone's.
      // Festie blocks are applied for that caller's Festie user.
      const callerSharing = callerLinked && caller!.sharePicks;
      const blockers = new Set<string>(callerSharing ? await stores.moderation.blockerIds(caller!.userId) : []);

      const status = (discordId: string): PickStatus => {
        const row = byId.get(discordId);
        if (!row || !row.active) return 'not_linked';
        // A caller who is not linked or not sharing sees nobody's picks, so no target is ok: ok always comes with picks.
        if (!callerSharing || !row.sharePicks || blockers.has(row.userId)) return 'not_sharing';
        return row.profileId ? 'ok' : 'no_profile';
      };
      const statuses = discordIds.map((discordId) => ({ discordId, status: status(discordId) }));
      const okProfiles = statuses.filter((s) => s.status === 'ok').map((s) => byId.get(s.discordId)!.profileId as string);
      const picks = await stores.identities.picksByProfile(okProfiles);

      const users = statuses.map(({ discordId, status: s }) =>
        s === 'ok'
          ? { discordId, status: s, picks: picks[byId.get(discordId)!.profileId as string] ?? {} }
          : { discordId, status: s },
      );
      const callerStatus: CallerStatus = !callerLinked ? 'not_linked' : callerSharing ? 'ok' : 'not_sharing';
      log.info('bot:picks', { requested: discordIds.length, ok: okProfiles.length, callerStatus });
      return sendSuccess(res, { festivalId, callerStatus, users });
    } catch (error) {
      log.error('bot picks failed', { error: (error as Error).message });
      return sendError(res, 500, 'Failed to load picks', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}
