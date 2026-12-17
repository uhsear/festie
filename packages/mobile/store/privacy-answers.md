# Privacy answers for the store consoles

This file is the source for the Google Play Data safety form and the Apple App Privacy form.
Copy answers from here into the consoles. The policy at `public/privacy.html` stays the legal text.
If this file and the policy disagree, fix this file. `privacy-answers.test.ts` checks that every type in `app.json` appears in the Apple table.

Rules for this file: no secrets, no hosts, no keys. Console names are exact so the owner can match them on screen.

## Apple App Privacy

Tracking: no. `NSPrivacyTracking` is `false` and `NSPrivacyTrackingDomains` is empty. Festie uses no advertising ID.

| Apple data type | `app.json` type | What we collect | Purpose | Linked to identity | Optional | Retention | Code |
|---|---|---|---|---|---|---|---|
| Precise Location | `NSPrivacyCollectedDataTypePreciseLocation` | Status location, meeting points, live location, SOS position, check-in position | App Functionality | Yes | Yes | Live location: about 2 minutes on the server, never in the database. SOS: until the crew or account is deleted. Check-in: 1 hour after the timer ends. Status location: until a newer status replaces it or Stop all sharing | `routes/crew-live-location.ts`, `routes/crew-sos.ts`, `routes/crew-checkin.ts`, `packages/mobile/lib/backgroundShare.ts` |
| Email Address | `NSPrivacyCollectedDataTypeEmailAddress` | Email for verification, reset and notices; email from Sign in with Apple or Google; the verified email from Sign in with Discord | App Functionality | Yes | Required | Until the account is deleted (plus 30-day grace) | `routes/auth.ts`, `routes/oauth.ts`, `routes/email-auth.ts` |
| Name | `NSPrivacyCollectedDataTypeName` | Display name (optional) and the full name Apple shares, which becomes the display name. The username is also shown to others | App Functionality | Yes | Yes | Until the account is deleted | `routes/account.ts` |
| Photos or Videos | `NSPrivacyCollectedDataTypePhotosorVideos` | Profile photo upload, and the Discord avatar copied once as the profile photo at Discord signup | App Functionality | Yes | Yes | Until removed or the account is deleted | `routes/account.ts`, `packages/mobile/components/AccountIdentityCard.tsx` |
| Other User Content | `NSPrivacyCollectedDataTypeOtherUserContent` | Picks, notes, ratings, crew posts, statuses, polls, packing items, rides. Picks are also shown in the party favors Discord server when the user turns on Share my picks in Discord (off by default) and someone runs `/clash` | App Functionality, Analytics (aggregate pick counts for admins and verified organizers) | Yes | Yes | Until the account is deleted; crew content until the crew is deleted. A comparison already posted in Discord stays there | `routes/crews.ts`, `routes/crew-members.ts`, `routes/admin-status.ts`, `routes/manage.ts` |
| Other User Content (reports and blocks) | `NSPrivacyCollectedDataTypeOtherUserContent` | Reports a user sends about a crew member (reason and optional text) and the members a user blocks | App Functionality | Yes | Yes | Reports: 12 months, also after account deletion. Blocks: until unblocked or the account is deleted | `routes/moderation.ts`, `lib/db/stores/moderation.ts` |
| Other Financial Info | `NSPrivacyCollectedDataTypeOtherFinancialInfo` | Venmo, Cash App and PayPal names that the user adds, and the amounts and splits of crew expenses. Festie never moves money | App Functionality | Yes | Yes | Until the account is deleted | `routes/account.ts`, `routes/expenses.ts` |
| User ID | `NSPrivacyCollectedDataTypeUserID` | Username, Apple, Google and Discord account IDs, sign-in sessions | App Functionality | Yes | Required (username) | Account: until deleted. Sessions: app refresh token up to 90 days | `routes/auth.ts`, `routes/oauth.ts` |
| Device ID | `NSPrivacyCollectedDataTypeDeviceID` | Push token from the device (an Apple push token, not an Expo token) and the install ids of the Sentry and Expo Updates SDKs | App Functionality | Yes | Yes | Push token: 60 days without use. SDK install ids: held by Sentry and Expo under their own retention | `routes/notifications.ts`, `packages/mobile/hooks/useMobilePush.ts` |
| Product Interaction | `NSPrivacyCollectedDataTypeProductInteraction` | Security log: each change a signed-in user makes (user ID, action, target, IP address, device user agent). No analytics events | App Functionality | Yes | Required | 90 days | `lib/audit-middleware.ts` |
| Crash Data | `NSPrivacyCollectedDataTypeCrashData` | Sentry error reports | App Functionality | No | Required | Held by Sentry; not in our database | `packages/mobile/app/_layout.tsx` |
| Performance Data | `NSPrivacyCollectedDataTypePerformanceData` | Sentry timings of a 5% sample of screens and requests (`tracesSampleRate` 0.05, `sendDefaultPii` false) | App Functionality | No | Required | Held by Sentry; not in our database | `packages/mobile/app/_layout.tsx` |
| Other Diagnostic Data | `NSPrivacyCollectedDataTypeOtherDiagnosticData` | Device model and OS version in Sentry app reports. Server error reports for app requests carry the user ID | App Functionality | Yes | Required | Held by Sentry | `lib/sentry.ts`, `packages/mobile/app/_layout.tsx` |
| Other Data Types | `NSPrivacyCollectedDataTypeOtherDataTypes` | Date of birth (age check, 18 or older), battery level (only if the user turns on Show my battery level), and the device name and time zone sent with push registration | App Functionality | Yes | Date of birth required, battery optional | Date of birth: until the account is deleted. Battery: sent with live location; when it is at or below 10% the percentage is stored in the crew feed as a `battery-low` activity row | `routes/auth.ts`, `lib/schemas/auth.ts`, `packages/mobile/lib/backgroundShare.ts` |

