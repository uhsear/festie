/**
 * Static page routes — crew invite page, public festival page, password reset
 * redirects, static pages, SPA catch-all
 */
import crypto from 'crypto';
import path from 'path';

import sharp from 'sharp';

import { festivalDateRange, festivalEnded, renderFestivalErrorPage, renderFestivalNotFoundPage, renderFestivalPage, spaWarmList } from '../lib/festival-page.js';
import { buildFestivalOgSvg } from '../lib/helpers/share-og-image.js';
import { renderInviteJoinPage, renderInviteErrorPage, renderInviteIcs, INVITE_ERROR_MESSAGES } from '../lib/invite-pages.js';
import { loadInvitePreview } from '../lib/invite-preview.js';
import { actsDayCoverage } from '../lib/lineup.js';
import { PAGE_THEME_CSP_HASH } from '../lib/page-theme-script.js';
import { parseCookies } from '../lib/helpers/sanitize';
import { resolveSpaIndex } from '../lib/malformed-url';
import { isProviderEnabled } from '../lib/oauth/accept';
import { signupRef } from '../lib/schemas/auth';
import type { RouteDeps } from '../lib/types';

// Public festival page slug (migration 094). Checked before any query; upper case fails too.
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isFestivalSlug = (slug: string) => slug.length <= 80 && SLUG_RE.test(slug);
// The ids the web festival loader accepts from ?festival= (useFestivalLoader LINKED_ID).
const LINKED_ID_RE = /^[\w-]{1,64}$/;
// The festival and invite pages inline the theme script, so its hash joins 'self' (page-theme.js stays for other pages).
const PAGE_CSP = `default-src 'none'; script-src 'self' ${PAGE_THEME_CSP_HASH}; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'`;
const STATIC_ASSET_PATH = /\.(?:txt|xml|json|map|js|css|png|jpe?g|gif|webp|svg|ico|woff2?|webmanifest)$/i;

