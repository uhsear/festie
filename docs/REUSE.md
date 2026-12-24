# Reuse catalog

Before you write a new helper, component or query, check this catalog.

Each group starts from a job that a developer begins with. Each entry gives the name, the path, what it does and one example caller.
Paths are relative to the repository root. A `:line` suffix points to the definition or the call.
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
| `userAuth` | `lib/app-context/session.ts:348` | Resolves session token, sets req.user/userToken/userAuthSource or sends 401 AUTH_REQUIRED. | `routes/crew-polls.ts:25` |
| `rateLimit(max, scope)` | `lib/rate-limiting.ts:190` | Per-user/per-IP scoped limiter; use a unique scope string per route. | `routes/crew-polls.ts:31` |
| `validate / validateQuery / validateParams` | `lib/schemas/middleware.ts:30` | Zod middleware; 400 VALIDATION_ERROR with fields; sets req.validatedBody/Query/Params. | `routes/crew-polls.ts:34` |
| `sendSuccess / sendError / ErrorCodes` | `lib/response.ts:83` | Builds the { data, error } envelope; sendError at line 100; ErrorCodes at line 7. | `routes/crew-polls.ts:28` |
| `crewIdParams, festivalIdParams, genericIdParams` | `lib/schemas/params.ts:8` | Zod param schemas; festivalIdParams at 46. | `routes/crew-polls.ts:51` |
| `Zod request schemas` | `lib/schemas.ts` | Server-side validation for every API input; web shares types via @festie/shared. | `lib/app-context/index.ts:43` |

## Add a crew-scoped route

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `crewMembership(deps)` | `lib/app-context/session.ts:83` | Route middleware for one crew. Calls `stores.crews.getMember`, sends 403 'Not a crew member' and sets `req.membership`. Mount after userAuth and validateParams(crewIdParams). Build it once per route file, as `crewMember`. | `routes/crew-polls.ts:39` |
| `resolveCrewOwnership` | `routes/crews.ts:94` | Loads a crew, sends 404 if it is missing and 403 unless the caller owns it. Local to routes/crews.ts. | `routes/crew-invites.ts:26` |
| `logCrewActivity(deps, entry)` | `lib/db/stores/activity.ts:7` | Writes a crew feed row and pushes it to the crew room. Never throws: it logs a failure. Use `void` when the response must not wait. | `routes/crew-polls.ts` |
| `ensureFestivalProfile / profileRefusal` | `lib/festival-profile.ts` | Gets or creates the caller's profile in the crew's festival; profileRefusal maps its error to the status, code and message to send. | `routes/crew-invites.ts` |
| `coarsePosition` | `lib/sos-raise.ts` | The only position shape an SOS or a check-in timer may keep or send: 4 decimals, accuracy and capture time. | `routes/crew-sos.ts` |

## Add an admin or festival-scoped admin route

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `adminAuth` | `lib/app-context/session.ts:187` | Session check then hasRole admin or 403; sets req.isAdmin used by audit middleware. | `routes/admin-users.ts:33` |
| `adminWriteLimit` | `routes/admin.ts:73` | Per-router const rateLimit(config.ADMIN_WRITE_RATE_LIMIT_MAX, 'admin-write'). Other route files get it from ctx. | `routes/admin-bulk.ts:15` |
| `requireRecentAuth` | `lib/app-context/session.ts:328` | 403 REAUTH_REQUIRED unless password re-entered recently. | `routes/admin-bulk.ts:32` |
| `festivalAccess({ action, param, allow })` | `lib/app-context/session.ts:246` | Admin passes everywhere. An organization member passes only on the /manage mount, by role, organization status and `allow`; others get 403 (404 on /manage). Sets req.festivalRole, req.festivalId and req.organizationId; tagged for the access-matrix test. | `routes/lineup-announce.ts:36` |
| `orgAccess({ action })` | `lib/app-context/session.ts:288` | The same rules for a create that names `organizationId` in the body. | `routes/manage.ts:97` |
| `verifiedOrganizationOnly` | `lib/app-context/session.ts` | An `allow` rule for festivalAccess: only a member of a verified organization passes. An admin always does. | `routes/lineup-announce.ts` |
| `organizerAudience / organizerEngagement` | `lib/organizer-engagement.ts` | The floor on what an organizer learns about attendees: nothing under 20 joined users, counts under 5 hidden. | `routes/manage.ts` |
| `buildFestivalMounts adminGuard` | `lib/festival-mounts.ts:29` | Admin festival routers mount behind adminGuard = [deps.adminAuth]. | `lib/festival-mounts.ts:29` |
| `setNoStore` | `lib/app-context/cookies.ts:23` | Sets no-store cache headers; call on admin reads and writes. | `routes/admin-users.ts:29` |
| `festivalExistsOr404` | `lib/helpers/festival-exists.ts:6` | Takes the result of a festival existence lookup; sends the 404 `Festival not found` (NOT_FOUND) and returns false when it is missing. | `routes/manage.ts` (engagement route) |

## Write an audit row

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `AUDIT_ACTIONS` | `lib/audit-actions.ts:12` | Only allowed action strings; genericAuditAction at line 112. | `routes/festivals.ts:307` |
| `createAuditMiddleware` | `lib/audit-middleware.ts:61` | Generic fallback row per mutating request unless res.locals.auditWritten. | `lib/audit-middleware.ts:61` |
| `writeAudit (local, admin-users)` | `routes/admin-users.ts:52` | Swallows failure, sets auditWritten after success. Use until a shared helper exists. | `routes/admin-users.ts:52` |

## Add a paginated list endpoint

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `parsePageParams` | `lib/pagination.ts:56` | Reads limit/pageSize and cursor/after from a query, clamps limit to defaultSize and maxSize. | `routes/notifications.ts:190` |
| `paginateArray (encodeCursor, decodeCursor) / buildPaginatedResponse` | `lib/pagination.ts:74` | In-memory cursor pagination over an array for small, already-loaded lists. buildPaginatedResponse at :112 builds the paginated response. | `routes/profiles.ts:87` |
| `DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MAX_PUBLIC_PAGE_SIZE` | `lib/pagination.ts:9` | Named page-size constants: default 50, admin cap 200, public cap 100. | `lib/schemas/query.ts:26` |
| `paginationQuery, adminAuditQuery` | `lib/schemas/query.ts:23` | Zod query schemas for cursor and limit, including the NUL-byte cursor check that prevents a 500. | `routes/activity.ts:12` |
| `Keyset pattern: activity.getByCrew` | `lib/db/stores/activity.ts:35` | Reference store query: limit+1, (created_at, id) < cursor, nextCursor from the last row. | `routes/activity.ts:17` |

