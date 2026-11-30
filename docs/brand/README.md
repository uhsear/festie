# Festie brand kit

The name is **FESTIE**, in capitals, on every surface. The mark is the "Trail F" (OD-15, F2).
This page holds the masters, the rules for using them, and the owner's decisions.

## The mark

The F is two crew members' paths seen from above, as in a long-exposure photo. Each path is cut
into time steps that dim with age. Your path (the middle bar) ends in one aqua head, one gap short
of your friend's path. The steps follow the product: a crew member is live under 30 seconds
(`FRESH_MS`), dims after that, and disappears at 2 minutes (`STALE_MS`).

## Master files

Every master is plain path data. None uses a font, `<mask>`, filter, gradient, transform or CSS
variable. Masters have a transparent ground.

| File | Use |
|------|-----|
| `mark.svg`, `mark-daylight.svg` | Master mark for the Stage and Daylight grounds. The viewBox is 512 × 512. |
| `mark-mono-black.svg`, `mark-mono-white.svg` | One-colour mark. |
| `mark-small.svg`, `mark-small-daylight.svg` | Small master for under 24 px. It has two age steps. |
| `wordmark.svg`, `wordmark-daylight.svg` | The word FESTIE, drawn on the mark's grid. The viewBox is 465 × 140. |
| `lockup-horizontal.svg`, `lockup-horizontal-daylight.svg` | Mark as the F, then "ESTIE". The viewBox is 480 × 140. |
| `lockup-stacked.svg`, `lockup-stacked-daylight.svg` | Mark above the full word. The viewBox is 465 × 430. |
| `clear-space.svg`, `clear-space.png` | Diagram of the clear-space rule. |

The code copy of the geometry is `packages/shared/src/brand/festieMark.ts`. Change the master and the
shared file together. `festieMark.test.ts` fails when they drift.

The server pages draw the mark and both lockups inline from the shared paths in `lib/brand-html.ts`, so no server page makes an image request for the logo.
The previous pin mark and its `festie-*` master files are deleted. `node scripts/ci/design-ratchet.mjs brand` fails when a file names them again.

## Colour values

Every colour is an existing token. The oldest step sits nearest the ground, so the trail fades toward
the ground in both themes.

| Part | Token | Stage | Daylight |
|------|-------|-------|----------|
| Oldest step | `text.muted` | `#8787a8` | `#45455c` |
| Middle step | `text.secondary` | `#9999bb` | `#2e2e44` |
| Newest step and wordmark | `text.primary` | `#eaeaf2` | `#0b0b12` |
| Head | `accent.aqua` | `#00e8d0` | `#00594f` |

Every fill clears 3:1 on its ground. Use `festieMarkFills(palette)` from `@festie/shared/brand` to
read these values in code. The Stage mark must not sit on a light ground: use the Daylight file.

## Clear space

Keep clear space equal to x on every side. The value x is the stroke width: 64 of the mark's 512 units,
one fifth of its height. The lockup files already include x as padding, so their viewBox edge is the
clear-space line. `clear-space.svg` shows it.

## Minimum sizes

- Mark: 32 px tall.
- Horizontal lockup: 80 px wide.
- Stacked lockup: 64 px wide.
- **Small-master rule:** under 24 px, use `mark-small.svg`. Never scale the main mark down.
  `npm run check:brand-gaps` rasterises the masters at 16, 32 and 512 px. It checks that the gaps
  between parts stay pure ground pixels.

## One-colour rule

Use `mark-mono-black.svg` on light grounds and `mark-mono-white.svg` on dark grounds when a surface
allows one colour only, such as a stamp, a fax or a single-ink print. The gaps stay open. Do not
recolour the steps in any other way.

## The danger colour is not in the logo

The mark carries no exception to the product rule that the danger colour means danger, SOS and a
`must` pick. The head is aqua. It is one small shape inside the letter, never a button-shaped field,
so it does not read as the aqua press colour.

## Approved lockups

1. **Horizontal lockup** on OG images, email, server pages and the poster footers (`PosterLockup`).
2. **Stacked lockup** where the space is square, such as store art.
3. **Mark with wordmark** in product chrome: the web header draws `BrandMark` beside `BrandWordmark`, with a cap height of 14 to 16 px.
   Below 480 px the header shows the wordmark alone, at a 14 px cap height, so the whole name fits beside the controls.
   Below 390 px the Now & Next button also drops its label, so the signed-in header keeps the whole wordmark.
4. **Mark alone** where the app already shows the name beside it, or in a square slot.

The server OG cards (`lib/helpers/share-og-image.ts`) and the share posters draw the horizontal lockup from
`festieLockupHorizontalLayers()` in `packages/shared/src/brand/festieLockup.ts`, so they need no font. The
static `packages/web/public/og-image.png` is the kit's 1200 by 630 graphic as a 24-bit PNG on `#0a0a0a`.
The email header is `public/icons/email-header.png`, the kit's 1200 px band on `#0a0a0a`.

## Misuse

- Do not recolour the mark outside the values above.
- Do not set the word in another face, or in mixed case.
- Do not add effects such as a shadow, glow, outline or gradient.
- Do not crop the mark or place it inside a tile.
- Do not stretch the mark or change the gaps between the steps.

## Decisions on record

OD-15, 2026-11-26: the owner chose finalist F2 "Trail F", unchanged, from rounds 1 to 3.

1. The F2 wordmark, "FESTIE" in capitals, replaces the OD-2 lockup everywhere. Clash Display stays
   the display face of the UI.
2. The danger colour leaves the logo. It means danger and SOS only.
3. Aqua stays as the mark's accent.
4. The owner runs a name and visual trademark search before DP-71 merges to main. A build branch may
   start before it.
