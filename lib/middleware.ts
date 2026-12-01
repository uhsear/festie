/**
 * Express middleware configuration — security headers, CORS, body parsing,
 * static files, request tracking, rate limiting, idempotency, audit.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import compression from 'compression';
import helmet from 'helmet';
import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';
import type { ServerResponse } from 'http';
import type { Redis } from 'ioredis';

import { createTracingMiddleware } from './tracing.js';
import { mountSwaggerUI } from './swagger-ui-setup.js';
import { mountTiles } from './tiles.js';
import { default as createAuditMiddleware } from './audit-middleware.js';
import { recordRecentRequest } from './recent-requests.js';
import { redactInviteCodePath } from './helpers/sanitize.js';
import { sentry } from './sentry.js';
import { runWithRequestContext } from './logger.js';
import type { AppConfig } from './config.js';
import type { AppContext } from './types/app-context.js';

/**
 * Idempotency-Key middleware: caches the JSON response per
 * `${userId||ip}:${method}:${path}:${key}` and replays it for a repeat of the same key within `ttl`. The user id comes
 * from `resolveUserId` (the session), because this runs before any route's
 * userAuth sets req.user; the IP comes from `clientIp` (getRequestIp in the
 * mount), never a forgeable req.ip. A 5xx is never cached, so a retry of a
 * passing server error re-executes.
 *
 * The cache slot is RESERVED synchronously, before next(). That reservation is
 * the whole point: the response body is only known at res.json time — i.e. after
 * the handler's mutation has already run — so without it, a retry arriving while
 * the first request is still in flight sees an empty cache and re-executes the
 * mutation (double-write). A concurrent duplicate now finds the pending
 * reservation, awaits the first request's outcome, and replays its response.
 *
 * With a Redis client, completed responses are also stored there for `ttl`, so
 * a retry that lands after a restart or on another process replays instead of
 * re-executing. Redis errors fall back to the in-process cache. The in-flight
 * reservation stays per-process.
 */
/** The request and response members the idempotency middleware reads, so it runs on a bare double. */
type IdempotencyRequest = Pick<Request, 'method' | 'headers'> & Partial<Pick<Request, 'ip' | 'baseUrl' | 'path'>>;
type IdempotencyResponse = Pick<Response, 'json' | 'statusCode' | 'on' | 'setHeader' | 'status'>;

/** A finished response, kept for replay. */
interface IdempotencyRecord {
  pending?: false;
  status: number;
  body: unknown;
  ts: number;
}

/** A request still running: duplicates wait on `settled`, which resolves to its record or null. */
interface IdempotencyReservation {
  pending: true;
  ts: number;
  settled: Promise<IdempotencyRecord | null>;
}

