# Reuse catalog

Before you write a new helper, component or query, check this catalog.

Each group starts from a job that a developer begins with. Each entry gives the name, the path, what it does and one example caller.
Paths are relative to the repository root.
If web and mobile both need a new helper, add it to `@festie/shared`.

## Groups

1. [Add an authenticated route](#add-an-authenticated-route)
2. [Add a crew-scoped route](#add-a-crew-scoped-route)
3. [Add an admin or festival-scoped admin route](#add-an-admin-or-festival-scoped-admin-route)
4. [Write an audit row](#write-an-audit-row)
5. [Add a paginated list endpoint](#add-a-paginated-list-endpoint)
6. [Add a store query or a transaction](#add-a-store-query-or-a-transaction)
7. [Add a socket event](#add-a-socket-event)
8. [Connect a socket, resync on reconnect or revoke access](#connect-a-socket-resync-on-reconnect-or-revoke-access)
9. [Queue an offline write](#queue-an-offline-write)
10. [Format a set time](#format-a-set-time)
11. [Work with festival time zones and days](#work-with-festival-time-zones-and-days)
12. [Show set or festival status](#show-set-or-festival-status)
13. [Pick a set or detect clashes](#pick-a-set-or-detect-clashes)
14. [Split money](#split-money)
15. [Check crew owner, capacity or invite](#check-crew-owner-capacity-or-invite)
16. [Schedule a reminder or export a calendar](#schedule-a-reminder-or-export-a-calendar)
17. [Keep a backend copy of a shared rule in sync](#keep-a-backend-copy-of-a-shared-rule-in-sync)
18. [Add a web route or screen](#add-a-web-route-or-screen)
19. [Add a form on web](#add-a-form-on-web)
20. [Add a web button, dialog or sheet](#add-a-web-button-dialog-or-sheet)
21. [Show a toast or undo](#show-a-toast-or-undo)
22. [Use small web helpers](#use-small-web-helpers)
23. [Add a mobile screen](#add-a-mobile-screen)
24. [Style mobile text, colour and icons](#style-mobile-text-colour-and-icons)
25. [Add a mobile button, form control or sheet](#add-a-mobile-button-form-control-or-sheet)
26. [Read location or compute distance](#read-location-or-compute-distance)
27. [Add a backend integration test](#add-a-backend-integration-test)
28. [Add a test with a crew, users or a festival profile](#add-a-test-with-a-crew-users-or-a-festival-profile)
29. [Add a route or script test without a database](#add-a-route-or-script-test-without-a-database)
30. [Add a web, shared or mobile unit test](#add-a-web-shared-or-mobile-unit-test)
31. [Add an end-to-end browser test](#add-an-end-to-end-browser-test)
32. [Guard route security in tests](#guard-route-security-in-tests)

## Add an authenticated route

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `userAuth` | `lib/app-context/session.ts` | Resolves session token, sets req.user/userToken/userAuthSource or sends 401 AUTH_REQUIRED. | `routes/crew-polls.ts` |
| `rateLimit(max, scope)` | `lib/rate-limiting.ts` | Per-user/per-IP scoped limiter; use a unique scope string per route. | `routes/crew-polls.ts` |
| `validate / validateQuery / validateParams` | `lib/schemas/middleware.ts` | Zod middleware; 400 VALIDATION_ERROR with fields; sets req.validatedBody/Query/Params. | `routes/crew-polls.ts` |
| `sendSuccess / sendError / ErrorCodes` | `lib/response.ts` | Builds the { data, error } envelope. | `routes/crew-polls.ts` |
| `crewIdParams, festivalIdParams, genericIdParams` | `lib/schemas/params.ts` | Zod param schemas. | `routes/crew-polls.ts` |
| `Zod request schemas` | `lib/schemas.ts` | Server-side validation for every API input; web shares types via @festie/shared. | `lib/app-context/index.ts` |

## Add a crew-scoped route

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `crewMembership(deps)` | `lib/app-context/session.ts` | Route middleware for one crew. Calls `stores.crews.getMember`, sends 403 'Not a crew member' and sets `req.membership`. Mount after userAuth and validateParams(crewIdParams). Build it once per route file, as `crewMember`. | `routes/crew-polls.ts` |
| `resolveCrewOwnership` | `routes/crews.ts` | Loads a crew, sends 404 if it is missing and 403 unless the caller owns it. Local to routes/crews.ts. | `routes/crew-invites.ts` |
| `logCrewActivity(deps, entry)` | `lib/db/stores/activity.ts` | Writes a crew feed row and pushes it to the crew room. Never throws: it logs a failure. Use `void` when the response must not wait. | `routes/crew-polls.ts` |
| `ensureFestivalProfile / profileRefusal` | `lib/festival-profile.ts` | Gets or creates the caller's profile in the crew's festival; profileRefusal maps its error to the status, code and message to send. | `routes/crew-invites.ts` |
| `coarsePosition` | `lib/sos-raise.ts` | The only position shape an SOS or a check-in timer may keep or send: 4 decimals, accuracy and capture time. | `routes/crew-sos.ts` |

## Add an admin or festival-scoped admin route

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `adminAuth` | `lib/app-context/session.ts` | Session check then hasRole admin or 403; sets req.isAdmin used by audit middleware. | `routes/admin-users.ts` |
| `adminWriteLimit` | `routes/admin.ts` | Per-router const rateLimit(config.ADMIN_WRITE_RATE_LIMIT_MAX, 'admin-write'). Other route files get it from ctx. | `routes/admin-bulk.ts` |
| `requireRecentAuth` | `lib/app-context/session.ts` | 403 REAUTH_REQUIRED unless password re-entered recently. | `routes/admin-bulk.ts` |
| `festivalAccess({ action, param, allow })` | `lib/app-context/session.ts` | Admin passes everywhere. An organization member passes only on the /manage mount, by role, organization status and `allow`; others get 403 (404 on /manage). Sets req.festivalRole, req.festivalId and req.organizationId; tagged for the access-matrix test. | `routes/lineup-announce.ts` |
| `orgAccess({ action })` | `lib/app-context/session.ts` | The same rules for a create that names `organizationId` in the body. | `routes/manage.ts` |
| `verifiedOrganizationOnly` | `lib/app-context/session.ts` | An `allow` rule for festivalAccess: only a member of a verified organization passes. An admin always does. | `routes/lineup-announce.ts` |
| `organizerAudience / organizerEngagement` | `lib/organizer-engagement.ts` | The floor on what an organizer learns about attendees: nothing under 20 joined users, counts under 5 hidden. | `routes/manage.ts` |
| `buildFestivalMounts adminGuard` | `lib/festival-mounts.ts` | Admin festival routers mount behind adminGuard = [deps.adminAuth]. | `lib/festival-mounts.ts` |
| `setNoStore` | `lib/app-context/cookies.ts` | Sets no-store cache headers; call on admin reads and writes. | `routes/admin-users.ts` |
| `festivalExistsOr404` | `lib/helpers/festival-exists.ts` | Takes the result of a festival existence lookup; sends the 404 `Festival not found` (NOT_FOUND) and returns false when it is missing. | `routes/manage.ts` (engagement route) |

## Write an audit row

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `AUDIT_ACTIONS` | `lib/audit-actions.ts` | Only allowed action strings; also holds genericAuditAction. | `routes/festivals.ts` |
| `createAuditMiddleware` | `lib/audit-middleware.ts` | Generic fallback row per mutating request unless res.locals.auditWritten. | `lib/audit-middleware.ts` |
| `writeAudit (local, admin-users)` | `routes/admin-users.ts` | Swallows failure, sets auditWritten after success. Use until a shared helper exists. | `routes/admin-users.ts` |

## Add a paginated list endpoint

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `parsePageParams` | `lib/pagination.ts` | Reads limit/pageSize and cursor/after from a query, clamps limit to defaultSize and maxSize. | `routes/notifications.ts` |
| `paginateArray (encodeCursor, decodeCursor) / buildPaginatedResponse` | `lib/pagination.ts` | In-memory cursor pagination over an array for small, already-loaded lists. buildPaginatedResponse builds the paginated response. | `routes/profiles.ts` |
| `DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MAX_PUBLIC_PAGE_SIZE` | `lib/pagination.ts` | Named page-size constants: default 50, admin cap 200, public cap 100. | `lib/schemas/query.ts` |
| `paginationQuery, adminAuditQuery` | `lib/schemas/query.ts` | Zod query schemas for cursor and limit, including the NUL-byte cursor check that prevents a 500. | `routes/activity.ts` |
| `Keyset pattern: activity.getByCrew` | `lib/db/stores/activity.ts` | Reference store query: limit+1, (created_at, id) < cursor, nextCursor from the last row. | `routes/activity.ts` |

## Add a store query or a transaction

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `withTransaction` | `lib/db/connection.ts` | Runs fn(client) between BEGIN and COMMIT, rolls back on error without masking it, and releases the client. | `lib/db/stores/crews.ts` |
| `withTransactionRetry` | `lib/db/connection.ts` | withTransaction retried up to 3 times on deadlock (40P01) or serialization failure (40001); fn must touch only the database. | `lib/db/stores/festivals.ts` |
| `isRetryableTxError` | `lib/db/connection.ts` | True for the two codes withTransactionRetry retries; a route answers them with 503 `Festie is busy. Try again.` | `routes/festivals.ts` |
| `createArtistErrorSender` | `lib/helpers/artist-error.ts` | Returns `sendArtistError(res, error, what)`: the status, code and message every artist route sends for a failure. | `routes/manage-artists.ts` |
| `mergeSynced` | `lib/db/stores/artists-helpers.ts` | Adds one artist's synced festivals to a batch, so a festival that several artists changed is refreshed once. | `lib/spotify-refresh.ts` |
| `lockFestivalAny` | `lib/db/stores/festival-lock.ts` | SELECT ... FOR UPDATE on a festival row including soft-deleted ones. Global lock order is festivals by id, then artists by id. | `lib/db/stores/artists-helpers.ts` |
| `festivalIdsUsingAny` | `lib/db/stores/artists-helpers.ts` | Lists the festivals (archived included) that list the given artists, in id order, taking no locks, so they can be locked in the right order. It is file-private. | `lib/db/stores/artists-helpers.ts` |
| `createStores` | `lib/db/index.ts` | Wires every store factory to the pool and returns the stores object; a new store is registered here. | `lib/app-context/index.ts` |
| `createUtils (mapProfileRow, parseMessageRow, toISOString, buildFestivalRecords)` | `lib/db/utils.ts` | Shared row mappers and the single-query festival tree (stages, days, sets) built with json_agg. | `lib/db/stores/profiles.ts` |
| `parseJsonObject / serializeJson` | `lib/db/connection.ts` | Reads a JSON or JSONB column into an object with a fallback and a small cache, and writes one back as a string. | `lib/db/utils.ts` |
| `createDbLatencyTracker` | `lib/db/latency.ts` | Records per-query latency for the pool. | `lib/app-context/index.ts` |
| `buildFestivalRecords` | `lib/db/utils.ts` | Returns every non-deleted festival with stages, days and sets in one query. | `lib/db/stores/festivals.ts` |
| `splitSqlStatements` | `lib/db/sql-split.ts` | Splits a migration file into statements for the runner; also exports stripSqlComments and usesConcurrently. | `lib/planner-db-pg.ts` |
| `isoOrNull` | `lib/account-export-records.ts` | Date or string to ISO string, or null when falsy. | `lib/account-export-records.ts` |

## Add a socket event

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `createSocketEmitter (crewExpenseAdded and siblings)` | `lib/emitter.ts` | Central broadcast layer that stamps _v and batches profile events; it also holds the crew helpers. Add new crew/festival events here, not inline in a route. | `routes/expenses.ts` |
| `ServerToClientEvents typed event map` | `packages/shared/src/types/socket-events.ts` | Names every server-to-client event and its payload type; add the event and payload interface here first. | `packages/shared/src/hooks/useCrewRealtime.ts` |
| `route* pure routers (crewEventRouter)` | `packages/shared/src/realtime/crewEventRouter.ts` | Turns a raw payload into an intent after the active-crew guard; add a routeX plus an intent type per event. | `packages/shared/src/hooks/useCrewRealtime.ts` |
| `CrewRealtimeSink and createStoreSink` | `packages/shared/src/realtime/crewRealtimeSink.ts` | Destination seam; implement the new method in the store sink (mobile, createStoreSink) and the query sink (web). | `packages/mobile/hooks/useRealtimeSync.ts` |
| `useCrewRealtime` | `packages/shared/src/hooks/useCrewRealtime.ts` | Registers all crew:*, location:* and sos:* listeners, owns join:crew/leave:crew and the reconnect resync. | `packages/mobile/hooks/useRealtimeSync.ts` |

## Connect a socket, resync on reconnect or revoke access

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `createSocket` | `packages/shared/src/services/socket.ts` | Builds the socket with SOCKET_RECONNECTION_CONFIG, 401/403 handling and online/visibility revive on the web. | `packages/shared/src/hooks/useSocket.ts` |
| `SOCKET_RECONNECTION_CONFIG` | `packages/shared/src/constants/config.ts` | Single reconnection backoff setting for every client. | `packages/shared/src/services/socket.ts` |
| `setLiveSocket / useLiveSocket` | `packages/mobile/lib/liveSocket.ts` | Module-level holder so the live-location publisher can read the one socket useRealtimeSync owns. | `packages/mobile/hooks/useRealtimeSync.ts` |
| `onReconnectResync / onSosResync sink hooks` | `packages/shared/src/hooks/useCrewRealtime.ts` | Re-read crew data on a reconnect (connectedBefore flag); sinks skip while offline writes are queued, and useCrewRealtime calls onReconnectResync once more when that queue is empty or a write was refused. | `packages/web/src/hooks/useCrewQuerySink.ts` |
| `RECONNECT_FESTIVAL_RELOAD_GAP_MS pattern` | `packages/shared/src/hooks/useRealtimeSync.ts` | Profiles and crews reload on every reconnect; the full festival reloads only after a 60 s gap. Web and mobile both get it through useRealtimeStoreSync. A pending festival reload covers the profiles and reads them once more if that part fails. A foreground backfill waits up to 2 s for a reconnecting socket. | `packages/shared/src/hooks/useRealtimeSync.ts` |
| `removeProfileSockets / removeFestivalSockets / disconnectUserSockets` | `lib/presence.ts` | Server-side socket revocation helpers for festival presence and sessions. | `routes/profiles.ts` |
| `useRevocationRealtime and applyCrewAccessRevoked` | `packages/shared/src/hooks/useRevocationRealtime.ts` | Handles session:revoked, crew:access-revoked, crew:member-kicked; the caller supplies only navigation or toast. | `packages/web/src/hooks/useRealtimeSync.ts` |
| `useLiveLocationPublisher` | `packages/shared/src/hooks/useLiveLocationPublisher.ts` | Emits location:share/update/stop on the shared socket with ack handling. | `packages/shared/src/hooks/useLiveShareSession.ts` |

## Queue an offline write

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `api.post/put/patch/delete options clientId, offlineLabel, onOptimisticCreate` | `packages/shared/src/services/api.ts` | Eligible writes are queued automatically when offline and return an optimistic result; coalescing key is clientId. | `packages/shared/src/services/caught.ts` |
| `isOfflineEligible / OFFLINE_ELIGIBLE_PATTERNS` | `packages/shared/src/services/api.ts` | Whitelist of replay-safe paths; SOS, check-in and live-location are deliberately absent. Add new offline-safe paths here. | `packages/shared/src/services/api.ts` |
| `sendAsMember` | `packages/shared/src/services/ratings.ts` | Sends a mark or a rating of a set; on the 404 of a person who never joined, it joins the festival of the set and sends once more. | `packages/shared/src/services/caught.ts` |
| `canQueueOnEdgeError` | `packages/shared/src/services/errors.ts` | Decides whether a mutation that got a Cloudflare edge 5xx may be queued (POST only if the origin certainly did not run it). | `packages/shared/src/services/api.ts` |
| `Idempotency-Key header and createIdempotencyMiddleware` | `lib/idempotency-middleware.ts` | Mounted on /api/v1. The server caches the JSON response per principal and key within IDEMPOTENCY_TTL and replays it; 5xx is never cached. | `packages/shared/src/services/offlineQueue.ts` |
| `drainQueue (native)` | `packages/shared/src/services/offlineQueue.ts` | Oldest-first, re-entrancy-guarded replay with no-silent-drops handling. | `packages/mobile/components/OfflineBanner.tsx` |
| `useOfflineQueueBridge (web) / window.__festieQueue` | `packages/web/src/hooks/useOfflineQueueBridge.ts` | Installs the web IndexedDB queue bridge and drains on mount and on the online event. | `packages/shared/src/services/api.ts` |
| `registerCreateReconciler and extractRealId` | `packages/shared/src/services/offlineQueue.ts` | Swaps the optimistic placeholder for the server entity after a replayed POST; extractRealId reads the id from envelopes. | `packages/shared/src/stores/crewStore.ts` |
| `beginInFlight, settleRow, rowKey, mergeInFlight` | `packages/shared/src/utils/inFlightRows.ts` | In-flight placeholder for an online crew create: the row shows at once, the POST answer takes its index and React key, a failed POST removes it. Not the offline `_optimistic` row. | `packages/shared/src/stores/crewStore.ts` |
| `keepUnsent, isSaved, isRowOf` | `packages/shared/src/utils/inFlightRows.ts` | Keeps the row of a create that waits or that the server refused when a list is read again, until it is dismissed or sent. A create whose answer was lost gives way to the server's own row (`isSaved`). The crewStore loaders call it; on the website `guardCrewRows` (`packages/web/src/lib/queryPersist.ts`) does it for every query-cache list. | `packages/shared/src/stores/crewStore.ts` |
| `unlessHeld, holdsAll, settledHere` | `packages/shared/src/utils/inFlightRows.ts` | Skips the reload when a socket echo names only rows the list already holds; waits for an open create first. Both crew sinks use it. | `packages/shared/src/realtime/crewRealtimeSink.ts` |
| `withMyVotes` | `packages/shared/src/stores/crewStore.ts` | Replaces one member's votes on a poll with the chosen indexes, for an optimistic vote or a crew:poll-voted event. | `packages/web/src/hooks/useCrewQuerySink.ts` |
| `surfaceFailedSync, hydrateFailedSync, retryFailed` | `packages/shared/src/services/offlineQueue.ts` | Persists failed items so they survive a restart and supports retry or dismiss; surfaceFailedSync keeps the note of the failed rating it replaces; retryFailed re-enqueues and drains. | `packages/mobile/components/OfflineBanner.tsx` |
| `hasNewerWrite` | `packages/shared/src/services/offlineQueue.ts` | True when the queue holds an edit of the same thing, or a patch of the same row that sets all of its fields, made at or after a given time. An older write must then not replace it or be offered for Try again. Pass the body. Both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts` |
| `rewriteQueued` | `packages/shared/src/services/offlineQueue.ts` | Changes or drops pending entries in one atomic step, on whichever queue the platform uses. | `packages/shared/src/services/api.ts` |
| `leftToQueue` | `packages/shared/src/services/offlineQueue.ts` | What to queue of a write made earlier (Try again, or a request that timed out): without the sets that newer queued pick writes name, an unsent rating note with the newer queued stars, or null when newer edits replace all of it. Both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts` |
| `madeAtOf` | `packages/shared/src/services/offlineQueue.ts` | When the edit behind a queued write was made; `createdAt` is only when it was queued. Compare edits with this one. | `packages/web/src/hooks/useOfflineQueue.ts` |
| `leftAfterSent` | `packages/shared/src/services/offlineQueue.ts` | What a later drain must still send of an older pending entry once a newer write went out, or null when nothing is left. An unsent rating note stays, with the new stars. Direct writes and both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts` |
| `forgetSentPicks` | `packages/shared/src/services/offlineQueue.ts` | Takes the sets of a sent pick write out of the older failed ones, so Try again cannot put an old pick back. Direct writes and both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts` |
| `withoutNewerPicks` | `packages/shared/src/services/pickDeltas.ts` | An older queued pick write without the sets a newer one names, or null when none is left. A whole note or reminder map from an older app version takes the newer deltas instead, and a newer whole map replaces it (null). | `packages/shared/src/services/api.ts` |
| `withQueuedNoteBases` | `packages/shared/src/services/pickDeltas.ts` | A note save that replaces a queued one also names the texts that one was typed over, so the server does not take them for a text of another device. Both offline queues call it where they replace an entry. | `packages/web/src/hooks/useOfflineQueue.ts` |
| `mergeWithQueued` | `packages/shared/src/services/ratingQueueMerge.ts` | Merges a new write with the queued one it replaces: a rating without a note carries the queued note ('' after a queued DELETE), and an act marked again after a queued un-mark carries the want-to-see priority. The merged write gets its own idempotency key. Both offline queues call it where they replace an entry. | `packages/web/src/hooks/useOfflineQueue.ts` |
| `parseRetryAfterMs, isEdgeUnavailable` | `packages/shared/src/services/errors.ts` | Shared retry vocabulary. MAX_RETRIES is exported from errors.ts and re-exported by offlineQueue.ts. MAX_QUEUE_AGE_MS is exported from offlineQueue.ts. | `packages/shared/src/hooks/useCrewSections.ts` |
| `useOffline` | `packages/shared/src/hooks/useOffline.ts` | Seeds and tracks uiStore.offlineMode from window online/offline events (web); mobile uses NetInfo in OfflineBanner. Runs startOfflineProbe on the web. | `packages/web/src/components/layout/AppShell.tsx` |
| `startOfflineProbe` | `packages/shared/src/services/offlineProbe.ts` | While changes wait and the app is offline on a line that works, asks the server after 5 seconds, then waits twice as long each time, up to 5 minutes. Only while the app is on screen. The first answer starts the drain. | `packages/shared/src/hooks/useOffline.ts` |
| `dropWaitingPositions` | `packages/shared/src/services/offlineQueue.ts` | Takes the position out of every crew status that waits in the queue or the failed list, and keeps the status. For "stop all sharing". | `packages/shared/src/services/sharing.ts` |

## Format a set time

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `formatTime` | `packages/shared/src/utils/format.ts` | Turns an HH:MM string into a 12-hour label for the UI. | `packages/web/src/components/account/NotificationSection.tsx` |
| `formatSetTimeRange / spokenSetTimeRange` | `packages/shared/src/utils/scheduleFormat.ts` | The one start to end text of a set, on every row, tile and sheet ("1–2:25 PM"), and the same times for a spoken label ("1:00 PM to 2:25 PM"). | `packages/mobile/components/SetCardMobile.tsx` |
| `formatClock12 (backend)` | `lib/time-zone.ts` | Backend 12-hour clock label for emails, reminders and public pages (mirror of shared formatTime). | `lib/reminder-scheduler.ts` |
| `scheduleFormat helpers` | `packages/shared/src/utils/scheduleFormat.ts` | Formats countdowns, durations and start-time order for schedule views and images. | `packages/shared/src/utils/myDay.ts` |
| `inboxRowSign / inboxRowPerson / inboxAge` | `packages/shared/src/utils/inboxRow.ts` | The sign or face an inbox row starts with, whether it is urgent, and its age ("4 min"). Both apps use it. | `packages/web/src/routes/inbox.tsx` |
| `formatSpan` | `packages/shared/src/utils/formatSpan.ts` | A length of time from whole minutes ("1 h 20 min"), or short for a narrow tile ("1h 20m"). | `packages/shared/src/utils/nowNext.ts` |
| `fmtStartsIn / fmtTimeLeft` | `packages/shared/src/utils/nowNext.ts` | "in 25 min" or "Sat 8:00 PM" until a set starts, and "12 min left" while it plays. | `packages/web/src/components/festival-mode/NowHero.tsx` |
| `DAY_COPY` | `packages/shared/src/constants/dayCopy.ts` | The words of the lineup and the festival day: lead, clash, split, reminder. Import it by path. | `packages/shared/src/utils/nextLead.ts` |
| `meetAtFromWallInput / meetAtToWallInput / meetingTimeDisplay` | `packages/shared/src/utils/meetingTime.ts` | Converts between festival wall time inputs and stored ISO meet-at times. | `packages/web/src/components/crew/MeetingPointsTab.tsx` |

## Work with festival time zones and days

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `resolveFestivalTimeZone` | `packages/shared/src/utils/festivalTime.ts` | Returns the festival valid IANA zone or undefined for device-local. | `packages/web/src/components/crew/ActivityTab.tsx` |
| `zonedWallTimeToMs (shared)` | `packages/shared/src/utils/setStatus.ts` | DST-safe epoch ms for a date string and time in an IANA zone. | `packages/shared/src/utils/offlineReminder.ts` |
| `zonedWallTimeToMs (backend)` | `lib/time-zone.ts` | Wrapper of the shared function taking year, month, day, hour, minute, zone; returns NaN on bad input. | `lib/festival-archive.ts` |
| `festivalStartMinutes / setMinuteRange` | `packages/shared/src/utils/setStatus.ts` | Minutes from the logical day midnight; starts before 06:00 count as after midnight and ends roll forward. | `packages/web/src/components/features/TimelineGrid.tsx` |
| `FESTIVAL_DAY_START_HOUR / startsAfterMidnight` | `packages/shared/src/utils/setStatus.ts` | The 06:00 day boundary constant and an after-midnight test for a start time. | `packages/web/src/components/admin/SetEditor.tsx` |
| `dayOfStart` | `packages/shared/src/utils/calendarDays.ts` | The day to name beside a start time: a set at 12:30 AM in the list of Wednesday starts on Thursday. A heading over a list keeps the festival day. Import it by path. | `packages/shared/src/utils/scheduleFormat.ts` |
| `calendarDaysUntil / dateKeyAt` | `packages/shared/src/utils/calendarDays.ts` | Dates (not hours) until a day, and the date of an instant, in the festival zone. The invite page and Now & Next count with it. Import it by path. | `lib/invite-preview.ts` |
| `festivalStartMinutes / setMinuteRange (backend)` | `lib/time-zone.ts` | Server re-export of the shared functions. | `lib/festival-page.ts` |
| `headerCloth / scheduleRowHtml (backend)` | `lib/helpers/public-page.ts` | The page title on a flag in one colour, and one set as a row (time, stage colour, act, stage), for a public server page. Their styles are `clothCss`, `scheduleCss` and `pageFrameCss`. | `lib/festival-page.ts` |
| `getSetTimeBounds / isSetScheduled / isAfterMidnight` | `packages/shared/src/utils/setStatus.ts` | Epoch bounds for a set from its day and zone; checks the set dayIndex is a real day. | `packages/shared/src/utils/polls.ts` |
| `logicalDayIndexAt` | `packages/shared/src/utils/nowNext.ts` | Index of the logical festival day that holds a given instant in the festival zone. | `packages/web/src/components/layout/SubHeader.tsx` |
| `computeSetStartMs (in reminder-scheduler)` | `lib/reminder-scheduler.ts` | Set start epoch for reminders: reads a stored day and time, then calls getSetTimeBounds. | `lib/reminder-scheduler.ts` |

## Show set or festival status

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `getSetStatus` | `packages/shared/src/utils/setStatus.ts` | Returns past, live, upcoming, soon, later or tba for a set at a given instant and festival zone. | `packages/web/src/hooks/useSetStatus.ts` |
| `useSetStatus (mobile hook)` | `packages/mobile/hooks/useSetStatus.ts` | Feeds getSetStatus with the store days, festival zone and shared clock. Returns live, soon, upcoming or past for a set. | `packages/mobile/components/SetCardMobile.tsx` |
| `useSetStatus / getStageName` | `packages/web/src/hooks/useSetStatus.ts, packages/shared/src/hooks/useFestival.ts` | Live/upcoming/past set state; stage name lookup (returns undefined when unknown). | `packages/web/src/components/features/SetCard.tsx` |
| `festivalStatus / isFestivalOver / festivalPhase / hasSetStarted` | `packages/shared/src/utils/festivalTime.ts` | Festival-level upcoming/ongoing/past state and whether a given set has started. | `packages/web/src/components/layout/SubHeader.tsx` |
| `useFestivalEnded` | `packages/shared/src/hooks/useFestivalReadOnly.ts` | True once a festival is over or archived. Pass the crew to ask about the crew's festival. Use it to hide offers to plan ahead; use `useFestivalReadOnly` to lock writes. | `packages/web/src/routes/picks.tsx` |
| `archivedMark / archivedCountLine` | `packages/shared/src/utils/caught.ts` | Read-only mark text for a caught row and the count line on an archived festival. A missed mark wins over a rating; a rated set without a mark counts as seen. | `packages/mobile/app/caught.tsx`, `packages/web/src/routes/caught.tsx` |
| `useNow` | `packages/mobile/hooks/useNow.ts` | One shared interval clock that snaps to real time on app foreground. Use it instead of per-component setInterval. | `packages/mobile/hooks/useSetStatus.ts` |
| `selectNowNext` | `packages/shared/src/utils/nowNext.ts` | Current and upcoming picked sets plus the festival phase. Pass `picks ?? {}` for a signed-in viewer, because no picks means the whole lineup. | `packages/mobile/components/NowNextStrip.tsx` |
| `nextLead` | `packages/shared/src/utils/nextLead.ts` | What is next for me today: the pick that leads, its label and its big answer. Import it by path. | None yet; the lead of the new screens starts here. |
| `SetRow, TimeRow, PickMark, NextLead, ProgressLine` | `packages/web/src/components/day/`, `packages/mobile/components/day/` | The row of a set in any list, the row that leads with the time, the pick at its end, the lead and the thin progress line. Same props on both. Their words come from `packages/shared/src/utils/dayRows.ts`. On a web page without picks or clashes use `PlainRow`, which loads less. | `packages/web/src/routes/caught.tsx`, `packages/web/src/routes/rate.tsx`, `packages/mobile/app/caught.tsx`, `packages/mobile/app/rate.tsx`. See `DayRows.stories.tsx`. |
| `FoldHeading, BackLink, caughtRows` | `packages/web/src/components/ui/`, `packages/shared/src/utils/caughtRows.ts` | The heading of a day that folds, the quiet way back above a web title, and the words of the caught list and of Rate your night. Import `caughtRows` by path. | `packages/web/src/routes/caught.tsx`, `packages/web/src/routes/rate.tsx`, `packages/web/src/routes/crew-plan.tsx`, `packages/mobile/app/caught.tsx`, `packages/mobile/app/rate.tsx` |
| `useWrapUpBalance / refreshDayOf` | `packages/shared/src/hooks/useWrapUpBalance.ts, useDayOf.ts` | The crew wrap-up balance with its load state, and the pull-to-refresh of the Now & Next page. | `packages/web/src/routes/festival-mode.tsx` |
| `signalStateFor / signalAgeNumeral / FreshnessChip` | `packages/shared/src/utils/signalState.ts` | Maps cache age and offline mode to the signal state (live, aging, stale, offline; 5 and 60 minute thresholds) and the age numeral. Web draws it with `SignalDot`. | `packages/mobile/components/FreshnessChip.tsx` |
| `shared time and set maths` | `packages/shared/src/utils/festivalTime.ts` | getSetTimeBounds, getSetStatus, resolveFestivalTimeZone, timeAgo and related helpers. The one place for time rules. | `packages/mobile/components/CrewPolls.tsx` |
| `clearScheduleFilters / scheduleEmptyReason` | `packages/shared/src/stores/festivalUIStore.ts, packages/shared/src/utils/scheduleFilters.ts` | Resets every schedule filter in one write (keepSearch keeps the search text), and names the filter that narrows the day ('day' means none). Add a new filter to both. | `packages/web/src/components/layout/ScheduleResultsRow.tsx` |

## Pick a set or detect clashes

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `detectConflicts / clashBadgeBySetId` | `packages/shared/src/utils/conflicts.ts` | Finds overlapping picked sets on the same day, with must-vs-must flag and per-set badges. | `packages/web/src/routes/cards.tsx` |
| `clashingSets` | `packages/shared/src/utils/conflicts.ts` | The picked sets that overlap one set. The caller chooses the picks: `selectMyPicks` includes a guest's. | `packages/mobile/app/set/[setId].tsx` |
| `useSetCrew` | `packages/shared/src/hooks/useSetCrew.ts` | Who else picked a set, limited to the open crew and without blocked members. | `packages/web/src/components/features/useDetailPanelData.ts` |
| `ensureSetFestivalLoaded` | `packages/shared/src/services/setFestival.ts` | Finds the festival of a linked set and selects it unless it is fully loaded. The caller passes the select. | `packages/web/src/routes/set.tsx` |
| `splitLeaveMs / pickToKeep` | `packages/shared/src/utils/leaveAtPlan.ts, packages/shared/src/utils/pickConflicts.ts` | The one rule for when to leave the first of two clashing picks, and which of the two is seen in full. Picks and the set page both use it. | `packages/shared/src/utils/clashPlan.ts` |
| `buildPickConflicts / buildCrewSplits` | `packages/shared/src/utils/pickConflicts.ts` | Groups overlapping picks and finds tight changes; crew version lists who splits up. | `packages/web/src/components/features/PickConflicts.tsx` |
| `buildPollSlots / defaultPickedSets / togglePickedSet / buildSchedulePoll` | `packages/shared/src/utils/polls.ts` | Schedule poll rules: clash slots, the default and capped picks, and the options, set refs and close time to send. `MAX_POLL_OPTIONS` and `SCHEDULE_POLL_REMINDER_LEAD` live beside them. | `packages/web/src/components/crew/SchedulePollComposer.tsx` |
| `overlappingClashes` | `lib/helpers/pick-clashes.ts` | Backend filter of co-picked pairs that overlap in festival minutes, ranked by people. | `routes/admin-status.ts` |
| `stageOverlapWarnings` | `lib/helpers/validation.ts` | Messages for sets that overlap on one stage when a festival is saved. | `lib/helpers/validation.ts` |
| `setSearchMatcher / setMatchesSearch` | `packages/shared/src/utils/setSearch.ts` | Artist, B2B and stage search for sets. Build setSearchMatcher once to filter a list; setMatchesSearch tests a single set. | `packages/shared/src/utils/scheduleFilters.ts` |
| `setFromLineupEntry / joinArtistNames / withArtistNames` | `packages/shared/src/utils/setArtists.ts` | Festival editor set rows: the set that "Copy to day" adds (artists and poster name, no times), the joined B2B name, and an artists list that follows typed names. | `packages/mobile/app/admin/festivalEditState.ts` |
| `PRIORITY_WEIGHT / PRIORITY_RANK` | `packages/shared/src/utils/priorityOrder.ts` | Numeric order must > want-to-see > maybe (3/2/1 weight, 0/1/2 rank). Also exported from constants/index.ts. Reuse these instead of a new table. | `packages/mobile/components/SetCardMobile.tsx` |
| `PRIORITY_SYMBOLS` | `packages/shared/src/constants/config.ts` | The one icon key, long and short label and colour token per priority. | `packages/web/src/components/features/SetCard.tsx` |
| `PRIORITY_LABEL / PRIORITY_OPTIONS / PRIORITY_LABELS` | `packages/shared/src/constants/config.ts` | Short label, ordered option list with sort, and full labels. | `packages/mobile/app/friend-picks.tsx` |
| `useQuickPick / quickPick` | `packages/mobile/hooks/useQuickPick.ts` | Hold-to-pick gesture and screen-reader actions (QUICK_PICK_ACTIONS, priorityForAction). | `packages/mobile/app/grid.tsx` |
| `usePickPop / useShownPick / useRepeatPress / PickPressable` | `packages/mobile/hooks/usePickPop.ts` | Fill, pop and press feedback of one Must, Want or Maybe button (call `play` in the press handler), the newest press until the store has it, and the 400 ms same-option guard. | `packages/mobile/app/set/[setId].tsx` |
| `shared picks and clash hooks` | `packages/shared/src/hooks/usePicks.ts` | Picks state with offline queue. Business logic lives in shared. | `packages/mobile/app/(tabs)/picks.tsx` |
| `usePickActions` | `packages/shared/src/hooks/usePicks.ts` | Stable pick, note and reminder actions. Never re-renders on data writes, so a row uses it instead of `usePicks`. | `packages/web/src/components/features/SetCard.tsx` |
| `useMyPick` | `packages/shared/src/hooks/usePicks.ts` | One set's pick for the signed-in person or guest. Re-renders only when that value changes. | `packages/mobile/components/schedule/CardRows.tsx` |
| `useOtherPicks` | `packages/shared/src/hooks/usePicks.ts` | Crew mates' picks of one set. Re-renders only when this set's answer changes. | `packages/mobile/components/schedule/CardRows.tsx` |
| `wrapHandle` | `packages/shared/src/utils/wrap.ts` | The "@name" that opens a Wrap byline, or null when the person hides it. Web and mobile use it. | `packages/mobile/app/wrap.tsx` |

## Split money

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `toCents` | `packages/shared/src/utils/money.ts` | Decimal string or number to integer cents; 0 when not finite. | `packages/web/src/components/crew/ExpenseForm.tsx` |
| `formatCents / formatAmount / formatBalance` | `packages/shared/src/utils/money.ts` | Currency strings for cents, plain amounts and signed balances with a 0.01 settled threshold. | `packages/web/src/components/crew/ExpensesTab.tsx` |
| `evenShares / sharesByDays / sharesError` | `packages/shared/src/utils/expenseSplit.ts` | Even split with leftover cents to first ids; split by days attended; validation of typed shares. | `packages/shared/src/utils/expenseSplitDraft.ts` |
| `splitDraft / startUneven / splitByDays / checkSplit` | `packages/shared/src/utils/expenseSplitDraft.ts` | State of the "Split between" form block: new or stored split, uneven, by days, even again, and the share error. | `packages/web/src/components/crew/ExpenseForm.tsx` |
| `formerSplitMembers` | `packages/shared/src/utils/expenseSplitDraft.ts` | People in a stored split who left the crew, with the label the form shows. Nobody for a plan. | `packages/web/src/components/crew/ExpenseForm.tsx` |
| `useKeptState` | `packages/shared/src/hooks/useKeptState.ts` | useState kept per key after an unmount, for a form that a late failure or save must still reach. | `packages/mobile/components/CrewExpenses.tsx` |
| `owedShares (backend ledger)` | `lib/db/stores/expenses.ts` | What each person still there owes for one expense; pools the shares of people who left. `settleLedger` beside it does the whole crew ledger, also after people leave. | `lib/db/stores/expenses.ts` |
| `expenseShareCents` | `packages/shared/src/utils/expenseSplit.ts` | Client copy of owedShares for one user; null if not in the split or planned. | `packages/shared/src/utils/expenseSplit.ts` |
| `leftBalanceNote` | `packages/shared/src/utils/expenseSplit.ts` | The line that says why the balance of a person who left still counts. | `packages/web/src/components/crew/ExpensesTab.tsx` |
| `simplifyDebts` | `lib/db/stores/expenses.ts` | Turns per-member cent balances into the minimum settle-up transfers. | `routes/expenses.ts` |
| `payOptionsFor / settlementSentence / createSettleUpFlow` | `packages/shared/src/utils/crewWrites.ts` | Payment-app links and sentences for a settlement; shared flow for settle-up. | `packages/web/src/components/crew/ExpensesTab.tsx` |
| `confirmPaidMessage / paymentReceiptMessage / removeExpenseConfirmMessage / undoPaymentConfirmMessage` | `packages/shared/src/utils/crewWrites.ts` | Confirm and toast sentences for payments and expenses. | `packages/web/src/components/crew/ExpensesTab.tsx` |
| `MoneyRow / Amount / wordsBeforeAmount` | `packages/web/src/components/crew/MoneyRow.tsx, packages/mobile/components/crew/MoneyRow.tsx, packages/shared/src/utils/moneyWords.ts` | One line about money between two people: face, words, amount at the end, buttons below, and a dashed row while it waits for a signal. | `packages/web/src/components/crew/SettleUpCard.tsx` |
| `spendingExpenses / settlementPayments / isSettlement / ledgerRows` | `packages/shared/src/utils/money.ts` | Separates real spending from planned rows and settle-up payments. | `packages/shared/src/utils/expenseView.ts` |

## Check crew owner, capacity or invite

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `crewOwnerInfo` | `packages/shared/src/utils/crewPlan.ts` | Returns isOwner and owner name from crew owner id and member roles. | `packages/shared/src/hooks/useCrewHub.ts` |
| `crewCapState / memberCountLabel` | `packages/shared/src/utils/crewManage.ts` | Per-festival crew cap state with text, and the N of M members label. | `packages/web/src/components/crew/CreateCrewDialog.tsx` |
| `useAccountDeletion` | `packages/shared/src/hooks/useAccountDeletion.ts` | Crew rules of the delete-account form: loads the crew list on open, blocks delete until it is known, holds the new-owner choices and builds the crewHandover payload. | `packages/web/src/components/account/DangerZone.tsx` |
| `useResendVerification`, `useVerificationSent` | `packages/shared/src/hooks/useResendVerification.ts` | Resend action (busy, sent here, error) of the verify-email banners and the phone More card, and the shared sent state with its 30 s cooldown. A send from any control clears the error in these three. | `packages/mobile/components/VerifyEmailBanner.tsx` |
| `addMember with maxMembers (server)` | `lib/db/stores/crews.ts` | Atomic insert that returns full or locked under a row lock. | `routes/crew-invites.ts` |
| `parseInviteCode / inviteShareMessage` | `packages/shared/src/utils/invite.ts` | Extracts a code from a raw code or invite link; builds the share message. | `packages/web/src/routes/crew.tsx` |
| `generateUniqueInviteCode / inviteExpiryFor` | `lib/invite-code.ts` | Server-side random code (32-char alphabet) and expiry = max(now+7d, last day+2d). | `routes/crews.ts` |
| `retryCrewDays` | `packages/shared/src/stores/crewStore.ts` | Reads a crew's days again until a read lands, for a card that takes no answer before that. Returns the cancel. | `packages/web/src/components/crew/MyDaysCard.tsx` |

## Schedule a reminder or export a calendar

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `buildReminderPlan / DEFAULT_REMINDER_LEAD_MINUTES` | `packages/shared/src/utils/reminderSchedule.ts` | Turns the reminders map into fire times (start minus lead), capped at 64. | `packages/mobile/hooks/useLocalReminders.ts` |
| `buildPicksIcsExport (client) and ics-builder (server)` | `packages/shared/src/utils/ics.ts` | ICS for picks with reminders; the backend copy in lib/helpers/ics-builder.ts is guarded by tests/ics-parity.test.ts. | `tests/ics-parity.test.ts` |
| `reminderCanFire` | `packages/shared/src/utils/reminderSchedule.ts` | True while a reminder (start minus lead) is still later than now. An unknown start rules nothing out. | `packages/web/src/components/features/DetailReminderPicker.tsx` |
| `noticeMailHtml` | `lib/email.ts` | The one Festie mail look for a mail that greets nobody: title, plain lines, one button with its address, footer. It escapes every value. | `lib/moderation-email.ts` |

## Keep a backend copy of a shared rule in sync

Import the shared file by relative path when its own imports are type-only or relative (`lib/lineup.ts`, `lib/time-zone.ts`, `lib/constants.ts`). Keep a copy only when that is not possible.

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `parity tests` | `tests/ics-parity.test.ts` | Pattern: import the shared file by relative path via tsx register and compare outputs (also tests/constants-parity.test.ts, tests/invite-copy-parity.test.ts). | `tests/ics-parity.test.ts` |
| `coverLineup / lineupNameKey / planInterestConversion` | `packages/shared/src/utils/lineupCover.ts` | Lineup name keys and cover rule (conversion rule in `guestPicks.ts`). The server imports them through `lib/lineup.ts`. | `lib/festival-page.ts` |

## Add a web route or screen

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `TanStack route table` | `packages/web/src/router.tsx` | createRoute entries with validateSearch (festivalSearch), beforeLoad redirects, RouteErrorBoundary. | `packages/web/src/router.tsx` |
| `messagePage / headRowHtml / LEGAL_LINKS_HTML` | `lib/helpers/public-page.ts` | A whole server page that says one thing (name, picture or none, title, line, one or two buttons, help line, legal row), and the first and last row of any public page. Buttons, labels, stage, face, card and tile classes stand in `lib/design-css.ts`, `iconHtml` in `lib/brand-html.ts`. | `scripts/build-legal-css.ts` |
| `authReady` | `packages/web/src/routes/auth-guard.ts` | Awaits auth hydration before a guarded route renders. | `packages/web/src/router.tsx` |
| `useFestivalLoader` | `packages/web/src/hooks/useFestivalLoader.ts` | App-shell loader: session check, festival load, ?joinCrew= and ?ref= capture, profile refetch on login. Not a per-route loader. | `packages/web/src/components/layout/AppShell.tsx` |
| `festivalLoadState` | `packages/shared/src/utils/festivalTime.ts` | Derives loading/error/empty state from the festival store for skeleton/error/empty branching. | `packages/web/src/routes/picks.tsx` |
| `filterFestivals` | `packages/shared/src/utils/festivalTime.ts` | Case-insensitive name/location filter for the festival picker lists (web and mobile, live and archive). | `packages/web/src/components/layout/FestivalPicker.tsx` |
| `AuthDone` | `packages/web/src/components/auth/AuthDone.tsx, packages/mobile/components/AuthDone.tsx` | Centred ending of a task before the app (link sent, dead link, confirmed): picture, title, line and buttons. | `packages/web/src/routes/forgot-password.tsx` |
| `EmptyState` | `packages/web/src/components/ui/EmptyState.tsx` | Title, description and CTAs with a shared picture (`illustration`) or the caller's own (`art`). `compact`, `filtered` and a failed load draw words and buttons only. | `packages/web/src/components/crew/PollsTab.tsx` |
| `FestivalLoadError` | `packages/web/src/components/features/FestivalLoadError.tsx` | Retryable festival-load failure panel. | `packages/web/src/routes/picks.tsx` |
| `Skeleton and route skeletons` | `packages/web/src/components/ui/Skeleton.tsx, packages/web/src/components/ui/skeletons/` | Shimmer primitive with role=status plus per-screen skeletons. | `packages/web/src/routes/crew.tsx` |
| `LoadingState` | `packages/web/src/components/ui/LoadingState.tsx` | A page or panel that loads: labelled `role=status` with the waving flag (`WavingFlag`). | `packages/web/src/components/admin/AdminUsers.tsx` |
| `MessagePage` | `packages/web/src/components/auth/MessagePage.tsx, packages/mobile/components/MessagePage.tsx` | A page outside the app that says one thing: the FESTIE name, the words of an `EmptyState page` or a `LoadingState`, the buttons, the legal links. | `packages/web/src/routes/discord-entry.tsx` |
| `FlagPlants` | `packages/web/src/components/ui/FlagPlants.tsx, packages/mobile/components/FlagPlants.tsx` | The flag that plants itself once, for `art` of EmptyState. Only for: arrived, crew joined, all packed, day shared, all settled. The numbers are in `packages/shared/src/brand/flagPlants.ts`. | `packages/web/src/components/ui/FlagPlants.stories.tsx` |
| `Card (Header/Body)` | `packages/web/src/components/ui/Card.tsx` | Surface: solid ground, one thin line, corner 20. `rows` for a card of Rows, `variant="section"` for a block with a hairline. | `packages/web/src/routes/crew-plan.tsx` |
| `Row / SignDisc` | `packages/web/src/components/ui/Row.tsx, packages/mobile/components/Row.tsx` | One line of a list: lead, name, second line, end, and one more target (`action`). It has a select form (`selected`), an open form (`expanded`), a chosen one, and one that is not sent yet (`waiting`). | `packages/mobile/components/settings/LinkRow.tsx` |
| `StageName / StageRail` | `packages/web/src/components/ui/StageName.tsx, packages/mobile/components/StageName.tsx` | A stage: colour rail and name in text ink. The rail alone is the lead of a Row. | `packages/web/src/components/ui/StageBadge.tsx` |
| `StatusWord` | `packages/web/src/components/ui/StatusWord.tsx, packages/mobile/components/StatusWord.tsx` | The state of a set, row or draft in one word, without a ground. `SET_STATUS_WORD` gives the kind for a set status. | `packages/web/src/components/features/LiveBadge.tsx` |
| `QuietFact` | `packages/web/src/components/ui/QuietFact.tsx, packages/mobile/components/QuietFact.tsx` | One quiet fact with a small sign: walk, people, age. `about` marks an estimate. | `packages/web/src/components/features/LowPowerIndicator.tsx` |
| `ClashNote` | `packages/web/src/components/ui/ClashNote.tsx, packages/mobile/components/ClashNote.tsx` | "30 min clash with Gamma" beside the three bars. | `packages/mobile/components/ClashChip.tsx` |
| `FaceStack` | `packages/web/src/components/ui/FaceStack.tsx, packages/mobile/components/FaceStack.tsx` | Several people: at most three discs, and a spoken line with every name. | `packages/web/src/components/ui/Facts.stories.tsx` |
| `Avatar / PriorityIcon` | `packages/web/src/components/ui/Avatar.tsx, PriorityIcon.tsx` | One face (24, 32, 40 or 56; `old` for an old position), and the priority mark. `Badge` and `StageBadge` are old names: use the parts above. | `packages/web/src/components/features/MyDayList.tsx` |
| `RefreshableView` | `packages/web/src/components/layout/RefreshableView.tsx` | Pull-to-refresh wrapper that invalidates the given query keys. | `packages/web/src/routes/picks.tsx` |
| `useRovingTabs` | `packages/web/src/hooks/useRovingTabs.ts` | Arrow-key roving focus for a role=tablist element. | `packages/web/src/components/crew/CrewTabBar.tsx` |
| `useShowMoreFocus` | `packages/web/src/hooks/useShowMoreFocus.ts` | Gives the focus of a "Show more" or "Load more" button to the first new row, also when the rows come later or the button goes away. For a button that only waits, use `isLoading` or `aria-disabled` of Button, never `disabled`: a disabled button drops the focus. | `packages/web/src/components/crew/ActivityTab.tsx` |
| `useRevealForm` | `packages/web/src/hooks/useRevealForm.ts` | Scrolls a create/edit form into view, focuses its first field (or the `data-reveal-focus` element when it has none), and returns focus to the row's Edit button on close. | `packages/web/src/components/crew/RidesTab.tsx` |
| `useCrewToolLoad` | `packages/web/src/components/crew/useCrewToolLoad.ts` | Loading, error and retry state for one crew tool; reloads a failed load after a reconnect once queued writes are sent. | `packages/web/src/components/crew/PackingTab.tsx` |
| `rideFormFrom / rideFormRequest` | `packages/shared/src/utils/crewLogistics.ts` | Fills the ride form from a saved ride, and builds the create or edit request (null when the form is empty). | `packages/mobile/components/CrewRides.tsx` |
| `profileFormFrom / profileErrors / profilePatch` | `packages/shared/src/services/organizer.ts` | Fills the organization profile form, names what is wrong with each field, and builds the save (a locked name stays out). | `packages/web/src/components/manage/ManageOrgProfile.tsx` |
| `rankEngagementSets` | `packages/shared/src/services/organizer.ts` | The Interest rows in order, each with the artist and its day, stage and start time. | `packages/mobile/app/manage/interest.tsx` |
| `artistDraftChanges / rebaseArtistDraft / typedDuringArtistSave / artistDraftClash / isWebAddress` | `packages/shared/src/services/adminArtists.ts, packages/shared/src/services/organizer.ts` | What an artist edit sends, the draft to keep after a 409 ARTIST_CHANGED, the text typed while a save ran, the fields somebody else changed too, and the artist link check. | `packages/web/src/components/manage/ManageArtists.tsx` |
| `useFormShown` | `packages/mobile/hooks/useFormShown.ts` | onLayout handler that reports a form's y offset once per open so the parent ScrollView can scroll to it. | `packages/mobile/components/CrewPacking.tsx` |
| `useMediaQuery` | `packages/web/src/hooks/useMediaQuery.ts` | useSyncExternalStore over matchMedia with a window guard; use for min-width and prefers-reduced-motion. | `packages/web/src/components/features/DetailPanel.tsx` |
| `adminKeys / ADMIN_QUERY_OPTIONS / useAdminSearch` | `packages/web/src/components/admin/adminQueries.ts, packages/web/src/components/admin/useAdminSearch.ts` | Query-key factory, shared react-query options and URL-backed search state. | `packages/web/src/components/admin/AdminDashboard.tsx` |
| `AdminFestivals mode='organizer' / FestivalScope` | `packages/web/src/components/admin/AdminFestivals.tsx, packages/shared/src/services/festivalAdmin.ts` | The /manage festival editor. It reuses the admin editor over the organizer API (scope `manage`) and leaves out the admin-only panels. | `packages/web/src/routes/manage.tsx` |
| `mapSaveBlocker` | `packages/shared/src/utils/adminFestivalTools.ts` | Why the festival map cannot be saved yet (open zone, unapplied site-plan corners or typed coordinates), or null. Both map editors ask it before a save. | `packages/web/src/components/admin/FestivalMapEditor.tsx` |
| `LEAVE_COPY / useUnsavedChangesGuard / useUnsavedGuard` | `packages/shared/src/constants/leaveCopy.ts, packages/web/src/hooks/useUnsavedChangesGuard.tsx, packages/mobile/components/admin/useUnsavedGuard.tsx` | The one question before an editor with unsaved work closes. Pass `{ count, name }` so it names what would be lost. | `packages/mobile/app/manage/profile.tsx` |

## Add a form on web

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Input` | `packages/web/src/components/ui/Input.tsx` | Labelled 48px text input with error/helperText, password toggle, search variant (`onClear` adds the X), a button inside the `end`, and aria wiring. | `packages/web/src/components/crew/PollsTab.tsx` |
| `inputBase / inputCompact / inputQuiet` | `packages/web/src/lib/styles.ts` | Shared class strings for raw input fields when ui/Input, ui/Select or ui/Textarea does not fit. Compact is 44px; quiet hides the line of a cell until it is in use. | `packages/web/src/components/crew/CreateCrewDialog.tsx` |
| `sectionHeading / tableHead / tableCell / tableNumber` | `packages/web/src/lib/styles.ts` | Shared class strings for a small heading above a group and for the head, cells and numbers of a table. | `packages/web/src/components/crew/MeetingPointsTab.tsx` |
| `Checkbox` | `packages/web/src/components/ui/Checkbox.tsx` | Labelled checkbox: 24px box, 44px target, optional description and trailing content. | `packages/web/src/components/crew/PollsTab.tsx` |
| `Radio` | `packages/web/src/components/ui/Radio.tsx` | Labelled radio mirroring Checkbox: 24px control, 44px target, aqua focus ring. | `packages/web/src/components/account/ThemeSection.tsx` |
| `Select` | `packages/web/src/components/ui/Select.tsx` | Native select with the shared field look (border-input, 48px, outline focus). | `packages/web/src/components/admin/AdminAnalytics.tsx` |
| `Textarea` | `packages/web/src/components/ui/Textarea.tsx` | Multi-line field with the shared field look. | `packages/web/src/components/admin/LineupImportSource.tsx` |
| `Switch` | `packages/web/src/components/ui/Switch.tsx` | Accessible on/off toggle with 44px target. | `packages/web/src/components/crew/LiveLocationControls.tsx` |
| `Meter` | `packages/web/src/components/ui/Meter.tsx` | 8px bar with its word and number above, aqua or neutral. Mobile has the same `components/Meter.tsx`. | `packages/web/src/components/crew/PollOptionButton.tsx` |
| `useOfflineControl` | `packages/web/src/components/account/useOfflineControl.ts` | Props for an account control that is off while offline: disabled, and described by the page's offline note. | `packages/web/src/components/account/DangerZone.tsx` |
| `validatePasswordChange` | `packages/shared/src/utils/authValidation.ts` | UX-only check for a password change: `validateNewPassword`, plus the current password is required and must differ. Mobile uses it too. | `packages/web/src/components/account/PasswordSection.tsx` |

## Add a web button, dialog or sheet

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Button / IconButton` | `packages/web/src/components/ui/Button.tsx, packages/web/src/components/ui/IconButton.tsx` | The one button: primary, secondary, quiet or danger, `tone="danger"`, `on` for a toggle, `floating` over a map, md or lg. `buttonClasses` gives a link the same look. IconButton is round and requires a label. Sizes come from `packages/shared/src/tokens/buttons.ts`. | `packages/web/src/components/crew/PollsTab.tsx` |
| `Notice` | `packages/web/src/components/ui/Notice.tsx, packages/mobile/components/Notice.tsx` | One sentence about the app or the festival on web and phone: a sign in the colour of its tone (info, done, wait, failed), words, one action and Close. `flat` drops the ground for a notice inside a card. | `packages/web/src/components/features/AnnouncementBanner.tsx` |
| `SegmentedTablist / ChoiceChip / Pager / SideList` | `packages/web/src/components/ui/` | The one chosen look. Views that share a track (`wrap` turns them into chips, `slide` scrolls them), a loose choice (`one`, `many`, `link`), arrows with dots, and the section list beside a page. | `packages/web/src/components/admin/AdminOrganizations.tsx` |
| `Dialog` | `packages/web/src/components/ui/Dialog.tsx` | Centred modal shell: Radix focus trap, overlay, title/description, close, focus return. | `packages/web/src/components/crew/HandOverDialog.tsx` |
| `ConfirmDialog` | `packages/web/src/components/ui/ConfirmDialog.tsx` | Styled confirm (replaces window.confirm) built on Dialog. | `packages/web/src/components/crew/CrewInviteBar.tsx` |
| `SignOutDialog` | `packages/web/src/components/layout/SignOutDialog.tsx` | The one sign-out question. It counts unsent changes, warns about a running check-in timer and offers to end it (`runningCheckins` and `endCheckins` in `packages/shared/src/services/checkin.ts`). | `packages/web/src/components/layout/UserMenu.tsx` |
| `ActionRow / YesNo` | `packages/web/src/components/ui/ActionRow.tsx` | Last row of a sheet, dialog or page (`main`, `second`, `quiet`, the save or selection `bar`) and the two equal halves of a question. Put it in `footer` of Dialog or Sheet. | `packages/web/src/components/ui/ConfirmDialog.tsx` |
| `PromptDialog` | `packages/web/src/components/ui/PromptDialog.tsx` | Single text-input prompt dialog built on Dialog. | `packages/web/src/components/admin/AdminUsers.tsx` |
| `Sheet` | `packages/web/src/components/ui/Sheet.tsx` | Radix Dialog bottom sheet with drag (useSheetDrag), modal or non-modal, icon, focus return. | `packages/web/src/components/features/PendingSyncSheet.tsx` |
| `useReturnFocus / useKeyboardTrap` | `packages/web/src/hooks/useReturnFocus.ts, packages/web/src/hooks/useKeyboardTrap.ts` | Restore focus after a Radix dialog; trap focus and Escape for a custom overlay. | `packages/web/src/components/features/Onboarding.tsx` |
| `useBackCloses` | `packages/web/src/hooks/useBackCloses.ts` | Android Back closes the top layer of an open Radix sheet instead of changing the page. | `packages/web/src/components/ui/Sheet.tsx` |
| `usePageBackCloses` | `packages/web/src/hooks/usePageBackCloses.ts` | Closes an overlay that the shell keeps mounted when browser Back or Forward changes the page. | `packages/web/src/components/layout/UserMenu.tsx` |
| `useRepeatTap` | `packages/web/src/hooks/useRepeatTap.ts` | Tells whether a click is the second half of a double tap (400 ms), so a second press that clears does not undo the first. Keys and screen readers always count. The phone has useRepeatPress. | `packages/web/src/routes/caught.tsx` |
| `useKeptPlace / pressTab` | `packages/web/src/hooks/useKeptPlace.ts, packages/web/src/hooks/useScrollReset.ts` | Reopens a long list on the row where it was left (mark rows with `data-place`); holdRow keeps one element in place while the content above it loads; pressTab scrolls a page that is already open to its top. | `packages/web/src/routes/cards.tsx` |
| `useSheetDrag` | `packages/web/src/hooks/useSheetDrag.ts` | Catch, drag and throw for a Radix bottom sheet. | `packages/web/src/components/ui/Sheet.tsx` |
| `CountBadge / MenuRow` | `packages/web/src/components/ui/CountBadge.tsx, packages/web/src/components/ui/MenuRow.tsx` | The one count: a solid aqua disc for "this needs you", `kind="plain"` for how many there are (mobile has the same part). MenuRow is one 56px row of a menu: sign, words, and an arrow or a control. | `packages/web/src/components/layout/UserMenuAccountSection.tsx` |

## Show a toast or undo

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `useToast` | `packages/web/src/lib/toastContext.tsx` | toast(msg,type), toastError(err,fallback), toastUndo. | `packages/web/src/components/crew/HomeBaseCard.tsx` |
| `useUndoNotifier` | `packages/web/src/hooks/useUndoNotifier.ts` | Adapts the toast host to the shared pick hooks. | `packages/web/src/components/features/SetCard.tsx` |
| `useUndoableRemove (web wrapper)` | `packages/web/src/components/crew/useUndoableRemove.ts` | One-tap remove with Undo toast; logic lives in the shared hook. | `packages/web/src/components/crew/PackingTab.tsx` |
| `useUIStore.showToast / Toaster` | `packages/mobile/components/Toaster.tsx` | Toast queue rendered by Toaster. Call useUIStore.getState().showToast(msg,{kind,onUndo}). | `packages/mobile/components/AccountDataSection.tsx` |
| `useUndoableRemove` | `packages/mobile/hooks/useUndoableRemove.ts` | One-tap remove with an Undo toast. It hides the row at once and sends the delete after the shared undo window. | `packages/mobile/components/CrewMeetingPoints.tsx` |

## Use small web helpers

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `cn` | `packages/web/src/lib/utils.ts` | tailwind-merge class helper used by all ui/ components. | `packages/web/src/components/ui/Switch.tsx` |
| `createLazyMount` | `packages/web/src/lib/lazyMount.ts` | Loads an overlay's chunk the first time it is wanted, then keeps it mounted so its exit animation and focus return still run. Use it in place of React.lazy, which holds a cached chunk back about 300 ms. `prefetch` warms the chunk on pointerdown. | `packages/web/src/components/layout/AppShell.tsx` |
| `downloadExport` | `packages/web/src/lib/downloadExport.ts` | Saves the account export JSON. | `packages/web/src/components/account/DataExportSection.tsx` |
| `readTextFile` | `packages/web/src/lib/textFile.ts` | Reads a chosen text file without damaged letters: UTF-8, UTF-16 or a Windows-1252 guess that the caller must ask about. Knows a workbook. Use it instead of `file.text()`. | `packages/web/src/components/admin/LineupImport.tsx` |
| `ScrollRow / useScrollFade` | `packages/web/src/components/ui/ScrollRow.tsx` | Horizontal chip row that scrolls when it overflows. It shows an edge fade and a chevron on each side with hidden chips, and scrolls the pressed chip into view. | `packages/web/src/components/layout/SubHeader.tsx` |
| `GlideOnChange` | `packages/web/src/lib/flip.ts` | Render it beside a loaded list with the ids on screen: every `[data-flip]` element glides to its new place when a few rows come or go. | `packages/web/src/components/crew/PackingTab.tsx` |
| `glideStack` | `packages/web/src/lib/flip.ts` | Glides the items of a stack that hangs from its bottom edge after a neighbour came or went. | `packages/web/src/components/layout/Toast.tsx` |
| `isPlanQrTooLong` | `packages/shared/src/utils/planSnapshot.ts` | True when a plan link does not fit in a QR code. Check it before you draw one, on web and mobile. | `packages/web/src/components/features/SharePicksDialog.tsx` |
| `useRevealShift` | `packages/web/src/hooks/useRevealShift.ts` | Slides the content below a fold to its new place when the fold opens or closes. It reverses mid-way and respects reduced motion. Do not pass content that holds a fixed element. | `packages/web/src/routes/picks.tsx` |
| `useListQuery` | `packages/web/src/hooks/useListQuery.ts` | Deferred schedule search text for everything that follows the list. Only the input and the Filters badge read the store directly. | `packages/web/src/routes/cards.tsx` |
| `shareOrCopy` | `packages/web/src/lib/share.ts` | Opens the share sheet, or copies the text when there is none or it fails. Returns shared, cancelled, copied or failed. | `packages/web/src/components/crew/CrewInviteBar.tsx` |
| `ReportDialog` | `packages/web/src/components/features/ReportDialog.tsx` | The shared report form: reasons, details, error state, and a submit that keeps the form when it fails. | `packages/web/src/components/features/ReportSetDialog.tsx` |
| `createLazyMount` | `packages/web/src/lib/lazyMount.ts` | Loads a sheet or panel when it is first wanted, keeps it mounted after that, and tries a failed load again. | `packages/web/src/components/layout/ToastHost.tsx` |

## Add a mobile screen

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `ScreenHeader` | `packages/mobile/components/ScreenHeader.tsx` | Standard title and subtitle header. It always adds the full top safe-area inset. | `packages/mobile/app/(tabs)/account.tsx` |
| `EmptyState` | `packages/mobile/components/EmptyState.tsx` | Shared picture (`smallPicture` where a form follows), title, message and up to two Button actions. Set the insets prop when the screen has no native header. | `packages/mobile/app/(tabs)/crew.tsx` |
| `Skeleton / LoadingState` | `packages/mobile/components/Skeleton.tsx` | Placeholder blocks and a standard loading view for first load. | `packages/mobile/app/(tabs)/crew.tsx` |
| `ErrorBoundary` | `packages/mobile/components/ErrorBoundary.tsx` | Render-error fallback wrapper for screens and routes. Copy comes from `describeError` in `@festie/shared/utils` (also used by the web `RouteErrorBoundary`); do not write a second error-copy table. | `packages/mobile/app/_layout.tsx` |
| `useListBottomInset` | `packages/mobile/hooks/useListBottomInset.ts` | Bottom padding that clears the tab bar and safe area, for list contentContainerStyle. | `packages/mobile/app/set/[setId].tsx` |
| `useTabBarInset` | `packages/mobile/hooks/useListBottomInset.ts` | Space the tab bar takes at the bottom of a tab screen (iOS inset, 0 on Android) | `packages/mobile/app/(tabs)/index.tsx` |
| `columnsThatFit / useColumns / usePaneWidth / chunkCells` | `packages/mobile/lib/columns.ts` | Column count for cards of a minimum width (text scale included), and joining neighbouring card rows into rows of cells while headers stay full width. Use these instead of FlatList numColumns. usePaneWidth gives the width of one of two crew tab columns, or null when one fits. | `packages/mobile/app/(tabs)/index.tsx` |
| `CrewColumns` | `packages/mobile/components/crew/CrewColumns.tsx` | The body of a crew tab: `left` and `right` side by side on a wide screen, else stacked in one tree so forms keep their state. | `packages/mobile/components/crew/CrewPlanTab.tsx` |
| `SectionLabel` | `packages/mobile/components/SectionLabel.tsx` | The one group title: 14/600 in sentence case. `action` puts a quiet button at the right end. | `packages/mobile/app/(tabs)/account.tsx` |
| `SetCardMobile / LiveBadge` | `packages/mobile/components/SetCardMobile.tsx` | Set row card with priority, status badge and quick-pick gesture. | `packages/mobile/app/(tabs)/picks.tsx` |
| `returnTo / pendingInvite / pushRoutes` | `packages/mobile/lib/returnTo.ts` | In-memory return path through sign-in, built on the shared safeReturnPath. Push tap routing is in pushRoutes.ts, pending invite state in pendingInvite.ts. | `packages/mobile/app/(auth)/complete-signup.tsx` |
| `CrewStatusBody` | `packages/mobile/components/crew/CrewStatusBody.tsx` | What a screen shows while the crew loads, failed to load or waits to be joined. No header or wrapper. | `packages/mobile/app/crew-plan.tsx` |
| `renewAgingSession` | `packages/shared/src/stores/authStore.ts` | Renews a phone session past half its life. The app calls it when it comes to the front; it looks at most once a day. | `packages/mobile/app/_layout.tsx` |

## Style mobile text, colour and icons

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `typeStyle / makeStyles / useTokens` | `packages/mobile/hooks/useTokens.ts` | typeStyle(role) spreads a shared type role into a style. makeStyles((t)=>...) builds theme-aware StyleSheets. useTokens() returns the Stage or Daylight palette. Never import tokens directly. | `packages/mobile/components/SectionLabel.tsx` |
| `iconSize / MAX_FONT_SCALE / useLargeText` | `packages/mobile/hooks/useTokens.ts` | The icon-size scale, the font-scale cap, and a large-text flag. Use these instead of literals. | `packages/mobile/components/AnnouncementBanner.tsx` |
| `inkOnFill` | `packages/mobile/lib/inkOnFill.ts` | Picks the higher-contrast ink between two colours for a solid fill. | `packages/mobile/components/ClashCards.tsx` |
| `ensureStageTextContrast` | `packages/mobile/lib/stageTextContrast.ts` | Shifts a server-supplied stage colour to at least 4.6:1 on the sheet background, for use as text. | `packages/mobile/app/set/[setId].tsx` |
| `shared colour maths` | `packages/shared/src/utils/contrast.ts` | parseHex, toHex, relativeLuminance, srgbToLinear, linearToSrgb and ensureWhiteContrast. The home for WCAG colour maths; contrastRatio still has copies in packages/mobile/lib/inkOnFill.ts and packages/shared/src/utils/lockscreenModel.ts. | `packages/mobile/lib/inkOnFill.ts` |
| `wrapCardPoster / crewWrapPoster / qrPosterLayout` | `packages/shared/src/utils/sharePoster.ts` | Models of the share pictures: a Wrap card, the Crew Wrap, and the QR poster (`qrPoster.ts`). `ScheduleImagePoster` on web and phone draws any `PosterModel`, so a new picture needs only a model. | `packages/web/src/components/wrap/WrapCardPoster.tsx` |
| `@festie/shared/tokens` | `packages/shared/src/tokens/index.ts` | colors, colorsDaylight, spacing, radii, typography, motion and buttons tokens, shared by web and mobile. | `packages/mobile/hooks/useTokens.ts` |
| `CONCEPT_SIGN / CONCEPT_IONICON` | `packages/mobile/lib/conceptIcons.ts` | The sign of each shared ConceptIconKey, for `<Sign>`. Picks and meetUp are a `FestieIcon` (`picks`, `meet`), and the Wrap has no sign. The flag is `solid` when its place is set, and a line when it is not set or past. The web twin `CONCEPT_ICON` uses Lucide, with FestieIcon for meetUp and picks, and takes `solid`. `CONCEPT_IONICON` is only for screens that still use Ionicons. | `packages/mobile/components/CrewMeetingPoints.tsx` |
| `Sign / ProviderMark` | `packages/mobile/components/Sign.tsx, ProviderMark.tsx` | `<Sign name="arrow-up">` draws the Lucide shape that the web shows (`packages/shared/src/brand/signs.ts`, written by `scripts/build-signs.mjs`). Use it in place of Ionicons. The web takes the same meanings from `packages/web/src/lib/conceptIcons.ts`. `ProviderMark` (both apps) draws Google, Apple and Discord. | `packages/mobile/lib/ratingIcon.ts` |
| `EXPENSE_SIGN / RATING_SIGN` | `packages/mobile/lib/expenseIcon.ts, ratingIcon.ts` | The sign of each expense category and rating, for `<Sign>`. `RATING_IONICON` is only for screens that still use Ionicons. | `packages/mobile/components/CrewExpenses.tsx` |
| `PriorityIcon (mobile) / priorityMarkName` | `packages/mobile/components/PriorityIcon.tsx, packages/mobile/lib/prioritySymbol.ts` | The priority mark (star, heart, disc), the same drawing as web. Solid is a pick, outline can be picked. | `packages/mobile/components/SetCardMobile.tsx` |
| `iconSize` and icon fill | `packages/mobile/hooks/useTokens.ts` | Outline by default. Solid only for selected, your own pick, a finished or alarm state, or at 14 px and smaller. Header actions are `iconSize.md`; only the back arrow is `lg`. | `packages/mobile/components/InboxBell.tsx` |

## Add a mobile button, form control or sheet

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Button` | `packages/mobile/components/Button.tsx` | The one button, with the kinds, sizes and states of the web Button. `ghost`, `utility` and `dangerOutline` are old names of quiet. | `packages/mobile/components/AccountEmailSection.tsx` |
| `IconButton` | `packages/mobile/components/IconButton.tsx` | Round icon-only button with a required label, a chosen state, a count and a floating form for the map. | `packages/mobile/components/map/MapDockCard.tsx` |
| `AppPressable / PressableScale` | `packages/mobile/components/AppPressable.tsx` | Press feedback: AppPressable tints the ground of a row or card (ripple on Android), PressableScale squishes a small control. | `packages/mobile/components/ScreenHeader.tsx` |
| `AuthField` | `packages/mobile/components/AuthField.tsx` | Label, input, focus and invalid states, error line and optional show/hide toggle for the mobile auth screens. | `packages/mobile/app/(auth)/login.tsx` |
| `useWordsInView` | `packages/mobile/hooks/useWordsInView.ts` | Scrolls a form so that the words of a mistake stand above the open keyboard. The field in use stays in view. | `packages/mobile/app/(auth)/login.tsx` |
| `haptic / useHaptics` | `packages/mobile/hooks/useHaptics.ts` | Fire-and-forget haptic feedback by kind. Call haptic(kind) outside React. | `packages/mobile/components/Toaster.tsx` |
| `Checkbox / Radio` | `packages/mobile/components/Checkbox.tsx` | Labelled choice of a form: 24px box or disc, 44px row, role and state for the screen reader. | `packages/mobile/components/DobTermsFields.tsx` |
| `AppSwitch / SegmentedControl` | `packages/mobile/components/AppSwitch.tsx` | House toggle and segmented picker with AA track colours. | `packages/mobile/components/AccountNotificationPrefsSection.tsx` |
| `ChoiceChip / Pager` | `packages/mobile/components/ChoiceChip.tsx`, `packages/mobile/components/Pager.tsx` | The twins of the web parts: a loose choice (`one`, `many`, `link`) and arrows with dots. Views that share a track are a `SegmentedControl`, with `wrap` for large text. | None yet; new screens start here. |
| `AdminFields (LabeledTextInput, ModalSelect, TimeField, isValidTime)` | `packages/mobile/components/admin/AdminFields.tsx` | Admin form primitives that are core-RN only so they stay OTA-able. They cover text input, option picker, time and hex fields. | `packages/mobile/app/admin/festival-edit.tsx` |
| `sanitizeAmountInput / parseHomeBaseTime` | `packages/shared/src/utils/expenseView.ts` | Input sanitising and validation for money and clock text fields. parseHomeBaseTime is in lib/homeBaseTime.ts. | `packages/mobile/components/CrewHomeBase.tsx` |
| `Sheet pattern (to be BottomSheet)` | `packages/mobile/components/FestivalChoiceSheet.tsx` | The reference bottom sheet: Modal slide, shade[9] backdrop, paddingBottom spacing[5]+insets.bottom. Copy this shape until a shared BottomSheet exists. Prefer `SheetShell` (`packages/mobile/components/SheetShell.tsx`): scrim, grabber as the one named Close, safe-area padding and the toast host; the OfflineBanner review sheet uses it. | `packages/mobile/components/FestivalChoiceSheet.tsx` |
| `FadeScrollRow / EndFade / useScrollMore` | `packages/mobile/components/EndFade.tsx` | Horizontal ScrollView with a fade and chevron on each side with hidden content. Use EndFade with useScrollMore when the row needs its own ScrollView ref, and `useScrollMore(true)` with `side="bottom"` for a page. | `packages/mobile/components/schedule/ScheduleControls.tsx` |
| `StageChips` | `packages/mobile/components/schedule/StageChips.tsx` | "All stages" plus one filter chip per stage, with the selection haptic. Put it inside a FadeScrollRow. | `packages/mobile/app/grid.tsx` |
| `FilterChip` | `packages/mobile/components/admin/FilterChip.tsx` | Admin filter or choice pill with a tinted selected look. The caller passes the accessibility role and state. | `packages/mobile/app/admin/organizations.tsx` |
| `ask` | `packages/mobile/lib/ask.ts` | Asks a question on the house card, with the arguments of `Alert.alert`. `AskHost` draws it; SheetShell and DialogShell mount one. | `packages/mobile/components/DialogShell.tsx` |
| `askSignOut` | `packages/mobile/lib/askSignOut.ts` | The sign-out question of the phone, with the same words and check-in timer check as `SignOutDialog` on the web. | `packages/mobile/app/(tabs)/account.tsx` |
| `ActionRow / YesNo` | `packages/mobile/components/ActionRow.tsx` | Last row of a sheet or screen, the docked save or selection `bar` (pad the content by `useBarRoom()`), and the two equal halves of a question. | `packages/mobile/components/DialogShell.tsx` |
| `ConfirmDialog` | `packages/mobile/components/admin/ConfirmDialog.tsx` | Centred confirm or cancel dialog on core Modal, with a sibling backdrop for a11y. | `packages/mobile/app/admin/users.tsx` |
| `useReauthPrompt / ReauthDialog` | `packages/mobile/components/admin/ReauthDialog.tsx` | Re-authentication prompt. useReauthPrompt() returns ask() and a reauthDialog node to render once. | `packages/mobile/components/AccountDangerSection.tsx` |
| `CrewLead` | `packages/web/src/components/crew/CrewLead.tsx, packages/mobile/components/crew/CrewLead.tsx` | The answer at the top of a crew page: title, one big figure, quiet facts, last row. Words in `packages/shared/src/constants/crewLeadCopy.ts`. | `packages/web/src/components/crew/CrewLead.test.tsx` |
| `CrewFormSheet` | `packages/mobile/components/crew/CrewFormSheet.tsx` | Sheet for a crew create or edit form: title, store error, scrolling fields, and a main button pinned above the keyboard. | `packages/mobile/components/CrewExpenses.tsx` |

## Read location or compute distance

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `useCurrentPosition` | `packages/shared/src/hooks/useCurrentPosition.ts` | One-shot geolocation with locating flag and error callback. | `packages/web/src/components/crew/CrewStatus.tsx` |
| `shared geo` | `packages/shared/src/utils/geo.ts` | haversineDistance, bearing, etaMinutes, formatDistance, compass8, nearestPin. Mobile lib/compass.ts only adds heading smoothing. | `packages/mobile/components/MeetingPointCompass.tsx` |
| `guideHref / GuideToSet` | `packages/mobile/lib/guideRoute.ts` | The one way into "Guide me": guideHref(key) takes `mp:`, `peer:`, `sos:`, `stage:`, `amenity:`, `zone:` or `near:<type>`. GuideToSet is the button to the stage of a set, with the arrival time under it. | `packages/mobile/components/CrewMeetingPoints.tsx` |
| `buildMapDock / viewForPick / dockShape` | `packages/shared/src/utils/mapDock.ts` | Store data to all that the festival map shows: marks, tiles, line, card, crew view, list, camera. Pure, with the clock as `nowMs`. Import it by its own path, never through a barrel. | `packages/shared/src/utils/mapDock.test.ts` |
| `layout / groupUp / pick` | `packages/shared/src/utils/mapLayout.ts` | Where marks, friends and names stand on the map, friends in one row, and one answer for each tap. Pure screen px. Import it by its own path. | `packages/shared/src/utils/mapLayout.test.ts` |
| `mountMap` | `packages/shared/src/map/mapPage.ts` | The festival map in one element, the same for the web and the phone's WebView: marks, names, friends, SOS, zones, camera, taps, missing streets. The caller passes MapLibre. Import it by its own path, only from lazy map code. | `packages/shared/src/map/mapPage.test.ts` |
| `MapDock / MapHeader` | `packages/mobile/components/map/MapDock.tsx, MapHeader.tsx` | The phone's map dock (tiles, one line, card, crew, list) and its header, drawn from a `buildMapDock` model. The owner keeps the view and handles each `DockAction`. | `packages/mobile/__tests__/map-dock.test.tsx` |
| `buildMapPageHtml / mapPageScript / readMapPageMessage` | `packages/mobile/lib/mapDocument.ts, webviewBridge.ts` | The phone's document around `mountMap`, one typed call into it, and the check of each message from it. After a change to the page run `node packages/mobile/scripts/vendor-map-page.mjs`. | `packages/mobile/lib/mapPageHost.ts` |
| `MapDock` | `packages/web/src/components/crew/crew-map/MapDock.tsx` | The dock or side panel of the web map: draws a `buildMapDock` model and hands every tap to `onAct`. Its rows, tiles and handle are in `components/ui/DockParts.tsx`. Load it only with the map. | `packages/web/src/components/crew/crew-map/MapDock.stories.tsx` |
| `FestivalMap` | `packages/web/src/components/crew/crew-map/FestivalMap.tsx` | The web's whole map page: position, camera, saved map and every tap of the dock. `PlainMap` beside it is the same map without a dock, for the organizer's editor and the meeting points. Load it lazily. | `packages/web/src/components/crew/crew-map/FestivalMap.test.tsx` |

## Add a backend integration test

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `createFestivalPlanner boot helpers: startServer, truncateAllTables, seedTestData, createFestivalFixture` | `tests/_integration-helpers.ts` | Boots the app on port 0 against TEST_DATABASE_URL with a seeded two-set fixture and returns { baseUrl, planner, request, close }; exits the process unless the database URL contains _test. Use the local test database, never production. | `tests/integration-festivals.test.ts` |
| `ensureTestSchema(databaseUrl)` | `tests/_test-schema.ts` | Runs the migrations once per URL and throws unless the database name ends in _test. | `tests/integration-picks.test.ts` |
| `markTrustedMutation(requestBuilder) and TRUSTED_MUTATION_HEADER` | `tests/_integration-helpers.ts` | Adds the x-festie-request header that mutating routes require. | `tests/integration-auth.test.ts` |
| `connectSocket, waitForEvent` | `tests/_integration-helpers.ts` | Opens a socket.io client against a started server and awaits one matching event with a timeout. | `tests/draft-leak.test.ts` |
| `startArtistServer, seedFestival, createArtist, setRow, festivalRow, formBody, dropFestivalCache, withPool, skip` | `tests/_artist-helpers.ts` | Seeds a typed festival with days and sets, boots the artist API server and reads rows back; exports the DB skip flag and a short-lived pool. | `tests/artists-routes.test.ts` |
| `pollAuditRows(read, done?)` | `tests/_audit-rows.ts` | Repeats an audit_log query until its rows arrive (or `done` accepts them) and fails after 5 s, because most routes write the row after the response. | `tests/festival-archive.test.ts` |
| `Pool on TEST_DATABASE_URL with a skip guard (per-file)` | `tests/migration-104.test.ts` | Pattern for running a migration against a private test database. Prefer the endsWith _test rule from _test-schema.ts. | `tests/migration-104.test.ts` |

## Add a test with a crew, users or a festival profile

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `registerUser, loginUser, loginAdmin, joinFestivalProfile, uploadAvatar` | `tests/_integration-helpers.ts` | Registers or logs in a user through the real API and returns the response data. | `tests/integration-admin.test.ts` |

## Add a route or script test without a database

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `makeFakeRedis()` | `tests/_fake-redis.ts` | In-memory ioredis stand-in for strings, sorted sets, hashes (no hdel) and multi().exec(); TTLs are recorded, not enforced. | `tests/battery-low.test.ts` |
| `per-file makeDeps(overrides) pattern with node:test mock.fn stores, makeIo(), noopLog` | `tests/crew-members.test.ts` | Builds the deps object a route module factory takes; copy the structure, not the file. | `tests/crew-members.test.ts` |
| `makeTempDir, writeStub, stubEnv, runScript, startScript, hasCommand` | `tests/_backup-stubs.ts` | Creates a temp bin directory with stub commands and runs the script with PATH pointing to it. | `tests/backup-pg-lock.test.ts` |

## Add a web, shared or mobile unit test

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `pickInsightFixture, lockscreen fixture` | `packages/shared/src/utils/pickInsight.fixture.ts` | Typed fixture objects imported by shared and web tests as @festie/shared/utils/pickInsight.fixture. | `packages/web/src/components/admin/FestivalPickInsight.test.tsx` |
| `web test-setup.ts global stubs and the toBeAccessible matcher` | `packages/web/src/test-setup.ts` | Loads jest-dom, registers sa11y toBeAccessible and stubs browser APIs jsdom lacks. | `packages/web/src/components/ui/Button.a11y.test.tsx` |
| `renderWithQueryClient, queryClientWrapper, createTestQueryClient` | `packages/web/src/test-utils.tsx` | Renders a component, or wraps a hook, inside a fresh QueryClient with retries off. Pass your own client to read or seed the cache. | `packages/web/src/components/crew/ExpensesTab.test.tsx` |
| `makeSet(overrides) FestivalSet factory (per-file)` | `packages/shared/src/utils/conflicts.test.ts` | Returns a valid FestivalSet with default 14:00-15:00 times and fixed timestamps. Copy it until a shared factory exists. | `packages/shared/src/utils/conflicts.test.ts` |
| `raw-colour-guard with raw-colour-allowlist.json` | `packages/mobile/__tests__/raw-colour-guard.test.ts` | Scans mobile source files for raw colour literals against an allowlist; the model for a repo-scanning guard test. | `packages/mobile/__tests__/raw-colour-guard.test.ts` |
| `Existing socket and queue test suites to copy fixtures from` | `packages/shared/src/hooks/useCrewRealtime.test.ts` | Fake-socket patterns for hooks; see also services/__tests__/socket.test.ts, offlineQueue.test.ts, apiOffline.test.ts, web hooks/useRealtimeSync.test.ts and tests/middleware.test.ts. | `packages/web/src/hooks/useRealtimeSync.test.ts` |

## Add an end-to-end browser test

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Playwright fixtures: resolveTestDatabaseUrl, seeded fest-1/fest-2, app fixture` | `tests/e2e/fixtures.ts` | Seeds a deterministic two-festival database and provides the app fixture for specs. | `tests/e2e/festival-planner.spec.ts` |

## Guard route security in tests

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `route-security-inventory.test.ts` | `tests/route-security-inventory.test.ts` | Scanner requiring userAuth/adminAuth, Zod validation, scoped rate limit; PUBLIC_ROUTES lists exceptions. | `tests/route-security-inventory.test.ts` |
| `festival-access-matrix.test.ts` | `tests/festival-access-matrix.test.ts` | Checks festivalAccess-tagged routes against the access matrix. | `tests/festival-access-matrix.test.ts` |
