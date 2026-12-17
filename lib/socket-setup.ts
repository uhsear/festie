/**
 * Socket.IO server creation, Redis adapter, notification service, event emitter.
 */
import http from 'http';
import type { IncomingMessage } from 'http';
import { Server } from 'socket.io';
import type { Application } from 'express';
import type { Redis } from 'ioredis';

import type { AppConfig } from './config.js';
import type { createLogger } from './logger.js';
import type { RealtimeSocket } from './presence.js';
import type { AppContext } from './types/app-context.js';
import { createNotificationService } from './notifications/index.js';
import { createSocketEmitter } from './emitter.js';
import type { EmitterStores } from './emitter.js';
import { createAdapter } from '@socket.io/redis-adapter';
import { duplicateClient } from './redis.js';

// Pub/sub ignores the Redis db index, so environments sharing a server need distinct keys. Db 0 keeps the legacy key.
function socketAdapterKey(db?: number): string {
  return db ? `fp-sio-db${db}` : 'fp-sio';
}

/** The slice of the app context that Socket.IO setup reads. */
interface SocketSetupContext {
  config: AppConfig;
  log: ReturnType<typeof createLogger>;
  redis: Redis | null;
  stores: EmitterStores;
  getSocketRequestIp: (req: IncomingMessage) => string;
  isAllowedOrigin: (origin: string | undefined, host: string | undefined) => boolean;
  consumeSocketConnectRateLimitAsync: (ip: string) => Promise<boolean>;
  buildAvatarUrl: (user: unknown) => string | null;
  validateUserSession: (token: string) => Promise<unknown>;
  promMetrics: unknown;
}

/**
 * Create HTTP server, configure Socket.IO with Redis adapter, init push notifications.
 */
