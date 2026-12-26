import type { ImperativeRouter } from 'expo-router';
import { useCrewStore, useFestivalStore, useLiveLocationStore } from '@festie/shared/stores';
import { pushTargetFestivalId, resolvePushTarget } from '@festie/shared/utils';
import { CREW_MEET_HREF, sosPushCrewId } from './dayOfRoutes';
import { leaveSheet, openScreen, openSos } from './leaveSheet';
import { pushTargetHref } from './pushRoutes';

/** False when a tap would go nowhere, so an inbox row must not look tappable. */
export function hasNotificationTarget(data: Record<string, unknown> | undefined): boolean {
  return !!sosPushCrewId(data) || resolvePushTarget(data) !== null;
}

// Route a tapped notification's data payload to its deep-link target. Shared by
// the warm-tap listener and the cold-start useLastNotificationResponse handler
// so both paths route identically.
export function routeNotification(
  r: Pick<ImperativeRouter, 'push' | 'dismissTo'>,
  data: Record<string, unknown> | undefined,
) {
  const sosCrewId = sosPushCrewId(data);
  if (sosCrewId) {
    // Open that crew's Find tab, where CrewSos shows the banner with "Guide me".
    if (sosCrewId !== useCrewStore.getState().activeCrew?.id) {
      useCrewStore.getState().selectCrew(sosCrewId).catch(() => {});
    } else {
      void useLiveLocationStore.getState().loadActiveSos(sosCrewId);
    }
    openSos(r, CREW_MEET_HREF);
    return;
  }
  const target = resolvePushTarget(data);
  if (!target) return;
  leaveSheet(() => {
    const festivalId = pushTargetFestivalId(target, data);
    const { currentFestivalId, currentFestival, selectFestival } = useFestivalStore.getState();
    // The id moves before the data loads, so the festival is open only when both match.
    const alreadyOpen = currentFestivalId === festivalId && currentFestival?.id === festivalId;
    if (festivalId && !alreadyOpen) selectFestival(festivalId).catch(() => {});
    openScreen(r, pushTargetHref(target));
  });
}