function createIdempotencyMiddleware({
  ttl,
  maxEntries,
  resolveUserId,
  clientIp = (req: IdempotencyRequest) => req.ip as string,
  redis = null,
}: {
  ttl: number;
  maxEntries: number;
  redis?: Redis | null;
  resolveUserId?: (req: IdempotencyRequest) => Promise<string | null>;
  clientIp?: (req: IdempotencyRequest) => string;
}) {
  const cache = new Map<string, IdempotencyRecord | IdempotencyReservation>();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (now - entry.ts > ttl) cache.delete(key);
    }
  }, 60_000);
  timer.unref();

  function middleware(req: IdempotencyRequest, looseRes: Partial<IdempotencyResponse>, next: NextFunction) {
    const res = looseRes as IdempotencyResponse;
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    // Auth responses carry session and refresh tokens; never store them for replay.
    if (`${req.baseUrl ?? ''}${req.path ?? ''}`.toLowerCase().startsWith('/api/v1/auth')) return next();
    const key = req.headers['idempotency-key'];
    if (!key || typeof key !== 'string' || key.length > 128) return next();
    if (!resolveUserId) return handle(clientIp(req));
    // A resolver failure falls back to the IP; the route's own auth answers 401.
    return Promise.resolve()
      .then(() => resolveUserId(req))
      .catch(() => null)
      .then((userId) => handle(userId || clientIp(req)));

    // Runs synchronously from here on, so check-then-reserve stays atomic.
    function handle(principal: string) {
      const cacheKey = `${principal}:${req.method}:${req.baseUrl ?? ''}${req.path ?? ''}:${key}`;

      const run = () => {
        // Reserve the slot synchronously, before next(): a concurrent duplicate
        // that arrives while this request's handler is still running finds a
        // pending reservation and waits on `settled` instead of re-executing.
        let resolveSettled: (v: IdempotencyRecord | null) => void;
        const settled = new Promise<IdempotencyRecord | null>((r) => {
          resolveSettled = r;
        });
        const reservation: IdempotencyReservation = { pending: true, ts: Date.now(), settled };
        cache.set(cacheKey, reservation);

        let done = false;
        const release = (value: IdempotencyRecord | null) => {
          if (done) return;
          done = true;
          resolveSettled(value);
        };

        const originalJson = res.json.bind(res);
        res.json = (body: unknown) => {
          if (res.statusCode >= 500) {
            if (cache.get(cacheKey) === reservation) cache.delete(cacheKey);
            release(null);
            return originalJson(body);
          }
          if (cache.size >= maxEntries) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey) cache.delete(oldestKey);
          }
          const record: IdempotencyRecord = { status: res.statusCode, body, ts: Date.now() };
          cache.set(cacheKey, record);
          redis?.set(`idem:${cacheKey}`, JSON.stringify(record), 'PX', ttl).catch(() => {});
          release(record);
          return originalJson(body);
        };

        // The handler ended without producing a JSON body (client disconnect or
        // error mid-flight): drop the reservation so it neither blocks a later
        // retry nor leaves a waiter hanging past the request-timeout backstop.
        const onEnd = () => {
          if (done) return;
          if (cache.get(cacheKey) === reservation) cache.delete(cacheKey);
          release(null);
        };
        res.on('finish', onEnd);
        res.on('close', onEnd);

        if (!redis) return next();
        // Look for a response stored by an earlier process; the reservation
        // above already holds concurrent duplicates while this round trip runs.
        redis
          .get(`idem:${cacheKey}`)
          .catch(() => null)
          .then((raw) => {
            let stored: IdempotencyRecord | null = null;
            try {
              stored = raw ? JSON.parse(raw) : null;
            } catch {
              // A corrupt stored value is a cache miss: run the handler.
            }
            if (!stored || typeof stored.status !== 'number') return next();
            cache.set(cacheKey, stored);
            release(stored);
            res.setHeader('X-Idempotency-Replayed', 'true');
            return res.status(stored.status).json(stored.body);
          });
      };

      let cached = cache.get(cacheKey);
      if (cached && !cached.pending && Date.now() - cached.ts > ttl) {
        cache.delete(cacheKey);
        cached = undefined;
      }
      if (!cached) return run();

      // Re-insert so cap eviction drops the least recently used entry.
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);

      // Completed response already cached -> replay synchronously.
      if (!cached.pending) {
        res.setHeader('X-Idempotency-Replayed', 'true');
        return res.status(cached.status).json(cached.body);
      }

      // A same-key request is still in flight -> wait for its outcome, then
      // replay it. If it ended without a response, this request executes now.
      cached.settled.then((value) => {
        if (value) {
          res.setHeader('X-Idempotency-Replayed', 'true');
          return res.status(value.status).json(value.body);
        }
        return run();
      });
    }
  }

  return { middleware, cache, timer };
}

/** True when any string, or object key, in a parsed JSON body holds U+0000, which Postgres text columns cannot store. */
function bodyHasNul(body: unknown): boolean {
  const pending: unknown[] = [body];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string') {
      if (value.includes('\u0000')) return true;
    } else if (Array.isArray(value)) {
      // A spread would pass every element as an argument and overflow the stack on a large array.
      for (const item of value) pending.push(item);
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (key.includes('\u0000')) return true;
        pending.push(child);
      }
    }
  }
  return false;
}

/**
 * Configure all Express middleware on the app instance.
 * @returns {{ inFlightRequests: { count: number } }} References needed by shutdown
 */
