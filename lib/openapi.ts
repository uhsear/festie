/**
 * OpenAPI 3.0 spec generator — produces a JSON spec from the app's route/schema definitions.
 * Served at GET /api/docs/openapi.json — dev/staging ONLY (gated
 * NODE_ENV !== 'production' in middleware.ts; the contract is intentionally not
 * exposed on the public prod API to keep the attack surface small).
 *
 * REQUEST bodies and params are DERIVED from the authoritative Zod schemas in
 * `lib/schemas.ts` via zod-openapi's `createSchema` (zod v4-native). This makes
 * the documented request contract a projection of the validator — the docs can
 * no longer silently disagree with what the server actually accepts (the prior
 * hand-written `username` bounds had drifted to minLength:2/maxLength:30 while
 * the validator enforced min1/max40).
 *
 * RESPONSE component schemas are now DERIVED from the response-shape Zod schemas
 * in `lib/responseSchemas.ts` (Phase 2) via `createSchema(..., { io: 'output' })`,
 * so the documented payloads are a projection of the same schemas that model what
 * the serializers actually emit. They are registered as components and attached
 * as the success-response bodies of the matching routes. A few placeholder
 * components with no response Zod schema yet (Day, Set, Profile, the auth token
 * envelope) remain hand-written.
 *
 * `createSchema` is synchronous, so `generateOpenAPISpec` stays a plain function
 * the request handler / Swagger mount can call on demand under tsx.
 */

import type { z } from 'zod';
import { createSchema } from 'zod-openapi';
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  adminBulkDeactivateSchema,
  festivalDepthQuery,
  lineupImportRequestSchema,
  festivalAnnouncementSchema,
  timeReleaseSendSchema,
  crewDaysSchema,
  meetingPointComingSchema,
} from './schemas';
import { discordCallbackQuerySchema, discordLinkTicketSchema, discordRedeemSchema, discordStartQuerySchema } from './schemas/oauth-discord';
import { botPicksQuerySchema } from './schemas/bot';
import { deleteTokenSchema, discordSharingSchema, notificationPrefsSchema, pushTokenSchema } from './schemas/account';
import { crewJoinSchema } from './schemas/crew';
import { joinFestivalSchema, profileUpdateSchema } from './schemas/profile';
import { festivalPublishQuery } from './schemas/query';
import { blockCreateSchema, reportCreateSchema, setReportCreateSchema } from './schemas/moderation';
import { responseSchemas } from './responseSchemas';

/**
 * Convert a Zod schema to an OpenAPI 3.0.3 JSON Schema object (the request half
 * of an operation). `io: 'input'` so we document what the client must SEND
 * (pre-transform), and the 3.0.3 target so the emitted dialect matches the
 * spec's `openapi: '3.0.3'` (nullable/format rendered the 3.0 way, not 3.1).
 */
function zodSchema(schema: z.ZodType): Record<string, any> {
  return createSchema(schema, { io: 'input', openapiVersion: '3.0.3' }).schema as Record<string, any>;
}

/** Wrap a derived Zod schema as an application/json request body. */
function jsonBody(schema: z.ZodType) {
  return { content: { 'application/json': { schema: zodSchema(schema) } } };
}

/**
 * Convert a RESPONSE Zod schema to OpenAPI 3.0.3 JSON Schema. `io: 'output'` so
 * we document what the client RECEIVES (post-transform / serialized), the
 * mirror of the request half above.
 */
function zodResponseSchema(schema: z.ZodType): Record<string, any> {
  return createSchema(schema, { io: 'output', openapiVersion: '3.0.3' }).schema as Record<string, any>;
}

/**
 * The derived response component schemas, keyed by their OpenAPI component name.
 * These OVERRIDE the prior hand-written User/Festival/Stage placeholders and add
 * the previously-missing entities. Each is self-contained (nested schemas are
 * inlined by `createSchema`), so the spec needs no cross-component $refs here.
 */
const responseComponents: Record<string, Record<string, any>> = {
  User: zodResponseSchema(responseSchemas.user),
  Stage: zodResponseSchema(responseSchemas.stage),
  Artist: zodResponseSchema(responseSchemas.artist),
  FestivalSet: zodResponseSchema(responseSchemas.festivalSet),
  FestivalDepth1: zodResponseSchema(responseSchemas.festivalDepth1),
  Festival: zodResponseSchema(responseSchemas.festival),
  Crew: zodResponseSchema(responseSchemas.crew),
  CrewMember: zodResponseSchema(responseSchemas.crewMember),
  MeetingPoint: zodResponseSchema(responseSchemas.meetingPoint),
  // Phase 2 breadth — the remaining serialized entities. These OVERRIDE the
  // hand-written Profile / RefreshTokenResponse placeholders below (spread last)
  // and add the previously-undocumented crew/notification/auth shapes.
  FestivalListItem: zodResponseSchema(responseSchemas.festivalListItem),
  PickPriority: zodResponseSchema(responseSchemas.pickPriority),
  Profile: zodResponseSchema(responseSchemas.profile),
  CrewPoll: zodResponseSchema(responseSchemas.crewPoll),
  CrewPollVote: zodResponseSchema(responseSchemas.crewPollVote),
  CrewExpense: zodResponseSchema(responseSchemas.crewExpense),
  CrewSettlementPlan: zodResponseSchema(responseSchemas.crewSettlementPlan),
  CrewPackingItem: zodResponseSchema(responseSchemas.crewPackingItem),
  CrewRideOffer: zodResponseSchema(responseSchemas.crewRideOffer),
  CrewMemberStatus: zodResponseSchema(responseSchemas.crewMemberStatus),
  CrewActivityEntry: zodResponseSchema(responseSchemas.crewActivityEntry),
  NotificationPrefs: zodResponseSchema(responseSchemas.notificationPrefs),
  // The auth envelope backs both AuthEnvelope and the existing
  // RefreshTokenResponse component (same wire shape: { user, token?, refreshToken? }).
  AuthEnvelope: zodResponseSchema(responseSchemas.authEnvelope),
  RefreshTokenResponse: zodResponseSchema(responseSchemas.authEnvelope),
};

