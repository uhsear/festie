/**
 * Motion tokens extracted from packages/web/src/styles/theme.css.
 *
 * Easing curves are provided in two forms:
 *   - `css`: the CSS cubic-bezier() string (for web)
 *   - `bezier`: a 4-tuple of control points (for React Native Animated / Reanimated)
 *
 * Durations are in milliseconds (numbers).
 */

/** The one curve, for everything that is not under a finger. */
const out = {
  css: 'cubic-bezier(0.16, 1, 0.3, 1)' as const,
  bezier: [0.16, 1, 0.3, 1] as const,
} as const;

export const easing = {
  out,
  in: {
    css: 'cubic-bezier(0.4, 0, 1, 1)' as const,
    bezier: [0.4, 0, 1, 1] as const,
  },
  /** Old names of `out`. New code uses `out`. */
  standard: out,
  outQuart: out,
  inQuart: out,
} as const;

export const duration = {
  fast: 160,
  med: 160,
  slow: 320,
  /** The flag plants itself. Nothing waits for it. */
  flag: 500,
  /** Half-period of the breathing loops (presence dot, live pulse). */
  pulse: 750,
} as const;

/** One press value for both platforms: a pressed control scales to this. */
export const pressScale = 0.96;

/**
 * List entrance stagger: each item waits `stepMs` more than the one before,
 * and items past `maxItems` enter together with the last staggered one.
 */
export const stagger = {
  stepMs: 30,
  maxItems: 8,
} as const;

/** Entrance delay in ms for the item at `index`, capped at the last staggered item. */
export function staggerDelay(index: number): number {
  return Math.min(Math.max(index, 0), stagger.maxItems - 1) * stagger.stepMs;
}

/**
 * Duration, split by WHAT IS MOVING. `duration` above is the general-purpose
 * scale; these two groups name the axis.
 *
 * Published guidance (Material 3 motion, and the same split in Apple's HIG
 * "reduce motion" notes) is that SPATIAL motion — anything changing position
 * or size — must settle more slowly than an EFFECT — anything changing only
 * opacity or colour. A fade has no momentum to read, so a slow one just feels
 * laggy; a moving object needs the extra time for the eye to track it, and it
 * may overshoot on arrival.
 *
 *   effects — opacity, colour, shadow. NO overshoot, ease only.
 *   spatial — position, size, translation. MAY overshoot (see `spring`).
 *
 * There are three times: 160 ms for small things, 320 ms for what moves and
 * 500 ms for the largest travel. `effects` is the `duration` scale; `spatial`
 * is slower at every step.
 */
export const durationEffects = {
  fast: duration.fast,
  med: duration.med,
  slow: duration.slow,
} as const;

export const durationSpatial = {
  fast: 320,
  med: 320,
  slow: 500,
} as const;

/** Rare moments a person worked for. Nothing may wait for one to finish. */
export const durationCelebration = {
  /** One gust through the flag, from still to still. */
  gust: 1200,
} as const;

/**
 * Spring preset for anything A FINGER TOUCHES or that CAN BE INTERRUPTED —
 * press states, drag release, sheet snap, any gesture-driven transform. A
 * curve + duration cannot be interrupted gracefully: re-targeting mid-flight
 * restarts the easing and the object visibly stutters. A spring carries its
 * velocity into the new target, so an interrupted press looks continuous.
 *
 * PHYSICAL FORM ON PURPOSE — THE REANIMATED 4 DURATION TRAP:
 * `withSpring` accepts EITHER a physical config (mass/stiffness/damping) OR a
 * `duration` + `dampingRatio` config. In Reanimated 4 (this repo pins
 * react-native-reanimated ~4.7.1) that `duration` is a PERCEPTUAL duration —
 * the time until the motion reads as finished — and the animation keeps
 * settling after it. Real wall-clock settle time runs roughly 1.5x longer, so
 * `withSpring(v, { duration: 300 })` is done to the eye at ~300ms and actually
 * finishes near ~450ms. A preset written as `duration: durationSpatial.med`
 * would therefore NOT be a 320ms animation, and anything sequencing off it
 * would fire early.
 * This preset carries NO `duration` field, so the trap cannot apply to it. If
 * you ever do need the duration form, divide the wall-clock time you want by
 * 1.5 first: for a real 320ms settle, pass `duration: 213`.
 *
 * The physical values are chosen against `durationSpatial`, not guessed:
 *   mass 1, stiffness 300, damping 30
 *   -> undamped frequency w = sqrt(k/m) = 17.32 rad/s
 *   -> damping ratio z = c / (2*sqrt(k*m)) = 30 / 34.64 = 0.87
 * z < 1 means it overshoots slightly, which is allowed for spatial motion and
 * is what makes a press feel physical. Settling time to a 2% band is
 * 4 / (z*w) = 4 / 15.0 = 0.27s — just inside durationSpatial.med (320ms), so
 * the spring and the spatial scale agree about how long "medium" feels.
 *
 * Use with the property-based overload:
 *   withSpring(0.96, spring.touch)
 */
export const spring = {
  touch: {
    mass: 1,
    stiffness: 300,
    damping: 30,
  },
} as const;

export type Easing = typeof easing;
export type Duration = typeof duration;
export type DurationEffects = typeof durationEffects;
export type DurationSpatial = typeof durationSpatial;
export type Spring = typeof spring;
export type Stagger = typeof stagger;