function configureMiddleware(app: Application, ctx: AppContext) {
  const config: AppConfig = ctx.config;
  // The factory defaults every argument; the context type declares them required.
  const rateLimit = ctx.rateLimit as (max?: number, key?: string, opts?: { anonIpCap?: boolean }) => RequestHandler;
  const {
    express,
    log,
    state,
    contentSecurityPolicy,
    enforceAllowedOrigin,
    avatarDirPath,
    isAllowedOrigin,
    setNoStore,
    getRequestIp,
    validateUserSession,
    resolveRequestToken,
    authRateLimit,
    loginIpRateLimit,
    sendError,
    ErrorCodes,
    generateOpenAPISpec,
    stores,
  } = ctx;

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  // Sentry tracing adds per-layer finish/close listeners on top of ours; raise the cap so Node's MaxListenersExceededWarning stays quiet.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setMaxListeners(20);
    next();
  });

  // ── Sentry per-request isolation scope ──────────────────────────────────
  // Mounted FIRST so its wrapped next() covers every middleware, route, and
  // the error handler that follow (see lib/sentry.ts requestScope() for why
  // this is needed instead of Sentry's normal auto-instrumentation).
  app.use(sentry.requestScope());

  // ── Compression ───────────────────────────────────────────────────────
  app.use(
    compression({
      level: 6,
      threshold: 1024,
      filter(req: Request, res: Response) {
        const contentType = res.getHeader('content-type') || '';
        if (/image\/(webp|png|jpeg|gif)/.test(contentType as string)) return false;
        return compression.filter(req, res);
      },
    }),
  );

  // ── Helmet ────────────────────────────────────────────────────────────
  // Helmet's built-in CSP is disabled because we use a custom CSP built by
  // buildContentSecurityPolicy() in lib/app-context.js — it needs runtime
  // values (nonce hashes, PUBLIC_ORIGIN) that Helmet's static config can't
  // provide. The custom CSP is applied in the middleware block below.
  app.use(
    helmet({
      // CSP is set manually via buildContentSecurityPolicy() below; Helmet's default is disabled so it doesn't double-write
      contentSecurityPolicy: false,
      // COEP disabled to allow cross-origin image/CDN embeds (Spotify, FCM, avatars). Revisit with 'credentialless' mode if isolation needed.
      crossOriginEmbedderPolicy: false,
      // Cross-origin isolation (safe defaults; avatars/Spotify/FCM are either same-origin or loaded as images/iframes, not fetched credentialed)
      // Google and Apple sign-in popups need window.opener back to Festie, so allow popups only when one is
      // enabled at boot. Embedding stays blocked by frame-ancestors 'none'.
      crossOriginOpenerPolicy: {
        policy: config.OAUTH_GOOGLE_ENABLED || config.OAUTH_APPLE_WEB_ENABLED ? 'same-origin-allow-popups' : 'same-origin',
      },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      originAgentCluster: true,
      // Google's sign-in button reads the page origin from the Referer and returns 400 ("origin is not
      // allowed") without one. strict-origin sends only the origin, never the path, so a
      // /reset-password?token=... URL never leaks in Referer. no-referrer breaks the button.
      referrerPolicy: { policy: config.OAUTH_GOOGLE_ENABLED ? 'strict-origin' : 'no-referrer' },
      frameguard: { action: 'deny' },
      dnsPrefetchControl: { allow: false },
      hsts: config.PUBLIC_ORIGIN.startsWith('https://')
        ? { maxAge: 63072000, includeSubDomains: true, preload: true }
        : false,
    }),
  );

  // ── Request ID ────────────────────────────────────────────────────────
  app.use((req: Request, res: Response, next: NextFunction) => {
    req.id = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });

  // ── Distributed tracing ───────────────────────────────────────────────
  app.use(createTracingMiddleware());

  // ── Request context for log lines (reqId/traceId via AsyncLocalStorage) ──
  app.use((req: Request, _res: Response, next: NextFunction) => runWithRequestContext({ reqId: req.id, traceId: req.traceId }, next));

  // ── CSP + security headers ────────────────────────────────────────────
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Security-Policy', contentSecurityPolicy);
    // Report-To header defines the reporting group referenced by CSP report-to directive.
    // Forward-compat: browsers that support Reporting API v1 use this; older ones fall back to report-uri.
    res.setHeader(
      'Report-To',
      JSON.stringify({ group: 'csp-endpoint', max_age: 86400, endpoints: [{ url: '/api/csp-report' }] }),
    );
    res.setHeader(
      'Permissions-Policy',
      'accelerometer=(), autoplay=(self), camera=(), display-capture=(), encrypted-media=(self "https://open.spotify.com"), fullscreen=(self), geolocation=(self), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(self), screen-wake-lock=(self), sync-xhr=(), usb=(), xr-spatial-tracking=()',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    next();
  });

  // Basemap archives are public, credential-free files. The phone map reads them
  // from an opaque origin, and WebKit preflights its Range reads; the CORS gate
  // below refuses any preflight from an unlisted origin, so answer it here.
  app.use('/uploads/basemaps', (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'OPTIONS') return next();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.setHeader('Access-Control-Max-Age', '86400');
    return res.status(204).end();
  });

  // ── Self-hosted PMTiles (TILES_DIR) ───────────────────────────────────
  // Off (404) until TILES_DIR is set. It answers its own CORS (own origins only), so it sits before the generic CORS block.
  mountTiles(app, { config, isAllowedOrigin, sendError, ErrorCodes });

  // ── CORS ──────────────────────────────────────────────────────────────
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (!origin) return next();
    const isAllowed =
      isAllowedOrigin(origin, req.get('host')) || config.MOBILE_ORIGINS.some((mo) => origin === mo);
    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Festival-Planner-Request, X-User-Token, X-Admin-Token, Idempotency-Key',
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '86400');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      if (!isAllowed) {
        return res.status(403).end();
      }
      return res.status(204).end();
    }
    return next();
  });

  // ── CSRF origin enforcement ───────────────────────────────────────────
  app.use(enforceAllowedOrigin);

  // ── JSON body parser ──────────────────────────────────────────────────
  app.use((req: Request, res: Response, next: NextFunction) => {
    express.json({ limit: config.JSON_LIMIT, strict: true })(req, res, (err?: Error & { type?: string }) => {
      if (err) {
        if (err.type === 'entity.parse.failed') {
          return sendError(res, 400, 'Invalid JSON in request body', ErrorCodes.INVALID_INPUT);
        }
        if (err.type === 'entity.too.large') {
          return sendError(res, 413, 'Request body too large', ErrorCodes.INVALID_INPUT);
        }
        return next(err);
      }
      next();
    });
  });

  // ── Avatar static files ───────────────────────────────────────────────
  app.use(
    '/uploads/avatars',
    express.static(avatarDirPath(), {
      immutable: true,
      maxAge: '365d',
      fallthrough: true,
      setHeaders(res: ServerResponse, filePath: string) {
        if (filePath.endsWith('.webp')) res.setHeader('Content-Type', 'image/webp');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; img-src 'self'; style-src 'none'; script-src 'none'",
        );
      },
    }),
  );

  // ── Site-plan static files ────────────────────────────────────────────
  // Uploaded site-plan images (routes/admin-siteplan.ts). Same caching and CSP as
  // avatars, plus cross-origin access: the mobile map WebView loads them from
  // another origin, and Helmet sets CORP same-origin on everything else.
  app.use(
    '/uploads/siteplans',
    express.static(path.join(config.PUBLIC_DIR, 'uploads', 'siteplans'), {
      immutable: true,
      maxAge: '365d',
      fallthrough: true,
      setHeaders(res: ServerResponse, filePath: string) {
        if (!filePath.endsWith('.webp')) return;
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; img-src 'self'; style-src 'none'; script-src 'none'",
        );
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    }),
  );

  // ── Offline basemap static files (Phase 3B) ───────────────────────────
  // Per-festival PMTiles vector basemaps for the offline map. Mirrors the avatar
  // static handler: immutable long-cache (a festival's archive is content-stable;
  // a re-extract gets a new filename), nosniff, and a locked-down CSP. The
  // PMTiles JS client byte-range fetches the archive, so Range support matters —
  // express.static sets `Accept-Ranges: bytes` and honours `Range` requests for
  // these files automatically. ADDITIVE: festivals with no offline basemap never
  // touch this path and render the unchanged online OSM raster.
  const basemapsDir = path.join(config.PUBLIC_DIR, 'uploads', 'basemaps');
  app.use(
    '/uploads/basemaps',
    express.static(basemapsDir, {
      immutable: true,
      maxAge: '365d',
      fallthrough: true,
      // Only ever serve .pmtiles archives from here; anything else 404s into the
      // SPA catch-all (which already rejects /uploads/* with a 404).
      setHeaders(res: ServerResponse, filePath: string) {
        if (!filePath.endsWith('.pmtiles')) return;
        // PMTiles is an application/octet-stream container; the client reads it by
        // byte range, not by content type, but set an explicit type + nosniff.
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Accept-Ranges', 'bytes');
        // no-transform stops Cloudflare re-compressing the (already compressed)
        // archive. A re-encoded body drops Content-Length and changes the byte
        // count, which the app's download check compares against.
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable, no-transform');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        // The archive is map geometry only — no script/style/frame surface.
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; img-src 'self'; style-src 'none'; script-src 'none'",
        );
        // Permit cross-origin range reads from the app's own WebView/SPA map.
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Range');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
      },
    }),
  );

  // ── Liveness probe ────────────────────────────────────────────────────
  app.get('/health/live', (req: Request, res: Response) => {
    res.status(200).json({ status: 'alive', uptime: process.uptime() });
  });

  // ── OpenAPI spec + Swagger UI (dev/staging only) ─────────────────────
  if (config.NODE_ENV !== 'production') {
    app.get('/api/docs/openapi.json', (req: Request, res: Response) => {
      res.json(generateOpenAPISpec(config));
    });
    mountSwaggerUI(app, config);
  }

  // ── Service worker (no-cache) ─────────────────────────────────────────
  // Serve the Workbox-generated SW from the React dist/ build.
  const webDist = config.WEB_DIST;
  const _reactSwPath = path.join(webDist, 'sw.js');
  app.get('/sw.js', (req: Request, res: Response) => {
    setNoStore(res);
    res.sendFile(_reactSwPath, (err?: Error) => {
      if (err && !res.headersSent) {
        res.status(404).json({
          ok: false,
          code: 'NOT_FOUND',
          message: 'Service worker not found — run pnpm build in packages/web/',
        });
      }
    });
  });
  const _reactManifestPath = path.join(webDist, 'manifest.webmanifest');
  app.get('/manifest.json', (req: Request, res: Response, next: NextFunction) => {
    res.sendFile(_reactManifestPath, (err?: Error) => {
      if (err && !res.headersSent) next(err);
    });
  });

  // ── React SPA (packages/web/dist) ─────────────────────────────────────
  // Serve the Vite build output. Hashed filenames (e.g. index-DG3A0cK-.js)
  // get immutable caching. Falls through to public/ for static assets
  // (icons, legal pages, screenshots, etc.).
  const reactDistDir = webDist;
  if (fs.existsSync(reactDistDir)) {
    // Source maps are uploaded to Sentry, never served. Refuse them here so a map left in dist/
    // (the deploy build writes them briefly) is neither public nor cached by the edge for a year.
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (/\.map$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      next();
    });
    app.use(
      express.static(reactDistDir, {
        maxAge: '7d',
        dotfiles: 'deny',
        index: false, // SPA catch-all in routes/pages.js handles /
        setHeaders(res: ServerResponse, filePath: string) {
          if (filePath.endsWith('.html')) setNoStore(res);
          // Vite hashed assets are safe to cache immutably
          if (/\.[0-9a-f]{8,}\.(js|css)$/i.test(filePath) || /assets\//.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    log.info('react frontend active', { reactDistDir });
  }

  // ── /.well-known ───────────────────────────────────────────────────────
  // Must be mounted explicitly and BEFORE the public/ static below: that
  // handler uses `dotfiles: 'deny'`, which would otherwise 404 the entire
  // `.well-known` dot-directory into the SPA catch-all — breaking both
  // security.txt (RFC 9116). assetlinks.json and apple-app-site-association
  // come from routes/deep-links.ts, so no static copy may shadow them.
  // Scoped to this dir only, so no other dotfiles are exposed.
  app.use(
    '/.well-known',
    express.static(path.join(config.PUBLIC_DIR, '.well-known'), {
      maxAge: '1d',
      dotfiles: 'allow',
    }),
  );

  // ── Static assets (public/) ────────────────────────────────────────────
  // Serves static assets that live outside the React build: icons,
  // screenshots, legal pages (privacy, terms, security-whitepaper),
  // firebase-messaging-sw.js, robots.txt, sitemap.xml, etc.
  app.use(
    express.static(config.PUBLIC_DIR, {
      maxAge: '7d',
      dotfiles: 'deny',
      index: false, // SPA catch-all serves React index.html for /
      setHeaders(res: ServerResponse, filePath: string) {
        if (filePath.endsWith('.html')) setNoStore(res);
        if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        }
        if (filePath.endsWith('.png') || filePath.endsWith('.svg')) {
          res.setHeader('Cache-Control', 'public, max-age=604800');
        }
      },
    }),
  );

  // ── Request timeout ───────────────────────────────────────────────────
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const timeout = setTimeout(() => {
      if (!res.headersSent) {
        log.warn('request timeout', { method: req.method, path: redactInviteCodePath(req.path), reqId: req.id });
        sendError(res, 408, 'Request timeout', ErrorCodes.INTERNAL_ERROR);
      }
    }, config.REQUEST_TIMEOUT_MS);
    timeout.unref();
    res.on('finish', () => clearTimeout(timeout));
    res.on('close', () => clearTimeout(timeout));
    next();
  });

  // ── API version header ────────────────────────────────────────────────
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-API-Version', config.API_VERSION);
    next();
  });

  // ── API request metrics ───────────────────────────────────────────────
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    let recorded = false;
    function recordMetrics() {
      if (recorded) return;
      recorded = true;
      const duration = Date.now() - start;
      const meta: Record<string, unknown> = {
        method: req.method,
        // An invite code in the path is a live credential; keep it out of the log.
        path: redactInviteCodePath((req.originalUrl || req.path || '').split('?')[0]!),
        status: res.statusCode,
        ms: duration,
        ip: getRequestIp(req),
        reqId: req.id,
        traceId: req.traceId,
      };
      if (req.user?.userId) meta.userId = req.user.userId;
      if (res.statusCode >= 400 && res.locals?.errorInfo) {
        meta.errorCode = res.locals.errorInfo.code;
        meta.errorMessage = res.locals.errorInfo.message;
      }
      if (res.statusCode >= 500) log.error('request', meta);
      else if (res.statusCode >= 400) log.warn('request', meta);
      else log.info('request', meta);

      state.metrics.totalRequests += 1;
      state.metrics.totalDuration += duration;
      state.metrics.requestCount += 1;
      if (res.statusCode >= 400) state.metrics.totalErrors += 1;
      const bucket = `${Math.floor(res.statusCode / 100)}xx`;
      state.metrics.statusCodes[bucket] = (state.metrics.statusCodes[bucket] || 0) + 1;
      recordRecentRequest(state.metrics, res.statusCode);

      const routePath = req.route?.path || req.path?.replace(/\/[a-zA-Z0-9_-]{10,}(?=\/|$)/g, '/:id') || 'unknown';
      const endpointKey = `${req.method} ${routePath}`;
      if (!state.metrics.endpointLatency) state.metrics.endpointLatency = {};
      const ep =
        state.metrics.endpointLatency[endpointKey] ||
        (state.metrics.endpointLatency[endpointKey] = { count: 0, totalMs: 0, maxMs: 0 });
      ep.count += 1;
      ep.totalMs += duration;
      if (duration > ep.maxMs) ep.maxMs = duration;
    }
    res.on('finish', recordMetrics);
    res.on('close', () => {
      if (!recorded) {
        state.metrics.totalRequests += 1;
        state.metrics.totalErrors += 1;
      }
    });
    next();
  });

  // ── Rate limiting ─────────────────────────────────────────────────────
  // The web-vitals beacon has its own scoped limiter (routes/client-metrics.ts); keep it out of the shared bucket so it cannot starve crew calls.
  const globalLimiter = rateLimit();
  app.use('/api', (req: Request, res: Response, next: NextFunction) =>
    req.method === 'POST' && req.path === '/v1/metrics/web-vitals' ? next() : globalLimiter(req, res, next));

  // Login keeps its per-(IP, username) route bucket (routes/auth.ts) and gets a looser per-IP cap here.
  app.use('/api/v1/auth/login', loginIpRateLimit);
  app.use('/api/v1/auth/register', authRateLimit);

  // ── NUL bytes ─────────────────────────────────────────────────────────
  // Postgres rejects U+0000 in text (22021), which would surface as a retryable 500 on any route
  // that stores or looks up the value. Refuse it once here instead of in each route. The raw
  // `%00` check covers path params and the query string. The body walk is bounded by JSON_LIMIT.
  // It runs after the metrics and global rate limit, so a rejected request is logged, counted and limited.
  // Multipart upload routes read only `req.file`, never text fields, so nothing else needs the guard.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (/%00/.test(req.originalUrl) || bodyHasNul(req.body)) {
      return sendError(res, 400, 'Input contains a null character. Remove it and try again.', ErrorCodes.INVALID_INPUT);
    }
    next();
    return undefined;
  });

  // L7: extend the strict Redis-backed (cluster-accurate) auth limiter across
  // the full credential surface, not just login/register.
  app.use('/api/v1/auth/refresh-token', authRateLimit);
  app.use('/api/v1/auth/forgot-password', authRateLimit);
  app.use('/api/v1/auth/reset-password', authRateLimit);
  app.use('/api/v1/profiles', rateLimit(config.PROFILE_RATE_LIMIT_MAX, 'profiles', { anonIpCap: false }));
  // Writes only: opening a crew screen fires ~10 parallel GETs, which would burn the
  // whole budget and 429 the SOS / crew writes. Reads stay under the global limit above.
  const crewWriteLimit = rateLimit(config.OVERLAP_RATE_LIMIT_MAX, 'crews', { anonIpCap: false });
  app.use('/api/v1/crews', (req: Request, res: Response, next: NextFunction) =>
    req.method === 'GET' || req.method === 'HEAD' ? next() : crewWriteLimit(req, res, next),
  );

  // ── Idempotency key middleware ────────────────────────────────────────
  // Keyed by the session's user id when the request carries one, so two people
  // behind one NAT never share a slot. Test harnesses without session helpers
  // key by IP only.
  const resolveUserId =
    validateUserSession && resolveRequestToken
      ? async (req: IdempotencyRequest) =>
          (await validateUserSession(resolveRequestToken(req, 'x-user-token', config.USER_SESSION_COOKIE).token))
            ?.userId ?? null
      : undefined;
  const { middleware: idempotencyMiddleware, timer: _idempotencyCleanup } = createIdempotencyMiddleware({
    ttl: config.IDEMPOTENCY_TTL,
    maxEntries: config.IDEMPOTENCY_MAX_ENTRIES,
    resolveUserId,
    clientIp: getRequestIp,
    redis: ctx.redis,
  });
  state.timers.push(_idempotencyCleanup);
  app.use('/api/v1', idempotencyMiddleware);

  // ── In-flight request tracking ────────────────────────────────────────
  const inFlightRequests = { count: 0 };
  app.use((req: Request, res: Response, next: NextFunction) => {
    inFlightRequests.count += 1;
    // Guard against double-decrement: both 'finish' and 'close' can fire for
    // the same response, so only the first one counts (mirrors the `recorded`
    // guard in the metrics block above).
    let done = false;
    const decrement = () => {
      if (done) return;
      done = true;
      if (--inFlightRequests.count < 0) inFlightRequests.count = 0;
    };
    res.on('finish', decrement);
    res.on('close', decrement);
    next();
  });

  // ── Audit middleware ──────────────────────────────────────────────────
  app.use('/api', createAuditMiddleware({ stores, log, getRequestIp }));

  return { inFlightRequests };
}

export { configureMiddleware, createIdempotencyMiddleware };
