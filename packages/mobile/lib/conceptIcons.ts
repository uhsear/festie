import type { Ionicons } from '@expo/vector-icons';
import type { SignName } from '@festie/shared/brand/signs';
import type { ConceptIconKey } from '@festie/shared/constants';

type IconName = keyof typeof Ionicons.glyphMap;

/**
 * The sign of each shared concept, the one that the web draws (CONCEPT_ICON in its lib/conceptIcons.ts).
 * Picks and a meeting point are a <FestieIcon>. The flag is solid when its place is set, and a line when it is
 * not set or past. The Wrap has no sign.
 */
export const CONCEPT_SIGN: Record<Exclude<ConceptIconKey, 'picks' | 'meetUp' | 'wrap'>, SignName> = {
  nowNext: 'zap',
  jumpToNow: 'clock',
  find: 'map-pin',
  homeBase: 'house',
  emergencySpot: 'triangle-alert',
};

// The old drawings, for the screens that still use Ionicons. Use CONCEPT_SIGN in new code.
// meetUp has no entry: it is the drawn flag, <FestieIcon name="meet">.
export const CONCEPT_IONICON: Record<Exclude<ConceptIconKey, 'meetUp'>, IconName> = {
  nowNext: 'flash',
  jumpToNow: 'time-outline',
  picks: 'list',
  wrap: 'gift',
  find: 'location',
  homeBase: 'home',
  emergencySpot: 'warning',
};