## Add a store query or a transaction

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `withTransaction` | `lib/db/connection.ts:21` | Runs fn(client) between BEGIN and COMMIT, rolls back on error without masking it, and releases the client. | `lib/db/stores/crews.ts:146` |
| `withTransactionRetry` | `lib/db/connection.ts:54` | withTransaction retried up to 3 times on deadlock (40P01) or serialization failure (40001); fn must touch only the database. | `lib/db/stores/festivals.ts:743` |
| `isRetryableTxError` | `lib/db/connection.ts:46` | True for the two codes withTransactionRetry retries; a route answers them with 503 `Festie is busy. Try again.` | `routes/festivals.ts` |
| `createArtistErrorSender` | `lib/helpers/artist-error.ts:8` | Returns `sendArtistError(res, error, what)`: the status, code and message every artist route sends for a failure. | `routes/manage-artists.ts` |
| `mergeSynced` | `lib/db/stores/artists-helpers.ts:370` | Adds one artist's synced festivals to a batch, so a festival that several artists changed is refreshed once. | `lib/spotify-refresh.ts` |
| `lockFestivalAny` | `lib/db/stores/festival-lock.ts:20` | SELECT ... FOR UPDATE on a festival row including soft-deleted ones. Global lock order is festivals by id, then artists by id. | `lib/db/stores/artists-helpers.ts:332` |
| `festivalIdsUsingAny` | `lib/db/stores/artists-helpers.ts:318` | Lists the festivals (archived included) that list the given artists, in id order, taking no locks, so they can be locked in the right order. It is file-private. | `lib/db/stores/artists-helpers.ts:331` |
| `createStores` | `lib/db/index.ts:40` | Wires every store factory to the pool and returns the stores object; a new store is registered here. | `lib/app-context/index.ts:138` |
| `createUtils (mapProfileRow, parseMessageRow, toISOString, buildFestivalRecords)` | `lib/db/utils.ts:40` | Shared row mappers and the single-query festival tree (stages, days, sets) built with json_agg. | `lib/db/stores/profiles.ts:14` |
| `parseJsonObject / serializeJson` | `lib/db/connection.ts:68` | Reads a JSON or JSONB column into an object with a fallback and a small cache, and writes one back as a string. | `lib/db/utils.ts:46` |
| `createDbLatencyTracker` | `lib/db/latency.ts:10` | Records per-query latency for the pool. | `lib/app-context/index.ts:139` |
| `buildFestivalRecords` | `lib/db/utils.ts:60` | Returns every non-deleted festival with stages, days and sets in one query. | `lib/db/stores/festivals.ts:8` |
| `splitSqlStatements` | `lib/db/sql-split.ts:41` | Splits a migration file into statements for the runner; also exports stripSqlComments and usesConcurrently. | `lib/planner-db-pg.ts:260` |
| `isoOrNull` | `lib/account-export-records.ts:59` | Date or string to ISO string, or null when falsy. | `lib/account-export-records.ts:60` |

## Add a socket event

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `createSocketEmitter (crewExpenseAdded and siblings)` | `lib/emitter.ts:84` | Central broadcast layer that stamps _v and batches profile events; crew helpers at :377-390. Add new crew/festival events here, not inline in a route. | `routes/expenses.ts:137` |
| `ServerToClientEvents typed event map` | `packages/shared/src/types/socket-events.ts:275` | Names every server-to-client event and its payload type; add the event and payload interface here first. | `packages/shared/src/hooks/useCrewRealtime.ts` |
| `route* pure routers (crewEventRouter)` | `packages/shared/src/realtime/crewEventRouter.ts:289` | Turns a raw payload into an intent after the active-crew guard; add a routeX plus an intent type per event. | `packages/shared/src/hooks/useCrewRealtime.ts:31` |
| `CrewRealtimeSink and createStoreSink` | `packages/shared/src/realtime/crewRealtimeSink.ts:63` | Destination seam; implement the new method in the store sink (mobile, createStoreSink at :115) and the query sink (web). | `packages/mobile/hooks/useRealtimeSync.ts:71` |
| `useCrewRealtime` | `packages/shared/src/hooks/useCrewRealtime.ts:84` | Registers all crew:*, location:* and sos:* listeners, owns join:crew/leave:crew and the reconnect resync. | `packages/mobile/hooks/useRealtimeSync.ts:72` |

## Connect a socket, resync on reconnect or revoke access

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `createSocket` | `packages/shared/src/services/socket.ts:16` | Builds the socket with SOCKET_RECONNECTION_CONFIG, 401/403 handling and online/visibility revive on the web. | `packages/shared/src/hooks/useSocket.ts:50` |
| `SOCKET_RECONNECTION_CONFIG` | `packages/shared/src/constants/config.ts:521` | Single reconnection backoff setting for every client. | `packages/shared/src/services/socket.ts:27` |
| `setLiveSocket / useLiveSocket` | `packages/mobile/lib/liveSocket.ts:28` | Module-level holder so the live-location publisher can read the one socket useRealtimeSync owns. | `packages/mobile/hooks/useRealtimeSync.ts:104` |
| `onReconnectResync / onSosResync sink hooks` | `packages/shared/src/hooks/useCrewRealtime.ts:279` | Re-read crew data on a reconnect (connectedBefore flag); sinks skip while offline writes are queued. | `packages/web/src/hooks/useCrewQuerySink.ts:119` |
| `RECONNECT_FESTIVAL_RELOAD_GAP_MS pattern` | `packages/shared/src/hooks/useRealtimeSync.ts:21` | Profiles and crews reload on every reconnect; the full festival reloads only after a 60 s gap. Web and mobile both get it through useRealtimeStoreSync. A pending festival reload covers the profiles and reads them once more if that part fails. A foreground backfill waits up to 2 s for a reconnecting socket. | `packages/shared/src/hooks/useRealtimeSync.ts:264` |
| `removeProfileSockets / removeFestivalSockets / disconnectUserSockets` | `lib/presence.ts:337` | Server-side socket revocation helpers for festival presence and sessions. | `routes/profiles.ts:19` |
| `useRevocationRealtime and applyCrewAccessRevoked` | `packages/shared/src/hooks/useRevocationRealtime.ts:46` | Handles session:revoked, crew:access-revoked, crew:member-kicked; the caller supplies only navigation or toast. | `packages/web/src/hooks/useRealtimeSync.ts:65` |
| `useLiveLocationPublisher` | `packages/shared/src/hooks/useLiveLocationPublisher.ts:98` | Emits location:share/update/stop on the shared socket with ack handling. | `packages/shared/src/hooks/useLiveShareSession.ts:37` |

