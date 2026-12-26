import type { PushTarget } from '@festie/shared/utils';

type DeepLinkTarget = string | { pathname: string; params: Record<string, string> };

/** The expo-router href for a resolved push target. */
export function pushTargetHref(target: PushTarget): DeepLinkTarget {
  switch (target.kind) {
    case 'set':
      return `/set/${target.setId}`;
    case 'festival':
      return '/(tabs)';
    case 'crew':
      return '/(tabs)/crew';
    case 'join':
      return `/join/${target.code}`;
    case 'screen':
      if (target.screen === 'compare') return '/crew-compare';
      if (target.screen === 'picks' || target.screen === 'map') return `/(tabs)/${target.screen}`;
      if (target.festivalId && (target.screen === 'wrap' || target.screen === 'rate')) {
        return { pathname: `/${target.screen}`, params: { festival: target.festivalId } };
      }
      return `/${target.screen}`;
  }
}