Not collected: contacts, health, payment card or bank data, browsing history, search history, purchases, advertising data.
Customer Support stays unticked. More, then Contact support, opens the user's own mail app with a pre-filled message. It is infrequent and user-initiated, so Apple's optional-disclosure exemption applies. Do not tick it.
Crash Data is not linked: the mobile Sentry SDK sets no user. Server error reports for app requests carry the user ID, so they sit under Other Diagnostic Data (linked). Over-declaring Crash Data as linked would also be safe.
Product Interaction is the security log of `lib/audit-middleware.ts`: it records every change a signed-in user makes, with IP address and user agent, for 90 days. It is not analytics, but declare it in App Privacy as linked, App Functionality. Never tick Tracking, Third-Party Advertising, Developer's Advertising or Product Personalization for any type.
Apple and Play differ on purpose: Apple's App Functionality covers crash and performance diagnostics, so the Apple rows do not repeat the Analytics purpose that the Play rows carry. The one exception is Other User Content, which adds Analytics for the aggregate pick counts that admins and verified organizers see. The manifest in `app.json` declares App Functionality only for that type. Do not copy other purposes across stores.
The camera scans a plan QR code and keeps nothing (`packages/mobile/components/PlanQRScan.tsx`), so it needs no row.
Apple has no date-of-birth type. Owner choice recorded here: declare it under Other Data Types.

## Google Play Data safety

| Play category and type | What we collect | Collected | Shared | Optional | Purpose | Retention | Code |
|---|---|---|---|---|---|---|---|
| Location: Precise location | Status location, meeting points, live location, SOS position, check-in position | Yes | No | Yes | App functionality | See the Apple table, row Precise Location | `routes/crew-live-location.ts`, `routes/crew-sos.ts`, `routes/crew-checkin.ts` |
| Personal info: Name | Display name, and the full name Apple shares, which becomes the display name | Yes | No | Yes | App functionality, Account management | Until the account is deleted | `routes/account.ts` |
| Personal info: User IDs | Username, Apple, Google and Discord account IDs | Yes | No | Username required | App functionality, Account management | Until the account is deleted | `routes/auth.ts`, `routes/oauth.ts` |
| Personal info: Email address | Email address, including the verified email from Sign in with Discord | Yes | No | Required | App functionality, Account management | Until the account is deleted | `routes/auth.ts`, `routes/email-auth.ts` |
| Personal info: Other info | Date of birth | Yes | No | Required | Account management | Until the account is deleted | `routes/auth.ts`, `lib/schemas/auth.ts` |
| Financial info: Other financial info | Venmo, Cash App and PayPal names that the user adds, and the amounts and splits of crew expenses. Festie never moves money | Yes | No | Yes | App functionality | Until the account is deleted | `routes/account.ts`, `routes/expenses.ts` |
| Photos and videos: Photos | Profile photo, including the Discord avatar copied once at Discord signup | Yes | No | Yes | App functionality | Until removed or the account is deleted | `routes/account.ts` |
| App activity: Other user-generated content | Picks, notes, ratings, crew posts, statuses. Picks also appear in the party favors Discord server when the user turns on Share my picks in Discord | Yes | No | Yes | App functionality, Analytics (aggregate pick counts for admins and verified organizers) | Until the account is deleted | `routes/crews.ts`, `routes/crew-members.ts` |
| App activity: Other user-generated content (reports and blocks) | Reports a user sends about a crew member and the members a user blocks | Yes | No | Yes | App functionality | Reports: 12 months, also after account deletion. Blocks: until unblocked or the account is deleted | `routes/moderation.ts`, `lib/db/stores/moderation.ts` |
| App info and performance: Crash logs | Sentry error reports | Yes | No | Required | Analytics, App functionality | Held by Sentry | `packages/mobile/app/_layout.tsx` |
| App info and performance: Diagnostics | Sentry timings of a 5% sample | Yes | No | Required | Analytics | Held by Sentry | `packages/mobile/app/_layout.tsx` |
| App activity: App interactions | Security log of each change a signed-in user makes (user ID, action, IP address, user agent) | Yes | No | Required | App functionality | 90 days | `lib/audit-middleware.ts` |
| Device or other IDs | Push token and the install ids of the Sentry and Expo Updates SDKs | Yes | No | Yes | App functionality | Push token: 60 days without use. SDK install ids: held by Sentry and Expo | `routes/notifications.ts`, `packages/mobile/hooks/useMobilePush.ts` |

