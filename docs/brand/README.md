# Festie brand kit

The name is **FESTIE**, in capitals, on every surface. The mark is one waving flag.
This page holds the masters, the rules for using them, and the owner's decisions.

## The mark

The mark is one flag on a pole. It leans forward, and it is also the letter F. It is one shape in one
colour, so it also reads in a tinted icon, in one ink and for a colour-blind viewer.

In the name, the flag is the F and "ESTIE" follows it. Never draw the mark beside or above the name,
because the flag is already there.

## Master files

Every master is plain path data in absolute M, L, C and Z commands. None uses a font, `<mask>`, filter,
gradient, transform or CSS variable. Masters have a transparent ground.

| File | Use |
|------|-----|
| `mark.svg`, `mark-daylight.svg` | Master mark for the Stage and Daylight grounds. The viewBox is 512 × 512. |
| `mark-small.svg`, `mark-small-daylight.svg` | Small master for under 32 px. It has a flatter wave and a wider gap. |
| `mark-mono-black.svg`, `mark-mono-white.svg` | One-colour mark. |
| `name.svg`, `name-daylight.svg` | The name on one line. The viewBox is 541.3 × 143. |
| `display-name.svg`, `display-name-daylight.svg` | The large name. The flag stands taller and flies over the E. The viewBox is 532.7 × 195.5. |
| `clear-space.svg`, `clear-space.png` | Diagram of the clear-space rule. |

The source of the geometry is `packages/shared/src/brand/festieMark.ts`, with the large name in
`festieDisplayName.ts` beside it. Change those files, then run
`npm run build:brand`. The command writes every master, app icon, favicon and the email header from the
shared paths and the tokens. Then run `npm run build:static-pages`. `festieMark.test.ts` fails when a
master and the shared file drift.

Four graphics hold sentences in Space Grotesk: `clear-space.png`, `og-image.png`, the GitHub social
preview and the Play feature graphic. To write them, set `FONTCONFIG_FILE` to `assets/og-fonts/fonts.conf`, which
lists the face, and run `node --import tsx/esm scripts/build-brand.ts --text`. Look at the four files before you
commit them.

The server pages draw the mark and both names inline from the shared paths in `lib/brand-html.ts`, so no server page makes an image request for the logo.
The files of the two earlier marks are deleted. `node scripts/ci/design-ratchet.mjs brand` fails when a file names the pin mark's `festie-*` files again.

## Colour values

Every colour is a token.

| Part | Token | Stage | Daylight |
|------|-------|-------|----------|
| Mark alone | `accent.aqua` | `#00e8d0` | `#00594f` |
| Flag in the name | `brand.nameFlag` | `#00e8d0` | `#0b0b12` |
| Letters in the name | `text.primary` | `#eaeaf2` | `#0b0b12` |

`brand.nameFlag` belongs to the logo only. It is an alias: `accent.aqua` on Stage and `text.primary` on
Daylight, where the whole name is one ink. `festieNameArt(palette)` from `@festie/shared/brand` returns
the name with these fills. The Stage files must not sit on a light ground: use the Daylight files.
On an `accent.aqua` ground, the whole name is one `#0a0a0a` ink.

## Clear space

- Mark: keep a fifth of its height clear on every side.
- Names: the files include the clear space as padding, so the viewBox edge is the clear-space line.

`clear-space.svg` shows both.

## Minimum sizes

- Mark: 16 px. Under 32 px, use `mark-small.svg`. Never scale the main mark down to that size.
  `festieMarkPath()` applies this rule in code.
- Name: 72 px wide.
- Display name: 200 px wide. Under 200 px, use the one-line name.

`npm run check:brand-gaps` rasterises the masters at 16, 32 and 512 px. It checks that the ground between
the two strips of the flag stays open.

## App icons

