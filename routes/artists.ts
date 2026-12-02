// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { AUDIT_ACTIONS } from '../lib/audit-actions.js';
import { createAdminAuditWriter } from '../lib/audit-middleware.js';
import {
  ArtistError,
  artistTitle,
  isCurrentOrUpcoming,
  liveArtistsBySpotifyId,
  publicArtist,
  type SyncedFestival,
} from '../lib/db/stores/artists.js';
import * as spotify from '../lib/spotify.js';
import { refreshStaleSpotifyArtists } from '../lib/spotify-refresh.js';
import { applyBackfillPlan, planBackfill, planHash, verifyBackfill } from '../lib/artist-backfill.js';
import { createOpaqueId } from '../lib/helpers.js';
import type { Request, Response, NextFunction } from 'express';
import type { z } from 'zod';
import type { RouteDeps } from '../lib/types';
import type { Params, Query } from '../lib/types/app-context';

/** Artists searched per "Find Spotify links" run. The rest wait for the next run, after the editor skips or links these. */
const MAX_CANDIDATE_ARTISTS = 150;

// Postgres advisory lock key ("FESTIE_A"), next to the migration runner's "FESTIE_M" key. Two runs never overlap.
const BACKFILL_LOCK_KEY = '5063544977519632193';

/**
 * Artist routes, admin only, mounted at /api/v1/admin/artists. An edit changes every festival that
 * lists the artist, past ones too. The festival copies are rewritten in the
 * same transaction as the artist row, so no reader ever sees them disagree.
 */
