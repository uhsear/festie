# Copy and Voice

One name for each thing. Web and mobile read the shared words from `COPY` in
`packages/shared/src/constants/copy.ts`. Icons come from `packages/web/src/lib/conceptIcons.ts`
and `packages/mobile/lib/conceptIcons.ts`.

## Voice

- Write short, warm, concrete sentences in the second person.
- Name the thing and the next step.
- Make button labels verbs.
- Say what failed and what to do in every error.
- Avoid jargon.

## Casing

Proper names of features use title case: Now & Next, Festival Wrap, Crew Wrap, Home Base.
Everything else uses sentence case.

## Words

| Concept | Say | Do not say | Icon (web / mobile) | Where it lives |
|---|---|---|---|---|
| Live-day screen | Now & Next; button "Open Now & Next" | Festival Mode, Now (as a destination), live mode | Zap / flash | `COPY.nowNext` |
| Timeline scroll button | Jump to now | Now (alone) | Clock / time-outline | `COPY.jumpToNow` |
| Your picked sets | Tab "Picks"; title, chip, home action "My picks" | My Picks, plan, favourites | ListChecks / list | `COPY.picks` |
| Priority | Buttons: Must / Want / Maybe. Headings and screen readers: Must See / Want to See / Maybe | MUST SEE on a button, diamond | Star / heart / circle | `PRIORITY_SYMBOLS` |
| The star | Must See only | Picks, Wrap, owner, rating | The priority symbol in both apps, never a Lucide or Ionicons star | `PRIORITY_SYMBOLS` |
| Filter a list | unchanged | | SlidersHorizontal / options-outline | n/a |
| Note on a set | unchanged | | StickyNote / document-text-outline | n/a |
| Edit | unchanged | | Pencil / pencil-outline | n/a |
| Compare schedules | unchanged | | Columns3 / grid-outline (a known pair: neither set has one clear sign for both; web also draws Columns3 for Timeline) | n/a |
| Crew status: on my way | unchanged | | Footprints / footsteps-outline | `crewStatusLabel` |
| Crew status: delayed | unchanged | | Hourglass / hourglass-outline | `crewStatusLabel` |
| Crew status: at camp | unchanged | | Tent / bonfire-outline (a known pair: Ionicons has no tent) | `crewStatusLabel` |
| Crew's combined schedule | Crew plan | Plan (alone) | unchanged | n/a |
| Share your picks as a link | Share picks | Share plan | unchanged | `COPY.picks.share` |
| Offline QR or text handoff | Web: Share by QR. Mobile: Share offline (the screen itself is titled Share) | Share plan, Share plan (QR) | QrCode / qr-code-outline | `COPY.picks` |
| Post-festival summary | Festival Wrap; tab "Wrap"; Crew Wrap | Festival wrap, wrap-up, recap, Your Festival Wrap | Gift / gift | `COPY.wrap` |
| Map, compass, live location, meeting points | Find; button "Find your crew" | Find each other | MapPin / location | `COPY.find` |
| Crew's main meeting point | Home Base | home base, HQ, camp | Home / home | `COPY.homeBase` |
| Any member's meeting place | Meeting point: Meet-up, Emergency spot | Pre-show, During, Post-show, After, General | Drawn meeting flag (`meet`), AlertTriangle / `meet`, warning | `MEETING_POINT_KINDS` |
| Two picks overlap | Clash; "Clashes with X" | conflict, time conflict | ClashMark / ClashSwatch (three diagonal bars); ClashHatch (hatch stripe) where its length shows the overlap | `COPY.clash`, `clashCount` |
| Festival running now | Happening now | Live | n/a | `FESTIVAL_STATUS_LABEL` |
| Set on stage now | Playing (screen reader: Playing now) | LIVE | green dot, `live.*` token group | `COPY.status` |
| Location sharing | Live (only this) | | green dot | `COPY.status.liveLocation` |
| Account | Sign in, Create account, Sign out; "Sign in to ..." | Log in, Logout, Sign up, Sign Up Free, Create Account, Sign Out | n/a | `COPY.auth`, `signInTo` |
| Image made for the phone lock screen | Lock screen (picks image shape and canvas, web and mobile) | Wallpaper (as a label; fine in OS steps such as Use as Wallpaper) | n/a | picks image `SHAPE_OPTIONS`, `CANVAS_OPTIONS`, web `FORMATS` |
| Theme names | Dark and Light. Export style chips: Stage and Daylight | Sunlight, Night mode | n/a | `THEME_MODE_OPTIONS`; `ThemePreference` (code values), the picks image Theme chips |
| Live colour | Green, `live.*` token group, for anything playing now (dot, rail, pill), with a word or numeral | Any other colour for a NOW dot | n/a | `live.*` tokens |
| Colour theme | Dark, Light, Same as device (export style: Stage, Daylight) | Stage, Daylight or Match system as app theme names; Sunlight, Night mode | n/a | `THEME_MODE_OPTIONS` |

Code names do not change: `Conflict`, `FestivalMode`, `festival-mode` and the meeting-point type enum stay as they are.

## Adding a string

- Put a user-facing word for a named concept in `COPY`.
- Keep screen-specific sentences in the screen.
- If a word is in the "Do not say" column, the vocabulary test fails.
