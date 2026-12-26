# Festie Architecture

## Overview

Festie is a real-time festival crew coordination app built as a monorepo. The backend is a Node.js 22 server using Express 5 and TypeScript, with Socket.IO 4, PostgreSQL 16, and Redis 7. The frontend is a React 19 SPA with TanStack Router, Zustand, and Tailwind CSS 4, built with Vite 8. A native mobile app (Expo SDK 58, expo-router) uses the same API. A shared TypeScript package provides stores, hooks, types, and utilities consumed by both the web app and the mobile app.

**Stack:** Node.js 22 + Express 5 + TypeScript + Socket.IO 4 + PostgreSQL 16 + Redis 7 | React 19 + Vite 8 + TanStack Router + Zustand + Tailwind CSS 4 | Expo SDK 58 + React Native 0.88

**Production runtime:** the esbuild bundle `dist/server.js` runs under plain `node` (one instance, no cluster mode). `npm run dev` and `npm start` run the TypeScript source with `tsx`. See [Runtime](#runtime).

---

## Backend Architecture

### Entry Point: `server.ts`

The server is a thin orchestrator. It delegates all infrastructure setup to extracted modules:

```
server.ts ─── orchestrator
  lib/app-context/ ─── DI composition (config, DB, Redis, caches, auth, rate limiters)
  lib/middleware.ts ── Express middleware stack (security, CORS, parsing, metrics)
  lib/socket-setup.ts  Socket.IO server + Redis adapter
  lib/shutdown.ts ──── graceful shutdown
  lib/background-tasks.ts ─ leader-only background jobs (timers)
  routes/*.ts ──────── 60 API route modules (factory pattern)
```

`server.ts` calls `createAppContext()` to build the dependency injection container, applies middleware, mounts routes, starts Socket.IO, and registers shutdown handlers. It validates startup configuration (PUBLIC_ORIGIN, SESSION_SECRET, webhook keys) before any initialization runs.

### Dependency Injection: `lib/app-context/`

`lib/app-context/index.ts` is the central composition root. It creates and wires together every infrastructure dependency into a single `deps` object that route factories receive. Extracted sub-modules:

| File | Responsibility |
|------|----------------|
| `index.ts` | Compose config, DB pool, Redis, caches, auth, sessions, utilities |
| `csp.ts` | Content Security Policy header generation |
| `avatar.ts` | Avatar upload validation, resizing (Sharp worker pool), storage |
| `request-helpers.ts` | IP extraction, origin checks, CSRF enforcement |
| `cookies.ts` | Session cookie management (set, clear, parse) |
| `cache.ts` | User and festival in-memory caches and the cache invalidation bus |
| `session.ts` | Session create, validate and invalidate, plus the `userAuth` and `adminAuth` middleware |

### Core Library Modules: `lib/`

| Module | Purpose |
|--------|---------|
| `config.ts` | Centralized env vars with typed readers (`readInt`, `readBool`, `readList`) and defaults |
| `schemas.ts` | Shared Zod schemas and normalization helpers. Newer domains keep their schemas in `lib/schemas/` (account, auth, bot, crew, festival, oauth-discord and more) |
| `rate-limiting.ts` | Multi-tier rate limiting: in-memory (single process) or Redis-backed (shared across processes) |
| `sos-state.ts` | Active SOS entries and their "seen by" lists in Redis, per crew and raiser |
| `planner-db-pg.ts` | PostgreSQL connection pool, migration runner, store factory |
| `redis.ts` | Redis client, rate limiter, presence store, cache invalidation bus |
| `middleware.ts` | Express middleware composition (Helmet, CORS, compression, body parsing, metrics, rate limits) |
| `metrics.ts` | Prometheus metrics (prom-client) collection and endpoint |
| `shutdown.ts` | Graceful shutdown (drain requests, close DB/Redis, clear timers) |
| `background-tasks.ts` | Leader-only background job timers (cleanup sweeps, announcements, expiry, festival auto-archive) |
| `festival-archive.ts` | The auto-archive job: archives published festivals `FESTIVAL_ARCHIVE_GRACE_DAYS` after their last day |
| `archived-guard.ts` | One middleware on `/api/v1` that answers 409 `FESTIVAL_ARCHIVED` to a write on an archived festival |
| `openapi.ts` | OpenAPI 3.0 spec generation from route metadata |
| `emitter.ts` | Typed event emitter for internal pub/sub |
| `reminder-scheduler.ts` | Background scheduler for set reminders (push notifications) |
| `invite-pages.ts` | Crew invite HTML page templates |
| `presence.ts` | Socket.IO presence tracking (online users per festival) |
| `helpers.ts` | Legacy utilities (being migrated to `lib/helpers/`) |
| `logger.ts` | Pino logger with JSON output, sensitive field redaction |
| `email.ts` | Transactional email via Resend (password reset, invites) |
| `audit-middleware.ts` | Express middleware for audit log entries |
| `avatar-pool.ts` | Worker thread pool for Sharp image processing |
| `sentry.ts` | Sentry error tracking integration |
| `instrument.ts` | Sentry preload. The build emits it as `dist/instrument.js`, and the process loads it with `--import` before `dist/server.js` |
| `spotify.ts` | Spotify API client for artist metadata |
| `socket-setup.ts` | Socket.IO server creation + Redis adapter attachment |
| `crypto-auth.ts` | Password hashing (scrypt) + session token hashing (SHA-256) |
| `design-css.ts` | Design tokens as CSS for the server-rendered pages and the transactional email, read from the shared token files |

Smaller modules: `pagination.ts`, `tracing.ts`, `response.ts` (also defines `ErrorCodes`), `swagger-ui-setup.ts`, `avatar-worker.ts`, `export-worker.ts`, `constants.ts`. The two worker files are separate esbuild entry points, so `dist/` holds `avatar-worker.js` and `export-worker.js` next to `server.js`.

Feature modules sit beside them, one file per feature. Examples: `checkin.ts`, `schedule-diff.ts`, `set-moves.ts`, `time-zone.ts`, `geocode.ts`, `announcements.ts`, `live-location-cache.ts`, `siteplan-upload.ts`. Google, Apple and Discord sign-in live in `lib/oauth/` and `lib/auth/sign-in.ts`.

### Helpers: `lib/helpers/`

| File | Purpose |
|------|---------|
| `export-utils.ts` | HTML + ICS export generation, crew filtering |
| `sanitize.ts` | Input sanitization, HTML escaping, log field redaction |
| `validation.ts` | Time, color, festival structure validation |

### Notifications: `lib/notifications/`

Push notification subsystem (FCM for Android, APNs for iOS, Web Push for browsers) with retry and do-not-disturb support.

| File | Purpose |
|------|---------|
| `send.ts` | Firebase Cloud Messaging dispatch (batch + individual) |
| `payload.ts` | Notification payload builders (crew updates, schedule changes, set reminders) |
| `retry.ts` | Exponential backoff retry for failed sends |
| `dnd.ts` | Do-not-disturb time window checks |
| `index.ts` | Module barrel export |
| `apns.ts` | Apple Push Notification service provider (iOS) |
| `webpush.ts` | Web Push sender with VAPID auth (web) |
| `crew-notify.ts` | Crew notifier: grouped queue plus immediate sends |
| `links.ts` | Absolute web links shared by push and email |
| `reengagement.ts`, `reengagement-queue.ts` | After-festival re-engagement triggers and their BullMQ fan-out queue |

### Data Access: `lib/db/stores/`

37 store modules, each exporting CRUD functions that accept a `pool` (pg Pool) parameter. All queries use parameterized SQL (`$1, $2`).

| Store | Tables |
|-------|--------|
| `profiles.ts` | `festival_profiles` -- picks, notes, reminders, live status |
| `crews.ts` | `crews`, `crew_members`, `crew_activity` |
| `festivals.ts` | `festivals`, `festival_stages`, `festival_days`, `festival_sets` |
| `users.ts` | `users` -- accounts, avatars, display names |
| `sessions.ts` | `user_sessions`, `refresh_tokens`, `login_failures`, `login_failure_ips` |
| `notifications.ts` | `device_tokens`, `notification_preferences` |
| `roles.ts` | `roles`, `user_roles` |
| `audit.ts` | `audit_log` -- user actions, admin operations |
| `polls.ts` | `crew_polls`, `crew_poll_votes` |
| `expenses.ts` | `crew_expenses`, `crew_expense_reminders` -- splits are the `split_with` and `split_amounts` columns |
| `ratings.ts` | `set_ratings` -- post-festival artist ratings |
| `calendar-tokens.ts` | `calendar_tokens` -- ICS feed authentication |
| `email-tokens.ts` | `email_verification_tokens`, `password_reset_tokens` |
| `activity.ts` | `crew_activity` -- crew event feed |
| `announcements.ts` | `festival_announcements` -- admin notices to a festival's attendees |
| `follows.ts` | `festival_follows` -- festivals a user follows |
| `identities.ts` | `user_identities`, `auth_oauth_states` -- Google, Apple and Discord sign-in |
| `lineup-imports.ts` | `lineup_imports` -- import history and undo |
| `share-links.ts` | Revocable picks share tokens (`/s/<token>`) |
| `artists.ts` | `artists`, `artist_suggestions` -- the artist repository, the copies that sets and announced lineups hold, and organizer suggestions |
| `artist-match-review.ts` | `artist_match_reviews` -- the admin Artist review queue: imported link, merge and rename proposals, approved through the artists store in one transaction |
| `artist-visibility.ts` | Which artists an organizer may see: published, own festivals, or created by the viewer itself |
| `festival-lock.ts` | Festival row locks shared by the artist and lineup-import stores |
| `time-releases.ts` | `festival_time_releases` -- per-date "set times are out" claims |
| `organizations.ts` | `organizations`, `organization_members`, `organization_pending_members` -- organizations, members and by-email invitations; a member counts only with a confirmed email |
| `moderation.ts` | `user_blocks`, `user_reports` -- one-way member blocks, member reports and set reports (migration 129); the crew read stores use its `notBlockedBy` predicate, and `notBlockerOf` for status and SOS, which hides rows from a member who blocked the viewer |
| `festival-review.ts` | An organizer's publish request (two columns on `festivals`) and `festival_held_schedule_changes`, the attendee alerts held for admin review |
| `artist-suggestions.ts` | `artist_suggestions` -- the rules for an organizer's artist edit and the suggestion rows, called inside the artist store's transaction |
| `analytics.ts` | Read-only admin reports over festivals, crews and picks |
| `ratings-crew-wrap.ts` | Crew wrap queries: members and ratings for the post-festival wrap |
| `crews-days.ts` | `crew_member_days` -- which festival days each member attends |
| `crews-meeting-points.ts` | `crew_meeting_points`, `crew_meeting_point_coming` |
| `crews-packing.ts` | `crew_packing_items` -- the shared packing list |
| `crews-rides.ts` | `crew_ride_offers`, `crew_ride_passengers` |
| `crews-status.ts` | `crew_member_status` -- last-synced "on my way" status |
| `crews-topic-subs.ts` | `notification_topic_subs` -- per-festival topic subscriptions |
| `policy-notices.ts` | `policy_notice_sends` -- who got which policy-notice email, so each user is mailed once |

`artists-helpers.ts` and `profiles-helpers.ts` hold shared helpers for their stores and export no store.

### Routes: `routes/`

60 route modules, each a factory function receiving the `deps` object and returning an Express Router. The types live in `lib/types/`.

```ts
import { Router } from 'express';
import type { RouteDeps } from '../lib/types';

export function createFeatureRoutes({ stores, log, sendSuccess, sendError }: RouteDeps) {
  const router = Router();
  // ...
  return router;
}
```

| Route | Responsibility |
|-------|----------------|
| `crews.ts` | Crew CRUD, member management, invites, join/leave |
| `auth.ts` | Register, login, logout, refresh tokens, change password |
| `export.ts` | HTML/ICS exports, presence list, message export |
| `admin-status.ts` | Admin dashboard: server status, connections, DB stats |
| `share.ts` | Festival sharing, public schedule links |
| `socket.ts` | Real-time: presence, crew updates, festival room management |
| `email-auth.ts` | Email-based auth (magic links, verification, password reset) |
| `account.ts` | Profile settings, avatar upload/delete, display name |
| `admin-users.ts` | Admin user management, search, ban, password reset |
| `festivals.ts` | Festival CRUD, publish, stage/day/set management |
| `festival-lifecycle.ts` | Festival impact preview, publish, decline, restore and delete (registered on the `festivals.ts` router) |
| `festival-reads.ts` | Festival list, `/past` (archived), detail, locate-set, basemap and deleted (`/archived`, admin) reads (registered on the `festivals.ts` router) |
| `lineup-import.ts` | Festival lineup import (CSV or TSV rows, parsed by the client and posted as JSON) |
| `notifications.ts` | Push tokens, notification preferences, mark read |
| `admin.ts` | Admin login, session management, role checks |
| `admin-metrics.ts` | Prometheus metrics endpoint, custom dashboards |
| `profiles.ts` | Join festival, update picks/notes/reminders, live status |
| `crew-invites.ts` | Crew invite link generation and redemption |
| `crew-members.ts` | Crew member management (add, remove, role) |
| `crew-meeting-points.ts` | Crew meeting point CRUD |
| `crew-packing.ts` | Crew shared packing list |
| `crew-polls.ts` | Crew polls and voting |
| `crew-rides.ts` | Crew ride coordination |
| `crew-sos.ts` | SOS signal and crew alert |
| `crew-status.ts` | Live crew member status |
| `admin-bulk.ts` | Bulk admin operations (mass email, data export) |
| `health-core.ts` | Health checks (DB, Redis, disk), readiness probe |
| `calendar-sync.ts` | ICS calendar feed generation and sync |
| `pages.ts` | Static pages, password reset forms, SPA catch-all |
| `spotify.ts` | Spotify artist search and metadata |
| `expenses.ts` | Crew expense tracking and splitting |
| `client-metrics.ts` | Client-side performance metrics ingestion |
| `weather.ts` | Festival venue weather forecasts |
| `ratings.ts` | Post-festival set ratings |
| `deep-links.ts` | Universal/deep link handlers (mobile app) |
| `admin-audit.ts` | Audit log viewer |
| `health.ts` | Legacy health endpoint (delegates to health-core) |
| `analytics-install.ts` | Install/first-launch analytics |
| `activity.ts` | Crew activity feed |
| `admin-siteplan.ts` | Festival site-plan image upload (admin) |
| `crew-checkin.ts` | Crew check-in |
| `crew-days.ts` | Crew day list and update |
| `crew-live-location.ts` | Live location relay for crew members |
| `crew-nudge.ts` | "Looking for you" nudge to a crew member |
| `festival-announcements.ts` | Festival announcements: admin create and delete, attendee list |
| `festival-discovery.ts` | Festival follows and "also picked" suggestions |
| `identities.ts` | Linked sign-in identities |
| `lineup-announce.ts` | Admin lineup announcement |
| `oauth.ts` | Google and Apple sign-in |
| `oauth-discord.ts` | Sign in with Discord at `/api/v1/auth/oauth/discord`: start, callback, redeem and link-ticket. See [Discord sign-in and the bot API](#discord-sign-in-and-the-bot-api) |
| `bot.ts` | Service-to-service API for the Discord bot at `/api/v1/bot`. Loopback only, keyed by `X-Festie-Bot-Key` |
| `artists.ts` | Admin artist repository: match, create, edit, merge, verify, and the organizer suggestions an admin decides |
| `manage-artists.ts` | Organizer artist routes under `/api/v1/manage/artists`: visible artists only, create, direct edit or suggestion |
| `lineup-interest.ts` | Admin demand view of lineup interest counts |
| `time-releases.ts` | Admin "set times are out" release for one festival date |
| `manage.ts` | The organizer router at `/api/v1/manage`: the only place an organization member gets a role. It lists the paths it forwards to other routers |
| `organizations.ts` | Admin organizations at `/api/v1/admin/organizations`: create, activate, verify, suspend, members, and the review queue for publish requests and held alerts |
| `admin-policy-notice.ts` | Admin policy-notice email: dry-run count, batched send, once per user |
| `moderation.ts` | Report and block another crew member at `/api/v1/moderation`; online only, never queued offline |
| `admin-reports.ts` | Admin report queue: list reports and resolve one |

---

## Frontend: `packages/web/`

React 19 SPA with file-based routing via TanStack Router. Built with Vite 8 and Tailwind CSS 4. Routes are lazy-loaded with skeleton fallbacks. Vite config uses manual chunk splitting for HTTP/2 cache optimization (react-core, router, data, ui-motion, icons, export-tools, telemetry).

### Routes (`packages/web/src/router.tsx`, views in `packages/web/src/routes/`)

`/timeline` redirects to `/grid`: the web app has one grid. The timeline grid component lives in `packages/web/src/components/features/`.

| Route | View |
|-------|------|
| `account.tsx` | User settings, avatar, notifications, sessions |
| `grid.tsx` | Grid/spreadsheet schedule view |
| `crew.tsx` | Crew management, member list |
| `wrap.tsx` | Post-festival wrap-up / recap |
| `picks.tsx` | Personal picks list with conflict detection |
| `festival-mode.tsx` | Festival day-of mode (current/next set) |
| `register.tsx` | User registration |
| `compare.tsx` | Side-by-side crew schedule comparison |
| `forgot-password.tsx` | Password reset flow |
| `cards.tsx` | Card-style schedule view |
| `login.tsx` | Login form |
| `admin.tsx` | Admin panel |
| `caught.tsx` | Checklist for marking sets as caught |
| `crew-plan.tsx` | Crew plan |
| `finish-signup.tsx` | Finish sign-in with Google, Apple or Discord (`/signup/finish`) |
| `login-discord.tsx` | Discord sign-in hand-off (`/login/discord`) |
| `discord-entry.tsx` | Landing pages for the buttons in the Discord server (`/discord/signin`, `/discord/link`); the server redirects a signed-out `/discord/signin` visit to the start route before this page loads |
| `friend-picks.tsx` | A friend's picks |
| `inbox.tsx` | Inbox |
| `manage.tsx` | Festivals of the signed-in user's organizations (`/manage`) |
| `map.tsx` | Festival map |
| `not-found.tsx` | Fallback page for any unknown path (the router's `defaultNotFoundComponent`) |
| `plan-snapshot.tsx` | Read-only plan page opened from a plan QR (`/p`) |
| `rate.tsx` | Rate sets |
| `reset-password.tsx` | Set a new password |
| `set.tsx` | Set detail (`/set/$setId`) |
| `verify-email.tsx` | Confirm an email address from the emailed link (`/verify-email`) |

### PWA

Workbox service worker for offline support. localStorage snapshots of festival and profile data are updated on every state change. The app has no chat, so no messages are cached. An offline queue replays eligible writes when connectivity is restored: join-by-code, crew meeting points, polls, packing, rides, expenses, home base, reminders, status, days, and caught marks. The full list is `OFFLINE_ELIGIBLE_PATTERNS` in `packages/shared/src/services/api.ts`. The queue is not web-only: see [Offline queue replay](#offline-queue-replay).

---

## Mobile: `packages/mobile/`

Expo SDK 58 app (React Native 0.88) with expo-router file-based routes in `packages/mobile/app/`. The app version is set in `app.json`, and `runtimeVersion` uses the `appVersion` policy in `app.json`, so an OTA update only reaches builds with the same app version. Business logic lives in `@festie/shared`. The mobile package imports only its own dependencies or `@festie/shared`.

---

## Shared Package: `packages/shared/`

TypeScript package imported by the web and mobile apps via workspace aliases (`@festie/shared/stores`, `@festie/shared/types`, etc.).

### Stores (Zustand)

| Store | State |
|-------|-------|
| `festivalDataStore.ts` | Cached festival data (festivals, sets, stages, days, profiles) |
| `festivalUIStore.ts` | Selected day, active stages, search query |
| `festivalStore.ts` | Festival store entry point alongside the two stores above |
| `authStore.ts` | User session, tokens, login state |
| `crewStore.ts` | Crew membership, activity |
| `festivalModeStore.ts` | Day-of festival mode (current set tracking) |
| `uiStore.ts` | UI state (detail panel, connection status, offline mode, pending sync count) |
| `announcementStore.ts`, `followStore.ts`, `inboxStore.ts`, `liveLocationStore.ts`, `notificationPrefsStore.ts`, `offlineReadinessStore.ts`, `weatherStore.ts` | Feature stores. See `packages/shared/src/stores/` |

### Services

- `api.ts` -- HTTP client wrapping fetch with auth headers, error handling
- `socket.ts` -- Socket.IO client with auto-reconnect, event listeners that push into Zustand stores
- `offlineQueue.ts` -- queued offline mutations replayed on reconnect

### Hooks

About 50 React hooks in `packages/shared/src/hooks/` bridge Zustand stores and services to components. Examples: `useAuth`, `useFestival`, `useCrew`, `usePicks`, `useSocket`, `useOffline`. Realtime event routing lives in `packages/shared/src/realtime/`.

### Types

`domain.ts`, `api.ts`, `api.gen.ts` (generated), `socket-events.ts` -- TypeScript interfaces for the full domain model, API shapes, and Socket.IO event contracts.

---

## Database

PostgreSQL 16 with connection pooling (pg, min 2 / max 20). 118 SQL files in `migrations/`, numbered from `004_postgresql_baseline.sql` through `136_purge_names_in_crew_activity.sql` with gaps. The app applies them at boot and they follow an additive, idempotent convention.

Key tables: `users`, `user_sessions`, `festivals`, `festival_stages`, `festival_days`, `festival_sets`, `festival_profiles`, `crews`, `crew_members`, `crew_activity`, `crew_polls`, `crew_expenses`, `device_tokens`, `audit_log`, `user_roles`, `organizations`, `organization_members`, `organization_pending_members`, `artists`, `artist_suggestions`, `artist_match_reviews`, `refresh_tokens`, `login_failure_ips`, `user_blocks`, `user_reports`.

---

## Subsystem Map

Where to start reading when one of these features misbehaves.

### Expense settle-up

- `GET /crews/:crewId/expenses/settlement-plan` in `routes/expenses.ts` reads each member's balance in integer cents from `computeLedger` in `lib/db/stores/expenses.ts`.
- When a member leaves, `settleLedger` in that store counts everything they paid and forgives only their open balance. The plan lists those balances in `left`, and web and mobile print why.
- `simplifyDebts` in the same store is a pure greedy function. It matches the largest creditor with the largest debtor, so N members need at most N-1 transfers. It ignores any transfer of 1 cent or less.
- The route adds only the payee's payment handles to each transfer.
- A recorded payment is an expense with category `settlement`. `packages/shared/src/utils/money.ts` (`isSettlement`, `spendingExpenses`) keeps it out of spending totals.
- `packages/shared/src/utils/expenseSplit.ts` builds shares on the client in cents, with the same rounding as the server ledger.

### Lineup import

- Clients parse CSV, TSV or pasted names (`packages/shared/src/utils/lineupPaste.ts` and the lineup import utils) and post JSON rows. The server never sees the file.
- `routes/lineup-import.ts` has a preview route and a commit route. Both call `planLineupImport` in `lib/lineup-import-plan.ts`, a pure planner. Commit runs it again inside the write transaction (`lib/db/stores/lineup-imports.ts`), so the write matches the locked festival.
- Imports never delete. A field a row leaves out is untouched, and an empty string in a mapped field clears the value. The links of an artist in the repository are the exception: an empty cell leaves them, and the row says so.
- A row with names but no day, stage or time is an announced row. It goes into `festivals.lineup`, whose key and cover rules live in `packages/shared/src/utils/lineupCover.ts` (re-exported by `lib/lineup.ts`).
- Each commit is recorded, and the history route can undo it.
- Admin screens: `packages/web/src/components/admin/LineupImport.tsx` and `packages/mobile/app/admin/lineup-import.tsx`, both calling `lineupImportApi` from `@festie/shared`.

### Festival lifecycle: archived, deleted

A festival has two independent ways to leave the main list. They differ in what happens to its data.

- **Archived** (`festivals.archived_at`, migration 130) means past and kept for good. The festival stays readable and read-only: detail, sets, lineup, `/f/<slug>`, crews, picks, ratings and Wrap all keep working. Nothing purges it.
- **Deleted** (`festivals.deleted_at`) is the soft delete. `retention_cleanup()` hard-deletes the festival and its crews, picks and ratings 90 days later. The function is re-issued by later migrations (the newest is 126, which adds a clause for install events), so read the newest definition. It keys on `deleted_at` only, and `tests/festival-archive.test.ts` proves an archived festival that is not deleted survives it. The admin "Deleted" view lists them. Its endpoint (`GET /admin/festivals/archived`), the bulk delete endpoint (`POST /admin/bulk/archive-festivals`) and the `festival.archived` audit action keep names that are older than the archive feature.
- The auto-archive job (`lib/festival-archive.ts`, registered in `lib/background-tasks.ts`, hourly, leader only) sets `archived_at` on every published, active festival whose last day ended more than `FESTIVAL_ARCHIVE_GRACE_DAYS` ago (default 30, minimum 4; longer than the 3-day `wrap_ready` window). It computes the end in the festival's own time zone (06:00 after the last day, see `festivalEndMs`) and writes a `festival.auto_archived` audit row with actor type `system`. Drafts, deleted festivals and `archive_exempt` festivals are skipped.
- An admin archives now or unarchives with `POST /admin/festivals/:id/archive` and `/unarchive`. An unarchive sets `archive_exempt`, so the job never archives that festival again; an archive clears it.
- Reads: `GET /festivals` leaves archived festivals out, so older apps never show them. `GET /festivals/past` lists them (items carry `archivedAt`). The admin list holds every festival with `archivedAt`. Detail carries `archivedAt`.
- Read-only: `lib/archived-guard.ts` runs once on `/api/v1`, before every router. A write (not GET, HEAD or OPTIONS) whose path or body names an archived festival, directly or through a crew, profile or set id, gets 409 `FESTIVAL_ARCHIVED`. A platform admin passes. To cover a new festival-scoped write route, make sure `lookupFor` matches its path or body. Live location over Socket.IO is not stored and is not covered.
- Clients: `@festie/shared` holds `archivedFestivals`, `loadArchivedFestivals`, `useFestivalReadOnly` and the 409 handling (`packages/shared/src/services/festivalArchive.ts`). The web and mobile pickers end with a "Past festivals" row, and an "Archived · read-only" banner shows while an archived festival is open.

### Discord sign-in and the bot API

- `routes/oauth-discord.ts` runs Authorization Code with PKCE. The callback stores a one-time outcome and writes no identity and no session. `POST /oauth/discord/redeem` commits it. The web flow binds to a cookie and the app flow to a challenge and verifier pair.
- Sign-in stays off until `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `DISCORD_REDIRECT_URI` are all set (`OAUTH_DISCORD_ENABLED` in `lib/config.ts`). Migrations 131 and 132 add the identity and the sharing-consent record.
- `routes/bot.ts` serves the Discord bot at `/api/v1/bot`: `GET /discord-links` and `GET /picks`. It answers only from loopback with no proxy headers and a valid `X-Festie-Bot-Key`. Only the SHA-256 of the key is configured (`DISCORD_BOT_API_KEY_SHA256`). With no valid hash the whole router answers 404. Responses carry no email, username or Festie user id.
- Schemas: `lib/schemas/oauth-discord.ts` and `lib/schemas/bot.ts`. Web: `login-discord.tsx`, `discord-entry.tsx` and the Discord branch of `finish-signup.tsx`. Mobile: `packages/mobile/app/discord/[action].tsx`.

### Announcement delivery

- An admin creates an announcement through `routes/festival-announcements.ts`. The row waits in `festival_announcements` until its `sendAt`.
- `deliverDue()` in `lib/announcements.ts` expires late rows, claims due rows and pushes each one to everyone who joined the festival. `claimDue` uses SKIP LOCKED, so a row goes out once. An announcement for a deleted or unpublished (draft) festival is claimed but sent to nobody, and gets recipient count 0.
- Two callers run it: the 60-second sweep in `lib/background-tasks.ts` and the create route, for a send-now announcement.
- If a push never arrives, check the `announcements` job run metric, then the delivery log lines.

### Offline queue replay

- Web persists the queue in IndexedDB. Until IndexedDB has committed a write, a copy in localStorage (`festie-offline-unstored:*`) covers a reload. The next page load or drain moves a leftover copy into IndexedDB, and a sign-out removes it. A create that may be saved already is not sent again after 23 hours, because the server keeps its idempotency reply for 24: it surfaces as a failed sync (web only). The 23 hours count from the first attempt, which the queue notes before the request starts. `useOfflineQueueBridge` (`packages/web/src/hooks/`) hands it to `registerOfflineQueue` in `@festie/shared`. Mobile uses `packages/shared/src/services/offlineQueue.ts`, which persists to the storage adapter that `packages/mobile/bootstrap.ts` configures (AsyncStorage).
- Replay is oldest-first. `drainQueue` runs from `packages/mobile/components/OfflineBanner.tsx` on a NetInfo change, on app foreground, and on a backoff timer while writes stay pending. `markOnlineAndDrain` in `packages/shared/src/services/api.ts` also drains it when a successful request shows the app is back online.
- Entries older than 7 days (`MAX_QUEUE_AGE_MS`) are dropped and surface as a failed sync. A transient failure retries up to 5 times. A permanent 4xx moves the entry to `uiStore.failedSync` for the user to retry or dismiss.
- The server can save a create although its answer is lost. The next list read then has the server's row, and `isSaved` in `packages/shared/src/utils/inFlightRows.ts` hides the waiting row. It compares the creator, the content and the time, because the server does not return the idempotency key. The queue still sends the create with its old key, so the server returns the stored answer and makes no second row. The pair lives in memory. If the person removes the server's row and reloads, the waiting row shows until the queue gets its answer.
- SOS routes are never queued. They are online-only (see the comment in `api.ts`).

### Set status

- `getSetStatus` in `packages/shared/src/utils/setStatus.ts` returns `tba`, `live`, `soon` (30 minutes or less), `upcoming` (up to 2 hours), `later` or `past`. It is pure: the caller passes `now`.
- A start before 06:00 belongs to the previous festival day, and `getSetTimeBounds` handles the rollover. With a festival time zone, bounds are absolute epoch milliseconds, so `now` must be a real `Date`.
- Web and mobile consume it through `useSetStatus` (`packages/web/src/hooks/useSetStatus.ts`, `packages/mobile/hooks/useSetStatus.ts`). Fix wrong live or past badges in the shared function, not in the hooks.

---

## Key Design Patterns

For existing helpers, components and queries by task, see [`docs/REUSE.md`](./docs/REUSE.md).

### Dependency Injection via Factory Functions

The central architectural pattern. Every route module exports a factory that receives the full `deps` object (pool, redis, config, io, log, stores, schemas, helpers, etc.) and returns an Express Router. This makes routes testable with swapped dependencies and keeps the dependency graph explicit.

### Multi-Tier Rate Limiting

- **In-memory** (single process): per-IP API limit, per-IP auth limit, per-userId auth limit
- **Redis-backed**: counters live in Redis when it is reachable, so they survive a restart
- **Graceful fallback**: if Redis is unavailable, falls back to in-memory with logged warning
- In-memory maps are capped at 10,000 entries and drop the oldest entry first

### Session Security

- Scrypt password hashing (64-byte derived key, random 16-byte salt). Google, Apple and Discord sign-in are also supported
- SHA-256 hashed session tokens (32 bytes random, never stored in plaintext)
- Session rows live in Postgres (`user_sessions`), with a 24-hour TTL (`SESSION_TTL`)
- HTTP-only cookies. `COOKIE_SAME_SITE` defaults to `lax`, and `COOKIE_SECURE` is configurable
- At most `USER_SESSION_MAX` (default 10) concurrent sessions per user; a new login evicts the least recently used
- Evicted sessions immediately disconnected via Socket.IO

### Real-Time (Socket.IO)

- Festival rooms for scoped broadcasts
- Presence tracking with debounced updates (200ms)
- Redis adapter for pub/sub across processes
- Push notifications (FCM, APNs, Web Push) with DND support

### API Response Format

```ts
// Success (meta only when a route sends it)
{ data, error: null, meta? }

// Error
{ data: null, error: { message, status, code?, retryable } }
```

`lib/response.ts` builds both shapes. There is no `ok` field. A few routes send their own content type (platform files, Prometheus text, iCalendar, HTML pages).

`lib/openapi.ts` generates the API spec. Swagger UI at `/api/docs` and `/api/docs/openapi.json` are mounted only when `NODE_ENV` is not `production`, so the live site answers 404 there.

---

## Runtime

- **Single process.** The server runs as one Node process. `npm run build` (`scripts/build.mjs`, esbuild) creates `dist/` and the worker bundles. `dist/` is gitignored, so it is built on each target.
- **One PM2 instance is a deliberate limit.** The `shortcut:` comments in `lib/` and `routes/` (for example in `lib/emitter.ts` and `lib/lineup.ts`) assume it, so read them before you scale out.
- **Cluster mode stays off.** `lib/email.ts` send idempotency and two limiters in `routes/email-auth.ts` hold per-process state.
- **Redis 7** serves rate limits, the Socket.IO adapter, presence, the live-location cache, and the cache invalidation bus.
- Deployment and operations are run privately and are not documented in this repository.

### Environment Variables

In production the server refuses to start without `PUBLIC_ORIGIN`, `DATABASE_URL` and `SESSION_SECRET`. It also needs `WEBHOOK_TOKEN_HMAC_KEY` when `FCM_RETRY_WEBHOOK_URL` is set, and `EMAIL_FROM` must use a festie.us address when set. `FIREBASE_CREDENTIALS_PATH` (push) and `RESEND_API_KEY` (email) default to empty. `REDIS_URL` defaults to `redis://127.0.0.1:6379`. All are read through `lib/config.ts`.

---

## Testing

Tests use Node's built-in test runner (`node:test` + `node:assert`). 345 backend test files in `tests/*.test.ts` covering:

- Unit tests (`tests/unit.test.ts`)
- Integration tests (`tests/integration-*.test.ts`) -- auth, festivals, picks, crews, notifications, admin, export, sockets
- Critical path tests (`tests/critical-paths.test.ts`) -- end-to-end user journeys
- Hardening tests (`tests/hardening.test.ts`) -- security, rate limits, session edge cases
- Feature tests -- email-auth, crew-features, lineup-import, share, profiles, ratings, notifications
- E2E tests (`tests/e2e/*.spec.ts`, 18 specs) -- Playwright browser automation
- Web, shared and mobile packages use vitest (`pnpm --dir packages --filter <package> test`)

```bash
npm test              # All backend tests (sequential)
npm run test:unit     # Unit tests only
npm run test:e2e      # Playwright E2E
npm run test:coverage # c8 coverage report
```
