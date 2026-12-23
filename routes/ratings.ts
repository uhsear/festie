import { Router } from 'express';
import { crewMembership } from '../lib/app-context/session';
import { sanitizeIdentifier } from '../lib/helpers/sanitize';
import type { RouteDeps } from '../lib/types';

export function createRatingsRoutes(deps: RouteDeps) {
  const {
    stores,
    userAuth,
    log,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    getFestivalById,
    schemas,
    validate,
    validateParams,
    validateQuery,
  } = deps;
  const router = Router();
  const crewMember = crewMembership({ stores, log, sendError, ErrorCodes });
  const writeLimit = rateLimit(60, 'rating-write');
  const readLimit = rateLimit(120, 'rating-read');

  // Only someone who joined a published festival may rate its sets. A draft or a festival the caller
  // never joined answers like a missing set, so draft set ids are not an oracle.
  async function canRateSet(userId: string, setId: string): Promise<boolean> {
    const { rows } = await stores.pool.query(
      `
  SELECT
    1
  FROM
    festival_sets fs
    JOIN festivals f ON f.id = fs.festival_id
    AND f.deleted_at IS NULL
    AND f.published_at IS NOT NULL
    JOIN festival_profiles fp ON fp.festival_id = f.id
    AND fp.user_id = $2
    AND fp.deleted_at IS NULL
  WHERE
    fs.id = $1
`,
      [setId, userId],
    );
    return rows.length > 0;
  }

  // Rate a set (upsert)
  router.post(
    '/:setId',
    userAuth,
    writeLimit,
    validateParams(schemas.setIdParams),
    validate(schemas.ratingCreate),
    async (req: any, res: any) => {
      try {
        const { setId } = req.validatedParams;
        const { rating, note } = req.validatedBody;

        if (!(await canRateSet(req.user.userId, setId))) {
          return sendError(res, 404, 'Set not found', ErrorCodes.NOT_FOUND);
        }

        // A missing note keeps the stored one; '' clears it.
        const result = await stores.ratings.upsert(
          req.user.userId,
          setId,
          rating,
          note === undefined ? null : note.slice(0, 500),
        );
        return sendSuccess(res, result);
      } catch (err: any) {
        log.error('rate set failed', { error: err.message, setId: req.validatedParams?.setId });
        return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Mark a set as seen (true), skipped (false) or unknown (null)
  router.put(
    '/:setId/caught',
    userAuth,
    writeLimit,
    validateParams(schemas.setIdParams),
    validate(schemas.caughtUpdate),
    async (req: any, res: any) => {
      try {
        const { setId } = req.validatedParams;
        if (!(await canRateSet(req.user.userId, setId))) {
          return sendError(res, 404, 'Set not found', ErrorCodes.NOT_FOUND);
        }
        const result = await stores.ratings.setCaught(req.user.userId, setId, req.validatedBody.caught);
        return sendSuccess(res, result);
      } catch (err: any) {
        log.error('mark set caught failed', { error: err.message, setId: req.validatedParams?.setId });
        return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Delete a rating
  router.delete('/:setId', userAuth, writeLimit, validateParams(schemas.setIdParams), async (req: any, res: any) => {
    try {
      await stores.ratings.delete(req.user.userId, req.validatedParams.setId);
      return sendSuccess(res, { deleted: true });
    } catch (err: any) {
      log.error('delete rating failed', { error: err.message, setId: req.validatedParams?.setId });
      return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Get my ratings for a festival
  router.get(
    '/festival/:festivalId',
    userAuth,
    readLimit,
    validateParams(schemas.festivalIdParams),
    async (req: any, res: any) => {
      try {
        const ratings = await stores.ratings.getByUser(req.user.userId, req.validatedParams.festivalId);
        return sendSuccess(res, { ratings });
      } catch (err: any) {
        log.error('get user ratings failed', { error: err.message, festivalId: req.validatedParams?.festivalId });
        return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Get aggregate ratings for a festival (public — intentionally unauthenticated).
  // Returns only per-set counts and averages. No user ids and no notes.
  // Keeping it public allows share pages and unauthenticated festival
  // browsers to display community sentiment without requiring login.
  router.get(
    '/festival/:festivalId/all',
    readLimit,
    validateParams(schemas.festivalIdParams),
    validateQuery(schemas.paginationQuery),
    async (req: any, res: any) => {
      try {
        const { cursor, limit } = req.validatedQuery;
        // A missing or draft festival answers an empty list, like the public announcements feed.
        const festival = await getFestivalById(req.validatedParams.festivalId);
        if (!festival?.publishedAt) return sendSuccess(res, { ratings: [], nextCursor: null });
        const result = await stores.ratings.getByFestival(req.validatedParams.festivalId, { cursor, limit });
        return sendSuccess(res, { ratings: result.items, nextCursor: result.nextCursor });
      } catch (err: any) {
        log.error('get festival ratings failed', { error: err.message, festivalId: req.validatedParams?.festivalId });
        return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Get crew ratings for a festival
  router.get(
    '/crew/:crewId/festival/:festivalId',
    userAuth,
    readLimit,
    validateParams(schemas.crewIdFestivalIdParams),
    validateQuery(schemas.paginationQuery),
    crewMember,
    async (req: any, res: any) => {
      try {
        const { cursor, limit } = req.validatedQuery;
        const crewId = sanitizeIdentifier(req.validatedParams.crewId) as string;
        const result = await stores.ratings.getCrewRatings(crewId, req.validatedParams.festivalId, {
          cursor,
          limit,
          viewerId: req.user.userId,
        });
        return sendSuccess(res, { ratings: result.items, nextCursor: result.nextCursor });
      } catch (err: any) {
        log.error('get crew ratings failed', { error: err.message, crewId: req.validatedParams?.crewId });
        return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Get crew-aware wrap superlatives (M3). Auth + crew-membership gated,
  // mirroring the crew-ratings handler — only crew members can see crew data.
  router.get(
    '/crew-wrap/:crewId/:festivalId',
    userAuth,
    readLimit,
    validateParams(schemas.crewIdFestivalIdParams),
    crewMember,
    async (req: any, res: any) => {
      try {
        const { festivalId } = req.validatedParams;
        const crewId = sanitizeIdentifier(req.validatedParams.crewId) as string;
        // The wrap derives totalSplit/biggestSpender from the expense rows, not
        // balances: settling up zeroes every balance.
        const expenses = await stores.expenses.getByCrew(crewId);
        const currency = await stores.expenses.getCurrency(crewId);
        const wrap = await stores.ratings.getCrewWrap(crewId, festivalId, { expenses, viewerId: req.user.userId });
        return sendSuccess(res, { wrap: { ...wrap, currency } });
      } catch (err: any) {
        log.error('get crew wrap failed', { error: err.message, crewId: req.validatedParams?.crewId });
        return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Cross-festival year-over-year history (M3). No festival param — aggregates
  // the user's entire rating archive across every festival. userAuth-gated;
  // only ever returns the requester's own data, including seenMost (artists
  // seen at 2+ festivals). Empty (zero ratings) returns clean zeroed totals +
  // empty arrays, never a 500.
  router.get('/lifetime', userAuth, readLimit, async (req: any, res: any) => {
    try {
      const result = await stores.ratings.getLifetimeStats(req.user.userId);
      return sendSuccess(res, {
        totals: result.totals,
        byFestival: result.byFestival,
        topArtists: result.topArtists,
        seenMost: result.seenMost,
      });
    } catch (err: any) {
      log.error('get lifetime stats failed', { error: err.message, userId: req.user?.userId });
      return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Get the current user's wrap: rating stats, picks and their crew. The crew
  // is the one named by ?crewId= when the user is in it, else their oldest
  // crew in this festival. crewAlso is a count only, never names or ids.
  // caughtExtra lists the user's own caught = true sets that are not picks.
  router.get(
    '/wrap/:festivalId',
    userAuth,
    readLimit,
    validateParams(schemas.festivalIdParams),
    validateQuery(schemas.wrapQuery),
    async (req: any, res: any) => {
      try {
        const userId = req.user.userId;
        const { festivalId } = req.validatedParams;
        const festival = await stores.ratings.getWrapFestival(festivalId);
        if (!festival) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);

        const crews = await stores.crews.listByUserAndFestival(userId, festivalId);
        const crewRow = crews.find((c: any) => c.id === req.validatedQuery.crewId) ?? crews[0] ?? null;
        const crew = crewRow
          ? {
              id: crewRow.id,
              name: crewRow.name,
              memberCount: await stores.crews.getMemberCount(crewRow.id),
              photoAlbumUrl: crewRow.photoAlbumUrl ?? null,
            }
          : null;

        const [stats, ratings, planned, caughtExtra] = await Promise.all([
          stores.ratings.getWrapStats(userId, festivalId),
          stores.ratings.getByUser(userId, festivalId),
          stores.ratings.getPlannedForWrap(userId, festivalId, crew ? crew.id : null),
          stores.ratings.getCaughtExtraForWrap(userId, festivalId),
        ]);
        const topSets = ratings.filter((r: any) => r.rating >= 4).slice(0, 5);
        return sendSuccess(res, { stats, topSets, allRatings: ratings, festival, planned, caughtExtra, crew });
      } catch (err: any) {
        log.error('get wrap stats failed', { error: err.message, festivalId: req.validatedParams?.festivalId });
        return sendError(res, 500, 'Internal server error', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