## Queue an offline write

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `api.post/put/patch/delete options clientId, offlineLabel, onOptimisticCreate` | `packages/shared/src/services/api.ts:153` | Eligible writes are queued automatically when offline and return an optimistic result; coalescing key is clientId. | `packages/shared/src/services/caught.ts:11` |
| `isOfflineEligible / OFFLINE_ELIGIBLE_PATTERNS` | `packages/shared/src/services/api.ts:133` | Whitelist of replay-safe paths; SOS, check-in and live-location are deliberately absent. Add new offline-safe paths here. | `packages/shared/src/services/api.ts:246` |
| `canQueueOnEdgeError` | `packages/shared/src/services/errors.ts:109` | Decides whether a mutation that got a Cloudflare edge 5xx may be queued (POST only if the origin certainly did not run it). | `packages/shared/src/services/api.ts:4` |
| `Idempotency-Key header and createIdempotencyMiddleware` | `lib/idempotency-middleware.ts:43` | Mounted on /api/v1. The server caches the JSON response per principal and key within IDEMPOTENCY_TTL and replays it; 5xx is never cached. | `packages/shared/src/services/offlineQueue.ts:60` |
| `drainQueue (native)` | `packages/shared/src/services/offlineQueue.ts:504` | Oldest-first, re-entrancy-guarded replay with no-silent-drops handling. | `packages/mobile/components/OfflineBanner.tsx:57` |
| `useOfflineQueueBridge (web) / window.__festieQueue` | `packages/web/src/hooks/useOfflineQueueBridge.ts:31` | Installs the web IndexedDB queue bridge and drains on mount and on the online event. | `packages/shared/src/services/api.ts:228` |
| `registerCreateReconciler and extractRealId` | `packages/shared/src/services/offlineQueue.ts:395` | Swaps the optimistic placeholder for the server entity after a replayed POST; extractRealId reads the id from envelopes. | `packages/shared/src/stores/crewStore.ts:2232` |
| `beginInFlight, settleRow, rowKey, mergeInFlight` | `packages/shared/src/utils/inFlightRows.ts:50` | In-flight placeholder for an online crew create: the row shows at once, the POST answer takes its index and React key, a failed POST removes it. Not the offline `_optimistic` row. | `packages/shared/src/stores/crewStore.ts:788` |
| `unlessHeld, holdsAll, settledHere` | `packages/shared/src/utils/inFlightRows.ts:112` | Skips the reload when a socket echo names only rows the list already holds; waits for an open create first. Both crew sinks use it. | `packages/shared/src/realtime/crewRealtimeSink.ts:142` |
| `withMyVotes` | `packages/shared/src/stores/crewStore.ts:93` | Replaces one member's votes on a poll with the chosen indexes, for an optimistic vote or a crew:poll-voted event. | `packages/web/src/hooks/useCrewQuerySink.ts:107` |
| `surfaceFailedSync, hydrateFailedSync, retryFailed` | `packages/shared/src/services/offlineQueue.ts:198` | Persists failed items so they survive a restart and supports retry or dismiss; surfaceFailedSync keeps the note of the failed rating it replaces; retryFailed (:904) re-enqueues and drains. | `packages/mobile/components/OfflineBanner.tsx:41` |
| `hasNewerWrite` | `packages/shared/src/services/offlineQueue.ts:517` | True when the queue holds an edit of the same thing, or a patch of the same row that sets all of its fields, made at or after a given time. An older write must then not replace it or be offered for Try again. Pass the body. Both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts:740` |
| `rewriteQueued` | `packages/shared/src/services/offlineQueue.ts:452` | Changes or drops pending entries in one atomic step, on whichever queue the platform uses. | `packages/shared/src/services/api.ts:302` |
| `leftToQueue` | `packages/shared/src/services/offlineQueue.ts:526` | What to queue of a write made earlier (Try again, or a request that timed out): without the sets that newer queued pick writes name, an unsent rating note with the newer queued stars, or null when newer edits replace all of it. Both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts:493` |
| `madeAtOf` | `packages/shared/src/services/offlineQueue.ts:470` | When the edit behind a queued write was made; `createdAt` is only when it was queued. Compare edits with this one. | `packages/web/src/hooks/useOfflineQueue.ts:740` |
| `leftAfterSent` | `packages/shared/src/services/offlineQueue.ts:495` | What a later drain must still send of an older pending entry once a newer write went out, or null when nothing is left. An unsent rating note stays, with the new stars. Direct writes and both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts:635` |
| `forgetSentPicks` | `packages/shared/src/services/offlineQueue.ts:563` | Takes the sets of a sent pick write out of the older failed ones, so Try again cannot put an old pick back. Direct writes and both queues use it. | `packages/web/src/hooks/useOfflineQueue.ts:638` |
| `withoutNewerPicks` | `packages/shared/src/services/pickDeltas.ts:53` | An older queued pick write without the sets a newer one names, or null when none is left. A whole note or reminder map from an older app version takes the newer deltas instead, and a newer whole map replaces it (null). | `packages/shared/src/services/api.ts:216` |
| `keepQueuedNote` | `packages/shared/src/services/ratingQueueMerge.ts:11` | Carries a queued rating note into a newer rating POST for the same set that has no note, and gives the merged write its own idempotency key. Both offline queues call it where they replace an entry. | `packages/web/src/hooks/useOfflineQueue.ts:497` |
| `parseRetryAfterMs, isEdgeUnavailable` | `packages/shared/src/services/errors.ts:25` | Shared retry vocabulary; isEdgeUnavailable at :99. MAX_RETRIES is exported from errors.ts:117 and re-exported by offlineQueue.ts:40. MAX_QUEUE_AGE_MS is exported from offlineQueue.ts:38. | `packages/shared/src/hooks/useCrewSections.ts:3` |
| `useOffline` | `packages/shared/src/hooks/useOffline.ts:9` | Seeds and tracks uiStore.offlineMode from window online/offline events (web); mobile uses NetInfo in OfflineBanner. | `packages/web/src/components/layout/AppShell.tsx:138` |

## Format a set time

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `formatTime` | `packages/shared/src/utils/format.ts:113` | Turns an HH:MM string into a 12-hour label for the UI. | `packages/web/src/components/account/NotificationSection.tsx:5` |
| `formatClock12 (backend)` | `lib/time-zone.ts` | Backend 12-hour clock label for emails, reminders and public pages (mirror of shared formatTime). | `lib/reminder-scheduler.ts:18` |
| `scheduleFormat helpers` | `packages/shared/src/utils/scheduleFormat.ts` | Formats countdowns, durations and start-time order for schedule views and images. | `packages/shared/src/utils/myDay.ts` |
| `meetAtFromWallInput / meetAtToWallInput / meetingTimeDisplay` | `packages/shared/src/utils/meetingTime.ts:132` | Converts between festival wall time inputs and stored ISO meet-at times. | `packages/web/src/components/crew/MeetingPointsTab.tsx:7` |

## Work with festival time zones and days

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `resolveFestivalTimeZone` | `packages/shared/src/utils/festivalTime.ts:42` | Returns the festival valid IANA zone or undefined for device-local. | `packages/web/src/components/crew/ActivityTab.tsx:39` |
| `zonedWallTimeToMs (shared)` | `packages/shared/src/utils/setStatus.ts:142` | DST-safe epoch ms for a date string and time in an IANA zone. | `packages/shared/src/utils/offlineReminder.ts:73` |
| `zonedWallTimeToMs (backend)` | `lib/time-zone.ts` | Wrapper of the shared function taking year, month, day, hour, minute, zone; returns NaN on bad input. | `lib/festival-archive.ts` |
| `festivalStartMinutes / setMinuteRange` | `packages/shared/src/utils/setStatus.ts:13` | Minutes from the logical day midnight; starts before 06:00 count as after midnight and ends roll forward. | `packages/web/src/components/features/TimelineGrid.tsx:4` |
| `FESTIVAL_DAY_START_HOUR / startsAfterMidnight` | `packages/shared/src/utils/setStatus.ts:6` | The 06:00 day boundary constant and an after-midnight test for a start time. | `packages/web/src/components/admin/SetEditor.tsx:19` |
| `festivalStartMinutes / setMinuteRange (backend)` | `lib/time-zone.ts` | Server re-export of the shared functions. | `lib/festival-page.ts` |
| `getSetTimeBounds / isSetScheduled / isAfterMidnight` | `packages/shared/src/utils/setStatus.ts:184` | Epoch bounds for a set from its day and zone; checks the set dayIndex is a real day. | `packages/shared/src/utils/polls.ts` |
| `logicalDayIndexAt` | `packages/shared/src/utils/dayOf.ts:75` | Index of the logical festival day that holds a given instant in the festival zone. | `packages/web/src/components/layout/SubHeader.tsx:18` |
| `computeSetStartMs (in reminder-scheduler)` | `lib/reminder-scheduler.ts` | Set start epoch for reminders: reads a stored day and time, then calls getSetTimeBounds. | `lib/reminder-scheduler.ts` |

## Show set or festival status

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `getSetStatus` | `packages/shared/src/utils/setStatus.ts:277` | Returns past, live, upcoming, soon, later or tba for a set at a given instant and festival zone. | `packages/web/src/hooks/useSetStatus.ts:82` |
| `useSetStatus (mobile hook)` | `packages/mobile/hooks/useSetStatus.ts:14` | Feeds getSetStatus with the store days, festival zone and shared clock. Returns live, soon, upcoming or past for a set. | `packages/mobile/components/SetCardMobile.tsx:299` |
| `useSetStatus / getStageName` | `packages/web/src/hooks/useSetStatus.ts, packages/shared/src/hooks/useFestival.ts:67` | Live/upcoming/past set state; stage name lookup (returns undefined when unknown). | `packages/web/src/components/features/SetCard.tsx:8` |
| `festivalStatus / isFestivalOver / festivalPhase / hasSetStarted` | `packages/shared/src/utils/festivalTime.ts:92` | Festival-level upcoming/ongoing/past state and whether a given set has started. | `packages/web/src/components/layout/SubHeader.tsx:154` |
| `archivedMark / archivedCountLine` | `packages/shared/src/utils/caught.ts` | Read-only mark text for a caught row and the count line on an archived festival. A missed mark wins over a rating; a rated set without a mark counts as seen. | `packages/mobile/app/caught.tsx` |
| `useNow` | `packages/mobile/hooks/useNow.ts` | One shared interval clock that snaps to real time on app foreground. Use it instead of per-component setInterval. | `packages/mobile/hooks/useSetStatus.ts:15` |
| `selectNowNext` | `packages/shared/src/utils/dayOf.ts:133` | Current and upcoming picked sets plus the festival phase. Pass `picks ?? {}` for a signed-in viewer, because no picks means the whole lineup. | `packages/mobile/components/NowNextStrip.tsx:51` |
| `useWrapUpBalance / refreshDayOf` | `packages/shared/src/hooks/useDayOf.ts:148` | The crew wrap-up balance with its load state, and the pull-to-refresh of the Now & Next page. | `packages/web/src/routes/festival-mode.tsx:82` |
| `signalStateFor / signalAgeNumeral / FreshnessChip` | `packages/shared/src/utils/signalState.ts` | Maps cache age and offline mode to the signal state (live, aging, stale, offline; 5 and 60 minute thresholds) and the age numeral. Web draws it with `SignalDot`. | `packages/mobile/components/FreshnessChip.tsx:54` |
| `shared time and set maths` | `packages/shared/src/utils/festivalTime.ts` | getSetTimeBounds, getSetStatus, resolveFestivalTimeZone, timeAgo and related helpers. The one place for time rules. | `packages/mobile/components/CrewPolls.tsx:432` |
| `clearScheduleFilters / scheduleEmptyReason` | `packages/shared/src/stores/festivalUIStore.ts, packages/shared/src/utils/scheduleFilters.ts` | Resets every schedule filter in one write (keepSearch keeps the search text), and names the filter that narrows the day ('day' means none). Add a new filter to both. | `packages/web/src/components/layout/ScheduleResultsRow.tsx` |

## Pick a set or detect clashes

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `detectConflicts / clashBadgeBySetId` | `packages/shared/src/utils/conflicts.ts:28` | Finds overlapping picked sets on the same day, with must-vs-must flag and per-set badges. | `packages/web/src/routes/cards.tsx:12` |
| `clashingSets` | `packages/shared/src/utils/conflicts.ts:92` | The picked sets that overlap one set. The caller chooses the picks: `selectMyPicks` includes a guest's. | `packages/mobile/app/set/[setId].tsx` |
| `useSetCrew` | `packages/shared/src/hooks/useSetCrew.ts` | Who else picked a set and the crew notes on it, limited to the open crew and without blocked members. | `packages/web/src/components/features/useDetailPanelData.ts` |
| `ensureSetFestivalLoaded` | `packages/shared/src/services/setFestival.ts` | Finds the festival of a linked set and selects it unless it is fully loaded. The caller passes the select. | `packages/web/src/routes/set.tsx` |
| `buildPickConflicts / buildCrewSplits` | `packages/shared/src/utils/pickConflicts.ts:114` | Groups overlapping picks and finds tight changes; crew version lists who splits up. | `packages/web/src/components/features/PickConflicts.tsx:11` |
| `buildPollSlots / defaultPickedSets / togglePickedSet / buildSchedulePoll` | `packages/shared/src/utils/polls.ts` | Schedule poll rules: clash slots, the default and capped picks, and the options, set refs and close time to send. `MAX_POLL_OPTIONS` and `SCHEDULE_POLL_REMINDER_LEAD` live beside them. | `packages/web/src/components/crew/SchedulePollComposer.tsx` |
| `overlappingClashes` | `lib/helpers/pick-clashes.ts:22` | Backend filter of co-picked pairs that overlap in festival minutes, ranked by people. | `routes/admin-status.ts:251` |
| `stageOverlapWarnings` | `lib/helpers/validation.ts:292` | Messages for sets that overlap on one stage when a festival is saved. | `lib/helpers/validation.ts:292` |
| `setSearchMatcher / setMatchesSearch` | `packages/shared/src/utils/setSearch.ts` | Artist, B2B and stage search for sets. Build setSearchMatcher once to filter a list; setMatchesSearch tests a single set. | `packages/shared/src/utils/scheduleFilters.ts` |
| `setFromLineupEntry / joinArtistNames / withArtistNames` | `packages/shared/src/utils/setArtists.ts` | Festival editor set rows: the set that "Copy to day" adds (artists and poster name, no times), the joined B2B name, and an artists list that follows typed names. | `packages/mobile/app/admin/festivalEditState.ts` |
| `PRIORITY_WEIGHT / PRIORITY_RANK` | `packages/shared/src/utils/crewNudges.ts:30` | Numeric order must > want-to-see > maybe (3/2/1 weight, 0/1/2 rank). Also exported from constants/index.ts. Reuse these instead of a new table. | `packages/mobile/components/SetCardMobile.tsx:18` |
| `PRIORITY_SYMBOLS` | `packages/shared/src/constants/config.ts:14` | The one icon key, long and short label and colour token per priority. | `packages/web/src/components/features/SetCard.tsx` |
| `PRIORITY_LABEL / PRIORITY_OPTIONS / PRIORITY_LABELS` | `packages/shared/src/constants/config.ts:28` | Short label, ordered option list with sort, and full labels. | `packages/mobile/app/friend-picks.tsx` |
| `useQuickPick / quickPick` | `packages/mobile/hooks/useQuickPick.ts` | Hold-to-pick gesture and screen-reader actions (QUICK_PICK_ACTIONS, priorityForAction). | `packages/mobile/app/grid.tsx:119` |
| `usePickPop / useShownPick / useRepeatPress / PickPressable` | `packages/mobile/hooks/usePickPop.ts` | Fill, pop and press feedback of one Must, Want or Maybe button (call `play` in the press handler), the newest press until the store has it, and the 400 ms same-option guard. | `packages/mobile/app/set/[setId].tsx` |
| `shared picks and clash hooks` | `packages/shared/src/hooks/usePicks.ts` | Picks state with offline queue. Business logic lives in shared. | `packages/mobile/app/(tabs)/picks.tsx:162` |

## Split money

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `toCents` | `packages/shared/src/utils/money.ts:64` | Decimal string or number to integer cents; 0 when not finite. | `packages/web/src/components/crew/ExpenseForm.tsx:10` |
| `formatCents / formatAmount / formatBalance` | `packages/shared/src/utils/money.ts:59` | Currency strings for cents, plain amounts and signed balances with a 0.01 settled threshold. | `packages/web/src/components/crew/ExpensesTab.tsx:15` |
| `evenShares / sharesByDays / sharesError` | `packages/shared/src/utils/expenseSplit.ts:14` | Even split with leftover cents to first ids; split by days attended; validation of typed shares. | `packages/shared/src/utils/expenseSplitDraft.ts:52` |
| `splitDraft / startUneven / splitByDays / checkSplit` | `packages/shared/src/utils/expenseSplitDraft.ts` | State of the "Split between" form block: new or stored split, uneven, by days, even again, and the share error. | `packages/web/src/components/crew/ExpenseForm.tsx` |
| `formerSplitMembers` | `packages/shared/src/utils/expenseSplitDraft.ts` | People in a stored split who left the crew, with the label the form shows. Nobody for a plan. | `packages/web/src/components/crew/ExpenseForm.tsx` |
| `useKeptState` | `packages/shared/src/hooks/useKeptState.ts` | useState kept per key after an unmount, for a form that a late failure or save must still reach. | `packages/mobile/components/CrewExpenses.tsx` |
| `owedShares (backend ledger)` | `lib/db/stores/expenses.ts:130` | What each current member owes for one expense; pools shares of members who left. | `lib/db/stores/expenses.ts:349` |
| `expenseShareCents` | `packages/shared/src/utils/expenseSplit.ts:73` | Client copy of owedShares for one user; null if not in the split or planned. | `packages/shared/src/utils/expenseSplit.ts:114` |
| `simplifyDebts` | `lib/db/stores/expenses.ts:41` | Turns per-member cent balances into the minimum settle-up transfers. | `routes/expenses.ts:348` |
| `payOptionsFor / settlementSentence / createSettleUpFlow` | `packages/shared/src/utils/crewWrites.ts:179` | Payment-app links and sentences for a settlement; shared flow for settle-up. | `packages/web/src/components/crew/ExpensesTab.tsx:18` |
| `confirmPaidMessage / paymentReceiptMessage / removeExpenseConfirmMessage / undoPaymentConfirmMessage` | `packages/shared/src/utils/crewWrites.ts:194` | Confirm and toast sentences for payments and expenses. | `packages/web/src/components/crew/ExpensesTab.tsx` |
| `spendingExpenses / settlementPayments / isSettlement / ledgerRows` | `packages/shared/src/utils/money.ts:97` | Separates real spending from planned rows and settle-up payments. | `packages/shared/src/utils/expenseView.ts:50` |

## Check crew owner, capacity or invite

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `crewOwnerInfo` | `packages/shared/src/utils/crewPlan.ts:284` | Returns isOwner and owner name from crew owner id and member roles. | `packages/shared/src/hooks/useCrewHub.ts:11` |
| `crewCapState / memberCountLabel` | `packages/shared/src/utils/crewManage.ts:170` | Per-festival crew cap state with text, and the N of M members label. | `packages/web/src/components/crew/CreateCrewDialog.tsx:47` |
| `useAccountDeletion` | `packages/shared/src/hooks/useAccountDeletion.ts` | Crew rules of the delete-account form: loads the crew list on open, blocks delete until it is known, holds the new-owner choices and builds the crewHandover payload. | `packages/web/src/components/account/DangerZone.tsx` |
| `useResendVerification`, `useVerificationSent` | `packages/shared/src/hooks/useResendVerification.ts` | Resend action (busy, sent here, error) of the verify-email banners and the phone More card, and the shared sent state with its 30 s cooldown. A send from any control clears the error in these three. | `packages/mobile/components/VerifyEmailBanner.tsx` |
| `addMember with maxMembers (server)` | `lib/db/stores/crews.ts:291` | Atomic insert that returns full or locked under a row lock. | `routes/crew-invites.ts:91` |
| `parseInviteCode / inviteShareMessage` | `packages/shared/src/utils/invite.ts:11` | Extracts a code from a raw code or invite link; builds the share message. | `packages/web/src/routes/crew.tsx:52` |
| `generateUniqueInviteCode / inviteExpiryFor` | `lib/invite-code.ts:46` | Server-side random code (32-char alphabet) and expiry = max(now+7d, last day+2d). | `routes/crews.ts:298` |

## Schedule a reminder or export a calendar

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `buildReminderPlan / DEFAULT_REMINDER_LEAD_MINUTES` | `packages/shared/src/utils/reminderSchedule.ts:88` | Turns the reminders map into fire times (start minus lead), capped at 64. | `packages/mobile/hooks/useLocalReminders.ts:105` |
| `buildPicksIcsExport (client) and ics-builder (server)` | `packages/shared/src/utils/ics.ts:184` | ICS for picks with reminders; the backend copy in lib/helpers/ics-builder.ts is guarded by tests/ics-parity.test.ts. | `tests/ics-parity.test.ts:68` |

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
| `authReady` | `packages/web/src/routes/auth-guard.ts:16` | Awaits auth hydration before a guarded route renders. | `packages/web/src/router.tsx:230` |
| `useFestivalLoader` | `packages/web/src/hooks/useFestivalLoader.ts:59` | App-shell loader: session check, festival load, ?joinCrew= and ?ref= capture, profile refetch on login. Not a per-route loader. | `packages/web/src/components/layout/AppShell.tsx:144` |
| `festivalLoadState` | `packages/shared/src/utils/festivalTime.ts` | Derives loading/error/empty state from the festival store for skeleton/error/empty branching. | `packages/web/src/routes/picks.tsx:218` |
| `filterFestivals` | `packages/shared/src/utils/festivalTime.ts` | Case-insensitive name/location filter for the festival picker lists (web and mobile, live and archive). | `packages/web/src/components/layout/FestivalPicker.tsx` |
| `EmptyState` | `packages/web/src/components/ui/EmptyState.tsx` | Title/description/CTA with themed illustration, or a `ghostRow` (picks, crew, inbox) from `GHOST_ROWS` in shared. | `packages/web/src/components/crew/PollsTab.tsx:266` |
| `FestivalLoadError` | `packages/web/src/components/features/FestivalLoadError.tsx` | Retryable festival-load failure panel. | `packages/web/src/routes/picks.tsx:225` |
| `Skeleton and route skeletons` | `packages/web/src/components/ui/Skeleton.tsx, packages/web/src/components/ui/skeletons/` | Shimmer primitive with role=status plus per-screen skeletons. | `packages/web/src/routes/crew.tsx` |
| `LoadingState` | `packages/web/src/components/ui/LoadingState.tsx` | Admin and manage panel loading: labelled `role=status` plus Skeleton lines. | `packages/web/src/components/admin/AdminUsers.tsx` |
| `Card (Header/Body)` | `packages/web/src/components/ui/Card.tsx` | Surface with default/elevated/interactive/flush variants and padding scale. | `packages/web/src/routes/crew-plan.tsx:137` |
| `Badge / StageBadge / Avatar / PriorityIcon` | `packages/web/src/components/ui/Badge.tsx, StageBadge.tsx, Avatar.tsx, PriorityIcon.tsx` | Pills, stage colour chip, user avatar, priority glyph. | `packages/web/src/components/features/MyDayList.tsx:64` |
| `RefreshableView` | `packages/web/src/components/layout/RefreshableView.tsx` | Pull-to-refresh wrapper that invalidates the given query keys. | `packages/web/src/routes/picks.tsx:422` |
| `useRovingTabs` | `packages/web/src/hooks/useRovingTabs.ts` | Arrow-key roving focus for a role=tablist element. | `packages/web/src/components/crew/CrewTabBar.tsx:26` |
| `useRevealForm` | `packages/web/src/hooks/useRevealForm.ts` | Scrolls a create/edit form into view, focuses its first field, and returns focus to the row's Edit button on close. | `packages/web/src/components/crew/RidesTab.tsx` |
| `useCrewToolLoad` | `packages/web/src/components/crew/useCrewToolLoad.ts` | Loading, error and retry state for one crew tool; reloads a failed load after a reconnect once queued writes are sent. | `packages/web/src/components/crew/PackingTab.tsx` |
| `rideFormFrom / rideFormRequest` | `packages/shared/src/utils/crewLogistics.ts` | Fills the ride form from a saved ride, and builds the create or edit request (null when the form is empty). | `packages/mobile/components/CrewRides.tsx` |
| `profileFormFrom / profileErrors / profilePatch` | `packages/shared/src/services/organizer.ts` | Fills the organization profile form, names what is wrong with each field, and builds the save (a locked name stays out). | `packages/web/src/components/manage/ManageOrgProfile.tsx` |
| `rankEngagementSets` | `packages/shared/src/services/organizer.ts` | The Interest rows in order, each with the artist and its day, stage and start time. | `packages/mobile/app/manage/interest.tsx` |
| `artistDraftChanges / rebaseArtistDraft / isWebAddress` | `packages/shared/src/services/adminArtists.ts, packages/shared/src/services/organizer.ts` | What an artist edit sends, the draft to keep after a 409 ARTIST_CHANGED, and the artist link check. | `packages/web/src/components/manage/ManageArtists.tsx` |
| `useFormShown` | `packages/mobile/hooks/useFormShown.ts` | onLayout handler that reports a form's y offset once per open so the parent ScrollView can scroll to it. | `packages/mobile/components/CrewRides.tsx` |
| `useMediaQuery` | `packages/web/src/hooks/useMediaQuery.ts` | useSyncExternalStore over matchMedia with a window guard; use for min-width and prefers-reduced-motion. | `packages/web/src/components/features/DetailPanel.tsx:53` |
| `adminKeys / ADMIN_QUERY_OPTIONS / useAdminSearch` | `packages/web/src/components/admin/adminQueries.ts, packages/web/src/components/admin/useAdminSearch.ts` | Query-key factory, shared react-query options and URL-backed search state. | `packages/web/src/components/admin/AdminDashboard.tsx:40` |
| `AdminFestivals mode='organizer' / FestivalScope` | `packages/web/src/components/admin/AdminFestivals.tsx, packages/shared/src/services/festivalAdmin.ts` | The /manage festival editor. It reuses the admin editor over the organizer API (scope `manage`) and leaves out the admin-only panels. | `packages/web/src/routes/manage.tsx:182` |
| `mapSaveBlocker` | `packages/shared/src/utils/adminFestivalTools.ts` | Why the festival map cannot be saved yet (open zone, unapplied site-plan corners or typed coordinates), or null. Both map editors ask it before a save. | `packages/web/src/components/admin/FestivalMapEditor.tsx` |

## Add a form on web

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Input` | `packages/web/src/components/ui/Input.tsx` | Labelled text input with error/helperText, password toggle, search variant and aria wiring. | `packages/web/src/components/crew/PollsTab.tsx:357` |
| `inputBase` | `packages/web/src/lib/styles.ts:1` | Shared class string for raw input fields when ui/Input, ui/Select or ui/Textarea does not fit. | `packages/web/src/components/crew/CreateCrewDialog.tsx:109` |
| `Checkbox` | `packages/web/src/components/ui/Checkbox.tsx` | Labelled checkbox: 24px box, 44px target, optional description and trailing content. | `packages/web/src/components/crew/PollsTab.tsx` |
| `Radio` | `packages/web/src/components/ui/Radio.tsx` | Labelled radio mirroring Checkbox: 24px control, 44px target, aqua focus ring. | `packages/web/src/components/account/ThemeSection.tsx` |
| `Select` | `packages/web/src/components/ui/Select.tsx` | Native select with the shared field look (border-input, 44px, outline focus). | `packages/web/src/components/admin/AdminAnalytics.tsx` |
| `Textarea` | `packages/web/src/components/ui/Textarea.tsx` | Multi-line field with the shared field look. | `packages/web/src/components/admin/LineupImportSource.tsx` |
| `Switch` | `packages/web/src/components/ui/Switch.tsx` | Accessible on/off toggle with 44px target. | `packages/web/src/components/crew/LiveLocationControls.tsx:203` |

