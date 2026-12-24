import type { Ionicons } from '@expo/vector-icons';
import type { ConceptIconKey } from '@festie/shared/constants';

type IconName = keyof typeof Ionicons.glyphMap;

// Ionicons for the shared concept keys. Same metaphor as web (lib/conceptIcons.ts).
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
