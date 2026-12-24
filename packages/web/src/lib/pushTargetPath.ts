import { useCrewStore, useFestivalStore } from '@festie/shared/stores';
import type { InboxItem } from '@festie/shared/stores/inboxStore';
import { pushTargetFestivalId, resolvePushTarget, type PushTarget } from '@festie/shared/utils/pushTarget';

interface PushTargetPath {
  to: string;
  search?: Record<string, string>;
  external?: boolean;
}

const SCREEN_PATHS: Record<string, string> = {
  picks: '/picks',
  compare: '/compare',
  wrap: '/wrap',
  rate: '/rate',
  'crew-plan': '/crew-plan',
  'festival-mode': '/festival-mode',
  grid: '/grid',
  timeline: '/timeline',
  map: '/map',
};

// Web has no dedicated screens for these; mobile does. They open the matching tab of /crew.
const CREW_TAB_SCREENS: Record<string, string> = { find: 'find', 'plan-share': 'plan' };

export function pushTargetPath(target: PushTarget): PushTargetPath {
  switch (target.kind) {
    case 'set':
      return { to: `/set/${target.setId}` };
    case 'festival':
      return { to: '/' };
    case 'crew':
      return target.sosUserId ? { to: '/crew', search: { sos: target.sosUserId } } : { to: '/crew' };
    case 'join':
      return { to: `/join/${target.code}`, external: true };
    case 'screen': {
      if (target.screen === 'privacy') return { to: '/privacy.html', external: true };
      const crewTab = CREW_TAB_SCREENS[target.screen];
      if (crewTab) return { to: '/crew', search: { tab: crewTab } };
      const to = SCREEN_PATHS[target.screen] ?? '/';
      const withFestival = (target.screen === 'wrap' || target.screen === 'rate') && target.festivalId;
      return withFestival ? { to, search: { festival: target.festivalId as string } } : { to };
    }
  }
}

type Navigate = (opts: { to: string; search?: Record<string, string> }) => unknown;

/** False when a tap on this inbox row would go nowhere, so the row must not look tappable. */
export function inboxItemHasTarget(item: InboxItem): boolean {
  // An SOS row still switches to its crew when tapped, so it counts as a target.
  return resolvePushTarget(item.data) !== null || (item.type === 'crew_sos' && !!item.data.crewId);
}

/** Selects the festival a push is about, unless it is already open. The server decides who may load it. */
export function openPushFestival(festivalId: string): void {
  const store = useFestivalStore.getState();
  // The id moves before the data loads, so the festival is open only when both match.
  if (store.currentFestivalId === festivalId && store.currentFestival?.id === festivalId) return;
  (async () => {
    if (!store.festivals?.length) await store.loadFestivals();
    await useFestivalStore.getState().selectFestival(festivalId);
  })().catch((e: unknown) => console.warn('Could not open the festival from the notification', e));
}

/** Opens the place the push for this inbox row would open. */
export function openInboxItem(item: InboxItem, navigate: Navigate): void {
  const { crewId } = item.data;
  if (item.type === 'crew_sos' && crewId && useCrewStore.getState().activeCrew?.id !== crewId) {
    useCrewStore
      .getState()
      .selectCrew(crewId)
      .catch((e: unknown) => console.warn('inbox: crew switch failed', e));
  }

  const target = resolvePushTarget(item.data);
  if (!target) return;

  const festivalId = pushTargetFestivalId(target, item.data);
  if (festivalId) openPushFestival(festivalId);

  const { to, search, external } = pushTargetPath(target);
  if (external) {
    window.location.assign(to);
    return;
  }
  navigate(search ? { to, search } : { to });
}