## Add a web button, dialog or sheet

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Button / IconButton` | `packages/web/src/components/ui/Button.tsx, packages/web/src/components/ui/IconButton.tsx` | Variant/size buttons with isLoading; IconButton requires a label for a11y. | `packages/web/src/components/crew/PollsTab.tsx:316` |
| `Dialog` | `packages/web/src/components/ui/Dialog.tsx` | Centred modal shell: Radix focus trap, overlay, title/description, close, focus return. | `packages/web/src/components/crew/HandOverDialog.tsx:34` |
| `ConfirmDialog` | `packages/web/src/components/ui/ConfirmDialog.tsx` | Styled confirm (replaces window.confirm) built on Dialog. | `packages/web/src/components/crew/CrewInviteBar.tsx:185` |
| `PromptDialog` | `packages/web/src/components/ui/PromptDialog.tsx` | Single text-input prompt dialog built on Dialog. | `packages/web/src/components/admin/AdminUsers.tsx:466` |
| `Sheet` | `packages/web/src/components/ui/Sheet.tsx` | vaul bottom sheet with drag-dismiss, modal or non-modal, icon, focus return. | `packages/web/src/components/features/PendingSyncSheet.tsx:112` |
| `useReturnFocus / useKeyboardTrap` | `packages/web/src/hooks/useReturnFocus.ts, packages/web/src/hooks/useKeyboardTrap.ts` | Restore focus after a Radix dialog; trap focus and Escape for a custom overlay. | `packages/web/src/components/features/Onboarding.tsx:85` |

## Show a toast or undo

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `useToast` | `packages/web/src/lib/toastContext.tsx:227` | toast(msg,type), toastError(err,fallback), toastUndo. | `packages/web/src/components/crew/HomeBaseCard.tsx:33` |
| `useUndoNotifier` | `packages/web/src/hooks/useUndoNotifier.ts` | Adapts the toast host to the shared pick hooks. | `packages/web/src/components/features/SetCard.tsx:93` |
| `useUndoableRemove (web wrapper)` | `packages/web/src/components/crew/useUndoableRemove.ts` | One-tap remove with Undo toast; logic lives in the shared hook. | `packages/web/src/components/crew/PackingTab.tsx:77` |
| `useUIStore.showToast / Toaster` | `packages/mobile/components/Toaster.tsx` | Toast queue rendered by Toaster. Call useUIStore.getState().showToast(msg,{kind,onUndo}). | `packages/mobile/components/AccountDataSection.tsx:32` |
| `useUndoableRemove` | `packages/mobile/hooks/useUndoableRemove.ts` | One-tap remove with an Undo toast. It hides the row at once and sends the delete after the shared undo window. | `packages/mobile/components/CrewMeetingPoints.tsx:121` |

## Use small web helpers

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `cn` | `packages/web/src/lib/utils.ts:3` | tailwind-merge class helper used by all ui/ components. | `packages/web/src/components/ui/Switch.tsx:1` |
| `createLazyMount` | `packages/web/src/lib/lazyMount.ts` | Loads an overlay's chunk the first time it is wanted, then keeps it mounted so its exit animation and focus return still run. Use it in place of React.lazy, which holds a cached chunk back about 300 ms. `prefetch` warms the chunk on pointerdown. | `packages/web/src/components/layout/AppShell.tsx` |
| `downloadExport` | `packages/web/src/lib/downloadExport.ts` | Saves the account export JSON. | `packages/web/src/components/account/DataExportSection.tsx:6` |
| `ScrollRow / useScrollFade` | `packages/web/src/components/ui/ScrollRow.tsx` | Horizontal chip row that scrolls when it overflows. It shows an edge fade and a chevron on each side with hidden chips, and scrolls the pressed chip into view. | `packages/web/src/components/layout/SubHeader.tsx` |

## Add a mobile screen

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `ScreenHeader` | `packages/mobile/components/ScreenHeader.tsx` | Standard title and subtitle header. It always adds the full top safe-area inset. | `packages/mobile/app/(tabs)/account.tsx:405` |
| `EmptyState` | `packages/mobile/components/EmptyState.tsx` | Centred icon, shared illustration or `ghostRow`, title, message and up to two Button actions. Set the insets prop when the screen has no native header. | `packages/mobile/app/(tabs)/crew.tsx:662` |
| `Skeleton / LoadingState` | `packages/mobile/components/Skeleton.tsx` | Placeholder blocks and a standard loading view for first load. | `packages/mobile/app/(tabs)/crew.tsx:698` |
| `ErrorBoundary` | `packages/mobile/components/ErrorBoundary.tsx` | Render-error fallback wrapper for screens and routes. Copy comes from `describeError` in `@festie/shared/utils` (also used by the web `RouteErrorBoundary`); do not write a second error-copy table. | `packages/mobile/app/_layout.tsx:614` |
| `useListBottomInset` | `packages/mobile/hooks/useListBottomInset.ts` | Bottom padding that clears the tab bar and safe area, for list contentContainerStyle. | `packages/mobile/app/set/[setId].tsx:154` |
| `useTabBarInset` | `packages/mobile/hooks/useListBottomInset.ts` | Space the tab bar takes at the bottom of a tab screen (iOS inset, 0 on Android) | `packages/mobile/app/(tabs)/index.tsx` |
| `columnsThatFit / useColumns / usePaneWidth / chunkCells` | `packages/mobile/lib/columns.ts` | Column count for cards of a minimum width (text scale included), and joining neighbouring card rows into rows of cells while headers stay full width. Use these instead of FlatList numColumns. usePaneWidth gives the width of one of two crew tab columns, or null when one fits. | `packages/mobile/app/(tabs)/index.tsx` |
| `CrewColumns` | `packages/mobile/components/crew/CrewColumns.tsx` | The body of a crew tab: `left` and `right` side by side on a wide screen, else stacked in one tree so forms keep their state. | `packages/mobile/components/crew/CrewPlanTab.tsx` |
| `SectionLabel` | `packages/mobile/components/SectionLabel.tsx` | The one uppercase, caps-tracked group title. The tone prop is secondary or muted. | `packages/mobile/app/(tabs)/account.tsx:433` |
| `SetCardMobile / LiveBadge` | `packages/mobile/components/SetCardMobile.tsx` | Set row card with priority, status badge and quick-pick gesture. | `packages/mobile/app/(tabs)/picks.tsx:489` |
| `returnTo / pendingInvite / pushRoutes` | `packages/mobile/lib/returnTo.ts` | In-memory return path through sign-in, built on the shared safeReturnPath. Push tap routing is in pushRoutes.ts, pending invite state in pendingInvite.ts. | `packages/mobile/app/(auth)/complete-signup.tsx:177` |

## Style mobile text, colour and icons

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `typeStyle / makeStyles / useTokens` | `packages/mobile/hooks/useTokens.ts` | typeStyle(role) spreads a shared type role into a style. makeStyles((t)=>...) builds theme-aware StyleSheets. useTokens() returns the Stage or Daylight palette. Never import tokens directly. | `packages/mobile/components/SectionLabel.tsx:34` |
| `iconSize / MAX_FONT_SCALE / useLargeText` | `packages/mobile/hooks/useTokens.ts` | The icon-size scale, the font-scale cap, and a large-text flag. Use these instead of literals. | `packages/mobile/components/AnnouncementBanner.tsx:9` |
| `inkOnFill` | `packages/mobile/lib/inkOnFill.ts` | Picks the higher-contrast ink between two colours for a solid fill. | `packages/mobile/components/Button.tsx:138` |
| `ensureStageTextContrast` | `packages/mobile/lib/stageTextContrast.ts` | Shifts a server-supplied stage colour to at least 4.6:1 on the sheet background, for use as text. | `packages/mobile/app/set/[setId].tsx:289` |
| `shared colour maths` | `packages/shared/src/utils/contrast.ts` | parseHex, toHex, relativeLuminance, srgbToLinear, linearToSrgb and ensureWhiteContrast. The home for WCAG colour maths; contrastRatio still has copies in packages/mobile/lib/inkOnFill.ts and packages/shared/src/utils/lockscreenModel.ts. | `packages/mobile/lib/inkOnFill.ts:1` |
| `@festie/shared/tokens` | `packages/shared/src/tokens/index.ts` | colors, colorsDaylight, spacing, radii, typography, motion and buttons tokens, shared by web and mobile. | `packages/mobile/hooks/useTokens.ts:14` |
| `CONCEPT_IONICON` | `packages/mobile/lib/conceptIcons.ts` | Ionicons for each shared ConceptIconKey. The web twin uses Lucide. | `packages/mobile/components/CrewMeetingPoints.tsx:555` |
| `EXPENSE_IONICON / RATING_IONICON / priorityIconName` | `packages/mobile/lib/expenseIcon.ts, ratingIcon.ts, prioritySymbol.ts` | Mobile Ionicons mapping for expense categories, ratings and priorities. | `packages/mobile/components/CrewExpenses.tsx:737` |

## Add a mobile button, form control or sheet

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Button` | `packages/mobile/components/Button.tsx` | Canonical primary, secondary, ghost, danger and utility button. It handles loading, icon and AA ink. | `packages/mobile/components/AccountEmailSection.tsx:170` |
| `AppPressable / PressableScale` | `packages/mobile/components/AppPressable.tsx` | Pressable with house ripple, hit-slop and a11y defaults. PressableScale adds a press-scale animation. | `packages/mobile/components/ScreenHeader.tsx:85` |
| `AuthField` | `packages/mobile/components/AuthField.tsx` | Label, input, focus and invalid states, error line and optional show/hide toggle for the mobile auth screens. | `packages/mobile/app/(auth)/login.tsx` |
| `haptic / useHaptics` | `packages/mobile/hooks/useHaptics.ts` | Fire-and-forget haptic feedback by kind. Call haptic(kind) outside React. | `packages/mobile/components/Toaster.tsx:54` |
| `AppSwitch / SegmentedControl` | `packages/mobile/components/AppSwitch.tsx` | House toggle and segmented picker with AA track colours. | `packages/mobile/components/AccountNotificationPrefsSection.tsx` |
| `AdminFields (LabeledTextInput, ModalSelect, TimeField, isValidTime)` | `packages/mobile/components/admin/AdminFields.tsx` | Admin form primitives that are core-RN only so they stay OTA-able. They cover text input, option picker, time and hex fields. | `packages/mobile/app/admin/festival-edit.tsx:54` |
| `sanitizeAmountInput / parseHomeBaseTime` | `packages/shared/src/utils/expenseView.ts:25` | Input sanitising and validation for money and clock text fields. parseHomeBaseTime is in lib/homeBaseTime.ts. | `packages/mobile/components/CrewHomeBase.tsx:57` |
| `Sheet pattern (to be BottomSheet)` | `packages/mobile/components/FestivalChoiceSheet.tsx` | The reference bottom sheet: Modal slide, shade[9] backdrop, paddingBottom spacing[5]+insets.bottom. Copy this shape until a shared BottomSheet exists. Prefer `SheetShell` (`packages/mobile/components/SheetShell.tsx`): scrim, grabber as the one named Close, safe-area padding and the toast host; the OfflineBanner review sheet uses it. | `packages/mobile/components/FestivalChoiceSheet.tsx` |
| `FadeScrollRow / EndFade / useScrollMore` | `packages/mobile/components/EndFade.tsx` | Horizontal ScrollView with a fade and chevron on each side with hidden content. Use EndFade with useScrollMore when the row needs its own ScrollView ref. | `packages/mobile/components/schedule/ScheduleControls.tsx` |
| `StageChips` | `packages/mobile/components/schedule/StageChips.tsx` | "All stages" plus one filter chip per stage, with the selection haptic. Put it inside a FadeScrollRow. | `packages/mobile/app/grid.tsx` |
| `FilterChip` | `packages/mobile/components/admin/FilterChip.tsx` | Admin filter or choice pill with a tinted selected look. The caller passes the accessibility role and state. | `packages/mobile/app/admin/organizations.tsx` |
| `ConfirmDialog` | `packages/mobile/components/admin/ConfirmDialog.tsx` | Centred confirm or cancel dialog on core Modal, with a sibling backdrop for a11y. | `packages/mobile/app/admin/users.tsx:507` |
| `useReauthPrompt / ReauthDialog` | `packages/mobile/components/admin/ReauthDialog.tsx` | Re-authentication prompt. useReauthPrompt() returns ask() and a reauthDialog node to render once. | `packages/mobile/components/AccountDangerSection.tsx:66` |

