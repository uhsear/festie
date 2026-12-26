import { emptyCrewData, useCrewStore } from './crewStore';
import { useUIStore } from './uiStore';
import { useInboxStore } from './inboxStore';
import { useFestivalDataStore, clearGuestUnpicked } from './festivalDataStore';
import { useFestivalUIStore } from './festivalUIStore';
import { useFestivalModeStore } from './festivalModeStore';
import { useLiveLocationStore } from './liveLocationStore';
import { useOfflineReadinessStore } from './offlineReadinessStore';
import { useFollowStore } from './followStore';
import { useModerationStore } from './moderationStore';
import { useNotificationPrefsStore, DEFAULT_NOTIFICATION_PREFS } from './notificationPrefsStore';
import { clearRatingsCache } from '../services/ratings';
import { clearPersistedFailed, clearQueue } from '../services/offlineQueue';
import { getOfflineQueue } from '../services/offlineQueueRegistry';

/**
 * Drops what belongs to the account that used this device before. Keeps the open festival and the guest marks:
 * it runs while another account signs in, just before mergeGuestPicks moves those marks onto it.
 */
export function resetAccountStores(): void {
  useFestivalDataStore.setState({ currentProfile: null, allProfiles: [], pickCounts: {}, pickSync: {}, noteBases: {} });
  useCrewStore.setState({
    ...emptyCrewData(),
    crews: [],
    activeCrew: null,
    unsentPayments: [],
    remindedOn: {},
    crewLoading: false,
    error: null,
    loadError: null,
    _cachedAt: null,
    _cachedCrewId: null,
  });
  useUIStore.setState({ pendingSync: 0, failedSync: [], verificationSent: null });
  // The line above looks like a finished sync, which would show the new account "Saved".
  useFestivalDataStore.setState({ lastSavedAt: null });
  useInboxStore.setState({ items: [], seenAt: null, loaded: false, loading: false, error: null });
  useNotificationPrefsStore.setState({
    prefs: DEFAULT_NOTIFICATION_PREFS,
    loaded: false,
    isLoading: false,
    error: null,
    ownerId: undefined,
  });
  useFollowStore.setState({ festivalIds: [], loaded: false });
  // Picks and crew were saved for the old account. The other downloaded sections are public.
  const unsaved = { status: 'idle' as const, syncedAt: null };
  useOfflineReadinessStore.setState(({ byFestival }) => ({
    byFestival: Object.fromEntries(Object.entries(byFestival).map(([id, r]) => [id, { ...r, picks: unsaved, crew: unsaved }])),
  }));
  useModerationStore.setState({ blockedUserIds: [], blockedUsers: [], loaded: false });
  // The ratings cache is keyed by festival, not user, so user A's crowd/crew ratings
  // must not paint under user B.
  clearRatingsCache();
  void clearPersistedFailed();
  // Drop any pending offline writes so user A's unsynced mutations can't replay
  // under user B's session on a shared device (the RN queue; web clears its own
  // IndexedDB queue in main.tsx when another account signs in).
  void clearQueue();
}

export function resetAllStores(): void {
  resetAccountStores();
  // A sign-out drops the web's IndexedDB queue too. main.tsx cannot: a sign-out and an expired session look alike there.
  getOfflineQueue()
    ?.discard(() => true)
    .catch((err: unknown) => console.warn('Offline queue: dropping it on sign-out failed', err));
  clearGuestUnpicked();
  useFestivalDataStore.setState({
    festivals: [],
    currentFestivalId: null,
    currentFestival: null,
    sets: [],
    stages: [],
    days: [],
    error: null,
    savesInFlight: 0,
    lastSavedAt: null,
    guestPicks: {},
    guestInterests: {},
    guestMapsFromOtherTab: false,
  });
  useFestivalUIStore.setState({
    selectedDay: 0,
    activeStages: [],
    activeGenres: [],
    searchQuery: '',
    onlyMine: false,
    scheduleView: null,
    hiddenDays: [],
    dismissedPhase: null,
    scheduleGroupBy: null,
    prefsFestivalId: null,
    byFestival: {},
    viewAsProfileId: null,
  });
  useUIStore.setState({
    detailSet: null,
    detailAutoSpotify: false,
    connected: false,
    offlineMode: false,
    onlineUsers: [],
    toasts: [],
    crewBadgeSeen: {},
    verifyBannerDismissed: false,
  });
  useFestivalModeStore.setState({ lowPowerMode: false });
  useLiveLocationStore.getState().reset();
  // Offline-readiness (disk-persisted per-festival download state) is account-scoped
  // too -- clear it so a shared-device account switch can't inherit the previous
  // user's downloaded-festival checklist (tech-debt audit 2026-07-16 #23).
  useOfflineReadinessStore.setState({ byFestival: {}, downloadingFestivalId: null });
}
