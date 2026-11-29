// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * `AppContext` — the typed shape of the object returned by
 * `createAppContext()` in lib/app-context/index.ts, and `RouteDeps` — what
 * every route factory receives (the context plus the runtime-injected `io` and
 * `emitter`, attached in server.ts after Socket.IO is created).
 *
 * Design: type the HIGH-LEVERAGE keys precisely (response helpers, validators,
 * the serializers, stores) so converted route modules get real checking, and
 * leave genuinely-hard infra (`config`, presence, rate-limiter internals) as
 * narrow function signatures or `unknown` — never `any`. Expand member typing
 * per converted module as more handlers come under type.
 */

import type { Response, RequestHandler } from 'express';
import type { SocketEmitter } from '../emitter.js';
import type { z } from 'zod';
import type { Server } from 'socket.io';

import type { AppConfig } from '../config';
import type { FestivalAction, FestivalAllow, OrgAction } from '../app-context/session';
import type { ErrorCodes } from '../response';
import type { schemas } from '../schemas';
import type { Crew, Profile, User } from './contracts';
import type { PublicUser } from '../helpers';

export type { PublicUser };

/** A Zod-validation middleware factory (validate / validateParams / validateQuery). */
// `ZodType<any>` is Zod's own variance-correct way to accept any schema; the
// `any` is the output-type parameter, not a real `any` value.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ValidateFactory = (schema: z.ZodType<any>) => RequestHandler;

/** Response helpers (re-exported from lib/response). */
type SendSuccess = <T = unknown>(
  res: Response,
  data: T,
  // `meta` mirrors the runtime `sendSuccess` signature (lib/response.ts), an
  // open-ended bag of response metadata.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  meta?: Record<string, any> | null,
  config?: AppConfig | null,
) => Response;

type SendError = (
  res: Response,
  status: number,
  message: string,
  code?: string | null,
  details?: Record<string, unknown> | null,
  data?: unknown,
) => Response;

/**
 * Minimal store surface used by the currently-converted route modules. Stores
 * are loosely typed in the data layer (lib/db/stores/*); this enumerates only
 * the members the typed handlers touch and leaves the rest open via the index
 * signature. Tighten incrementally as more modules are converted.
 */
export interface Stores {
  users: {
    update(userId: string, patch: Record<string, unknown>): Promise<User | null>;
    // Other user-store methods (getByUsername, getById, …) are accessed
    // dynamically by not-yet-typed call sites.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    [k: string]: any;
  };
  crews: {
    getById(crewId: string): Promise<Crew | null>;
    getMember(crewId: string, userId: string): Promise<{ role?: string; [k: string]: unknown } | null>;
    updateHomeBase(
      crewId: string,
      args: {
        location?: string | null;
        time?: string | null;
        planB?: string | null;
      },
    ): Promise<unknown>;
    meetingPoints: {
      listByCrew(crewId: string): Promise<unknown[]>;
      countByCrew(crewId: string): Promise<number>;
      listRecentlyExpired(crewId: string): Promise<unknown[]>;
      create(data: Record<string, unknown>): Promise<unknown>;
      getById(
        id: string,
      ): Promise<{ crew_id?: string; created_by?: string; active?: boolean; [k: string]: unknown } | null>;
      update(id: string, patch: unknown): Promise<unknown>;
      deactivate(id: string): Promise<unknown>;
      setComing(mpId: string, crewId: string, userId: string, coming: boolean): Promise<unknown>;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    [k: string]: any;
  };
  organizations: {
    listForUser(
      userId: string,
    ): Promise<Array<{ id: string; role: 'owner' | 'editor' | 'viewer'; status: 'pending' | 'active' | 'suspended' }>>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    [k: string]: any;
  };
  activity: {
    log(entry: Record<string, unknown>): Promise<string>;
    getByCrew(
      crewId: string,
      opts?: { cursor?: unknown; limit?: number },
      viewerId?: string,
    ): Promise<{ items: unknown[]; nextCursor: string | null }>;
  };
  moderation: {
    blockedIds(blockerId: string): Promise<string[]>;
    hasBlocked(blockerId: string, blockedId: string): Promise<boolean>;
    blockerIds(blockedId: string): Promise<string[]>;
    listReportsSent(reporterId: string): Promise<unknown[]>;
    purgeExpiredReports(days?: number): Promise<{ closed: number; open: number }>;
    block(blockerId: string, blockedId: string): Promise<void>;
    unblock(blockerId: string, blockedId: string): Promise<void>;
    listBlocks(
      blockerId: string,
      limit?: number,
    ): Promise<Array<{ userId: string; username: string; name: string | null; createdAt: string }>>;
    createReport(input: {
      id: string;
      reporterId: string;
      reportedUserId: string;
      reporterUsername: string;
      reportedUsername: string;
      crewId: string;
      crewName: string;
      reason: string;
      details: string;
    }): Promise<{ id: string; created: boolean }>;
    listReports(opts?: {
      status?: 'open' | 'actioned' | 'dismissed' | 'all';
      cursor?: unknown;
      limit?: number;
    }): Promise<{ items: unknown[]; nextCursor: string | null }>;
    resolveReport(input: {
      id: string;
      status: 'actioned' | 'dismissed';
      note?: string | null;
      adminId: string;
    }): Promise<unknown | null>;
  };
  // Other stores (profiles, sessions, deviceTokens, notificationPrefs, …) are
  // accessed dynamically by not-yet-typed call sites. `any` (not `unknown`)
  // because those modules destructure deep methods off them; tighten as each is
  // converted.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [store: string]: any;
}

/** Fixed-window counter entry; `start` or `windowStart` holds the window's epoch ms. */
interface RateLimitEntry {
  count: number;
  start?: number;
  windowStart?: number;
  [k: string]: unknown;
}

/** In-process state bag shared through the context (lost on restart, per process). */
export interface AppState {
  userTaskQueues: Map<string, Promise<unknown>>;
  rateLimits: Map<string, RateLimitEntry>;
  routeRateLimits: Map<string, RateLimitEntry>;
  authRateLimits: Map<string, RateLimitEntry>;
  adminAuthRateLimits: Map<string, RateLimitEntry>;
  loginIpRateLimits: Map<string, RateLimitEntry>;
  socketConnectRateLimits: Map<string, RateLimitEntry>;
  socketRateLimits: Map<string, RateLimitEntry>;
  userAuthRateLimits: Map<string, RateLimitEntry>;
  onlineUsers: Map<string, Map<string, { userId: string; username: string }>>;
  sseConnections: Map<string, unknown>;
  timers: NodeJS.Timeout[];
  stores: Stores;
  metrics: {
    totalRequests: number;
    totalErrors: number;
    totalDuration: number;
    requestCount: number;
    statusCodes: Record<string, number>;
    socketConnections: number;
    socketDisconnections: number;
    socketErrors: number;
    peakConnections: number;
    startedAt: string;
  };
  // Other modules attach fields lazily (sweepsInFlight, schedulers); they narrow on use.
  [extra: string]: unknown;
}

/**
 * An Express-style auth/rate-limit middleware. Aliased to Express's own
 * `RequestHandler` so these can be passed straight to `router.get(...)` etc.
 * without the augmented-Request fields making the handler signature
 * structurally incompatible with Express's overloads.
 */
type Middleware = RequestHandler;

/**
 * The application context — dependency-injection surface for every route module
 * and middleware. Precisely-typed keys are the ones converted handlers rely on;
 * the rest of the (large) surface is intentionally left to the index signature
 * until those consumers are typed.
 */
export interface AppContext {
  // Response helpers
  sendSuccess: SendSuccess;
  sendError: SendError;
  ErrorCodes: typeof ErrorCodes;