## Read location or compute distance

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `useCurrentPosition` | `packages/shared/src/hooks/useCurrentPosition.ts:26` | One-shot geolocation with locating flag and error callback. | `packages/web/src/components/crew/CrewStatus.tsx:113` |
| `shared geo` | `packages/shared/src/utils/geo.ts` | haversineDistance, bearing, etaMinutes, formatDistance, compass8, nearestPin. Mobile lib/compass.ts only adds heading smoothing. | `packages/mobile/components/MeetingPointCompass.tsx` |

## Add a backend integration test

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `createFestivalPlanner boot helpers: startServer, truncateAllTables, seedTestData, createFestivalFixture` | `tests/_integration-helpers.ts:72` | Boots the app on port 0 against TEST_DATABASE_URL with a seeded two-set fixture and returns { baseUrl, planner, request, close }; exits the process unless the database URL contains _test. Use the local test database, never production. | `tests/integration-festivals.test.ts:8` |
| `ensureTestSchema(databaseUrl)` | `tests/_test-schema.ts:43` | Runs the migrations once per URL and throws unless the database name ends in _test. | `tests/integration-picks.test.ts:247` |
| `markTrustedMutation(requestBuilder) and TRUSTED_MUTATION_HEADER` | `tests/_integration-helpers.ts:231` | Adds the x-festie-request header that mutating routes require. | `tests/integration-auth.test.ts:17` |
| `connectSocket, waitForEvent` | `tests/_integration-helpers.ts:217` | Opens a socket.io client against a started server and awaits one matching event with a timeout. | `tests/draft-leak.test.ts:153` |
| `startArtistServer, seedFestival, createArtist, setRow, festivalRow, formBody, dropFestivalCache, withPool, skip` | `tests/_artist-helpers.ts:93` | Seeds a typed festival with days and sets, boots the artist API server and reads rows back; exports the DB skip flag and a short-lived pool. | `tests/artists-routes.test.ts:8` |
| `pollAuditRows(read, done?)` | `tests/_audit-rows.ts:8` | Repeats an audit_log query until its rows arrive (or `done` accepts them) and fails after 5 s, because most routes write the row after the response. | `tests/festival-archive.test.ts:181` |
| `Pool on TEST_DATABASE_URL with a skip guard (per-file)` | `tests/migration-104.test.ts:27` | Pattern for running a migration against a private test database. Prefer the endsWith _test rule from _test-schema.ts. | `tests/migration-104.test.ts:27` |

