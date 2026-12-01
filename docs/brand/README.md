# Festie brand kit

The name is **FESTIE**, in capitals, on every surface. The mark is the "Trail F" (OD-15, F2, refinement B).
This page holds the masters, the rules for using them, and the owner's decisions.

## The mark

The F is two crew members' paths seen from above, as in a long-exposure photo. Each path is cut
into time steps that dim with age. Your path (the middle bar) ends in one round aqua head, one gap
short of your friend's path. The steps follow the product: a crew member is live under 30 seconds
(`FRESH_MS`), dims after that, and disappears at 2 minutes (`STALE_MS`).

The head is a circle of radius 36 on the 512 grid. It is the only round part besides the corner, and it
matches the live location dot in the product. The head differs by shape, not only by hue, so it also
reads in one colour, in a tinted icon and for a colour-blind viewer.

## Master files

Every master is plain path data in absolute M, H, V, A and Z commands, with true arcs. None uses a font,
`<mask>`, filter, gradient, transform or CSS variable. Masters have a transparent ground.

| File | Use |
|------|-----|
| `mark.svg`, `mark-daylight.svg` | Master mark for the Stage and Daylight grounds. The viewBox is 512 × 512. |
| `mark-mono-black.svg`, `mark-mono-white.svg` | One-colour mark. |
| `mark-small.svg`, `mark-small-daylight.svg` | Small master for under 32 px. It has two age steps and a larger head. |
| `wordmark.svg`, `wordmark-daylight.svg` | The word FESTIE, drawn on the mark's grid with optical letter gaps. The viewBox is 465 × 140. |
| `lockup-horizontal.svg`, `lockup-horizontal-daylight.svg` | Mark as the F, drawn in ink, then "ESTIE". The viewBox is 480 × 140. |
| `lockup-stacked.svg`, `lockup-stacked-daylight.svg` | Mark above the full word. The viewBox is 465 × 430. |
| `clear-space.svg`, `clear-space.png` | Diagram of the clear-space rule. |

The source of the geometry is `packages/shared/src/brand/festieMark.ts`. Change that file, then run
`npm run build:brand`. The command writes every master, app icon, favicon and the email header from the
shared paths and the tokens. Then run `npm run build:static-pages`. `festieMark.test.ts` fails when a
master and the shared file drift.

Four graphics hold sentences in Space Grotesk: `clear-space.png`, `og-image.png`, the GitHub social
preview and the Play feature graphic. To write them, install the face and run
`node --import tsx/esm scripts/build-brand.ts --text`. Look at the four files before you commit them.

The server pages draw the mark and both lockups inline from the shared paths in `lib/brand-html.ts`, so no server page makes an image request for the logo.
The previous pin mark and its `festie-*` master files are deleted. `node scripts/ci/design-ratchet.mjs brand` fails when a file names them again.

## Colour values

Every colour is a token. The oldest step sits nearest the ground, so the trail fades toward the ground
in both themes.

| Part | Token | Stage | Daylight |
|------|-------|-------|----------|
| Oldest step | `brand.trailOld` | `#6c6c90` | `#76768e` |
| Middle step | `brand.trailMid` | `#9999bb` | `#45455c` |
| Newest step and wordmark | `text.primary` | `#eaeaf2` | `#0b0b12` |
| Head | `accent.aqua` | `#00e8d0` | `#00594f` |

The two `brand` tokens belong to the logo only. `brand.trailMid` is an alias: `text.secondary` on Stage
and `text.muted` on Daylight. `brand.trailOld` is a logo-only value, because no text token is dim enough.
Every fill clears 3:1 on its ground, and adjacent steps sit at least 1.8:1 apart. Use
`festieMarkFills(palette)` from `@festie/shared/brand` to read these values in code. The Stage mark must
not sit on a light ground: use the Daylight file.

## Clear space

Keep clear space equal to x on every side. The value x is the stroke width: 64 of the mark's 512 units,
one fifth of its height. The lockup files already include x as padding, so their viewBox edge is the
clear-space line. `clear-space.svg` shows it.

## Minimum sizes

