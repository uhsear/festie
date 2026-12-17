// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import crypto from 'crypto';
import { withFreshMoves } from '../lib/set-moves.js';
import { coverLineup, scheduleProgress } from '../lib/lineup.js';
import type { Request, Response } from 'express';
import type { RouteDeps } from '../lib/types';
import type { Params, Query } from '../lib/types/app-context';

type ReadHelpers = {
  isAdminReq: (req: Request) => boolean;
  isMemberReq: (req: Request) => boolean;
  visible: (festival: any, req: Request) => any;
  ambiguousNamesOf: (festival: any, req: Request) => Promise<number>;
};

// The festival read routes: the list, locate-set, archived, basemap and detail. They register on the router of
// routes/festivals.ts, in the order they had there, so every mount and the access-matrix test see one router.
// Returns the list cache invalidator, which the write routes call after a save.
export function registerFestivalReadRoutes(
  router: any,
  deps: RouteDeps,
  { isAdminReq, isMemberReq, visible, ambiguousNamesOf }: ReadHelpers,
) {
  const {
    config,
    log,
    adminAuth,
    getFestivalMap,
    getFestivalById,
    getUserById,
    publishChecklist,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    stores,
    schemas,
    validateQuery,
    validateParams,
  } = deps;

  // Three lists from one build: admins see every festival (drafts and archived too), with `published`,
  // `updatedAt` and `archivedAt`; the public list keeps its old shape and leaves archived festivals out, so an old
  // client never shows one; `past` is the archived published festivals, newest first (GET /past).
  type ListEntry = { items: any[]; etag: string };
  let _festivalListCache: { admin: ListEntry; public: ListEntry; past: ListEntry } | null = null;
  // The festival map the list was built from. getFestivalMap hands out the same Map until a write, the 60 s TTL
  // or a peer worker drops it, so one Map object means the festival data (updatedAt, publishedAt, archivedAt,
  // days, sets, lineup) has not changed since the build.
  let _festivalListSource: Map<any, any> | null = null;

  function invalidateFestivalListCache() {
    _festivalListCache = null;
    _festivalListSource = null;
  }
  // Writers outside this router (lineup import and undo) change the sets, which the list's lineupCount reads.
  deps.invalidateFestivalListCache = invalidateFestivalListCache;

  const listETag = (items: any[]) =>
    `"${crypto.createHash('md5').update(JSON.stringify(items)).digest('hex').slice(0, 16)}"`;

  async function ensureListCache() {
    const festivalMap = await getFestivalMap();
    if (!_festivalListCache || festivalMap !== _festivalListSource) {
      const all = [...festivalMap.values()].map((festival: any) => {
        // Derive the date range from the already-loaded day dates (the
        // festivals table has no start/end columns). Lets the picker show the
        // date + an upcoming/past status without a detail fetch.
        const dates = (festival.days || [])
          .map((d: any) => d.date)
          .filter(Boolean)
          .sort();
        return {
          id: festival.id,
          name: festival.name,
          location: festival.location,
          stageCount: festival.stages?.length || 0,
          dayCount: festival.days?.length || 0,
          // Announced acts that no set covers yet. Cancelled acts do not count.
          lineupCount: Object.values(coverLineup(festival.lineup ?? [], festival.days ?? [], festival.b2bSeparator)).filter(
            (cover) => cover.state === 'announced',
          ).length,
          // How far the schedule has come: set times, days only, lineup only, or nothing yet.
          scheduleProgress: scheduleProgress(festival),
          startDate: dates[0] || null,
          endDate: dates[dates.length - 1] || null,
          // Lets clients decide upcoming/past in the festival's own zone, not the device's.
          timeZone: festival.timeZone ?? null,
          slug: festival.slug ?? null,
          seriesId: festival.seriesId ?? null,
          published: !!festival.publishedAt,
          updatedAt: festival.updatedAt,
          archivedAt: festival.archivedAt ?? null,
        };
      });
      const publicShape = ({ published: _published, updatedAt: _updatedAt, seriesId: _seriesId, ...item }: any) => item;
      const published = all
        .filter((item: any) => item.published && !item.archivedAt)
        .map(({ archivedAt: _archivedAt, ...item }: any) => publicShape(item));
      const past = all
        .filter((item: any) => item.published && item.archivedAt)
        .map(publicShape)
        .sort((a: any, b: any) => String(b.endDate ?? '').localeCompare(String(a.endDate ?? '')));
      _festivalListCache = {
        admin: { items: all, etag: listETag(all) },
        public: { items: published, etag: listETag(published) },
        past: { items: past, etag: listETag(past) },
      };
      _festivalListSource = festivalMap;
    }
    return _festivalListCache!;
  }

  router.get('/', rateLimit(120, 'festival-list'), async (req: Request, res: Response) => {
    try {
      const cache = await ensureListCache();
      const list = isAdminReq(req) ? cache.admin : cache.public;
      res.setHeader('ETag', list.etag);
      res.setHeader('Cache-Control', 'no-cache');
      if (req.headers['if-none-match'] === list.etag) {
        return res.status(304).end();
      }
      return sendSuccess(res, list.items);
    } catch (error) {
      log.error('festivals list failed', { error: (error as NodeJS.ErrnoException).message });
      return sendError(res, 500, 'Failed to load festivals', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Past (archived) festivals: kept for good, readable, never writable (lib/archived-guard.ts). Same item shape as
  // the list plus `archivedAt`. A separate path, so the main list an old client reads never changes. Declared
  // before `/:id`.
  router.get('/past', rateLimit(120, 'festival-past'), async (req: Request, res: Response) => {
    try {
      const list = (await ensureListCache()).past;
      res.setHeader('ETag', list.etag);
      res.setHeader('Cache-Control', 'no-cache');
      if (req.headers['if-none-match'] === list.etag) return res.status(304).end();
      return sendSuccess(res, list.items);
    } catch (error) {
      log.error('past festivals list failed', { error: (error as NodeJS.ErrnoException).message });
      return sendError(res, 500, 'Failed to load past festivals', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Resolve which festival a set belongs to — powers https deep links
  // (festie.us/set/:id): web + mobile look up the festival, load it, then open
  // the set. Public, no user data; just the festivalId. Declared before `/:id`
  // for clarity (the two-segment path can't collide with the one-segment one).
  router.get('/locate-set/:setId', rateLimit(120, 'festival-locate-set'), async (req: Request, res: Response) => {
    try {
      const setId = String(req.params.setId || '');
      if (!setId) return sendError(res, 400, 'Set ID required', ErrorCodes.INVALID_INPUT);
      const located = await stores.festivals.locateSet(setId, isAdminReq(req));
      if (!located) return sendError(res, 404, 'Set not found', ErrorCodes.NOT_FOUND);
      res.setHeader('Cache-Control', located.published ? 'public, max-age=300' : 'private, no-store');
      return sendSuccess(res, { festivalId: located.festivalId });
    } catch (error) {
      log.error('locate-set failed', { error: (error as NodeJS.ErrnoException).message });
      return sendError(res, 500, 'Failed to locate set', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Deleted festivals for the admin "Archived" view. Declared before `/:id`.
  router.get('/archived', adminAuth, rateLimit(60, 'festival-archived'), async (_req: Request, res: Response) => {
    try {
      return sendSuccess(res, await stores.festivals.listDeleted());
    } catch (error) {
      log.error('archived festivals list failed', { error: (error as NodeJS.ErrnoException).message });
      return sendError(res, 500, 'Failed to load archived festivals', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // GET /:id/basemap — resolve a festival's offline PMTiles vector basemap (Phase
  // 3B). A STABLE, app-facing endpoint that decouples clients from where the
  // archive is hosted: the persisted reference lives in
  // map_config.offlineBasemap.pmtilesUrl (Phase 3A schema). When set, we 302 to
  // that https URL (which may be Festie's own /uploads/basemaps/<file>.pmtiles
  // static path, or an external CDN). When the festival has no offline basemap we
  // 404 — the client already falls back to the online OSM raster (graceful, the
  // online path is never regressed). No client calls this route: the mobile app reads
  // map_config.offlineBasemap.pmtilesUrl from the festival document directly
  // (OfflineMap.tsx, hooks/useOfflineDownload.ts). It stays as a stable URL for
  // anything that wants the archive without parsing the festival document.
  router.get('/:id/basemap', rateLimit(120, 'festival-basemap'), async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '');
      if (!id) return sendError(res, 400, 'Festival ID required', ErrorCodes.INVALID_INPUT);
      const festival = visible(await getFestivalById(id), req);
      if (!festival) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);

      const url = festival.mapConfig?.offlineBasemap?.pmtilesUrl;
      // Re-assert https before redirecting (defense in depth — the schema already
      // enforces it on write, but never emit a Location header to a non-https /
      // unparseable target). Absent ⇒ no offline basemap ⇒ honest 404.
      if (typeof url !== 'string' || !/^https:\/\//i.test(url)) {
        return sendError(res, 404, 'No offline basemap for this festival', ErrorCodes.NOT_FOUND);
      }

      // Short cache on the REDIRECT (not the archive) so a re-extract that swaps
      // the pointer propagates within minutes; the archive itself is immutably
      // long-cached by the static handler.
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.redirect(302, url);
    } catch (error) {
      log.error('festival basemap resolve failed', { error: (error as NodeJS.ErrnoException).message, festivalId: req.params?.id });
      return sendError(res, 500, 'Failed to resolve basemap', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Tiered data loading (OpenViking L0/L1/L2 pattern):
  //   ?depth=0 → name, id, location only (already served by GET /)
  //   ?depth=1 → stages + days with set names (no profiles/messages) — default for mobile initial load
  //   ?depth=2 (or omitted) → full festival data (backward compatible default)
  router.get(
    '/:id',
    rateLimit(120, 'festival-detail'),
    validateParams(schemas.genericIdParams),
    validateQuery(schemas.festivalDepthQuery),
    async (req: Request, res: Response) => {
      try {
        const cached = visible(await getFestivalById((req.validatedParams as Params).id), req);
        if (!cached) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
        // The cached record can outlive a mark's 48 hours, so drop stale marks per response.
        const festival = withFreshMoves(cached, Date.now());
        // Public festival structure (stages/days/sets) — no user data. Use
        // `no-cache` (revalidate) rather than `no-store` (never cache) so the
        // service worker can serve the last-known copy when offline while
        // still fetching fresh data when the network is available.
        res.setHeader('Cache-Control', 'no-cache');

        const depth = (req.validatedQuery as Query).depth;
        if (depth === 1) {
          // L1: structural overview — stages, days with set names/times, no full profile data
          return sendSuccess(res, {
            id: festival.id,
            name: festival.name,
            location: festival.location,
            latitude: festival.latitude ?? null,
            longitude: festival.longitude ?? null,
            stages: (festival.stages || []).map((s: any) => ({
              id: s.id,
              name: s.name,
              color: s.color,
              latitude: s.latitude ?? null,
              longitude: s.longitude ?? null,
            })),
            days: (festival.days || []).map((d: any) => ({
              label: d.label,
              date: d.date,
              sets: (d.sets || []).map((s: any) => ({
                id: s.id,
                artist: s.artist,
                artists: s.artists || [],
                stageId: s.stageId,
                startTime: s.startTime,
                endTime: s.endTime,
                ...(s.movedAt ? { movedAt: s.movedAt, movedFrom: s.movedFrom } : {}),
              })),
            })),
            lineup: festival.lineup ?? [],
            slug: festival.slug ?? null,
            mapConfig: festival.mapConfig ?? null,
            archivedAt: festival.archivedAt ?? null,
            createdAt: festival.createdAt,
            updatedAt: festival.updatedAt,
          });
        }

        // depth=2 or omitted: full festival (backward compatible)
        if (isAdminReq(req) || isMemberReq(req)) {
          const editorId = await stores.festivals.getEditor(festival.id);
          const editor = editorId ? await getUserById(editorId) : null;
          // A member sees "<display name> at <organization>" for a teammate. An edit by anyone else, an admin
          // included, reads "Festie support". The attendee username is never shown to a member.
          const updatedByUsername = !editor
            ? null
            : isMemberReq(req)
              ? await stores.organizations.editorLabel((req as any).organizationId, editor.id)
              : editor.username;
          // The state of a publish request, so the editor can show "Waiting for review" or the note of a decline.
          const review = await stores.festivalReview?.reviewState?.(festival.id);
          return sendSuccess(res, {
            ...festival,
            publishedAt: festival.publishedAt ?? null,
            updatedByUsername,
            ...(review ? { publishRequestedAt: review.requestedAt, publishReviewNote: review.note } : {}),
            checklist: publishChecklist(config, festival, { ambiguousNames: await ambiguousNamesOf(festival, req) }),
          });
        }
        const { seriesId: _seriesId, ...publicFestival } = festival;
        return sendSuccess(res, publicFestival);
      } catch (error) {
        log.error('festival load failed', { error: (error as NodeJS.ErrnoException).message, festivalId: (req.validatedParams as Params)?.id });
        return sendError(res, 500, 'Failed to load festival', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return { invalidateFestivalListCache };
}
