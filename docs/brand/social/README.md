# GitHub social preview

`github-social-1280x640.png` is the F2 Trail F social preview: 1280 by 640 pixels, under 1 MB, text already
outlined as pixels. Its set-time column uses the product limits `FRESH_MS` (30 s) and `STALE_MS` (2 min) from
`packages/shared/src/constants/config.ts`.

Upload it by hand: repository Settings, General, Social preview. GitHub offers no file or API for this, so
the owner does this step.

The README banner is `docs/brand/lockup-horizontal.svg` (dark) and `lockup-horizontal-daylight.svg` (light)
in a `<picture>` element. Neither image states a user count or a press claim.