- Mark: 32 px tall.
- Horizontal lockup: 120 px wide. Under 120 px, use the mark alone or the wordmark alone.
- Stacked lockup: 64 px wide.
- **Small-master rule:** under 32 px, use `mark-small.svg`. Never scale the main mark down.
  `clear-space.svg` states the same rule, and `festieMarkParts()` applies it in code.
  `npm run check:brand-gaps` rasterises the masters at 16, 32 and 512 px. It checks that the gaps
  between parts stay pure ground pixels.

## App icons

An app icon is the one place where the mark sits inside a tile. `scripts/build-brand.ts` holds each placement.

| Icon | Placement |
|------|-----------|
| iOS light, dark and tinted, web 180, 192 and 512, Play 512 | The mark at 19/16 scale on a 512 tile: 59% of the tile width, 8 units right and 12 units down of centre. |
| Android adaptive foreground and monochrome | 1.5 px per unit on the 1024 px layer, centred. The far corners reach 60.0% against the 61.1% safe circle. |
| Android splash | 1.625 px per unit, centred, inside the Android 12 circle. |
| PWA maskable | 0.9375 px per unit, centred, inside the 80% circle. |
| Notification icon | White on a transparent ground, 64 by 80 px of 96 px. The tail is a full square, so it holds at 24 px. |

The offset balances the empty lower right quarter of the F. The masked icons stay centred, because the top
right and bottom left corners of the F set the safe-zone limit together.
The iOS light icon has no alpha. The dark icon has a transparent ground. The tinted icon is greyscale on the Stage ground.
The app icon and the splash reach users only in a new native build.

## One-colour rule

Use `mark-mono-black.svg` on light grounds and `mark-mono-white.svg` on dark grounds when a surface
allows one colour only, such as a stamp, a fax or a single-ink print. The gaps stay open and the head
stays a circle. Do not recolour the steps in any other way.

## The danger colour is not in the logo

The mark carries no exception to the product rule that the danger colour means danger, SOS and a
`must` pick. The head is aqua. It is one small shape inside the letter, never a button-shaped field,
so it does not read as the aqua press colour.

## Approved lockups

1. **Horizontal lockup** on OG images, email, server pages and the poster footers (`PosterLockup`).
   Every step of its mark is `text.primary` and only the head keeps the accent, so the F weighs as much as "ESTIE".
   Age shows through the gaps alone. The stacked lockup and the mark alone keep the three tones.
2. **Stacked lockup** where the space is square, such as store art.
3. **Mark with wordmark** in product chrome: the web header draws `BrandMark` beside `BrandWordmark`, with a cap height of 14 to 16 px.
   Below 480 px the header shows the wordmark alone, at a 14 px cap height, so the whole name fits beside the controls.
   Below 390 px the Now & Next button also drops its label, so the signed-in header keeps the whole wordmark.
4. **Mark alone** where the app already shows the name beside it, or in a square slot.

The server OG cards (`lib/helpers/share-og-image.ts`) and the share posters draw the horizontal lockup from
`festieLockupHorizontalLayers()` in `packages/shared/src/brand/festieLockup.ts`, so they need no font. The
static `packages/web/public/og-image.png` is the kit's 1200 by 630 graphic as a 24-bit PNG on `#0a0a0a`.
The email header is `public/icons/email-header.png`, the kit's 1200 px band on `#0a0a0a`.

## Extended trail

One graphic may crop the trail: the Play feature graphic. It draws both paths larger than the mark and lets
them run off the right and bottom edges. Keep these proportions: gaps of half a stroke, a round head with
a radius of 9/16 of the stroke, and one gap between the head and the friend's path. Show the horizontal
lockup in the same graphic, so the cropped trail never stands in for the mark.

## Misuse

- Do not recolour the mark outside the values above. Do not use the ink mark of the horizontal lockup alone.
- Do not set the word in another face, or in mixed case. Do not change the gaps between the letters.
- Do not add effects such as a shadow, glow, outline or gradient.
- Do not crop the mark or place it inside a tile. The app icons and the extended trail above are the only exceptions.
- Do not stretch the mark or change the gaps between the steps.
- Do not draw the head as a square, and do not add a second dot.
- Do not show the horizontal lockup under 120 px wide, or the main mark under 32 px.

## Decisions on record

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
