# Changelog

All notable changes to Festie are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Since November 2026, each section is named for the production deploy tag that shipped it.

## [Unreleased]

Merged to `main` and not yet deployed.

- **Firefox navigation no longer aborted by a chunk reload**: Firefox cancels a route chunk that is still downloading when a page navigation starts. The router answered that failure with a reload, which aborted the navigation (`NS_BINDING_ABORTED`). A chunk that fails while the page is leaving now holds its error until the page shows it stayed (the tab returning, `pageshow`, or a key or pointer press more than 2 seconds after the navigation started; 30 seconds at most), so the navigation completes. A tap in the first 2 seconds counts as impatience, not as staying: it does not release the hold, and a tap after that still reloads over a navigation slower than 2 seconds. The update prompt's `vite:preloadError` reload uses the same guard when a route chunk load saw the navigation. The `beforeunload` listener stays attached only while a route chunk loads, so the back/forward cache is not affected.
- **Boot-failure status link**: the boot-failure page links to the public Upptime status repository (#1160).
- **Socket.IO adapter key per Redis db**: the Redis adapter key now includes the Redis db number, so environments that share a Redis server stay isolated (#1162).
- **Lighter guest web load**: a signed-out visitor no longer fetches the signed-in tab chunks while the page loads (the service worker caches them after load), and signed-in visitors prefetch them only once the page and network are quiet. The sign-in and sign-up pages skip the festival fetches they never use, share one session check instead of two, and show the legal footer together with the page, which removes a layout jump on `/register`. A returning guest's saved festival refreshes in parallel with the festival list.
- **Discord entry link redirects on the server**: `/discord/signin` sends a signed-out visitor straight to the Discord start route, so the web app no longer downloads first. A visitor with a session cookie, or a server with Discord off, still gets the web page.

## [2026-12-17] deploy-20261217-165448

Everything below is live in production. Some items first shipped in earlier deploys.

- **Festival links**: `festie.us/f/<slug>[?view=lineup|times]` and `festie://f/<slug>` open that festival in the app (new `app/f/[slug]` route; `view` picks the card or timeline schedule).
- **Festival page app prompts**: the public festival page gains a Smart App Banner and a user-tapped "Open in app" link (`festie://f/<slug>`). The AASA file also claims `/f/*` and `/discord/*` so iOS opens those links in the app.
- **Archived festivals**: a published festival leaves the main list 30 days after its last day (`FESTIVAL_ARCHIVE_GRACE_DAYS`) and stays readable and read-only for good, with its crews, picks, ratings and Wrap. An admin can archive or unarchive one at once. `GET /api/v1/festivals/past` lists them, a write to one answers 409 `FESTIVAL_ARCHIVED`, and the web and mobile pickers end with a "Past festivals" row. Migration 130 adds `festivals.archived_at`; `retention_cleanup()` still keys on `deleted_at` only.
- **Sign in with Discord (server)**: `GET /api/v1/auth/oauth/discord/start` and `/callback`, `POST /redeem` and `POST /link-ticket` add an authorization-code flow with PKCE for login, sign-up, link and reauth. Each flow is bound to the browser (a `__Secure-festie_discord_flow` cookie) or the app (an `app_challenge` and `app_verifier` pair), and the callback stores only a one-time outcome that `/redeem` commits. A new user gets the Discord username as the suggested Festie username and the Discord avatar as the profile picture (fetched only from `cdn.discordapp.com`). It stays off until `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `DISCORD_REDIRECT_URI` are set; `GET /auth/providers` then returns `discord: {}`. `DELETE /auth/identities/discord` unlinks it. `DISCORD_BOT_API_KEY_SHA256` configures the bot API (see Discord bot API below). Migration 131 allows the `discord` provider, adds the three one-time state kinds and adds `users.share_picks_discord` (default off). The bot lives in its own repository.
- **Discord sign-in hardening**: Festie now revokes the Discord access token right after it reads the profile (a failed revoke only logs a warning). Reauth asks Discord for `identify` only and, like link, forces the consent screen. A callback with an `iss` other than `https://discord.com` is refused. The flow cookie is now `__Secure-festie_discord_flow`, so a Discord sign-in that is in progress during the deploy fails once. Token-endpoint 400, 401, 403 and 429 answers now log distinct reasons.
- **Discord bot API (server)**: `GET /api/v1/bot/discord-links` and `GET /api/v1/bot/picks` serve the Discord bot for role sync and `/clash`. They answer only on loopback with no proxy headers, need the `X-Festie-Bot-Key` header (checked against `DISCORD_BOT_API_KEY_SHA256`) and answer 404 while no hash is set. Responses never carry an email, username or Festie user id, and picks come back only for people who opted in, honour Festie blocks and need a linked caller. `GET|PUT /api/v1/account/discord-sharing` turns that consent on or off (turning it on needs a linked Discord account), and `GET /account/sharing`, the data export and `POST /account/stop-sharing` include `sharePicksDiscord`.
- **Sign in with Discord (web)**: sign-in and sign-up show a Continue with Discord button when the server offers Discord. Account sign-in methods list Discord with Link Discord and Unlink. `/discord/signin` and `/discord/link` are the entry pages for the buttons in Discord; `/discord/link` sends a signed-out user to sign in first. `/login/discord` is where the server sends the one-time code back. A person who is already signed in links or re-confirms from it, and a new person goes on to finish sign-up. A linked account can re-confirm in the re-confirm dialog through a Discord popup. After a link or a Discord sign-up, a consent dialog asks whether to share picks; Don't allow leaves it off. Share my picks in Discord is a switch in sign-in methods.
- **Sign in with Discord (mobile)**: the sign-in and sign-up screens show a Continue with Discord button. It opens an in-app browser and returns through `festie://oauth/discord`. The app finishes only a sign-in it started and holds a verifier for, so a code sent by someone else does nothing. The `app/discord/[action]` route opens `/discord/signin` and `/discord/link`; iOS opens these web links in the app. Android opens them in the app after the next store build, and until then they open in the browser. After a link or a Discord sign-up, a consent prompt asks about sharing picks. The Account screen has a Link or Unlink row and the Share my picks in Discord switch. The Discord buttons and the link row stay hidden on a build without secure random numbers.
- **Privacy and support text for Discord**: `privacy.html` takes effect on January 16, 2027, and its Discord parts apply from the day Sign in with Discord becomes available, if that is earlier. It covers Sign in with Discord, the Share my picks in Discord setting and Discord as a service we use. `privacy-previous.html` now keeps the January 10, 2027 policy until January 16, 2027. The November 18, 2026 policy moves to `privacy-2026-11-18.html`. `delete-account.html` lists the Discord link and sharing setting among the data deleted, and says a comparison already posted in Discord stays there. `support.html` explains the sharing setting and confirming with Discord. The mobile privacy screen carries the same text.
- **Discord sharing consent record and symmetric /clash**: migration 132 adds `users.share_picks_discord_at` and `share_picks_discord_copy_version`. Turning Share my picks in Discord on stores when you agreed and the consent text version the app or page sent (`copyVersion`, `DISCORD_CONSENT_VERSION` in `@festie/shared`; NULL when none is sent); turning it off, unlinking, linking again, Stop all sharing and deleting the account clear both, and deleting the account now turns sharing off so a restore inside 30 days does not resume it. The data export lists both under `user.sharing` (`exportVersion` stays 1.2), and the audit row for the choice carries the copy version. `GET /api/v1/bot/picks` now answers a caller who linked Discord but does not share with `callerStatus: "not_sharing"` and `not_sharing` for every target, so a member who has not opted in cannot compare others. The consent text now says who can see a comparison, how to withdraw, that posted comparisons stay in Discord and what the block rule covers. Allow and Don't allow are the same button on web and mobile. Link Discord and the consent modal say that linking gives the festie role, and finish-signup tells a user that Festie emails the address shown. `privacy.html` and the mobile privacy screen state the same block and `/clash` rules; the effective date does not change.
- **Report a problem with a set**: a signed-in member can report a wrong time, wrong stage or cancelled set from the set detail on web and mobile (`POST /api/v1/moderation/set-reports`, online only, 10 per window). It lands in the same admin Reports queue, with a link to the set. Migration 129 adds `festival_id`, `set_id` and `set_label` to `user_reports`.
- **Dependencies**: Vite 8.3.8 for the dev-server advisory GHSA-p4f5-76q4-ffq7 (#1152), helmet 9 (#1150), and routine bumps of firebase-admin (#1149), tsx (#1151) and the dev-tools group (#1148).

## [2026-11-29] deploy-20261129-222614

Reject offensive names and fix store-listing facts.

### Added
- Usernames, display names and crew names are checked against a content filter at the schema boundary. The App Store requires a filter for user-generated content.

### Changed
- The store privacy answers say that a low battery level is kept in the crew feed. The Wrap placeholder no longer promises a feature as coming soon.
- The app config switches off the microphone permission string that Expo plugins would add. The app never records audio.

## [2026-11-29] deploy-20261129-213601

Festival pickers, day chips and the announced-lineup cards. It ran no migrations.

### Changed
- Every festival picker lists past festivals last: live, then upcoming by start date, then dates to come, then past by most recent end. The festival list carries each festival's time zone so clients decide "past" in festival time. The reform-crew pickers use the same order.
- Every act shows as a set card with Stage and Time TBA until its set exists, so Must, Want and Maybe picks carry over when the set lands. A mark can carry a pick priority (`interestPriority`); older clients that send only `interestAdd` keep the want-to-see default.
- Day chips use a short weekday so three days fit a phone row. Day and stage rows show a fade and a chevron on each side that has hidden chips, on web and mobile.

### Fixed
- Expo web boots again: `ApiClientError` moved to a leaf module to break an import cycle between the API client and the offline queue, and two native-only calls are skipped on web.
- Backup tests delete their temporary directories at exit, and the backup parity check matches its first branch again.

## [2026-11-29] deploy-20261129-064737

This deploy carried #601 to #621: report and block, crew pick sharing, the web and mobile polish rounds and the store-submission fixes. It ran migrations 125 and 126.

### Added
- **Report and block**: a member can report or block another crew member (`/api/v1/moderation`, online only). The blocker no longer sees the blocked member's status, non-SOS activity, polls, rides, packing items or live location; a blocked member's SOS still reaches the blocker. Status, live location and SOS are also hidden the other way, and a blocked nudge sender gets the same answers as everyone else. Admins get a report queue (`/api/v1/admin/reports`) and a notice goes to the support inbox. Migration 125 adds `user_blocks` and `user_reports`; reports are kept for 12 months.
- **Crew pick sharing**: adding a crewmate's pick shows a toast with Undo and a clash note and reports save errors. Now & Next names the crewmates who picked each set. Crew Wrap lists awards counted from data the crew already sees, and the Wrap handle defaults to hidden.
- Sign-up is shorter, guests see how many picks they would lose, and empty no-festival screens carry an action.
- The Now strip shows a "+N more live" count when several picks play at once.

### Changed
- The Privacy Policy effective date is January 10, 2027, and legal and help text names the More tab instead of Account. The policy and the store privacy answers state the 90-day retention of install-prompt counts.
- Install-prompt counts (`install_events`) are deleted after 90 days and `created_at` is indexed (migration 126).
- The Play and App Store listings gain proven offline, expense and privacy lines.
- Web and mobile polish: the register tab strip, the mobile schedule layout, the crew tab row and member faces, Now & Next contrast, intro screen-reader access, sign-in scroll, the lineup search width at 150% zoom, and several live-state fixes.
- Ten minor and patch dependency updates landed as one change.

### Fixed
- The crew ratings API no longer returns crewmates' private rating notes.
- The map banner no longer claims there is no offline map beside the offline chip.
- `expo-sensors` is removed and `ACTIVITY_RECOGNITION` is blocked, so Google Play does not ask for a Health declaration.
- Focus stays off controls on first load and deep-link opens.

## [2026-11-27] deploy-20261127-081245

This deploy carried the design release: tokens, brand, the reworked screens, motion and states, and the store listing text. It ran no migrations.

### Added
- Design tokens for colour, type, motion and spacing, with drift guards in CI so web and mobile cannot stray from them.
- A brand guide, and a fictional demo festival for store screenshots.

### Changed
- The server-rendered pages, email and the shared primitives use the new brand tokens, and the email header uses the new lockup.
- Share posters (Wrap, crew Wrap, schedule), link previews and notifications use the brand. Posters have one dominant object, a time column and one festival-colour band that falls back to the stage colour when it would read as danger or as the accent. The Wrap push uses the Festival Wrap name.
- The Now & Next widget and Live Activity show one lead object per state.
- SOS is one press-and-hold control on web and mobile, and the incoming SOS banner floats over the page instead of pushing it down. Keyboard and screen-reader users open the same confirm without the hold.
- The donation pill and the shrinking header are gone; support stays under Account help. The connection dot shows only when offline.
- Motion is complete for reduced-motion users, ambient loops pause in low-power mode and hidden tabs, and Now & Next plays a short entrance when the live set changes.
- Load errors share one error state with a single Retry on web and mobile, empty lists show product-shaped placeholder rows, and a festival without a lineup shows it as a flyer.
- Web and mobile first-run teach the same picks and clash with one scripted lineup.
- The mobile top banners are compact strips that float over the page, and the SOS control keeps clear of the tab bar.
- The Play listing describes background location sharing correctly: opt-in, while the phone is locked, until the time you pick.
- The web app's first load is smaller: modules used only by lazy screens stay out of the shared chunk.
- Every page ends with room to scroll its last row clear of the SOS control.

### Docs
- The README says the apps are in testing and links CI, uptime, privacy and support.
- App Review notes, release notes and the store privacy answers live in `packages/mobile/store/`, with tests that tie each claim to code.
- ARCHITECTURE.md, CONTEXT.md, GETTING_STARTED.md and AGENTS.md match the code again.

## [2026-11-24] deploy-20261124-025224

This deploy carried the 11-21 to 11-24 work: the full UI sweep and pre-deploy device test fixes, the offline map, legal compliance code and the legal page dates. It ran migrations 121 to 123.

### Added
- **Offline map**: self-hosted PMTiles archives for true offline festival maps, with no 24 MiB limit and range reads. The app checks free space before saving a map and recovers a map whose first load failed.
- **Admin**: an Artist review tab. Import a JSON batch of researched link, merge and rename proposals, then approve or reject each one. An approval uses the same edit and merge code as the Artists tab.
- A public `/delete-account` page explains how to delete an account, for the App Store and Google Play. A DMCA page joins the legal pages, and the Privacy and Terms pages carry effective dates. Signed-out visitors see links to Privacy, Terms and Help.
- Every marketing email carries a signed one-click unsubscribe link (`List-Unsubscribe` and `List-Unsubscribe-Post`). These emails are not sent while `EMAIL_POSTAL_ADDRESS` is unset.
- The Spotify logo and a link to the artist's Spotify page show next to Spotify photos and genres, on web and mobile. Stored Spotify photos and genres are re-read after 30 days (`scripts/spotify-refresh-stale.ts`, admin route `POST /api/v1/admin/artists/spotify-refresh-stale`, migration 122).
- **Mobile**: the theme follows the OS when Match system is chosen.
- Email confirmation by button, guest export of picks, My day filters, and a warning that shows what leaving or removing a crew member forgives before it happens.
- Deploys are smoke-checked, and Sentry releases and source maps are wired in.

### Changed
- `GET /profiles/:festivalId` lists only your own profile and the profiles of people who share a crew with you for that festival. Other attendees are not in that list; their picks show only as the anonymous per-set counts in `meta.pickCounts`. The socket events `presence:update`, `profile:created` and `profile:identity` follow the same rule: you receive them only for yourself and your crew mates, not for the whole festival room.
- A set reminder due in quiet hours now lands in the inbox without a push, once.
- Announcements, schedule-change alerts, crew pick updates and re-engagement messages write their inbox rows even when no push provider is configured.
- Login failures are counted per account and IP, and a reused refresh token revokes its whole family.
- Log retention is 14 days across log rotation and log cleanup.
- Space Grotesk is self-hosted on web; no page loads fonts from Google any more.
- Pending organization invitations expire after 90 days and are deleted after 120, so an owner still sees them as expired in between.
- On-host database dumps are GPG-encrypted with `BACKUP_GPG_PASSPHRASE`, and nothing in the backup directory outlives 13 weeks. `backup-pg.sh` refuses to run without the passphrase.
- The accepted Terms version comes from one `TOS_VERSION` constant, and the legal pages match the code.
- Festival profiles are paged in SQL, and page parameters are parsed with Zod.
- The artists-per-set limit is 8.
- The artist sheet opens from every artist name on web and mobile. The schedule shows its real age when a cached response is served.
- The first-run intro reads well with VoiceOver and TalkBack, and content stays visible with animations off.

### Fixed
- Sweep and pre-deploy test fixes across sign-in and account, lineup, grid and artist sheet, picks, plan sharing, ratings and Wrap, crew real-time updates, crew Plan, Money and compare, map and offline, admin and organizer, inbox, public pages, accessibility and Android and iOS device issues.
- Unannounced artist names no longer cross organizations through a shared creator.
- The crew's festival is selected after sign-in when none is selected.
- Email delivery, unsubscribe and calendar issues from the email sweep.
- The push budget check is atomic per user, and Redis presence entries stay alive while a user is online.
- Role grants and revokes reach every worker through the cache bus.
- A bulk add undo keeps picks that were changed by hand, and guest picks merge per set on rehydrate.
- Local reminder titles show `1h 30m` instead of `2h`.
- API input, log, rating and Sentry hardening from the security sweep.

## [2026-11-21] deploy-20261121-112919

Gap batches 1 to 10 and the organizer platform. It ran migrations 108 to 110.

### Added
- **Organizer platform**: organizations, a `/manage` area, review and held alerts.
- Web and mobile parity gaps are closed, and festival editions are grouped by series.
- Web shows a reload message when the app fails to boot, and explains crew-tab load failures.
- Avatars are backed up, and restored dumps are boot-checked.

### Changed
- Ratings, Wrap, lifetime and expense views run through shared code on web and mobile.
- Input contrast and touch targets are larger, and more routes are audited with Lighthouse.
- The deprecated Button aliases are gone.

### Fixed
- Time-zone and after-midnight ordering in exports, polls and reminders.
- Deleting a provider-only account works, and the password meter and account copy are shared.

## [2026-11-20] deploy-20261120-172533

Artist sheet and photo fill.

### Added
- Photos and genres of linked artists are filled from Spotify.
- Attendees open announced artists and mark interest on mobile.

### Fixed
- Replacing an artist's Spotify link drops its old Spotify photo and genres.

## [2026-11-20] deploy-20261120-124118

### Added
- An anonymous web load smoke test runs every 30 minutes.

### Changed
- Ops scripts take the server user, hosts and backup repo from the environment.
- `lib/schemas.ts` is split into per-domain modules.

### Fixed
- Lifetime stats no longer run concurrent queries on one database client.
- The Android CI version code offset sits above the last published code.

## [2026-11-20] deploy-20261120-115031

Hotfix for an 11-hour web outage where the app stayed on "Loading Festie...".

### Fixed
- Motion's internal packages stay in the same chunk as the animation library, so the web app boots again.
- The metrics listener port is read from `METRICS_PORT`.

## [2026-11-20] deploy-20261120-085335

### Changed
- The default festival room capacity is 2000.
- Every socket failure carries an error and a stable code, and poll, status and meeting-point events carry `crewId`.
- Live-location socket cap, expiry and rate limits are enforced, and session revokes reach every socket, not only local ones.
- Email dedupe and per-email limiters moved to Redis, and migration runs are keyed per pool.
- Retention cleanup purges notification log rows and orphan crew rows.
- Artist search, deleted-user email lookup and per-user audit list use indexes.
- Internal typing, store and wiring cleanups across the backend.

### Fixed
- Hard-deleting a user keeps the expenses that user paid.

## [2026-11-20] deploy-20261120-001221

Security hotfix and the tech-debt train. It ran migrations 113, 114 and 118.

### Security
- Password sign-in is rejected for accounts that have no password hash.
- Idempotency keys are scoped by method and path, rate-limit entries evict by least recent use, and rotated tokens share a per-IP global cap.
- Session revoke and user update are single atomic statements, and socket handshake tokens are validated in middleware.

### Added
- An admin-only, idempotent policy-notice email sender.
- A staging build profile for the staging update channel.

### Changed
- The offline queue expires after 7 days, queued temporary ids are remapped in bodies and URLs, and the web offline queue uses a shared registry.
- Realtime sync, crew helpers and offline-queue classification are shared between web and mobile.
- Reminder dedup is seeded from the notification log so a restart cannot re-send, and notification rows are once per event.
- Artist lookups use indexes, and artist sync and merge updates are batched.
- Deploys install with `npm ci`, take a lock and require a CI-green ref.
- Health monitors have one role each, and `/ready` returns an error envelope on 503.
- Dependency upgrades: Sentry on web to 11, motion to 14.13, and patched transitive advisories.

### Fixed
- Presence teardown and email send failures are logged instead of swallowed.
- A crew hard delete skips soft-deleted members when it picks a new owner.
- Expired device tokens are purged, and live-location cleanup runs when the server forces a disconnect.
- The terms minimum age matches the enforced 18+ check.

## [2026-11-19]

This entry summarises the work shipped to production between 2026-11-17 and 2026-11-19. The mobile app is at 1.5.0 (the `packages/mobile/package.json` version now matches `app.json`).

### Added
- **Announced lineups**: storage, web admin, public festival page and mobile home and grid, with interest marks, follow-loop alerts, data-quality warnings in the publish checklist, and per-date release of set times.
- **Artist identity**: an artists table with a name key, one place to edit artists everywhere, Spotify candidate picking, duplicate merge, and an admin backfill endpoint and panel.
- **Lineup tools**: CSV round trip, Copy to day, Matches set, a cancel alert, and lineup import upgrades for announced rows, artist matching and day moves.
- **Series**: a festival series id and series picker.
- **Offline**: pick writes are sent as deltas, and edge 5xx responses queue the write.
- **Operations**: hardened backups with a weekly restore drill, per-kind alerts, and a festival hourly backup.

### Changed
- Boot migrations retry on refused connections, and a dump is taken before each deploy.

### Fixed
- Draft festivals no longer leak through weather, crews, invite preview or locate-set.

## [3.0.0] - 2026-11-10

Entries below this one describe the earlier JavaScript layout (`server.js`, `lib/*.js`). The backend is now TypeScript, bundled with esbuild into `dist/server.js` for production, and the mobile app runs on Expo SDK 58. This entry summarises the work from 2026-10-29 to 2026-11-10.

### Added
- **Crews**: polls with auto-close and nudges, an activity feed, invite lock, Plan B home base, meet-up edits, day-by-day attendance, and a find-your-crew view with compass, nudge and low-battery alerts.
- **Map**: a field map with an offline basemap, a festival site-plan overlay, background live location sharing, honest compass directions, and clear messages when a location fix is far from the festival.
- **Schedule**: a day grid that fits one festival day on one image, lock-screen and poster images for picks, the full lineup, stages and crew, friend-pick views, moved-set marks and shift alerts, and a "caught" checklist with a most-seen list.
- **Sharing and discovery**: a public festival page, an opt-in public schedule, festival announcements, and following festivals.
- **Accounts**: Sign in with Google and Apple, a notification inbox with a push budget, and a view of your own data.
- **Try first**: guests can pick sets before signing up and keep their place when they become members.
- **Admin**: festival drafts, publish, archive and restore, a lineup import wizard with undo and B2B editing, audit search, and pick insight per festival without user ids.
- **Privacy**: a published privacy policy and a daily retention cleanup.

### Changed
- Web and mobile share one set of toast, dialog, button and empty-state components, and one wording for each concept.
- Festival times follow the festival's own time zone and the 6 AM rule.
- Backend CI runs as four parallel shards, with new gates for public-text leaks, docs drift, bundle growth and accessibility regressions.
- Production runs the esbuild bundle `dist/server.js`; local development still runs `tsx`.

### Fixed
- Picks, notes and reminders no longer get lost, and offline edits are queued per change so a second edit is not dropped.
- SOS and meet-ups are more reliable across the crew, including on weak signal.
- Invite links, sign-in and recovery flows no longer dead-end.
- Many layout, text-clipping and accessibility problems across web and mobile, including large text sizes, TalkBack, voice control and focus handling.
- Rate limits for sign-in, registration and password reset are keyed by IP plus account, and `?token=` values are kept out of error reports.

## [1.10.2] - 2026-03-22

### Changed
- **Server modularization (Phase 3)**: Extracted 5 focused modules from server.js monolith, reducing it from 2,662 to 2,154 lines (-19%)
  - `lib/logger.js` — structured logging with sensitive field sanitization
  - `lib/crypto-auth.js` — scrypt password hashing, session token hashing, timing-safe comparison
  - `lib/reset-pages.js` — password reset HTML form and error page generators
  - `lib/presence.js` — Socket.IO presence management (13 functions via factory pattern)
  - `lib/rate-limiting.js` — rate limiter factories (written, pending integration)
- **webhook automation (Phase 2)**: Deploy pipeline, monitoring, and FCM retry queue 
  - GitHub webhook triggers automated deploy pipeline
  - Health monitoring workflow with ntfy.sh alerts
  - Persistent FCM retry queue for failed push notifications
- **FCM retry integration**: Fire-and-forget POST to webhook alongside in-memory retry queue in lib/notifications.js

### Removed
- Backup files: server.js.pre-phase3, server.js.bak, lib/notifications.js.bak

### Fixed
- All 236 tests passing (106 unit + 91 integration + 31 critical paths + 8 e2e)

## [1.10.1] - 2026-03-21

### Added
- **Email change UI**: Account menu displays current email with verified/unverified badge, supports changing email with password confirmation
- **Resend verification**: One-click resend of email verification from account menu
- **Account settings layout**: Reorganized account section into Photo / Email / Password rows with inline actions
- **Install App button**: Cross-platform PWA install — uses native beforeinstallprompt on Chromium, shows platform-specific instructions (iOS, Android, Firefox, Samsung) on all other browsers
- **Support Me button**: PayPal.me tip link in header below logo
- **WCAG 2.2 compliance**: 44px touch targets (2.5.8), aria-controls on tabs (4.1.2), role=alert on auth errors, aria-describedby on cookie consent
- **Cross-browser E2E tests**: WebKit and Firefox Playwright projects
- **E2E test coverage**: 7 new tests — guest browsing, share links, forgot password, WCAG touch targets, aria-controls, role=alert, email change flow

### Fixed
- **Offline mode**: Added helpers.js and timeline.js to service worker SHELL_URLS — app now works fully offline when installed as PWA
- **FCM push notifications**: Added fcmregistrations.googleapis.com to CSP connect-src — push token registration no longer fails silently
- **Manifest icons**: Split "any maskable" icon purpose into separate entries for Chrome installability; added id and scope fields

### Changed
- Service worker cache bumped to v117
- Version bump to 1.10.1

## [1.10.0] - 2026-03-20

### Removed
- **Chat feature**: Removed in-app chat entirely — chat:send, chat:react socket events, message loading endpoint, SSE fallback, chat UI panel, chat rate limiting, and all associated CSS. Users coordinate via existing messaging apps (WhatsApp, iMessage, Discord). DB tables retained for data preservation.
- **Chat reactions**: Removed emoji reaction system (reaction picker, reaction pill UI, per-emoji caps)
- **Chat push notifications**: Removed FCM push for chat messages (crew update and schedule change push notifications remain)
- **Chat rate limiting**: Removed dedicated chat rate limit map and Redis rate limiter
- **Chat config**: Removed CHAT_MAX_MESSAGES, CHAT_RATE_LIMIT, CHAT_MAX_LENGTH, SOCKET_REACT_RATE_LIMIT config constants
- **Chat tests**: Removed ~120 lines of chat-specific integration tests

### Changed
- **Socket.IO**: Simplified to presence and crew updates only (chat events removed)
- **Reconnect handler**: No longer performs message gap-fill on reconnect:restore
- **Emitter**: Removed chatMessage() and chatReaction() broadcast functions
- **Frontend**: ~3,700 bytes smaller (chat UI, handlers, state removed)
- **CSS**: ~8,000 bytes smaller (chat panel, messages, reactions, date separators removed)
- Version bump to 1.10.0

## [1.9.1] - 2026-03-21

### Fixed
- **Socket.IO reconnect bug**: Fixed undefined `validatedFestivalId` reference in `reconnect:restore` handler that caused runtime errors when room was full
- **N+1 avatar query**: Batch-resolve user avatars on reconnect gap-fill instead of sequential per-message queries (up to 200x fewer DB calls)
- **Rate limit cleanup**: Consolidated 8 separate rate-limit cleanup loops into single unified iteration in server.js
- **Export worker**: Removed redundant hard-coded concurrent export limit (20) that conflicted with configurable MAX_CONCURRENT_EXPORTS
- **Batch eviction**: Optimized emitter batch eviction from O(n) scan to O(1) using Map insertion order
- **CSS**: Fixed undefined `--bg-hover` variable causing broken hover states on now/next strip; removed duplicate `slideUp` keyframe animation

### Added
- **Pick save debounce**: Prevents double-click/rapid-tap race conditions on priority buttons with 350ms cooldown per set
- **Loading skeleton**: CSS skeleton placeholder cards shown while festival data loads
- **Profiles route documentation**: Added TODO annotations for future N+1 query optimization in profiles route

### Changed
- **Version header**: Corrected server.js header comment from v1.3.0 to v1.9.0
- **Cache bust**: Updated frontend asset version query strings
- **CSS variables**: Added `--bg-hover` and `--bg-elevated` to dark theme root

## [1.9.0] - 2026-03-20

### Added
- **Real-time Crew Synchronization**: Live updates across all team members with optimized Socket.IO events
- **Priority-based Event Picks**: Three-tier system (must-see, interested, skip) with conflict resolution
- **Automatic Conflict Detection**: Real-time alerts when crew members pick overlapping events
- **Live Crew Chat**: In-app messaging with real-time delivery and read receipts
- **Calendar Export**: ICS format for one-click integration with calendar applications
- **Offline Support**: Local-first architecture with automatic sync on reconnection
- **Push Notifications**: Firebase Cloud Messaging for desktop and mobile alerts
- **Admin Dashboard**: Comprehensive event management, user analytics, and moderation tools
- **Public Share Pages**: Festival-specific URLs for sharing schedules with non-authenticated users
- **Avatar Upload System**: User profile customization with image validation and CDN delivery
- **OpenAPI Specification**: Interactive API documentation at `/api/docs`
- **Comprehensive Test Suite**: 236 tests covering unit, integration, and critical user paths
- **Enhanced Security**: SHA-256 session tokens, Scrypt password hashing, CSP with per-script hashing
- **Session Management**: Secure refresh token rotation with 90-day TTL and account lockout protection
- **Rate Limiting**: Multi-tier per-endpoint and per-user limiting to prevent abuse
- **GDPR Compliance**: Data export, account self-deletion with 30-day grace period, ToS acceptance tracking
- **Database Migrations**: Full migration chain (004-008) with 20+ optimized tables
- **Production Deployment**: nginx reverse proxy, Let's Encrypt TLS integration
- **Health Endpoints**: `/health/live` for liveness and `/api/health` for readiness probes
- **Comprehensive Documentation**: README, deployment guide, configuration reference, and security policies

### Changed
- **Database Schema**: Expanded from 15 to 20+ tables for scalability and performance
- **Authentication Flow**: Token-based with refresh rotation replacing simple session tokens
- **API Response Format**: Standardized error responses with ISO 8601 timestamps
- **Logging System**: Structured logging with configurable verbosity levels

### Fixed
- Memory leak in Socket.IO connection handling
- Race condition in concurrent event pick updates
- Incorrect timezone handling in calendar export
- Session token expiration edge cases

### Security
- Implemented parameterized SQL queries preventing injection attacks
- Added CSRF protection via origin enforcement
- Enforced Content Security Policy with per-script nonce hashing
- Implemented session token refresh rotation (90-day TTL)
- Added account lockout after 10 failed login attempts
- Rate limiting on login endpoints (5 attempts per 5 minutes)
- Secure password hashing with Scrypt (12 rounds default)

## [1.8.0] - 2026-02-15

### Added
- **Refresh Token System**: Automatic token rotation with 90-day expiration
- **Account Lockout Protection**: Account locks after 10 failed login attempts
- **OpenAPI Specification**: Machine-readable API documentation with Swagger UI
- **Metrics Rollups**: Historical metrics aggregation for performance analysis
- **Redis Caching**: Optional Redis integration for improved session performance
- **Backup Automation**: Database backup scripts with restoration testing
- **Monitoring Endpoints**: `/api/health` endpoint for readiness checks

### Changed
- Upgraded to Node.js 22 LTS
- Improved database query performance with connection pooling
- Enhanced error messages for debugging

### Fixed
- Session timeout race conditions
- WebSocket reconnection issues on network interruption

## [1.7.3] - 2026-01-10

### Added
- Initial stable release
- Core crew synchronization features
- Basic event scheduling with picks
- Chat messaging system
- User authentication with sessions
- PostgreSQL database with migrations
- Express.js REST API
- Socket.IO real-time updates

### Known Limitations
- Limited to 500 events per festival
- Maximum 1000 concurrent users
- No offline support in this version
- Avatar uploads not yet supported

## [1.7.0] - 2025-12-20

### Added
- Initial beta release
- Event picking system
- User management
- Basic API endpoints

---

## Version Numbering

Festie follows continuous deployment. Each production deploy is tagged in Git as `deploy-YYYYMMDD-HHMMSS`, and the dated sections above name that tag. The server has no semantic version.

The numbered sections from 1.7.0 to 3.0.0 are the early server numbering, and `package.json` still carries 3.0.0. They do not match the mobile app version, which is set in `packages/mobile/app.json`.

## Security Updates

Security fixes ship in a normal production deploy. Report a vulnerability privately as [SECURITY.md](SECURITY.md) describes.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution policy and how to report a security issue.

## Support

For version-specific support:
- Open an issue on [GitHub](https://github.com/uhsear/festie/issues)

---

**Current app version**: see `packages/mobile/app.json`.