// AppContext is accepted too: its index signature types every key `any`, so the cast below only narrows.
function configureSocketIO(app: Application, ctx: SocketSetupContext | AppContext) {
  const {
    config, log, redis, stores,
    getSocketRequestIp, isAllowedOrigin,
    consumeSocketConnectRateLimitAsync,
    buildAvatarUrl,
    validateUserSession,
    promMetrics,
  } = ctx as SocketSetupContext;

  const server = http.createServer(app);
  server.keepAliveTimeout = config.SOCKET_KEEPALIVE_TIMEOUT;
  server.headersTimeout = config.SOCKET_HEADERS_TIMEOUT;
  const io = new Server(server, {
    transports: ['websocket'],
    pingTimeout: config.SOCKET_PING_TIMEOUT,
    pingInterval: config.SOCKET_PING_INTERVAL,
    maxHttpBufferSize: config.SOCKET_MAX_HTTP_BUFFER,
    cors: {
      origin: [...(config.ALLOWED_ORIGINS || [])],
      methods: ['GET', 'POST'],
      credentials: true,
    },
    allowRequest: async (req, callback) => {
      // getSocketRequestIp, NOT getRawRequestIp: behind the Cloudflare Tunnel the
      // raw socket peer is 127.0.0.1 for every user, which collapsed this per-IP
      // limiter into a single shared bucket and capped the WHOLE app at
      // SOCKET_CONNECT_RATE_LIMIT new websockets per window (300/60s by default).
      const ip = getSocketRequestIp(req);
      const withinLimit = await consumeSocketConnectRateLimitAsync(ip);
      if (!withinLimit) {
        callback('Connection rate limit exceeded', false);
        return;
      }
      let url: URL;
      try {
        url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      } catch {
        callback('Invalid request URL', false);
        return;
      }
      const queryToken = url.searchParams.get('token');
      const authHeader = req.headers.authorization;
      // A token in the URL or header skips the Origin check (native clients). The
      // token itself is validated in the io.use middleware below, because a
      // websocket-transport rejection here reaches the client as a bare
      // "websocket error" with no status it can act on.
      const hasMobileAuth = (queryToken && /^[a-f0-9]{32,128}$/i.test(queryToken))
        || (typeof authHeader === 'string' && /^Bearer [a-f0-9]{32,128}$/i.test(authHeader));
      if (hasMobileAuth) {
        callback(null, true);
        return;
      }
      const allowed = isAllowedOrigin(req.headers.origin, req.headers.host);
      if (!allowed) {
        callback('Origin not allowed', false);
        return;
      }
      callback(null, true);
    },
  });

  // Handshake token check. Runs after the upgrade so a rejection carries
  // data.status (401 = bad token, client refreshes once; 503 = lookup failed,
  // client keeps its normal reconnect backoff). Fails closed on lookup errors.
  io.use(async (socket, next) => {
    const { auth, query, headers } = socket.handshake;
    const bearer = typeof headers?.authorization === 'string' && headers.authorization.startsWith('Bearer ')
      ? headers.authorization.slice(7).trim()
      : undefined;
    const rawToken = [auth?.token, query?.token, bearer].find((t) => typeof t === 'string' && t.trim());
    if (!rawToken) return next();
    const reject = (message: string, status: number) =>
      next(Object.assign(new Error(message), { data: { status } }));
    if (!/^[a-f0-9]{32,128}$/i.test(rawToken.trim())) return reject('Invalid session token', 401);
    try {
      const session = await validateUserSession(rawToken.trim());
      if (!session) return reject('Invalid session token', 401);
    } catch (err) {
      log.warn('socket:session-check-failed', { error: (err as Error).message });
      return reject('Session check unavailable', 503);
    }
    next();
  });

  // Attach Redis adapter for multi-instance Socket.IO broadcasting
  if (redis) {
    try {
      // BOTH sides must be duplicates. Passing the main client as pubClient —
      // which this did until 2026-08-22 — routes every outbound broadcast through
      // a connection with enableOfflineQueue:false, and the adapter drops the
      // publish promise on the floor (redis-adapter index.js:473 and ~10 sibling
      // call sites: `this.pubClient.publish(channel, msg)`, no callback, no
      // .catch). So the first presence:update / pick:set / location:peer-update
      // emitted during ANY Redis blip rejects instantly with "Stream isn't
      // writeable...", goes unhandled, and this app turns an unhandled rejection
      // into a shutdown — the new worker then broadcasts and dies the same way.
      //
      // That needed only a Redis restart under traffic, not a deploy, which made
      // it strictly worse than the boot-time bug that caused the 2026-08-19
      // outage. It stayed invisible because Redis had not restarted under load
      // since the adapter was attached.
      //
      // The publish connection gets a REAL error logger rather than
      // duplicateClient's default swallow: it carries all outbound broadcast
      // traffic, so silent failure there is indistinguishable from silence.
      const pubClient = duplicateClient(redis, (err: Error & { code?: string }) => {
        log.warn('socket.io redis pub client error', { error: err?.message, code: err?.code });
      });
      const subClient = duplicateClient(redis);
      io.adapter(createAdapter(pubClient, subClient, { key: socketAdapterKey(redis.options.db) }));
      log.info('socket.io redis adapter attached');
    } catch (err) {
      log.warn('socket.io redis adapter failed, using in-memory', { error: (err as Error).message });
    }
  }

  // Initialize push notification service (no-op if FIREBASE_CREDENTIALS_PATH is unset)
  const notificationService = createNotificationService({ stores, config, log, io, promMetrics });

  // Centralized event emitter for Socket.IO + push notifications
  const emitter = createSocketEmitter({
    io, log, notificationService, buildAvatarUrl, stores, config,
  });

  // Post-connection auth timeout: sockets must authenticate (join a festival
  // room) within 5 seconds or get disconnected. This prevents unauthenticated
  // sockets from lingering and consuming server resources.
  const AUTH_TIMEOUT_MS = 5_000;
  io.on('connection', (socket: RealtimeSocket) => {
    const authTimer = setTimeout(() => {
      if (!socket.authenticated) {
        log.warn('socket:auth-timeout', { socketId: socket.id, reason: 'No join:festival within 5s' });
        socket.disconnect(true);
      }
    }, AUTH_TIMEOUT_MS);
    authTimer.unref();

    socket.once('disconnect', () => clearTimeout(authTimer));
  });

  return { server, io, emitter, notificationService };
}

export { configureSocketIO, socketAdapterKey };
