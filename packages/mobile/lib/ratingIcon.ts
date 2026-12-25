import type { Ionicons } from '@expo/vector-icons';
import type { SignName } from '@festie/shared/brand/signs';

/** The sign of each rating, the five that the web draws (lib/ratingIcon.tsx). */
export const RATING_SIGN: Record<number, SignName> = {
  5: 'flame',
  4: 'smile',
  3: 'thumbs-up',
  2: 'meh',
  1: 'thumbs-down',
};

/** The old drawings, for the screens that still use Ionicons. Use RATING_SIGN in new code. */
export const RATING_IONICON: Record<number, keyof typeof Ionicons.glyphMap> = {
  5: 'flame',
  4: 'happy',
  3: 'thumbs-up',
  2: 'remove',
  1: 'thumbs-down',
};
