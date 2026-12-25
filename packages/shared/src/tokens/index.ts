/**
 * Design tokens extracted from packages/web/src/styles/theme.css.
 *
 * Pure TypeScript data -- zero runtime dependencies.
 * All values use `as const` for literal types.
 *
 * @example
 * ```ts
 * import { colors, spacing, radii } from '@festie/shared/tokens';
 *
 * // Web (CSS-in-JS)
 * const style = { backgroundColor: colors.bg.primary, padding: spacing[4] };
 *
 * // React Native
 * const rnStyle = { backgroundColor: colors.bg.primary, padding: spacing[4], borderRadius: radii.default };
 * ```
 */

export { colors } from './colors.js';
export { colorsDaylight } from './colorsDaylight.js';
export type { Colors } from './colors.js';

export { spacing, measureProse } from './spacing.js';
export type { Spacing } from './spacing.js';

export { fontFamily, fontSize, lineHeight, letterSpacing, wordSpacing, typeRoles } from './typography.js';
export type { FontFamily, FontSize, LineHeight, LetterSpacing, TypeRoles, TypeRoleName } from './typography.js';

export { easing, duration, durationEffects, durationSpatial, durationCelebration, spring, pressScale, stagger, staggerDelay } from './motion.js';
export type { Easing, Duration, DurationEffects, DurationSpatial, Spring, Stagger } from './motion.js';

export { elevation } from './elevation.js';
export type { Elevation } from './elevation.js';

export { radii } from './radii.js';
export type { Radii } from './radii.js';

export { breakpoints } from './breakpoints.js';
export type { Breakpoints } from './breakpoints.js';

export { zIndex } from './z-index.js';
export type { ZIndex } from './z-index.js';

export { buttonSize, iconButton } from './buttons.js';
export type { ButtonVariant } from './buttons.js';

export { POSTER } from './poster.js';