  // Validation
  schemas: typeof schemas;
  validate: ValidateFactory;
  validateParams: ValidateFactory;
  validateQuery: ValidateFactory;

  // Auth / rate limiting middleware
  userAuth: Middleware;
  adminAuth: Middleware;
  festivalAccess: (opts: { action: FestivalAction; param?: string; allow?: FestivalAllow }) => Middleware;
  orgAccess: (opts: { action: OrgAction }) => Middleware;
  rateLimit: (
    max: number,
    key: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    opts?: { anonIpCap?: boolean; keyFromBody?: (req: any) => unknown },
  ) => Middleware;

  // Stores
  stores: Stores;

  // Serializers — the PAYOFF is the pinned RETURN types (PublicUser/Profile);
  // the inputs are loosely-typed DB/cache rows, so `any` there is honest.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  serializePublicUser: (user: any) => PublicUser;
  serializeOwnProfile: (profile: any, user?: any) => Profile;
  serializeProfileForViewer: (profile: any, viewerUserId: any, user?: any) => Partial<Profile>;
  /* eslint-enable @typescript-eslint/no-explicit-any */

  // Socket.IO injection point (the live `io` is on RouteDeps, set in server.ts)
  setIO: (io: Server) => void;

  // The remaining context surface (config, state, pool, presence, cookie/cache/
  // avatar helpers, normalizers, infra) is broad and dynamically consumed by
  // not-yet-typed call sites (server.ts, middleware, socket-setup). The catch-all
  // is `any` so those consumers keep their existing inference until they are
  // converted; never rely on `any` at a *converted* call site — narrow there.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

/** Crew push notifier (lib/notifications/crew-notify.ts). Never throws into a route. */
interface CrewNotify {
  queue(item: { crewId: string; actorId: string | null; kind: 'member' | 'poll'; text: string }): void;
  now(item: {
    crewId: string;
    actorId: string | null;
    kind: 'meeting-point';
    text: string;
    key: string;
    meetAt?: string | null;
    userIds?: string[];
  }): Promise<void>;
  toUsers(item: {
    crewId: string;
    crewName?: string;
    userIds: string[];
    text: string;
    kind: 'member' | 'poll';
    type?: 'crew_update' | 'crew_nudge';
    actorId?: string | null;
  }): Promise<void>;
  flushAll(): Promise<void>;
}

/** Poll closer (lib/poll-close.ts): shared by the manual end route and the expiry sweep. */
interface PollCloser {
  announce(
    poll: Record<string, unknown>,
    actorId: string | null,
  ): Promise<{ meetingPoint: unknown; winningSetId: string | null }>;
  sweepExpired(): Promise<number>;
}

/**
 * What route factories actually receive: the context plus the runtime-injected
 * Socket.IO server and the domain event emitter (attached in server.ts).
 */
export type RouteDeps = AppContext & {
  io: Server;
  emitter: SocketEmitter;
  crewNotify?: CrewNotify;
  pollCloser?: PollCloser;
};

/** Shape of `req.validatedParams` after `validateParams`: path params are strings. */
export type Params = Record<string, string>;

/** Shape of `req.validatedQuery` after `validateQuery`; Zod coerces some values (for example numbers). */
export type Query = Record<string, unknown>;
