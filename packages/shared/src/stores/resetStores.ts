import { useCrewStore } from './crewStore';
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

export function resetAllStores(): void {
  clearGuestUnpicked();
  useFestivalDataStore.setState({
    festivals: [],
    currentFestivalId: null,
    currentFestival: null,
    currentProfile: null,
    allProfiles: [],
    pickCounts: {},
    sets: [],
    stages: [],
    days: [],
    error: null,
    pickSync: {},
    savesInFlight: 0,
    lastSavedAt: null,
    guestPicks: {},
    guestInterests: {},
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
  useCrewStore.setState({
    crews: [],
    activeCrew: null,
    crewMembers: [],
    crewOverlap: {},
    polls: [],
    meetingPoints: [],
    packingItems: [],
    rideOffers: [],
    crewStatuses: [],
    expenses: [],
    expenseBalances: [],
    settlements: [],
    activity: [],
    remindedOn: {},
    crewLoading: false,
    error: null,
    _cachedAt: null,
    _cachedCrewId: null,
  });
  useUIStore.setState({
    detailSet: null,
    detailAutoSpotify: false,
    connected: false,
    offlineMode: false,
    pendingSync: 0,
    failedSync: [],
    onlineUsers: [],
    toasts: [],
    crewBadgeSeen: {},
    verifyBannerDismissed: false,
  });
  useInboxStore.setState({ items: [], seenAt: null, loaded: false, loading: false, error: null });
  useFestivalModeStore.setState({ lowPowerMode: false });
  useLiveLocationStore.getState().reset();
  // Offline-readiness (disk-persisted per-festival download state) and
  // notification prefs are account-scoped too -- clear them so a shared-device
  // account switch can't inherit the previous user's downloaded-festival
  // checklist or notification settings (tech-debt audit 2026-07-16 #23).
  useOfflineReadinessStore.setState({ byFestival: {}, downloadingFestivalId: null });
  useNotificationPrefsStore.setState({
    prefs: DEFAULT_NOTIFICATION_PREFS,
    loaded: false,
    isLoading: false,
    error: null,
  });
  useFollowStore.setState({ festivalIds: [], loaded: false });
  useModerationStore.setState({ blockedUserIds: [], blockedUsers: [], loaded: false });
  // The ratings cache is keyed by festival, not user, so user A's crowd/crew ratings
  // must not paint under user B.
  clearRatingsCache();
  void clearPersistedFailed();
  // Drop any pending offline writes so user A's unsynced mutations can't replay
  // under user B's session on a shared device (the RN queue; web clears its own
  // IndexedDB queue on auth change in main.tsx).
  void clearQueue();
}