An app icon is a Stage `accent.aqua` tile with the flag in `bg.primary`, `#0a0a0a`.
`scripts/build-brand.ts` holds each placement. The flag is heavy at the top right and empty at the lower
right, so its box sits 1.5% of the canvas right of and below the centre.

| Icon | Placement |
|------|-----------|
| iOS light, web 180, 192 and 512, Play 512 | The flag is 72% of the tile's height. |
| iOS dark | The same placement, with an aqua flag on a transparent ground. |
| iOS tinted | The same placement, with a white flag on the Stage ground. The system tints it by brightness. |
| Android adaptive | An aqua background layer, a `#0a0a0a` foreground and a white monochrome layer. The flag is 43% of the 108 dp layer. Its far corner reaches 60.2% against the 61.1% safe circle. |
| Android splash | An aqua flag on the dark ground, 47% of the canvas. It reaches 65.9% against the 66.7% circle of Android 12. |
| PWA maskable | The flag is 56% of the tile. It reaches 78.3% against the 80% circle. |
| Notification icon and web push badge | A white flag on a transparent ground, 80 by 80 px of 96 px. It has no offset, so its edges stay on whole pixels at every density. |
| Favicons | The small flag, 72% of an aqua tile with rounded corners. It shows on light and on dark browser tabs. |

The iOS light icon has no alpha. The app icon and the splash reach users only in a new native build.
`npm run check:brand-rasters` checks the tile colours and the safe circles.

## One-colour rule

Use `mark-mono-black.svg` on light grounds and `mark-mono-white.svg` on dark grounds when a surface
allows one colour only, such as a stamp, a fax or a single-ink print.

## The danger colour is not in the logo

The mark carries no exception to the product rule that the danger colour means danger, SOS and a
`must` pick.

## Where each form goes

1. **Name** in the web header, on server pages, on the share images and posters (`ScheduleImagePoster`) and in the
   email header. The web header's cap height is 14 to 16 px.
   Now & Next drops its label below 360 px, and below 390 px beside "Sign in", so the header keeps the whole name.
2. **Display name** on the sign-in screens and the invite pages. At large text, the mobile sign-in screens
   show the one-line name, so the form keeps its room.
3. **Mark alone** where no name is shown: an error state, a square slot, a loading screen and the app icons.
   The offline page is the exception: it shows the offline picture and no mark.
   In the phone's compass it also stands at a crew meeting point when you arrive.
   In the phone's guide, the arrow folds into the mark when you arrive at a place. The mark never points or turns, and it never stands for a friend or an SOS.

The server OG cards (`lib/helpers/share-og-image.ts`) and the share posters draw the name from
`festieNameArt()`, so they need no font. The static `packages/web/public/og-image.png` is a 24-bit PNG on
`accent.aqua`, with the one-line name and a cropped flag in `#0a0a0a`.

The email header is `public/icons/email-header-2.png`, 1200 by 264: `accent.aqua` with the mark's wave as its
lower edge, clear below it, and the whole name in one `#0a0a0a` ink. This one-ink name on aqua works on a
light and on a dark email card. Mails that were already sent load their picture by its address. Keep
`email-header.png`, and give a new picture a new file name.

## Cropped flag

Four graphics may crop the mark: the Play feature graphic, the GitHub social preview, the site card
`og-image.png` and the crew invite card. Each draws one large flag that runs off the right edge, clear of
all text. Show the name in the same graphic, so the cropped flag never stands in for the mark. These four
are the only exceptions to the rule against a mark and a name together.

## Banner flag

A banner flag is one cloth on one pole that carries a title. It is a separate drawing, not the mark, so it can
stand in a graphic with the name. `clothPath()` in `packages/shared/src/brand/cloth.ts` draws it with the lean, the
wave and the corners of the mark. The link pictures use it. `clothStrips.ts` beside it draws the strips of the
shared pictures: the exported schedule and its printable page, the Wrap cards, the Crew Wrap and the QR poster.

