/**
 * Color tokens extracted from packages/web/src/styles/theme.css.
 * Pure data -- zero runtime dependencies.
 */

export const colors = {
  bg: {
    primary: '#0a0a0a',
    secondary: '#1a1a1a',
    /** Raised ground: solid, so nothing behind a card, sheet or dock shows through. */
    card: '#1a1a1a',
    cardHover: '#262626',
    input: 'rgba(20, 20, 20, 0.8)',
    hover: '#262626',
    elevated: 'rgba(32, 32, 32, 0.9)',
    sticky: '#161616',
    /** Frosted chrome (header, sub-header, bottom nav, tab bar). Always paired with a backdrop blur. */
    chrome: 'rgba(10, 10, 10, 0.82)',
    /** Fill of a disabled control; pairs with text.disabled. A token, not an opacity. */
    disabled: 'rgba(255, 255, 255, 0.04)',
    /** Fill of a chosen day, tab, view or chip; pairs with text.chosen. Same value as aquaAlpha[15]. */
    chosen: 'rgba(0, 232, 208, 0.15)',
  },
  text: {
    primary: '#eaeaf2',
    secondary: '#9999bb',
    muted: '#8787a8',
    onAccent: '#ffffff',
    onLightAccent: '#0a0a0a',
    onDark: '#000000',
    danger: '#f87171',
    disabled: '#a8a8c0',
    placeholder: '#a8a8c0',
    /** Ink on bg.chosen: accent.aqua on Stage, text.primary on Daylight. */
    chosen: '#00e8d0',
  },
  /**
   * Accent system rule (user-approved 2026-06-07):
   *   - `aqua` is the PRIMARY accent. On filled aqua surfaces use dark ink
   *     (`text.onLightAccent` #0a0a0a); that pair already passes WCAG AA.
   *   - `coral` is RESERVED for DANGER / SOS only — never as a primary CTA.
   *     `coral` (#ff3366) is for borders/glows/accents/text-on-dark; it only
   *     reaches ~3.55:1 against white text, which FAILS AA (4.5:1) for filled
   *     buttons.
   *   - `coralStrong` (#c51e3c) is the deepened coral for FILLED danger/SOS
   *     buttons with white text: it reaches ~5.8:1 against #fff (passes AA),
   *     and the shape itself reaches 3:1 on the raised ground (bg.card). Use it
   *     whenever coral is the fill behind white label text; keep `coral` for
   *     the lighter accent uses.
   */
  accent: {
    coral: '#ff3366',
    coralStrong: '#c51e3c',
    aqua: '#00e8d0',
    // Functional (semantic) colors — NOT free accents. Each has one role:
    //   amber = warning / offline / low-power / pending state.
    //   green = success / online / verified state.
    // The one-accent rule still holds: aqua is the only brand accent; coral is
    // danger-only. Do not introduce a new hue here without a documented role.
    // (`blue` #4488ff was an unused rogue accent with no role — removed 2026-06-14.)
    amber: '#ffb020',
    green: '#39ff14',
  },
  border: {
    default: 'rgba(255, 255, 255, 0.06)',
    light: 'rgba(255, 255, 255, 0.1)',
    /** Form-field outline: 3:1 on bg.input and every surface a field sits on (WCAG 1.4.11). */
    input: '#70707a',
    /** Hairline round a card, sheet, menu or notice. */
    edge: 'rgba(255, 255, 255, 0.1)',
  },
  /** Off-state track of a switch: 3:1 on bg.secondary, and the white thumb stays visible on it. */
  control: {
    trackOff: '#66666f',
    /** Bar of a Meter that shows a number, not your own choice: 3:1 on its overlay[5] track. */
    meter: '#8d8d98',
    scrollbarThumbHover: 'rgba(255, 255, 255, 0.2)',
  },
  priority: {
    must: '#ff3366',
    want: '#00e8d0',
    maybe: '#ffb020',
  },
  glass: {
    bg: 'rgba(26, 26, 26, 0.65)',
    border: 'rgba(255, 255, 255, 0.08)',
    /** Menu panel (user menu, popovers). */
    panel: 'rgba(18, 18, 18, 0.96)',
    /** Set-detail drawer / dialog surface. Opaque, so the tab bar cannot ghost through. */
    detail: '#1d1d1d',
    hoverBorder: 'rgba(255, 255, 255, 0.12)',
  },
  /** Solid-fill hover tones. Aqua goes ~10% darker. Coral goes lighter: darker drops under 3:1 on the raised ground. */
  hover: {
    aqua: '#00cfba',
    coralStrong: '#d42040',
  },
  /** Coral as foreground text on a translucent coral chip, where raw coral fails AA on dark. */
  tint: {
    coralText: '#ff7a8c',
    coralTextHover: '#ff8fa0',
  },
  /** Skeleton shimmer: base fill and highlight. */
  skeleton: {
    base: '#1a1a1a',
    hi: '#2a2a2a',
  },
  /**
   * What "live" (playing now) looks like. One name, so a later change is one value.
   * Per OD-3 (2026-11-25) live is green, never coral: fill and text alias accent.green.
   * Always paired with a numeral and a shape (see `confidence`).
   */
  live: {
    fill: '#39ff14',
    text: '#39ff14',
    ring: 'rgba(57, 255, 20, 0.15)',
  },
  /** Map markers. `self` is the you-are-here dot: aqua, not a separate accent hue. */
  map: {
    self: '#00e8d0',
  },
  /** The flag in the Festie name (docs/brand/README.md): accent.aqua on Stage, text.primary on Daylight. */
  brand: {
    nameFlag: '#00e8d0',
  },
  /** 1 px neutral edge on raster images (avatars, artist photos): white on Stage, black on Daylight. */
  outline: {
    image: 'rgba(255, 255, 255, 0.1)',
  },
  /** Raised sticky band shadow (pairs with bg.sticky). */
  shadow: {
    sticky: '0 1px 0 rgba(255, 255, 255, 0.04), 0 4px 12px rgba(0, 0, 0, 0.35)',
  },
  stage: {
    purpleAccessible: '#9c4dcb',
    fallback: '#8787a8',
  },
  /** Focus rings — always paired with a border/outline change, never sole. */
  ring: {
    coral: 'rgba(255, 51, 102, 0.15)',
    aqua: 'rgba(0, 232, 208, 0.15)',
  },
  // DC12: selected-day pill unified on aqua across web + mobile (accent rule:
  // aqua = primary/selected). Was the improvised crimson #c01d3a.
  dayTab: {
    active: '#00e8d0',
  },
  status: {
    verified: '#22c55e',
    unverified: '#fbbf24',
    verifiedBg: 'rgba(34, 197, 94, 0.15)',
    unverifiedBg: 'rgba(251, 191, 36, 0.15)',
    warning: '#f0a030',
    /** Same value as text.danger: one red carries error text. */
    error: '#f87171',
  },
  /**
   * Clash = two of the user's picks overlap. Alias of status.warning (amber means warning; coral is danger only).
   * Never colour alone: pair with the warning icon, the hatching or the word Clash.
   */
  clash: {
    mark: '#f0a030',
    tint: 'rgba(240, 160, 48, 0.16)',
  },
  /**
   * Confidence — HOW OLD A FACT IS. Aliases only: every value below is an
   * existing hue, so this group adds no new contrast risk and no new brand
   * colour (the one-accent rule in `accent` still holds).
   *
   * THE RULE — A CONFIDENCE COLOUR IS NEVER USED ALONE.
   * Every use pairs the colour with BOTH:
   *   1. a NUMERAL — the age itself ("2m", "14m", "1h"), set in the `numeral`
   *      type role (tabular figures, so a column of ages aligns), and
   *   2. a SHAPE — a filled dot for `live`, a hollow ring for `aging`, a
   *      dashed ring for `stale`, a slashed ring for `dark`.
   * Colour is therefore the third signal, never the first. WCAG 1.4.1 (Use of
   * Colour) and "Differentiate Without Colour Alone" are satisfied HERE, at the
   * token layer, so a screen cannot accidentally opt out by reaching for the
   * colour on its own. If you find yourself using one of these as the only
   * difference between two states, the token is being misused: add the numeral
   * and the shape, or use a different token.
   *
   *   live  — fresh, still arriving      = accent.green  (the online/success green)
   *   aging — getting old, still usable  = accent.amber  (the pending/warning amber)
   *   stale — old, treat with suspicion  = text.muted
   *   dark  — the device is gone; this   = text.disabled
   *           is its LAST KNOWN fact
   *
   * `dark` IS BRIGHTER THAN `stale` ON PURPOSE. text.disabled (#a8a8c0, 8.51:1
   * on bg.primary) reads louder than text.muted (#8787a8, 5.71:1), which looks
   * like an inversion if you read the group as a single fade from certain to
   * uncertain. It is not that.
   *
   * `stale` and `dark` are different KINDS of state, not two points on one ramp.
   * A stale value is still claiming to be current and is decaying toward
   * irrelevance, so it should recede. A dark value has stopped claiming
   * anything: the device is gone and what remains is a frozen last-known fix,
   * with the time it froze. For a crew looking for someone whose phone died,
   * that frozen fact is the most valuable thing on the screen, and it stays
   * useful all night precisely because it never ages into a lie. Receding it
   * would hide the one datum the situation turns on.
   *
   * So the ordering that matters here is SALIENCE, not confidence, and the
   * shape ramp carries the confidence ordering instead: filled -> hollow ->
   * dashed -> slashed. Do not "fix" this by dimming `dark`.
   */
  confidence: {
    live: '#39ff14',
    aging: '#ffb020',
    stale: '#8787a8',
    dark: '#a8a8c0',
  },
  /**
   * Delivery — WHETHER YOUR ACTION LEFT THE PHONE. A DIFFERENT AXIS from
   * `confidence` and deliberately not folded into it: confidence is how old a
   * fact is, delivery is where your own action got to. A pick can be `local`
   * (never sent) and `live` (just made) at the same time, so the two groups
   * must be readable side by side.
   *
   * Aliases only, same reason as `confidence`. The same never-alone rule
   * applies: pair with an icon (phone / arrow-up / cloud-offline) and a label.
   *
   *   local  — on your phone only        = text.muted      (no claim made yet)
   *   sent   — acknowledged by the crew  = status.verified (the "verified" green)
   *   failed — did not send              = accent.coral    (owner decision
   *            2026-12-15: coral = failed, amber = pending/offline. Queued
   *            and offline states stay amber via accent.amber.)
   */
  delivery: {
    local: '#8787a8',
    sent: '#22c55e',
    failed: '#ff3366',
  },
  spotify: {
    brand: '#1DB954',
  },
  /** Glow box-shadow values (web-only, kept as strings). */
  glow: {
    coral: '0 0 24px rgba(255, 51, 102, 0.35)',
    aqua: '0 0 24px rgba(0, 232, 208, 0.3)',
    amber: '0 0 20px rgba(255, 176, 32, 0.3)',
    green: '0 0 20px rgba(57, 255, 20, 0.3)',
  },
  /** White overlay scale (rgba strings). */
  overlay: {
    1: 'rgba(255, 255, 255, 0.03)',
    2: 'rgba(255, 255, 255, 0.04)',
    3: 'rgba(255, 255, 255, 0.06)',
    4: 'rgba(255, 255, 255, 0.08)',
    5: 'rgba(255, 255, 255, 0.1)',
    hi: 'rgba(255, 255, 255, 0.95)',
  },
  /** Backdrop behind every sheet and dialog: 60% black in both themes (owner decision 2026-12-15). */
  scrim: 'rgba(0, 0, 0, 0.6)',
  /** Black shade scale (rgba strings). */
  shade: {
    1: 'rgba(0, 0, 0, 0.04)',
    2: 'rgba(0, 0, 0, 0.06)',
    3: 'rgba(0, 0, 0, 0.08)',
    4: 'rgba(0, 0, 0, 0.1)',
    5: 'rgba(0, 0, 0, 0.12)',
    6: 'rgba(0, 0, 0, 0.15)',
    7: 'rgba(0, 0, 0, 0.2)',
    8: 'rgba(0, 0, 0, 0.4)',
    9: 'rgba(0, 0, 0, 0.45)',
    10: 'rgba(0, 0, 0, 0.75)',
  },
  /** Aqua alpha scale (rgba strings). */
  aquaAlpha: {
    6: 'rgba(0, 232, 208, 0.06)',
    8: 'rgba(0, 232, 208, 0.08)',
    10: 'rgba(0, 232, 208, 0.1)',
    12: 'rgba(0, 232, 208, 0.12)',
    15: 'rgba(0, 232, 208, 0.15)',
    20: 'rgba(0, 232, 208, 0.2)',
    30: 'rgba(0, 232, 208, 0.3)',
    // R3 outline-secondary border (0.4 resting / 0.7 active). Mobile needs the
    // literal since RN lacks an opacity-modifier syntax; web uses accent-aqua/40.
    40: 'rgba(0, 232, 208, 0.4)',
    70: 'rgba(0, 232, 208, 0.7)',
  },
  /** Amber alpha scale (rgba strings). */
  amberAlpha: {
    8: 'rgba(255, 176, 32, 0.08)',
    12: 'rgba(255, 176, 32, 0.12)',
    20: 'rgba(255, 176, 32, 0.2)',
    30: 'rgba(255, 176, 32, 0.3)',
  },
  /** Raw RGB channel values for use in rgba() expressions. */
  rgb: {
    coral: '255, 51, 102',
  },
} as const;

export type Colors = typeof colors;