export default function createArtistsRoutes(deps: RouteDeps) {
  const {
    express,
    log,
    stores,
    emitter,
    rateLimit,
    validate,
    validateQuery,
    validateParams,
    schemas,
    sendSuccess,
    sendError,
    ErrorCodes,
    getRequestIp,
    requireRecentAuth,
    invalidateFestivalCache,
    setNoStore,
    config,
  } = deps;
  const writeAdminAudit = createAdminAuditWriter({ stores, log, getRequestIp });
  // deps.artistBackfill lets a route test swap the three backfill steps.
  const backfill = deps.artistBackfill ?? { planBackfill, applyBackfillPlan, verifyBackfill };

  const router = express.Router();

  function sendArtistError(res: Response, error: unknown, what: string) {
    if (error instanceof ArtistError) {
      return sendError(res, error.status, error.message, ErrorCodes[error.code], error.details);
    }
    if ((error as NodeJS.ErrnoException)?.code === 'SPOTIFY_RATE_LIMITED') {
      return sendError(res, 503, 'Spotify is busy right now. Try again in a minute.', ErrorCodes.SPOTIFY_RATE_LIMITED);
    }
    // The database gave up on a deadlock or a serialization failure after the retries.
    if ((error as NodeJS.ErrnoException)?.code === '40P01' || (error as NodeJS.ErrnoException)?.code === '40001') {
      return sendError(res, 503, 'Festie is busy. Try again.', ErrorCodes.SERVICE_UNAVAILABLE);
    }
    log.error(what, { error: (error as NodeJS.ErrnoException)?.message });
    return sendError(res, 500, `Failed to ${what}`, ErrorCodes.INTERNAL_ERROR);
  }

  // After the response, and a failure only logs: claim the generic middleware's slot first.
  function audit(action: string, artistId: string, req: Request, details: Record<string, unknown>, targetType = 'artist') {
    if (!stores.auditLog) return;
    if (req.res?.locals) req.res.locals.auditWritten = true;
    void writeAdminAudit(req, req.res, { action, targetType, targetId: artistId, details });
  }

  /**
   * After the commit: refresh the caches and the Spotify preview cache once, and tell clients only
   * about published festivals that are current or upcoming (each emit sends a silent push). Past
   * festivals refresh on their next online fetch. Never throws: the write is already committed.
   */
  async function afterSync(synced: SyncedFestival[]) {
    if (synced.length === 0) return;
    try {
      invalidateFestivalCache();
      deps.invalidateFestivalListCache?.();
      for (const festival of synced) for (const setId of festival.setIds) deps.clearSpotifyPreview?.(setId);
      for (const festival of synced) {
        if (festival.published && isCurrentOrUpcoming(festival)) emitter.festivalUpdated({ festival: { id: festival.id } });
      }
    } catch (error) {
      log.warn('artist sync follow-up failed', { error: (error as NodeJS.ErrnoException)?.message });
    }
  }
  // The single-link set route and the Spotify fill write through the same follow-up.
  deps.afterArtistSync = afterSync;

  // The duplicates list scans every live artist, so it is limited; the plain lists are not.
  const duplicatesLimit = rateLimit(30, 'artist-duplicates');
  router.get('/', validateQuery(schemas.artistListQuery), (req: Request, res: Response, next: NextFunction) => ((req.validatedQuery as Query).duplicates === 'true' ? duplicatesLimit(req, res, next) : next()), async (req: Request, res: Response) => {
    try {
      const { festivalId, q, limit, duplicates } = req.validatedQuery as z.infer<typeof schemas.artistListQuery>;
      const artists = await stores.artists.list({
        festivalId,
        query: q,
        duplicates: duplicates === 'true',
        limit: limit ?? (festivalId && !duplicates ? 1000 : 200),
      });
      return sendSuccess(res, { artists });
    } catch (error) {
      return sendArtistError(res, error, 'load artists');
    }
  });

  router.post('/match', rateLimit(60, 'artist-match'), validate(schemas.artistMatch), async (req: Request, res: Response) => {
    try {
      return sendSuccess(res, { results: await stores.artists.match((req.validatedBody as z.infer<typeof schemas.artistMatch>).items) });
    } catch (error) {
      return sendArtistError(res, error, 'match artists');
    }
  });

  router.post('/', rateLimit(30, 'artist-create'), validate(schemas.artistCreate), async (req: Request, res: Response) => {
    try {
      const artist = await stores.artists.create({ ...(req.validatedBody as z.infer<typeof schemas.artistCreate>), userId: req.user?.userId ?? null });
      audit(AUDIT_ACTIONS.ARTIST_CREATED, artist.id, req, { name: artist.name, label: artist.label });
      res.status(201);
      return sendSuccess(res, { artist: publicArtist(artist) });
    } catch (error) {
      return sendArtistError(res, error, 'create the artist');
    }
  });

  /** The two Spotify routes need the client-credentials keys. Sends the 400 and returns it when they are not set. */
  function spotifyKeysMissing(res: Response) {
    if (config.SPOTIFY_CLIENT_ID && config.SPOTIFY_CLIENT_SECRET) return null;
    return sendError(res, 400, 'Spotify API credentials not configured', ErrorCodes.INVALID_INPUT);
  }

  /**
   * "Find Spotify links": the top 3 Spotify candidates for each artist on the festival that has no
   * Spotify link. Writes nothing. A row is `singleExact` when exactly one candidate has the artist's
   * name and no other artist holds its Spotify id, and the name is not shared with another artist:
   * same-name artists are always picked by hand.
   */
  router.post(
    '/spotify-candidates',
    rateLimit(6, 'artist-spotify-search'),
    validate(schemas.artistSpotifyCandidates),
    async (req: Request, res: Response) => {
      try {
        const missing = spotifyKeysMissing(res);
        if (missing) return missing;
        const { festivalId, exclude } = req.validatedBody as z.infer<typeof schemas.artistSpotifyCandidates>;
        const skipped = new Set<string>(exclude ?? []);
        const rows = (await stores.artists.list({ festivalId, limit: 1000 })).filter(
          (row: any) => !row.links?.spotify && !skipped.has(row.id),
        );
        const searched = rows.slice(0, MAX_CANDIDATE_ARTISTS);
        const found: Map<string, any[]> = await spotify.bulkSearchCandidates(
          [...new Set(searched.map((row: any) => row.name))],
          config.SPOTIFY_CLIENT_ID,
          config.SPOTIFY_CLIENT_SECRET,
          { log },
        );
        const heldBy = await liveArtistsBySpotifyId(
          stores.pool,
          [...new Set([...found.values()].flat().map((candidate: any) => candidate.spotifyId))],
        );
        let searchFailed = 0;
        const artists = searched.map((artist: any) => {
          const hits = found.get(artist.name);
          if (!hits) searchFailed++;
          const candidates = (hits ?? []).map((candidate: any) => {
            const holder = heldBy.get(candidate.spotifyId);
            return { ...candidate, linkedTo: holder ? artistTitle(holder) : null };
          });
          const exact = candidates.filter((candidate: any) => candidate.exact);
          const singleExact = !artist.sameName && exact.length === 1 && exact[0].linkedTo === null;
          return { artist, candidates, singleExact };
        });
        return sendSuccess(res, { artists, notSearched: rows.length - searched.length, searchFailed });
      } catch (error) {
        return sendArtistError(res, error, 'search Spotify');
      }
    },
  );

  /**
   * The editor's Spotify picks, one artist at a time, each in its own transaction. The client sends
   * only the Spotify id: the link, photo and genres come from Spotify. A pick that cannot be applied
   * (stale token, taken id, artist now on other festivals) is reported on its own row, and the rest still apply.
   */
  router.post(
    '/spotify-picks',
    rateLimit(20, 'artist-spotify-pick'),
    validate(schemas.artistSpotifyPicks),
    async (req: Request, res: Response) => {
      try {
        const missing = spotifyKeysMissing(res);
        if (missing) return missing;
        const { festivalId, picks } = req.validatedBody as z.infer<typeof schemas.artistSpotifyPicks>;
        const details: Map<string, any> = await spotify.getArtistsByIds(
          [...new Set<string>(picks.map((pick: any) => pick.spotifyId))],
          config.SPOTIFY_CLIENT_ID,
          config.SPOTIFY_CLIENT_SECRET,
          { log },
        );
        const results: any[] = [];
        const synced = new Map<string, SyncedFestival>();
        for (const pick of picks) {
          const result: any = { artistId: pick.artistId };
          const spotifyArtist = details.get(pick.spotifyId);
          if (!spotifyArtist) {
            results.push({ ...result, status: 'unavailable', message: 'Spotify did not return that artist. Try again.' });
            continue;
          }
          try {
            const outcome = await stores.artists.pickSpotify(pick.artistId, {
              festivalId,
              expectedUpdatedAt: pick.expectedUpdatedAt,
              spotify: { spotifyId: pick.spotifyId, photo: spotifyArtist.imageUrl, genres: spotifyArtist.genres },
              acceptedAlsoOn: pick.acceptedAlsoOn ?? 0,
              userId: req.user?.userId ?? null,
              ip: getRequestIp(req),
            });
            if (outcome.status === 'shared') {
              results.push({ ...result, status: 'shared', alsoOn: outcome.alsoOn });
              continue;
            }
            for (const festival of outcome.synced) {
              const have = synced.get(festival.id);
              synced.set(festival.id, have ? { ...have, setIds: [...have.setIds, ...festival.setIds] } : festival);
            }
            // The store wrote the audit row in the pick's transaction.
            if (req.res?.locals) req.res.locals.auditWritten = true;
            results.push({ ...result, status: 'saved', artist: publicArtist(outcome.artist), festivalsUpdated: outcome.synced.length });
          } catch (error) {
            if (!(error instanceof ArtistError)) {
              log.error('spotify pick failed', { artistId: pick.artistId, error: (error as NodeJS.ErrnoException)?.message });
              results.push({ ...result, status: 'error', message: "Couldn't save this pick. Try again." });
            } else if (error.code === 'ARTIST_CHANGED') {
              results.push({ ...result, status: 'changed', message: (error as NodeJS.ErrnoException).message, artist: error.details?.artist });
            } else {
              results.push({ ...result, status: (error as NodeJS.ErrnoException).code === 'ARTIST_EXISTS' ? 'taken' : 'error', message: (error as NodeJS.ErrnoException).message });
            }
          }
        }
        await afterSync([...synced.values()]);
        return sendSuccess(res, { results });
      } catch (error) {
        return sendArtistError(res, error, 'save the Spotify picks');
      }
    },
  );

  /**
   * Fills the photo and genres that artists with a Spotify link still lack, from Spotify. Only empty
   * fields are written, one transaction per artist. Artists on other festivals are included: every
   * festival they are on is synced.
   */
  router.post(
    '/spotify-refresh',
    rateLimit(6, 'artist-spotify-refresh'),
    validate(schemas.artistSpotifyRefresh),
    async (req: Request, res: Response) => {
      try {
        const missing = spotifyKeysMissing(res);
        if (missing) return missing;
        const { festivalId } = req.validatedBody as z.infer<typeof schemas.artistSpotifyRefresh>;
        const rows = (await stores.artists.list({ festivalId, limit: 1000 })).filter(
          (row: any) => row.spotifyId && (!row.photo || !row.genres?.length),
        );
        const details: Map<string, any> = rows.length
          ? await spotify.getArtistsByIds(
              [...new Set<string>(rows.map((row: any) => row.spotifyId))],
              config.SPOTIFY_CLIENT_ID,
              config.SPOTIFY_CLIENT_SECRET,
              { log },
            )
          : new Map();
        const results: any[] = [];
        const synced = new Map<string, SyncedFestival>();
        let updated = 0;
        let skipped = 0;
        let unavailable = 0;
        for (const row of rows) {
          const spotifyArtist = details.get(row.spotifyId as string);
          if (!spotifyArtist) {
            unavailable++;
            results.push({ artistId: row.id, status: 'unavailable' });
            continue;
          }
          try {
            const outcome = await stores.artists.refreshSpotifyDetails(row.id, {
              photo: spotifyArtist.imageUrl,
              genres: spotifyArtist.genres,
              userId: req.user?.userId ?? null,
              ip: getRequestIp(req),
            });
            if (outcome.status === 'unchanged') {
              skipped++;
              results.push({ artistId: row.id, status: 'skipped' });
              continue;
            }
            for (const festival of outcome.synced) {
              const have = synced.get(festival.id);
              synced.set(festival.id, have ? { ...have, setIds: [...have.setIds, ...festival.setIds] } : festival);
            }
            if (req.res?.locals) req.res.locals.auditWritten = true;
            updated++;
            results.push({ artistId: row.id, status: 'updated' });
          } catch (error) {
            log.error('spotify refresh failed', { artistId: row.id, error: (error as NodeJS.ErrnoException)?.message });
            results.push({ artistId: row.id, status: 'error' });
          }
        }
        await afterSync([...synced.values()]);
        return sendSuccess(res, { updated, skipped, unavailable, results });
      } catch (error) {
        return sendArtistError(res, error, 'fill photos from Spotify');
      }
    },
  );

  // One request must end well inside Cloudflare's 100 s limit, so the route reads fewer artists per call than the cron script does; the rest wait for the next call.
  const STALE_REFRESH_ROUTE_LIMIT = 200;

  /**
   * Re-reads the Spotify photo and genres of every artist whose stored copy is older than the refresh limit
   * (30 days, Spotify Developer Terms IV.3.1.1), one transaction per artist. The same work runs from cron through
   * scripts/spotify-refresh-stale.ts; this route is the admin trigger and also clears the caches.
   */
  router.post('/spotify-refresh-stale', rateLimit(6, 'artist-spotify-refresh-stale'), validate(schemas.artistSpotifyRefreshStale), async (req: Request, res: Response) => {
    try {
      const missing = spotifyKeysMissing(res);
      if (missing) return missing;
      const { limit } = req.validatedBody as z.infer<typeof schemas.artistSpotifyRefreshStale>;
      const { synced, ...counts } = await refreshStaleSpotifyArtists({
        stores: { artists: stores.artists },
        config,
        log,
        userId: req.user?.userId ?? null,
        ip: getRequestIp(req),
        limit: limit ?? STALE_REFRESH_ROUTE_LIMIT,
      });
      if (counts.updated > 0 && req.res?.locals) req.res.locals.auditWritten = true;
      await afterSync(synced);
      return sendSuccess(res, counts);
    } catch (error) {
      return sendArtistError(res, error, 'refresh stale Spotify data');
    }
  });

  /**
   * Applies the plan under the lock. Festivals commit one by one, so even a failed run may have changed
   * data: the caches are cleared and one audit row is written whichever way it ends.
   */
  async function applyAndRecord(req: Request, res: Response, plan: any) {
    const runId = createOpaqueId('abr');
    let result: any = null;
    let failure: any = null;
    try {
      result = await backfill.applyBackfillPlan(stores.pool, plan, { runId });
    } catch (error) {
      failure = error;
    } finally {
      try {
        invalidateFestivalCache();
        deps.invalidateFestivalListCache?.();
      } catch (error) {
        log.warn('artist backfill cache clear failed', { error: (error as NodeJS.ErrnoException)?.message });
      }
    }
    const counts = plan.report.counts;
    if (failure) {
      const busy = failure?.code === '40P01' || failure?.code === '40001';
      log.error('artist backfill failed', { runId, error: failure?.message });
      audit(AUDIT_ACTIONS.ARTIST_BACKFILL_RUN, runId, req, { runId, status: 'failed', error: String(failure?.code ?? 'INTERNAL_ERROR'), counts }, 'artist_backfill');
      return sendError(
        res,
        busy ? 503 : 500,
        'The artist backfill stopped part way. Run verify and a dry run to see what was written.',
        busy ? ErrorCodes.SERVICE_UNAVAILABLE : ErrorCodes.INTERNAL_ERROR,
        { runId },
      );
    }
    audit(
      AUDIT_ACTIONS.ARTIST_BACKFILL_RUN,
      runId,
      req,
      {
        runId,
        status: 'completed',
        counts,
        festivalsWritten: result.festivalsWritten.length,
        festivalsSkipped: result.festivalsSkipped.length,
        artistsCreated: result.artistsCreated,
        conflicts: result.conflicts.length,
      },
      'artist_backfill',
    );
    log.info('artist:backfilled', { runId, artistsCreated: result.artistsCreated });
    return sendSuccess(res, { mode: 'run', report: plan.report, result });
  }

  /**
   * The artist id backfill, the sanctioned production path (scripts/artist-backfill.ts refuses
   * production by design). It runs on the app's own pool, so it skips assertSafeBackfillDatabase on purpose.
   * dry-run and verify write nothing. run needs a recent re-auth, holds an advisory lock, refuses a plan that
   * differs from the reviewed planHash, writes one audit row and clears the festival caches, which the script cannot do.
   */
  const runOnlyReauth = (req: Request, res: Response, next: NextFunction) => ((req.validatedBody as z.infer<typeof schemas.artistBackfill>).mode === 'run' ? requireRecentAuth(req, res, next) : next());
  router.post('/backfill', rateLimit(10, 'artist-backfill'), validate(schemas.artistBackfill), runOnlyReauth, async (req: Request, res: Response) => {
    const { mode, planHash: reviewedHash } = req.validatedBody as z.infer<typeof schemas.artistBackfill>;
    let lock: any = null;
    let held = false;
    try {
      setNoStore(res);
      const pool = stores.pool;
      if (mode === 'verify') return sendSuccess(res, { mode, result: await backfill.verifyBackfill(pool) });
      if (mode === 'dry-run') {
        const { report } = await backfill.planBackfill(pool);
        return sendSuccess(res, { mode, report, planHash: planHash(report) });
      }

      lock = await pool.connect();
      const { rows } = await lock.query('SELECT pg_try_advisory_lock($1::bigint) AS locked', [BACKFILL_LOCK_KEY]);
      held = !!rows[0]?.locked;
      if (!held) {
        return sendError(res, 409, 'An artist backfill is already running. Wait for it to finish.', ErrorCodes.ALREADY_EXISTS);
      }
      const plan = await backfill.planBackfill(pool);
      if (reviewedHash && reviewedHash !== planHash(plan.report)) {
        return sendError(res, 409, 'The data changed since the reviewed dry run, so nothing was written. Run a new dry run and review it.', ErrorCodes.PLAN_CHANGED);
      }
      return await applyAndRecord(req, res, plan);
    } catch (error) {
      return sendArtistError(res, error, 'run the artist backfill');
    } finally {
      if (lock) {
        let unlocked = !held;
        if (held) {
          try {
            await lock.query('SELECT pg_advisory_unlock($1::bigint)', [BACKFILL_LOCK_KEY]);
            unlocked = true;
          } catch (error) {
            log.warn('artist backfill unlock failed', { error: (error as NodeJS.ErrnoException)?.message });
          }
        }
        // A session that kept the lock is destroyed, not returned to the pool.
        lock.release(!unlocked);
      }
    }
  });

  /**
   * The organizer suggestions (artist plan 8.3). Pending ones first, oldest first. An organizer's change to an artist
   * that other tenants or the platform also use waits here, and so does every organizer Spotify change.
   */
  router.get('/suggestions', validateQuery(schemas.artistSuggestionListQuery), async (req: Request, res: Response) => {
    try {
      const { status, limit } = req.validatedQuery as z.infer<typeof schemas.artistSuggestionListQuery>;
      return sendSuccess(res, { suggestions: await stores.artists.listSuggestions({ status: status ?? 'pending', limit: limit ?? 100 }) });
    } catch (error) {
      return sendArtistError(res, error, 'load the suggestions');
    }
  });

  router.post(
    '/suggestions/:id/decision',
    rateLimit(60, 'artist-suggestion-decide'),
    validateParams(schemas.genericIdParams),
    validate(schemas.artistSuggestionDecision),
    async (req: Request, res: Response) => {
      try {
        const { decision, note } = req.validatedBody as z.infer<typeof schemas.artistSuggestionDecision>;
        const result = await stores.artists.decideSuggestion((req.validatedParams as Params).id as string, {
          decision,
          note: note ?? null,
          userId: req.user?.userId ?? null,
          ip: getRequestIp(req),
        });
        await afterSync(result.synced);
        // The store wrote the audit rows in the decision's transaction.
        if (req.res?.locals) req.res.locals.auditWritten = true;
        log.info('artist:suggestion-decided', { suggestionId: (req.validatedParams as Params).id, decision, festivals: result.synced.length });
        return sendSuccess(res, { status: result.status, artistId: result.artistId, festivalsUpdated: result.synced.length });
      } catch (error) {
        return sendArtistError(res, error, 'decide the suggestion');
      }
    },
  );

  /**
   * The artist review queue: researched link, merge and rename proposals (a batch imported as JSON) that an admin
   * approves one by one. An approval goes through the same edit and merge code as the Artists tab, in one
   * transaction with the item. A merge needs a recent re-auth, as the Artists tab's merge does.
   */
  router.post('/review/import', rateLimit(10, 'artist-review-import'), validate(schemas.artistReviewImport), async (req: Request, res: Response) => {
    try {
      const batch = req.validatedBody as z.infer<typeof schemas.artistReviewImport>;
      const result = await stores.artistMatchReview.importBatch(batch, req.user?.userId ?? null);
      audit(AUDIT_ACTIONS.ARTIST_REVIEW_IMPORTED, 'import', req, { generatedAt: batch.generatedAt, ...result }, 'artist_match_review');
      return sendSuccess(res, result);
    } catch (error) {
      return sendArtistError(res, error, 'import the review batch');
    }
  });

  router.get('/review', validateQuery(schemas.artistReviewList), async (req: Request, res: Response) => {
    try {
      const { status, limit, offset } = req.validatedQuery as z.infer<typeof schemas.artistReviewList>;
      return sendSuccess(res, await stores.artistMatchReview.list({ status: status ?? 'pending', limit: limit ?? 50, offset: offset ?? 0 }));
    } catch (error) {
      return sendArtistError(res, error, 'load the review queue');
    }
  });

  // A merge through the queue shares the Artists tab merge's bucket (10 a minute); link and rename keep the looser limit.
  const reviewMergeLimit = rateLimit(10, 'artist-merge');
  const limitReviewMerges = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const kind = await stores.artistMatchReview.kindOf((req.validatedParams as Params).id as string);
      return kind === 'merge' ? reviewMergeLimit(req, res, next) : next();
    } catch (error) {
      return sendArtistError(res, error, 'approve the review item');
    }
  };

  router.post(
    '/review/:id/approve',
    rateLimit(60, 'artist-review-decide'),
    validateParams(schemas.genericIdParams),
    limitReviewMerges,
    validate(schemas.artistReviewApprove),
    async (req: Request, res: Response) => {
      try {
        const id = (req.validatedParams as Params).id as string;
        const body = req.validatedBody as z.infer<typeof schemas.artistReviewApprove>;
        const result = await stores.artistMatchReview.approve(id, {
          ...body,
          recentAuth: deps.hasRecentAuth(req),
          userId: req.user?.userId ?? null,
          ip: getRequestIp(req),
        });
        await afterSync(result.synced);
        audit(AUDIT_ACTIONS.ARTIST_REVIEW_DECIDED, id, req, { decision: 'approved', artistId: result.artistId, ...(result.loserId ? { survivorId: result.artistId, loserId: result.loserId } : {}), festivals: result.synced.length }, 'artist_match_review');
        return sendSuccess(res, { status: 'approved', artistId: result.artistId, festivalsUpdated: result.synced.length });
      } catch (error) {
        return sendArtistError(res, error, 'approve the review item');
      }
    },
  );

  router.post(
    '/review/:id/reject',
    rateLimit(60, 'artist-review-decide'),
    validateParams(schemas.genericIdParams),
    validate(schemas.artistReviewReject),
    async (req: Request, res: Response) => {
      try {
        const id = (req.validatedParams as Params).id as string;
        const { note } = req.validatedBody as z.infer<typeof schemas.artistReviewReject>;
        await stores.artistMatchReview.reject(id, { note: note ?? null, userId: req.user?.userId ?? null });
        audit(AUDIT_ACTIONS.ARTIST_REVIEW_DECIDED, id, req, { decision: 'rejected', note: note ?? null }, 'artist_match_review');
        return sendSuccess(res, { status: 'rejected' });
      } catch (error) {
        return sendArtistError(res, error, 'reject the review item');
      }
    },
  );

  // An organizer's artist stays unverified until an admin says otherwise; another tenant never gets it linked by name until then.
  router.post('/:id/verify', rateLimit(60, 'artist-verify'), validateParams(schemas.genericIdParams), async (req: Request, res: Response) => {
    try {
      const artist = await stores.artists.verify((req.validatedParams as Params).id as string, { userId: req.user?.userId ?? null, ip: getRequestIp(req) });
      if (req.res?.locals) req.res.locals.auditWritten = true;
      return sendSuccess(res, { artist: publicArtist(artist) });
    } catch (error) {
      return sendArtistError(res, error, 'verify the artist');
    }
  });

  router.get('/:id/impact',validateParams(schemas.genericIdParams), async (req: Request, res: Response) => {
    try {
      return sendSuccess(res, await stores.artists.impact((req.validatedParams as Params).id as string));
    } catch (error) {
      return sendArtistError(res, error, 'count where the artist plays');
    }
  });

  router.patch(
    '/:id',
    rateLimit(60, 'artist-update'),
    validateParams(schemas.genericIdParams),
    validate(schemas.artistUpdate),
    async (req: Request, res: Response) => {
      try {
        const id = (req.validatedParams as Params).id as string;
        const { expectedUpdatedAt, changes } = req.validatedBody as z.infer<typeof schemas.artistUpdate>;
        const result = await stores.artists.update(id, { expectedUpdatedAt, changes, userId: req.user?.userId ?? null, ip: getRequestIp(req) });
        await afterSync(result.synced);
        // The store wrote the audit row in the edit's transaction.
        if (req.res?.locals) req.res.locals.auditWritten = true;
        log.info('artist:updated', { artistId: id, festivals: result.synced.length });
        return sendSuccess(res, { artist: publicArtist(result.artist), festivalsUpdated: result.synced.length });
      } catch (error) {
        return sendArtistError(res, error, 'update the artist');
      }
    },
  );

  /**
   * Merges the artist in the path (the survivor) with `loserId`. Admin only and web only: the loser
   * becomes a tombstone, every festival that lists it, archived ones too, lists the survivor, and the
   * moved refs are recorded on the tombstone. A recent re-auth is required, as for a festival delete.
   * The store writes the audit row in the merge's transaction.
   */
  router.post(
    '/:id/merge',
    rateLimit(10, 'artist-merge'),
    requireRecentAuth,
    validateParams(schemas.genericIdParams),
    validate(schemas.artistMerge),
    async (req: Request, res: Response) => {
      try {
        const { loserId, survivorUpdatedAt, loserUpdatedAt, acceptedFestivals, pick } = req.validatedBody as z.infer<typeof schemas.artistMerge>;
        const result = await stores.artists.merge({
          survivorId: (req.validatedParams as Params).id as string,
          loserId,
          survivorUpdatedAt,
          loserUpdatedAt,
          acceptedFestivals,
          pick: pick ?? {},
          userId: req.user?.userId ?? null,
          ip: getRequestIp(req),
        });
        await afterSync(result.synced);
        if (req.res?.locals) req.res.locals.auditWritten = true;
        log.info('artist:merged', { survivorId: (req.validatedParams as Params).id, loserId, ...result.counts });
        return sendSuccess(res, { artist: publicArtist(result.artist), loserId, counts: result.counts });
      } catch (error) {
        return sendArtistError(res, error, 'merge the artists');
      }
    },
  );

  return router;
}