- One graphic holds one banner flag. The cloth flies out of the right edge.
- The fill is one flat colour: the festival's own colour, a stage colour, or `accent.aqua` for a person's picks.
- The shared pictures are the banner flags with several strips. The first is the festival's colour, the next are
  darker tones of it, and the last is `accent.aqua` with the name in one ink.
- The title sits on the cloth in `inkOn(fill)`.
- Never use a banner flag as a logo or an icon.

## Misuse

- Do not recolour the mark or the name outside the values above.
- Do not draw the mark beside or above the name.
- Do not set the word in another face, or in mixed case. Do not change the gaps between the letters.
- Do not add effects such as a shadow, glow, outline or gradient.
- Do not crop the mark or place it inside a tile. The app icons and the cropped flag above are the only exceptions.
- Do not stretch, straighten or redraw the flag. The banner flag above and the pictures below are the only other flags.
- Do not move the flag except through `packages/shared/src/brand/festieFlagWave.ts`. The pole stands still,
  and every movement starts from the still mark. The web loading page runs before the bundle, so
  `packages/web/public/boot-guard.js` holds a copy. A test compares the two.

## Pictures

Empty and error screens draw one family of eight pictures: crew, picks, map, alerts, lineup, done, offline
and not found. The path data is in `packages/shared/src/illustrations/pictures.ts`. Both apps draw it with
their own `Picture` component, through `EmptyState`.
The server pages draw it with `pictureHtml()` in `lib/brand-html.ts`: offline, done and not found.

- A picture flag has one strip of cloth. The logo has two, so a picture never stands in for the logo.
- The corners, the wave and the forward lean of 0.105 are the logo's.
- Parts sit about 4 units apart on the 160 by 112 ground, or a flag stands on a quiet part.
- The data is plain paths in absolute M, L, C and Z commands.
- A whole screen draws one picture. A section inside a screen shows words and a button only.
- The slot is 160 by 112 px. It is 96 by 67 px in a low window, and at large text on the phone.
- An error boundary shows the mark, not a picture.

| Part | Token |
|------|-------|
| Flag | `accent.aqua`. The offline picture uses `accent.amber`. |
| Ink | `text.primary` |
| Quiet | `text.primary` at 0.3 opacity |

## Icons

Festie's own icons are path data on a 24 grid in `packages/shared/src/brand/icons.ts`. Both apps draw them
with their own `FestieIcon` component. The five tabs use them on every platform.

- At rest, an icon is the line cut. Selected, it is the solid cut in `accent.aqua`.
- The solid cut is a fill plus the same stroke, so both cuts have one outline. The picks icon has no closed
  shape, so its solid cut has a heavier stroke.
- The stroke is 2 in a tab bar. Elsewhere it is the app-wide icon weight, 1.75.
- The phone tab bar takes images only. `npm run build:brand` writes its PNGs to `packages/mobile/assets/tabs/`.
  `icons.test.ts` fails when the PNGs and the shared paths drift.

## Decisions on record

2026-12-23: the owner chose the waving flag. It replaces the Trail F mark, its wordmark and its lockups
everywhere. The app icon becomes an aqua tile. The entries below are history.

OD-15, 2026-11-26: the owner chose finalist F2 "Trail F", unchanged, from rounds 1 to 3.
2026-11-30: after a review of the shipped kit, the owner chose refinement B. It keeps the idea, the grid and
the palette. It makes the head round, enlarges and re-centres the app icon, darkens the oldest step, sets
the wordmark gaps by eye, draws the lockup F in ink and raises the horizontal lockup minimum to 120 px.

1. The F2 wordmark, "FESTIE" in capitals, replaces the OD-2 lockup everywhere. Clash Display stays
   the display face of the UI.
2. The danger colour leaves the logo. It means danger and SOS only.
3. Aqua stays as the mark's accent.
4. The owner runs a name and visual trademark search before DP-71 merges to main. A build branch may
   start before it.