export default function createPageRoutes(deps: RouteDeps) {
  const {
    express, config, rateLimit, log, stores, getFestivalById,
    _sendError, _ErrorCodes,
  } = deps;

  const router = express.Router();
  const spaIndex = resolveSpaIndex(config);

  const INVITE_ERROR_STATUS = { expired: 410, invalid: 404, locked: 403 } as const;
  const cleanInviteCode = (raw: unknown) =>
    String(raw || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase();
  const requestOrigin = (req: any) => config.PUBLIC_ORIGIN || `${req.protocol}://${req.get('host')}`;

  // Crew invite page — server-rendered so link scrapers get crew-specific OG
  // tags. No auto-redirect: some scrapers follow a meta refresh and would lose
  // the tags. The Join button opens the app with ?joinCrew=CODE.
  router.get('/join/:code', rateLimit(30, 'crew-invite-page'), async (req: any, res: any) => {
    const code = cleanInviteCode(req.params.code);
    const origin = requestOrigin(req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('Content-Security-Policy', PAGE_CSP);
    // The URL carries a join code, so keep invite pages out of search results.
    res.setHeader('X-Robots-Tag', 'noindex');
    try {
      const result = await loadInvitePreview({ stores, getFestivalById }, code);
      if (result.status === 'ok') {
        return res.status(200).send(renderInviteJoinPage({ ...result.preview, memberInitials: result.memberInitials, festivalTimeZone: result.festivalTimeZone, inviteCode: code, origin }));
      }
      return res
        .status(INVITE_ERROR_STATUS[result.status])
        .send(renderInviteErrorPage(INVITE_ERROR_MESSAGES[result.status]));
    } catch (error: any) {
      log.error('crew invite page failed', { error: error.message });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(500).send(renderInviteErrorPage(INVITE_ERROR_MESSAGES.failed));
    }
  });

  // "Save for later": one all-day calendar event for the festival dates. Express
  // 5 params never match '/', so /join/:code above cannot shadow this route.
  // no-store, so a lock or a new code applies at once. Anything but a usable,
  // dated invite goes back to the invite page, which explains why.
  router.get('/join/:code/save.ics', rateLimit(30, 'crew-invite-page'), async (req: any, res: any) => {
    const code = cleanInviteCode(req.params.code);
    const origin = requestOrigin(req);
    const fallback = code ? `/join/${encodeURIComponent(code)}` : '/';
    try {
      const result = await loadInvitePreview({ stores, getFestivalById }, code);
      if (result.status !== 'ok' || !result.preview.startDate || !result.preview.endDate) {
        return res.redirect(302, fallback);
      }
      const { festivalName, crewName, startDate, endDate } = result.preview;
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="festie-invite.ics"');
      res.setHeader('Cache-Control', 'no-store');
      return res
        .status(200)
        .send(renderInviteIcs({ festivalName, crewName, startDate, endDate, inviteCode: code, origin }));
    } catch (error: any) {
      log.error('crew invite ics failed', { error: error.message });
      return res.redirect(302, fallback);
    }
  });

  // The festival behind a public slug: published (archived ones too, they render the ended page), else null.
  // Never look up by id first: getFestivalById alone also returns drafts.
  async function loadPublicFestival(slug: string) {
    if (!isFestivalSlug(slug)) return null;
    const id = await stores.festivals.findPublicIdBySlug(slug);
    return id ? getFestivalById(id) : null;
  }

  // Public festival page. Owner decision 2026-11-02: shareable by link but
  // noindex, with no sitemap entry, until a legal check clears indexing.
  router.get('/f/:slug', rateLimit(60, 'festival-page'), async (req: any, res: any) => {
    const slug = String(req.params.slug || '');
    const origin = requestOrigin(req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', PAGE_CSP);
    res.setHeader('X-Robots-Tag', 'noindex');
    try {
      const festival = await loadPublicFestival(slug);
      if (!festival) {
        res.setHeader('Cache-Control', 'public, max-age=60');
        return res.status(404).send(renderFestivalNotFoundPage(origin));
      }
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(renderFestivalPage({ festival, origin, slug, ref: req.query.ref, warm: spaWarmList(spaIndex) }));
    } catch (error: any) {
      log.error('festival page failed', { error: error.message, slug });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(500).send(renderFestivalErrorPage(slug));
    }
  });

  // An entry is reused only while the festival's updatedAt is unchanged, so an edit shows at once.
  // The cache sits behind loadPublicFestival, so an unpublished festival still 404s at once.
  const OG_TTL_MS = 10 * 60 * 1000;
  const OG_MAX_ENTRIES = 200;
  // shortcut: ogCache is per process, so an edit can show stale on other instances; share it through Redis if the app scales out.
  const ogCache = new Map<string, { png: Buffer; expires: number; version: string }>();

  router.get('/f/:slug/og.png', rateLimit(30, 'festival-og'), async (req: any, res: any) => {
    try {
      const slug = String(req.params.slug || '');
      const festival = await loadPublicFestival(slug);
      // Crawlers need no HTML error page.
      if (!festival) return res.status(404).end();
      const ended = festivalEnded(festival);
      const version = `${festival.updatedAt ?? ''}|${ended ? 'ended' : 'live'}`;
      const cached = ogCache.get(slug);
      let png = cached && cached.expires > Date.now() && cached.version === version ? cached.png : undefined;
      if (!png) {
        const days = festival.days || [];
        const svg = await buildFestivalOgSvg({
          festivalName: festival.name,
          dateRange: festivalDateRange(festival),
          location: festival.location || '',
          setCount: days.reduce((sum: number, day: any) => sum + (day?.sets?.length || 0), 0),
          stageCount: (festival.stages || []).length,
          announcedCount: actsDayCoverage(festival).actsTotal,
          ended,
        });
        png = await sharp(Buffer.from(svg)).png({ compressionLevel: 7 }).toBuffer();
        ogCache.delete(slug);
        if (ogCache.size >= OG_MAX_ENTRIES) ogCache.delete(ogCache.keys().next().value!);
        ogCache.set(slug, { png, expires: Date.now() + OG_TTL_MS, version });
      }
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(png);
    } catch (error: any) {
      log.error('festival og render failed', { error: error.message, slug: req.params.slug });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(500).end();
    }
  });

  const EXPIRED_RESET = '/forgot-password?expired=1';
  const isResetToken = (t: string) => /^[a-f0-9]{64}$/.test(t);

  // GET /reset/:token — legacy admin-initiated link. Admin tokens are stored in
  // password_reset_tokens too, so the SPA page below checks both kinds.
  router.get('/reset/:token', rateLimit(config.AUTH_RATE_LIMIT_MAX, 'reset-form'), (req: any, res: any) => {
    const token = String(req.params.token || '').trim();
    if (!isResetToken(token)) return res.redirect(303, EXPIRED_RESET);
    return res.redirect(302, `/reset-password?token=${token}`);
  });

  // GET /reset-password — checks the emailed link, then hands a valid one to the
  // SPA route; a dead link goes straight to forgot-password with a notice.
  router.get('/reset-password', rateLimit(10, 'reset-page'), async (req: any, res: any, next: any) => {
    const token = String(req.query.token || '').trim();
    if (!isResetToken(token)) return res.redirect(303, EXPIRED_RESET);
    try {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      if (!(await stores.emailTokens.findResetToken(tokenHash))) return res.redirect(303, EXPIRED_RESET);
      res.setHeader('Cache-Control', 'no-store');
      return next();
    } catch (error: any) {
      // The SPA form still works; its POST reports a bad token.
      log.error('reset-password page error', { error: error.message });
      return next();
    }
  });

  // Static page routes (serve HTML files without .html extension)
  router.get('/privacy', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'privacy.html')));
  router.get('/privacy-previous', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'privacy-previous.html')));
  router.get('/privacy-2026-11-18', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'privacy-2026-11-18.html')));
  // Support page: the App Store Support URL. Public, readable without signing in.
  router.get('/support', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'support.html')));
  router.get('/terms', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'terms.html')));
  router.get('/dmca', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'dmca.html')));
  // Account deletion instructions for the App Store and Google Play. Public: readable without signing in.
  router.get('/delete-account', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'delete-account.html')));
  router.get('/security-whitepaper', (req: any, res: any) => res.sendFile(path.join(config.PUBLIC_DIR, 'security-whitepaper.html')));

  // Target of the "Sign up / sign in with Discord" button in the Discord server. A signed-out visitor goes straight
  // to the start route, which keeps all the state and PKCE handling, so the SPA bundle is never downloaded just to
  // redirect. Anyone else falls through to the SPA page: a visitor with a session cookie sees "already signed in",
  // and while Discord is off the page explains it. The ?ref= source is forwarded as the SPA page did.
  router.get('/discord/signin', rateLimit(30, 'discord-signin'), (req: any, res: any, next: any) => {
    const cookies = parseCookies(req.headers.cookie);
    if (!isProviderEnabled('discord', config) || cookies[config.USER_SESSION_COOKIE] || cookies.festival_user_session) {
      return next();
    }
    const params = new URLSearchParams({ intent: 'login', platform: 'web' });
    const ref = signupRef.parse(req.query.ref);
    if (ref) params.set('ref', ref);
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, `/api/v1/auth/oauth/discord/start?${params}`);
  });

  // The meeting-point text message links /festival/<id>, which the SPA has no route for.
  router.get('/festival/:id', (req: any, res: any) => {
    const id = String(req.params.id || '');
    return res.redirect(302, LINKED_ID_RE.test(id) ? `/?festival=${encodeURIComponent(id)}` : '/');
  });

  // SPA fallback - serve index.html for non-API, non-static routes.
  // Prefer React dist/index.html when the Vite build exists; fall back
  // to legacy public/index.html otherwise.
  router.get('/{*splat}', (req: any, res: any, next: any) => {
    if (req.path.startsWith('/uploads/')) {
      return res.status(404).end();
    }
    // A missing asset (robots.txt, a stale hashed chunk) must not come back as a 200 HTML shell.
    if (STATIC_ASSET_PATH.test(req.path)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(404).send('Not found');
    }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(spaIndex, (err: any) => {
      if (err && !res.headersSent) next(err);
    });
  });

  return router;
}