/** A `200`/`201` response body that $refs a registered response component. */
function jsonResponseRef(name: string) {
  return { content: { 'application/json': { schema: { $ref: `#/components/schemas/${name}` } } } };
}

/** A success response body that is an ARRAY of a registered response component. */
function jsonResponseArrayRef(name: string) {
  return { content: { 'application/json': { schema: { type: 'array', items: { $ref: `#/components/schemas/${name}` } } } } };
}

/** A `{ ref: '#/components/schemas/<name>' }` reference (component property value). */
function ref(name: string) {
  return { $ref: `#/components/schemas/${name}` };
}

/**
 * A success body that is an OBJECT wrapping registered components — the common
 * crew sub-resource shape (e.g. `{ poll }`, `{ items, nextCursor }`). `props`
 * maps each wrapper key to its property schema (use `ref`/array shapes).
 */
function jsonResponseWrapper(props: Record<string, any>) {
  return { content: { 'application/json': { schema: { type: 'object', properties: props } } } };
}

/** Shorthand: an array-of-component property schema for a wrapper object. */
function arrayOf(name: string) {
  return { type: 'array', items: ref(name) };
}

/** `CrewMemberDay[]`: one row per answered day (no row means no answer). */
const crewMemberDays = {
  type: 'array',
  items: {
    type: 'object',
    required: ['userId', 'dayIndex', 'answer'],
    properties: { userId: { type: 'string' }, dayIndex: { type: 'integer' }, answer: { type: 'string', enum: ['going', 'maybe', 'no'] } },
  },
};