Not collected: contacts, calendar, messages, audio, files, health, web history.
Battery level (optional, live location only): when it is low, the percentage is stored in the crew feed (`lib/battery-low.ts`). Declare it in Play Data safety as "App info and performance" (optional), and in the Apple Other Data Types row above.
Reports: Shared stays No. The notice mail to the support inbox carries only the report id and the reason (`lib/moderation-email.ts`); the rest stays in the admin queue.
Backups: up to 13 weeks, encrypted. They are not an app-collected type, so the Play form needs no row for them.

### Answers that are not data types

| Question | Answer | Source |
|---|---|---|
| Data encrypted in transit | Yes, HTTPS | policy section 13 |
| Way to request deletion | Yes. In the app (More, Delete account) and at `https://festie.us/delete-account` | `public/delete-account.html`, policy sections 8 and 14 |
| Data deleted on request | Yes. Account returns for 30 days, then deletion; backups age out within 13 weeks | policy section 8 |
| Ads | None today. Play "Contains ads" becomes Yes when the Stay22 "Where to stay" card ships (O9); change the answer and review the listing then. Listings say "no ad tracking", never "no ads" | policy section 3 |
| Data sold | No | policy section 4 |
| Families policy | Not applicable. Festie is 18+ | policy section 12 |

### Service providers

Sentry, Firebase Cloud Messaging, Apple Push, Resend, Cloudflare, GitHub (encrypted backups only) and Discord (sign-in, and the party favors server described under Discord sharing below) process data for Festie under policy section 5.
Recommended answer: Play treats a provider that acts only for the developer as not "sharing", so answer Shared: No.
Mark this "confirm in console". The owner or counsel makes the final call.

## Declared in `app.json` versus collected in code

This table compares the `app.json` manifest with the code. `app.json` now declares every row below, so build 38 and later ship a manifest that matches the Apple table. Build 37 shipped the older manifest.

| Apple data type | In `app.json` now | Build 37 manifest |
|---|---|---|
| Precise Location, Email Address, Photos or Videos, Other User Content, User ID, Device ID, Crash Data | Yes | match |
| Name, Other Data Types, Other Financial Info, Other Diagnostic Data (all linked, App Functionality) | Yes | missing |
| Performance Data (not linked, App Functionality) | Yes | missing |
| Product Interaction (linked, App Functionality) | Yes | wrong: unlinked, Analytics |

Build 37 (1.6.0) shipped the older manifest. Apple does not reject a build because the manifest differs from the App Privacy answers, so answer the console from the Apple table above. Build 38 first shipped the corrected manifest and the `1C8F.1` reason on the UserDefaults entry, because the widget extension reads and writes an app-group `UserDefaults` suite.

Tracking stays `false`. The accessed-API list (UserDefaults `CA92.1` and `1C8F.1`, FileTimestamp `C617.1`, DiskSpace `E174.1`) is out of scope here.

## Discord sharing (owner decision needed before the console answers change)

Sign in with Discord adds no new data type. The Discord account ID is a User ID, the verified email is an Email Address, and the avatar is a Photo. All three types are already declared, so `app.json` needs no new entry.

The open question is Play "Shared" for Other user-generated content. Picks reach the party favors Discord server only when the user turns on Share my picks in Discord, and only when someone runs `/clash`. Another server member runs `/clash`, not the person whose picks are posted, so "the user starts the sharing" is not the reason. The caller must also be linked and share their own picks, or `/clash` shows them nobody's picks (`routes/bot.ts`). The recommended answer stays Shared: No, based on Play's prominent disclosure and consent exemption: the consent modal (`packages/shared/src/constants/discordCopy.ts`) names who can see the picks, and the user must tap Allow. Linking Discord also gives the user the visible `festie` role, and `/clash` errors show members whether a person linked. Mark this "confirm in console". The owner or counsel makes the final call. If the owner answers Yes, set Shared to Yes for that row and name Discord as the recipient. Apple has no sharing column, so the Apple rows need only the text above.

## Open rows

- Discord sharing: the Play "Shared" answer for Other user-generated content (see above).

The reports and blocks rows (SR-68) are in both tables. They need no new `app.json` type.