## Add a test with a crew, users or a festival profile

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `registerUser, loginUser, loginAdmin, joinFestivalProfile, uploadAvatar` | `tests/_integration-helpers.ts:132` | Registers or logs in a user through the real API and returns the response data. | `tests/integration-admin.test.ts:7` |

## Add a route or script test without a database

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `makeFakeRedis()` | `tests/_fake-redis.ts:9` | In-memory ioredis stand-in for strings, sorted sets, hashes (no hdel) and multi().exec(); TTLs are recorded, not enforced. | `tests/battery-low.test.ts:12` |
| `per-file makeDeps(overrides) pattern with node:test mock.fn stores, makeIo(), noopLog` | `tests/crew-members.test.ts:49` | Builds the deps object a route module factory takes; copy the structure, not the file. | `tests/crew-members.test.ts:53` |
| `makeTempDir, writeStub, stubEnv, runScript, startScript, hasCommand` | `tests/_backup-stubs.ts:20` | Creates a temp bin directory with stub commands and runs the script with PATH pointing to it. | `tests/backup-pg-lock.test.ts:5` |

## Add a web, shared or mobile unit test

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `pickInsightFixture, lockscreen fixture` | `packages/shared/src/utils/pickInsight.fixture.ts:4` | Typed fixture objects imported by shared and web tests as @festie/shared/utils/pickInsight.fixture. | `packages/web/src/components/admin/FestivalPickInsight.test.tsx:7` |
| `web test-setup.ts global stubs and the toBeAccessible matcher` | `packages/web/src/test-setup.ts:1` | Loads jest-dom, registers sa11y toBeAccessible and stubs browser APIs jsdom lacks. | `packages/web/src/components/ui/Button.a11y.test.tsx:21` |
| `renderWithQueryClient, queryClientWrapper, createTestQueryClient` | `packages/web/src/test-utils.tsx:5` | Renders a component, or wraps a hook, inside a fresh QueryClient with retries off. Pass your own client to read or seed the cache. | `packages/web/src/components/crew/ExpensesTab.test.tsx:59` |
| `makeSet(overrides) FestivalSet factory (per-file)` | `packages/shared/src/utils/conflicts.test.ts:6` | Returns a valid FestivalSet with default 14:00-15:00 times and fixed timestamps. Copy it until a shared factory exists. | `packages/shared/src/utils/conflicts.test.ts:19` |
| `raw-colour-guard with raw-colour-allowlist.json` | `packages/mobile/__tests__/raw-colour-guard.test.ts:32` | Scans mobile source files for raw colour literals against an allowlist; the model for a repo-scanning guard test. | `packages/mobile/__tests__/raw-colour-guard.test.ts:33` |
| `Existing socket and queue test suites to copy fixtures from` | `packages/shared/src/hooks/useCrewRealtime.test.ts:1` | Fake-socket patterns for hooks; see also services/__tests__/socket.test.ts, offlineQueue.test.ts, apiOffline.test.ts, web hooks/useRealtimeSync.test.ts and tests/middleware.test.ts. | `packages/web/src/hooks/useRealtimeSync.test.ts:1` |

## Add an end-to-end browser test

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `Playwright fixtures: resolveTestDatabaseUrl, seeded fest-1/fest-2, app fixture` | `tests/e2e/fixtures.ts:91` | Seeds a deterministic two-festival database and provides the app fixture for specs. | `tests/e2e/festival-planner.spec.ts:1` |

## Guard route security in tests

| Name | Path | What it does | Example caller |
|---|---|---|---|
| `route-security-inventory.test.ts` | `tests/route-security-inventory.test.ts` | Scanner requiring userAuth/adminAuth, Zod validation, scoped rate limit; PUBLIC_ROUTES lists exceptions. | `tests/route-security-inventory.test.ts:177` |
| `festival-access-matrix.test.ts` | `tests/festival-access-matrix.test.ts` | Checks festivalAccess-tagged routes against the access matrix. | `tests/festival-access-matrix.test.ts:6` |