/** One member the caller blocked (GET /moderation/blocks). */
const blockedMember = {
  type: 'object',
  required: ['userId', 'username', 'name', 'createdAt'],
  properties: {
    userId: { type: 'string' },
    username: { type: 'string' },
    name: { type: 'string', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
  },
};

/** `{ id }` of a new or an already open report. */
const reportId = { type: 'object', required: ['id'], properties: { id: { type: 'string' } } };

/** `{ blocked }` after a block or an unblock; both are idempotent. */
const blockedFlag = { type: 'object', required: ['blocked'], properties: { blocked: { type: 'boolean' } } };

/** The `crewId` path parameter shared by every crew sub-resource route. */
const crewIdPathParam = { name: 'crewId', in: 'path', required: true, schema: { type: 'string' } };

/**
 * Project a Zod object schema's top-level properties into OpenAPI query
 * `parameters`. Used for query schemas (e.g. the festival `depth` filter) so the
 * documented query contract is also derived from the validator.
 */
function queryParams(schema: z.ZodType): Array<Record<string, any>> {
  const json = zodSchema(schema);
  const props: Record<string, any> = json.properties || {};
  const required: string[] = json.required || [];
  return Object.entries(props).map(([name, propSchema]) => ({
    name,
    in: 'query',
    required: required.includes(name),
    schema: propSchema,
  }));
}

export function generateOpenAPISpec(config: any) {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Festie API',
      version: `1.${config?.API_VERSION || '0'}`,
      description: 'Real-time festival schedule planner — coordinate sets with your crew.',
      contact: { name: 'Asir Khan', url: 'https://festie.us' },
    },
    servers: [
      { url: config?.PUBLIC_ORIGIN || 'http://localhost:4000', description: config?.PUBLIC_ORIGIN ? 'Production' : 'Local dev' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'Session token from /auth/login or /auth/register' },
        cookieAuth: { type: 'apiKey', in: 'cookie', name: 'festie_session', description: 'httpOnly session cookie' },
        botKey: { type: 'apiKey', in: 'header', name: 'X-Festie-Bot-Key', description: 'Discord bot service key. The server stores only its SHA-256. Loopback callers only.' },
      },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            data: { type: 'null' },
            error: {
              type: 'object',
              properties: {
                message: { type: 'string' },
                status: { type: 'integer' },
                code: { type: 'string', description: 'Machine-readable error code' },
                retryable: { type: 'boolean', description: 'Whether the client should retry this request' },
                fields: {
                  type: 'array',
                  description: 'Per-field validation failures, present on input validation errors',
                  items: {
                    type: 'object',
                    properties: {
                      path: { type: 'string', description: 'Dotted path of the invalid field' },
                      message: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
        Success: {
          type: 'object',
          properties: {
            data: { description: 'Response payload' },
            error: { type: 'null' },
            meta: { type: 'object', description: 'Optional metadata (pagination, etc.)' },
          },
        },
        // User, Stage, Festival (and Artist/FestivalSet/FestivalDepth1/Crew/
        // CrewMember/MeetingPoint) are derived from lib/responseSchemas.ts and
        // spread in via `...responseComponents` at the end of this block.
        Day: {
          type: 'object',
          properties: {
            id: { type: 'string' }, name: { type: 'string' }, date: { type: 'string' },
            sets: { type: 'array', items: { $ref: '#/components/schemas/Set' } },
          },
        },
        Set: {
          type: 'object',
          properties: {
            id: { type: 'string' }, name: { type: 'string' }, stageId: { type: 'string' },
            startTime: { type: 'string', nullable: true }, endTime: { type: 'string', nullable: true },
            linkUrl: { type: 'string', nullable: true },
          },
        },
        // Profile and RefreshTokenResponse are now DERIVED (see responseComponents:
        // Profile ⇐ profileResponseSchema, RefreshTokenResponse ⇐ authEnvelopeResponseSchema)
        // and spread in below, so their hand-written placeholders were removed.
        // Derived response components (override User/Stage/Festival placeholders
        // above and add Artist/FestivalSet/FestivalDepth1/Crew/CrewMember/
        // MeetingPoint + the Phase-2 breadth entities). Spread LAST so the
        // derived definitions win.
        ...responseComponents,
      },
    },
    paths: {
      '/api/v1/auth/register': {
        post: {
          tags: ['Auth'], summary: 'Register new user',
          requestBody: jsonBody(registerSchema),
          responses: { 201: { description: 'User created', content: { 'application/json': { schema: { $ref: '#/components/schemas/RefreshTokenResponse' } } } } },
        },
      },
      '/api/v1/auth/login': {
        post: {
          tags: ['Auth'], summary: 'Login',
          requestBody: jsonBody(loginSchema),
          responses: { 200: { description: 'Login successful', ...jsonResponseRef('AuthEnvelope') }, 401: { description: 'Invalid credentials' }, 423: { description: 'Account locked' } },
        },
      },
      '/api/v1/auth/refresh-token': {
        post: {
          tags: ['Auth'], summary: 'Exchange refresh token for new session + refresh token',
          requestBody: jsonBody(refreshTokenSchema),
          responses: { 200: { description: 'Tokens rotated', content: { 'application/json': { schema: { $ref: '#/components/schemas/RefreshTokenResponse' } } } }, 401: { description: 'Invalid/expired refresh token' } },
        },
      },
      '/api/v1/auth/me': {
        get: { tags: ['Auth'], summary: 'Get current user', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Current user info', ...jsonResponseRef('AuthEnvelope') } } },
      },
      '/api/v1/auth/logout': {
        post: { tags: ['Auth'], summary: 'Logout', responses: { 200: { description: 'Session invalidated' } } },
      },
      '/api/v1/auth/refresh': {
        post: { tags: ['Auth'], summary: 'Refresh session token (requires valid session)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'New session token' } } },
      },
      '/api/v1/auth/oauth/discord/start': {
        get: {
          tags: ['Auth'],
          summary: 'Start Sign in with Discord (authorization code + PKCE). Web link and reauth need the session cookie; a web link also needs a recent re-auth. App link and reauth need a ticket.',
          parameters: queryParams(discordStartQuerySchema),
          responses: { 302: { description: 'Redirect to discord.com/oauth2/authorize' }, 400: { description: 'Invalid query or ticket' }, 401: { description: 'No session for a web link or reauth' }, 403: { description: 'Recent re-auth required (REAUTH_REQUIRED)' }, 404: { description: 'Discord sign-in is not configured' } },
        },
      },
      '/api/v1/auth/oauth/discord/callback': {
        get: {
          tags: ['Auth'],
          summary: 'Discord redirect target. Stores a one-time outcome and sends the client its code: web to /login/discord?code=, app to festie://oauth/discord?code=. Writes no identity and no session.',
          parameters: queryParams(discordCallbackQuerySchema),
          responses: { 302: { description: 'Redirect to the client with a one-time result code. When the state is unknown, expired, replayed or not bound to this browser, it redirects to /login/discord?error=DISCORD_STATE_INVALID instead' }, 400: { description: 'Invalid query: state absent or malformed, or neither code nor error' }, 404: { description: 'Discord sign-in is not configured' } },
        },
      },
      '/api/v1/auth/oauth/discord/redeem': {
        post: {
          tags: ['Auth'],
          summary: 'Trade the one-time result code for a sign-in, a signup token, a linked identity or a reauth stamp. The web flow cookie or the app verifier must match the flow that started it.',
          requestBody: jsonBody(discordRedeemSchema),
          responses: { 200: { description: 'signed-in (user, and tokens for the native client), needs-signup (signupToken, suggestedUsername, email, name) or reauth-ok (reauthUntil)' }, 201: { description: 'linked (identity)' }, 400: { description: 'Code or binding invalid (DISCORD_STATE_INVALID), or Discord was cancelled' }, 401: { description: 'No session for a link or reauth' }, 403: { description: 'Another session started this flow, or the Discord account is not linked to you' }, 409: { description: 'Email in use, or the Discord account is already linked' }, 502: { description: 'Discord did not answer' } },
        },
      },
      '/api/v1/auth/oauth/discord/link-ticket': {
        post: {
          tags: ['Auth'],
          summary: 'App only: a one-time ticket (5 minutes) to start a Discord link or reauth in the system browser. A link needs a recent re-auth.',
          security: [{ bearerAuth: [] }],
          requestBody: jsonBody(discordLinkTicketSchema),
          responses: { 200: { description: '{ ticket }' }, 401: { description: 'Not signed in' }, 403: { description: 'Recent re-auth required (REAUTH_REQUIRED)' } },
        },
      },
      '/api/v1/account/discord-sharing': {
        get: { tags: ['Account'], summary: 'Whether the signed-in user lets the Discord bot show their picks (/clash)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Consent state', ...jsonResponseWrapper({ enabled: { type: 'boolean' } }) }, 401: { description: 'Not signed in' } } },
        put: { tags: ['Account'], summary: 'Allow or stop the Discord bot showing the signed-in user\'s picks. Allowing needs a linked Discord account.', security: [{ bearerAuth: [] }], requestBody: jsonBody(discordSharingSchema), responses: { 200: { description: 'New consent state', ...jsonResponseWrapper({ enabled: { type: 'boolean' } }) }, 401: { description: 'Not signed in' }, 409: { description: 'Discord is not linked' } } },
      },
      '/api/v1/bot/discord-links': {
        get: {
          tags: ['Bot'],
          summary: 'Discord bot only (loopback, X-Festie-Bot-Key). Every active Discord link with its picks-sharing consent. 404 while no valid key hash is configured.',
          security: [{ botKey: [] }],
          responses: { 200: { description: 'Links, never an email, username or user id', ...jsonResponseWrapper({ links: { type: 'array', items: { type: 'object', properties: { discordId: { type: 'string' }, sharePicks: { type: 'boolean' } } } } }) }, 401: { description: 'Missing or wrong key' }, 403: { description: 'Not a loopback request, or proxy headers present' }, 404: { description: 'Bot API is not configured' } },
        },
      },
      '/api/v1/bot/picks': {
        get: {
          tags: ['Bot'],
          summary: 'Discord bot only (loopback, X-Festie-Bot-Key). Picks of 2 to 5 Discord ids at one published festival. discordIds is comma separated. Picks come back only when the caller linked Discord and turned on sharing (callerStatus ok); a target who blocked the caller, or any target while the caller is not linked or not sharing, is not_sharing.',
          security: [{ botKey: [] }],
          parameters: queryParams(botPicksQuerySchema),
          responses: { 200: { description: 'callerStatus is ok, not_linked or not_sharing. Each user has status ok, not_linked, not_sharing or no_profile, and picks only when status is ok.', ...jsonResponseWrapper({ festivalId: { type: 'string' }, callerStatus: { type: 'string', enum: ['ok', 'not_linked', 'not_sharing'] }, users: { type: 'array', items: { type: 'object', properties: { discordId: { type: 'string' }, status: { type: 'string', enum: ['ok', 'not_linked', 'not_sharing', 'no_profile'] }, picks: { type: 'object', additionalProperties: { type: 'string', enum: ['must', 'want-to-see', 'maybe'] } } } } } }) }, 400: { description: 'Invalid query' }, 401: { description: 'Missing or wrong key' }, 403: { description: 'Not a loopback request, or proxy headers present' }, 404: { description: 'Festival missing, unpublished or archived, or the Bot API is not configured' } },
        },
      },
      '/api/v1/festivals': {
        get: { tags: ['Festivals'], summary: 'List all festivals', responses: { 200: { description: 'Festival list (ETag-cached)', ...jsonResponseArrayRef('FestivalListItem') } } },
      },
      '/api/v1/festivals/past': {
        get: { tags: ['Festivals'], summary: 'List past (archived) festivals, newest first. They stay readable and read-only.', responses: { 200: { description: 'Archived published festivals (ETag-cached); each item has archivedAt', ...jsonResponseArrayRef('FestivalListItem') } } },
      },
      '/api/v1/festivals/{id}': {
        get: {
          tags: ['Festivals'], summary: 'Get festival by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, ...queryParams(festivalDepthQuery)],
          responses: { 200: { description: 'Festival data (full depth=2 document; depth=1 returns the FestivalDepth1 shape)', ...jsonResponseRef('Festival') } },
        },
      },
      '/api/v1/festivals/follows': {
        get: { tags: ['Festivals'], summary: 'Festivals I follow (published, not deleted), newest first', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Followed festivals', ...jsonResponseWrapper({ festivalIds: { type: 'array', items: { type: 'string' } } }) }, 401: { description: 'Not signed in' } } },
      },
      '/api/v1/festivals/{id}/follow': {
        put: { tags: ['Festivals'], summary: 'Follow a festival (idempotent)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Following', ...jsonResponseWrapper({ festivalId: { type: 'string' }, following: { type: 'boolean' } }) }, 404: { description: 'Festival not found (missing, deleted or draft)' } } },
        delete: { tags: ['Festivals'], summary: 'Stop following a festival (idempotent)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Not following', ...jsonResponseWrapper({ festivalId: { type: 'string' }, following: { type: 'boolean' } }) } } },
      },
      '/api/v1/festivals/{festivalId}/sets/{setId}/also-picked': {
        get: { tags: ['Festivals'], summary: 'Sets that people who picked this set also picked (anonymous, 20-user floor, max 8)', parameters: [{ name: 'festivalId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'setId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Set ids, best first. Never counts or users.', ...jsonResponseWrapper({ setIds: { type: 'array', items: { type: 'string' } } }) }, 404: { description: 'Set not found' } } },
      },
      '/api/v1/profiles/{festivalId}': {
        get: { tags: ['Profiles'], summary: 'List the caller and their crew mates for a festival (picks of crew mates only; meta.pickCounts holds anonymous per-set counts of all other attendees)', security: [{ bearerAuth: [] }], parameters: [{ name: 'festivalId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Profile list', ...jsonResponseArrayRef('Profile') } } },
      },
      '/api/v1/profiles': {
        post: { tags: ['Profiles'], summary: 'Join a festival (returns the existing profile on a repeat)', security: [{ bearerAuth: [] }], requestBody: jsonBody(joinFestivalSchema), responses: { 200: { description: 'My profile', ...jsonResponseRef('Profile') }, 400: { description: 'Invalid festival ID, or too many profiles' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/profiles/{id}': {
        put: { tags: ['Profiles'], summary: 'Update my profile; fields left out keep their value. Send If-Match with the last ETag to detect conflicts', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody(profileUpdateSchema), responses: { 200: { description: 'Profile updated', ...jsonResponseRef('Profile') }, 400: { description: 'Invalid update, or a pick or note for an unknown set' }, 403: { description: 'Not your profile' }, 404: { description: 'Profile not found' }, 409: { description: 'VERSION_MISMATCH: the profile changed since the If-Match version. NOTE_TOO_LONG: the note also changed on another device, and both texts do not fit in one note' } } },
        patch: { tags: ['Profiles'], summary: 'Same as PUT', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody(profileUpdateSchema), responses: { 200: { description: 'Profile updated', ...jsonResponseRef('Profile') }, 400: { description: 'Invalid update, or a pick or note for an unknown set' }, 403: { description: 'Not your profile' }, 404: { description: 'Profile not found' }, 409: { description: 'VERSION_MISMATCH: the profile changed since the If-Match version. NOTE_TOO_LONG: the note also changed on another device, and both texts do not fit in one note' } } },
      },
      '/api/v1/crews': {
        get: { tags: ['Crews'], summary: 'List user crews', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Crew list', ...jsonResponseArrayRef('Crew') } } },
        post: { tags: ['Crews'], summary: 'Create crew', security: [{ bearerAuth: [] }], responses: { 201: { description: 'Crew created', ...jsonResponseRef('Crew') } } },
      },
      '/api/v1/crews/join': {
        post: { tags: ['Crews'], summary: 'Join crew by invite code', security: [{ bearerAuth: [] }], requestBody: jsonBody(crewJoinSchema), responses: { 200: { description: 'Joined crew (alreadyMember is true on a repeat)', ...jsonResponseRef('Crew') }, 400: { description: 'Invalid code, crew full, or too many crews for this festival' }, 403: { description: 'CREW_LOCKED: the crew is not taking new members' }, 404: { description: 'Unknown invite code' }, 410: { description: 'Invite expired' } } },
      },
      '/api/v1/crews/{crewId}/overlap': {
        get: { tags: ['Crews'], summary: 'Get crew pick overlap analysis', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Overlap data' } } },
      },
      '/api/v1/crews/{crewId}/polls': {
        get: { tags: ['Crews'], summary: 'List active crew polls', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Polls (with vote tallies)', ...jsonResponseWrapper({ polls: arrayOf('CrewPoll') }) } } },
        post: { tags: ['Crews'], summary: 'Create crew poll', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Poll created', ...jsonResponseWrapper({ poll: ref('CrewPoll') }) } } },
      },
      '/api/v1/crews/{crewId}/expenses': {
        get: { tags: ['Crews'], summary: 'List crew expenses', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Expense ledger', ...jsonResponseArrayRef('CrewExpense') } } },
        post: { tags: ['Crews'], summary: 'Add crew expense', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 201: { description: 'Expense created', ...jsonResponseRef('CrewExpense') } } },
      },
      '/api/v1/crews/{crewId}/expenses/settlement-plan': {
        get: { tags: ['Crews'], summary: 'Netted who-pays-whom settlement plan', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Balances + settlements', ...jsonResponseRef('CrewSettlementPlan') } } },
      },
      '/api/v1/crews/{crewId}/packing': {
        get: { tags: ['Crews'], summary: 'List crew packing items', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Packing board', ...jsonResponseWrapper({ items: arrayOf('CrewPackingItem') }) } } },
        post: { tags: ['Crews'], summary: 'Add packing item', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Item created', ...jsonResponseWrapper({ item: ref('CrewPackingItem') }) } } },
      },
      '/api/v1/crews/{crewId}/rides': {
        get: { tags: ['Crews'], summary: 'List crew ride offers', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Ride board', ...jsonResponseWrapper({ offers: arrayOf('CrewRideOffer') }) } } },
        post: { tags: ['Crews'], summary: 'Add ride offer', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Offer created', ...jsonResponseWrapper({ offer: ref('CrewRideOffer') }) } } },
      },
      '/api/v1/crews/{crewId}/status': {
        get: { tags: ['Crews'], summary: 'List crew member statuses', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Member statuses', ...jsonResponseWrapper({ statuses: arrayOf('CrewMemberStatus') }) } } },
        put: { tags: ['Crews'], summary: 'Upsert my own status', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Status upserted', ...jsonResponseWrapper({ status: ref('CrewMemberStatus') }) } } },
      },
      '/api/v1/crews/{crewId}/days': {
        get: { tags: ['Crews'], summary: 'List the day answers of current crew members', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Day answers, ordered by user and day', ...jsonResponseWrapper({ days: crewMemberDays }) }, 403: { description: 'Not a crew member' } } },
        put: { tags: ['Crews'], summary: 'Replace my day answers (a day left out is cleared)', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], requestBody: jsonBody(crewDaysSchema), responses: { 200: { description: 'My day answers', ...jsonResponseWrapper({ days: crewMemberDays }) }, 400: { description: 'A day that is not part of this festival' }, 403: { description: 'Not a crew member' } } },
      },
      '/api/v1/crews/{crewId}/meeting-points/{mpId}/coming': {
        put: { tags: ['Crews'], summary: "Set or clear my I'll be there tap on an active meeting point (idempotent)", security: [{ bearerAuth: [] }], parameters: [crewIdPathParam, { name: 'mpId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody(meetingPointComingSchema), responses: { 200: { description: 'The meeting point with its coming list', ...jsonResponseWrapper({ meetingPoint: ref('MeetingPoint') }) }, 403: { description: 'Not a crew member' }, 404: { description: 'Meeting point not found or not active' } } },
      },
      '/api/v1/crews/{crewId}/activity': {
        get: { tags: ['Crews'], summary: 'Crew activity feed (cursor-paginated)', security: [{ bearerAuth: [] }], parameters: [crewIdPathParam], responses: { 200: { description: 'Activity entries', ...jsonResponseWrapper({ items: arrayOf('CrewActivityEntry'), nextCursor: { type: 'string', nullable: true } }) } } },
      },
      '/api/v1/moderation/reports': {
        post: { tags: ['Moderation'], summary: 'Report a member of a crew you are in (online only)', security: [{ bearerAuth: [] }], requestBody: jsonBody(reportCreateSchema), responses: { 201: { description: 'Report stored', content: { 'application/json': { schema: reportId } } }, 200: { description: 'An open report of this member in this crew already exists; its id', content: { 'application/json': { schema: reportId } } }, 400: { description: 'Invalid body, or reporting yourself' }, 403: { description: 'You or the member are not in the crew' }, 404: { description: 'Member not found' } } },
      },
      '/api/v1/moderation/set-reports': {
        post: { tags: ['Moderation'], summary: 'Report a problem with a festival set: wrong time, wrong stage, cancelled (online only)', security: [{ bearerAuth: [] }], requestBody: jsonBody(setReportCreateSchema), responses: { 201: { description: 'Report stored', content: { 'application/json': { schema: reportId } } }, 200: { description: 'You already have an open report of this set; its id', content: { 'application/json': { schema: reportId } } }, 400: { description: 'Invalid body' }, 404: { description: 'Set not found in that festival' } } },
      },
      '/api/v1/moderation/blocks': {
        get: { tags: ['Moderation'], summary: 'List the members you blocked (newest 200)', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Blocked members', ...jsonResponseWrapper({ blocks: { type: 'array', items: blockedMember } }) } } },
        post: { tags: ['Moderation'], summary: 'Block a member (idempotent, online only)', security: [{ bearerAuth: [] }], requestBody: jsonBody(blockCreateSchema), responses: { 200: { description: 'Blocked', content: { 'application/json': { schema: blockedFlag } } }, 400: { description: 'Blocking yourself' }, 404: { description: 'Member not found' } } },
      },
      '/api/v1/moderation/blocks/{userId}': {
        delete: { tags: ['Moderation'], summary: 'Unblock a member (idempotent, online only)', security: [{ bearerAuth: [] }], parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Unblocked', content: { 'application/json': { schema: blockedFlag } } } } },
      },
      '/api/v1/notifications/token': {
        post: { tags: ['Notifications'], summary: 'Register a device push token', security: [{ bearerAuth: [] }], requestBody: jsonBody(pushTokenSchema), responses: { 200: { description: 'Token registered' }, 400: { description: 'Invalid push token' } } },
        delete: { tags: ['Notifications'], summary: 'Unregister a device push token', security: [{ bearerAuth: [] }], requestBody: jsonBody(deleteTokenSchema), responses: { 200: { description: 'Token unregistered' }, 400: { description: 'Token required' } } },
      },
      '/api/v1/notifications/prefs': {
        get: { tags: ['Notifications'], summary: 'Get notification preferences', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Preferences', ...jsonResponseRef('NotificationPrefs') } } },
        put: { tags: ['Notifications'], summary: 'Update notification preferences; fields left out keep their value', security: [{ bearerAuth: [] }], requestBody: jsonBody(notificationPrefsSchema), responses: { 200: { description: 'Updated', ...jsonResponseRef('NotificationPrefs') }, 400: { description: 'Invalid or empty update' } } },
        patch: { tags: ['Notifications'], summary: 'Same as PUT', security: [{ bearerAuth: [] }], requestBody: jsonBody(notificationPrefsSchema), responses: { 200: { description: 'Updated', ...jsonResponseRef('NotificationPrefs') }, 400: { description: 'Invalid or empty update' } } },
      },
      '/api/v1/admin/bulk/deactivate': {
        post: { tags: ['Admin'], summary: 'Bulk deactivate users', security: [{ bearerAuth: [] }], requestBody: jsonBody(adminBulkDeactivateSchema), responses: { 200: { description: 'Results' } } },
      },
      '/api/v1/admin/festivals/{id}/import-lineup/preview': {
        post: { tags: ['Admin'], summary: 'Preview a lineup import (writes nothing)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody(lineupImportRequestSchema), responses: { 200: { description: 'Import plan: row statuses, counts, new stages and days, problems' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/festivals/{id}/import-lineup': {
        post: { tags: ['Admin'], summary: 'Commit a lineup import', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody(lineupImportRequestSchema), responses: { 200: { description: '{ committed: false, plan } when the plan has errors, else { committed: true, result, plan }' }, 400: { description: 'Invalid import payload' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/festivals/{id}/imports': {
        get: { tags: ['Admin'], summary: 'Lineup import history (newest 20)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ festivalName, imports }' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/festivals/{id}/imports/{importId}/undo': {
        post: { tags: ['Admin'], summary: 'Undo the newest lineup import', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'importId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Removed, restored and kept sets' }, 400: { description: 'Not the newest import' }, 404: { description: 'Import not found' } } },
      },
      '/api/v1/admin/festivals/{id}/lineup-announcement': {
        get: { tags: ['Admin'], summary: 'Count who a lineup announcement would reach', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ festivalName, recipients, followers, priorAttendees, matchedFestivalNames, emailRecipients, emailCut, emailOff }' }, 404: { description: 'Festival not found' } } },
        post: { tags: ['Admin'], summary: 'Send the lineup announcement push and email', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ queued: true, recipients }' }, 400: { description: 'No one to notify' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/festivals/{id}/days-announcement': {
        get: { tags: ['Admin'], summary: 'Dry run for Announce days: acts with a day, who would hear, who gets no email', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ festivalName, actsWithDay, actsTotal, recipients, audience, emailRecipients, emailCut, emailOff, reason? }' }, 404: { description: 'Festival not found' } } },
        post: { tags: ['Admin'], summary: 'Send the days announcement push, inbox row and email to followers and profile holders', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ queued: true, recipients, emailRecipients }' }, 400: { description: 'No act has a day, or everyone has already heard' }, 404: { description: 'Festival not found' }, 409: { description: 'The festival is a draft, or its set times are already out' } } },
      },
      '/api/v1/admin/festivals/{id}/time-releases': {
        get: { tags: ['Admin'], summary: 'Release panel: per date timed and total sets, claim state, recipient ceiling and preview title', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ festivalName, canSend, recipientsNow, emailRecipients, emailCut, emailOff, defaultBody, dates, orphanDates }' }, 404: { description: 'Festival not found' } } },
        post: { tags: ['Admin'], summary: 'Send the set-times alert for one or more festival dates (claim, then send)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody(timeReleaseSendSchema), responses: { 202: { description: '{ queued, dates, skipped, recipients }' }, 400: { description: 'A date is not a day of the festival with a timed set' }, 404: { description: 'Festival not found' }, 409: { description: 'DRAFT, FESTIVAL_OVER, PARTIAL_RELEASE (error.partial) or ALREADY_RELEASED (error.releases)' } } },
      },
      '/api/v1/admin/festivals/{id}/announcements': {
        get: { tags: ['Admin'], summary: 'List the announcements of a festival (newest 20) and its audience size', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ festivalName, recipients, announcements }' }, 404: { description: 'Festival not found' } } },
        post: { tags: ['Admin'], summary: 'Send or schedule an announcement to everyone who joined the festival', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody(festivalAnnouncementSchema), responses: { 201: { description: '{ announcement, recipients }' }, 400: { description: 'Invalid body, or sendAt not in the next 14 days' }, 404: { description: 'Festival not found' }, 409: { description: 'The festival is a draft' }, 429: { description: 'The festival already has 3 announcements within an hour of that time' } } },
      },
      '/api/v1/admin/festivals/{id}/announcements/{announcementId}': {
        delete: { tags: ['Admin'], summary: 'Cancel a scheduled announcement, or take down the banner of a sent one', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'announcementId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ announcement }' }, 404: { description: 'Announcement not found' } } },
      },
      '/api/v1/festivals/{id}/announcements': {
        get: { tags: ['Festivals'], summary: 'Active announcements for the banner (sent in the last 24 hours, newest 3)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'FestivalAnnouncement[]; [] for a missing or draft festival' } } },
      },
      '/api/v1/admin/festivals': {
        get: { tags: ['Admin'], summary: 'List every non-deleted festival, drafts included', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Festival list items plus { published, updatedAt }' } } },
      },
      '/api/v1/admin/festivals/archived': {
        get: { tags: ['Admin'], summary: 'List deleted festivals (newest 100)', security: [{ bearerAuth: [] }], responses: { 200: { description: '[{ id, name, location, deletedAt, publishedAt }]' } } },
      },
      '/api/v1/admin/festivals/{id}': {
        get: { tags: ['Admin'], summary: 'Get a festival, draft or published, with its publish checklist', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, ...queryParams(festivalDepthQuery)], responses: { 200: { description: 'The full festival plus { publishedAt, updatedByUsername, checklist }' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/festivals/{id}/impact': {
        get: { tags: ['Admin'], summary: 'Count who loses access if the festival is deleted', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ profiles, crews, picks }' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/festivals/{id}/publish': {
        post: { tags: ['Admin'], summary: 'Publish a draft festival', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, ...queryParams(festivalPublishQuery)], responses: { 200: { description: '{ publishedAt, checklist }' }, 404: { description: 'Festival not found' }, 409: { description: 'PUBLISH_BLOCKED: the checklist has a todo item (error.checklist). CONFLICT: review=1 and no review request is waiting' } } },
      },
      '/api/v1/admin/festivals/{id}/restore': {
        post: { tags: ['Admin'], summary: 'Restore a deleted festival', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ id, published }' }, 404: { description: 'This festival is not in Deleted.' } } },
      },
      '/api/v1/admin/festivals/{id}/archive': {
        post: { tags: ['Admin'], summary: 'Archive a festival now: it leaves the main list and becomes read-only, nothing is deleted', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ id, archivedAt }' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/festivals/{id}/unarchive': {
        post: { tags: ['Admin'], summary: 'Bring an archived festival back to the main list; the auto-archive job skips it from then on', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '{ id, archivedAt: null }' }, 404: { description: 'Festival not found' } } },
      },
      '/api/v1/admin/env': {
        get: { tags: ['Admin'], summary: 'Environment label for the admin header band', security: [{ bearerAuth: [] }], responses: { 200: { description: '{ label: string | null }' } } },
      },
      '/api/v1/admin/bulk/archive-festivals': {
        post: { tags: ['Admin'], summary: 'Soft-delete festivals in bulk; the path name is older than the archive feature', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Results' } } },
      },
      '/health/live': {
        get: { tags: ['Health'], summary: 'Liveness probe (no DB, no auth)', responses: { 200: { description: 'Alive' } } },
      },
      '/api/v1/health': {
        get: { tags: ['Health'], summary: 'Health check with metrics', responses: { 200: { description: 'Health status' } } },
      },
      '/join/{code}': {
        get: { tags: ['Deep Links'], summary: 'Crew invite page (HTML with share preview)', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Invite page with crew-specific Open Graph tags' }, 403: { description: 'CREW_LOCKED: the crew is not taking new members' }, 404: { description: 'No crew has this code' }, 410: { description: 'The invite code has expired' } } },
      },
      '/join/{code}/save.ics': {
        get: { tags: ['Deep Links'], summary: 'Save a crew invite for later (one all-day calendar event for the festival dates)', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Calendar file', content: { 'text/calendar': { schema: { type: 'string' } } } }, 302: { description: 'Redirect to the invite page when the invite cannot be saved' } } },
      },
    },
    tags: [
      { name: 'Auth', description: 'Authentication and session management' },
      { name: 'Festivals', description: 'Festival CRUD and listing' },
      { name: 'Profiles', description: 'Festival participation, picks, notes' },
      { name: 'Crews', description: 'Crew management, invites, overlap' },
      { name: 'Export', description: 'Calendar and data export' },
      { name: 'Notifications', description: 'Push notifications and preferences' },
      { name: 'Moderation', description: 'Report and block crew members' },
      { name: 'Admin', description: 'Admin operations' },
      { name: 'Health', description: 'Health checks and metrics' },
      { name: 'Deep Links', description: 'Universal link / deep link handlers' },
    ],
  };
}
