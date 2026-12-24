import { create, StateCreator } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { getStorage } from '../platform/storage';
import { FestivalSet, OnlineUser } from '../types';
import { capToasts } from '../utils/capToasts';
import type { CrewBadgeSeen } from '../utils/crewBadge';

/** 'stage' is the dark default; 'daylight' is the high-contrast light theme for direct sun. */
export type ThemePreference = 'stage' | 'daylight';

/** What the user picked: a fixed theme, or follow the device. `theme` stays the one on screen. */
type ThemeMode = ThemePreference | 'system';

export function themeModeOf(s: { theme: ThemePreference; followSystemTheme: boolean }): ThemeMode {
  return s.followSystemTheme ? 'system' : s.theme;
}

type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
  /** auto-dismiss delay in ms; the platform <Toaster> owns the timer */
  durationMs: number;
  /** When set, the toast shows an Undo action that calls this. */
  onUndo?: () => void;
}

interface ToastOptions {
  kind?: ToastKind;
  durationMs?: number;
  onUndo?: () => void;
}

/**
 * A mutation the offline queue could not replay (a permanent 4xx/409, or one
 * that exhausted retries). Surfaced to the user instead of being silently
 * dropped — this is the "no silent drops" contract: every offline write either
 * syncs, stays pending, or shows up here for the user to retry/dismiss.
 */
export interface FailedSyncItem {
  /** Deterministic id used to coalesce/dedup queue entries. */
  clientId: string;
  /** Human-readable label, e.g. "Add meeting point". */
  label: string;
  method: string;
  url: string;
  /** Original request body, kept so the user can retry the exact mutation. */
  body?: unknown;
  /** Short, user-facing failure reason. */
  error: string;
  /** When it failed (ms epoch). */
  at: number;
}

let _toastSeq = 0;

export interface UIState {
  // Trade-off: stores a full FestivalSet object for convenience (avoids a
  // lookup-by-id in every consumer). The downside is that stale copies can
  // linger if the canonical set list is updated elsewhere. If this becomes a
  // problem, switch to `detailSetId: string | null` and derive the object via
  // a selector that joins against the festivalStore sets array.
  detailSet: FestivalSet | null;
  detailAutoSpotify: boolean;
  connected: boolean;
  offlineMode: boolean;
  pendingSync: number;
  /** Offline writes that failed to sync permanently — never silently dropped. */
  failedSync: FailedSyncItem[];
  onlineUsers: OnlineUser[];
  toasts: Toast[];
  /** Persisted device preference. Not reset on logout. */
  theme: ThemePreference;
  /** Persisted device preference. Not reset on logout. When true, the app hook keeps `theme` in step with the OS. */
  followSystemTheme: boolean;
  /** Persisted device preference. Not reset on logout. SOS (heavy) always vibrates. */
  hapticsEnabled: boolean;
  /** Persisted device preference. Not reset on logout. Shows @handle on Wrap posters. */
  wrapShowHandle: boolean;
  /** Persisted, per crew: what the Crew tab badge already showed. Account-scoped (reset on logout). */
  crewBadgeSeen: Record<string, CrewBadgeSeen>;
  /** Mobile: asks AuthGate to replay the first-run intro. Not persisted. */
  introReplay: boolean;
  /** Verify-email banner dismissed. Not persisted: it comes back on the next launch while the email stays unverified. */
  verifyBannerDismissed: boolean;
  /** The last verification link sent: the address and the time (ms epoch). Not persisted; account-scoped. */
  verificationSent: { email: string; at: number } | null;
}

interface UIActions {
  setDetailSet: (set: FestivalSet | null) => void;
  setDetailAutoSpotify: (v: boolean) => void;
  setConnected: (connected: boolean) => void;
  setOfflineMode: (offline: boolean) => void;
  setPendingSync: (count: number) => void;
  /** Record an offline write that failed to sync; coalesces by clientId. */
  addFailedSync: (item: FailedSyncItem) => void;
  /** Drop a failed item (user dismissed it or it was successfully retried). */
  dismissFailedSync: (clientId: string) => void;
  /** Clear every failed item (e.g. after a successful full drain). */
  clearFailedSync: () => void;
  setOnlineUsers: (users: OnlineUser[]) => void;
  addOnlineUser: (user: OnlineUser) => void;
  removeOnlineUser: (userId: string) => void;
  /** Queue a transient toast; returns its id. Replaces blocking Alert.alert for confirmations. */
  showToast: (message: string, options?: ToastOptions) => number;
  dismissToast: (id: number) => void;
  /** Picks a fixed theme and leaves system mode. */
  setTheme: (theme: ThemePreference) => void;
  setThemeMode: (mode: ThemeMode) => void;
  /** Applies the OS colour scheme to `theme`; does nothing unless followSystemTheme is on and storage has hydrated. */
  applySystemScheme: (scheme: 'light' | 'dark' | null | undefined) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setWrapShowHandle: (v: boolean) => void;
  setIntroReplay: (v: boolean) => void;
  dismissVerifyBanner: () => void;
  /** Merge `patch` into the crew's seen entry; pollIds keeps the newest 100. */
  markCrewBadgeSeen: (crewId: string, patch: Partial<CrewBadgeSeen>) => void;
}

type UIStore = UIState & UIActions;

const uiStore: StateCreator<UIStore> = (set, get) => ({
  detailSet: null,
  detailAutoSpotify: false,
  connected: false,
  offlineMode: false,
  pendingSync: 0,
  failedSync: [],
  onlineUsers: [],
  toasts: [],
  theme: 'stage',
  followSystemTheme: true,
  hapticsEnabled: true,
  // Default off. A saved record keeps its value: partialize always writes the key, so an explicit "true" cannot be told from the old default.
  wrapShowHandle: false,
  crewBadgeSeen: {},
  introReplay: false,
  verifyBannerDismissed: false,
  verificationSent: null,

  setDetailSet: (detailSet: FestivalSet | null) => {
    set({ detailSet });
  },

  setDetailAutoSpotify: (detailAutoSpotify: boolean) => {
    set({ detailAutoSpotify });
  },

  setConnected: (connected: boolean) => {
    set({ connected });
  },

  setOfflineMode: (offline: boolean) => {
    set({ offlineMode: offline });
  },

  setPendingSync: (count: number) => {
    set({ pendingSync: count });
  },

  addFailedSync: (item: FailedSyncItem) => {
    set((state) => ({
      failedSync: [...state.failedSync.filter((f) => f.clientId !== item.clientId), item],
    }));
  },

  dismissFailedSync: (clientId: string) => {
    set((state) => ({
      failedSync: state.failedSync.filter((f) => f.clientId !== clientId),
    }));
  },

  clearFailedSync: () => {
    set({ failedSync: [] });
  },

  setOnlineUsers: (users: OnlineUser[]) => {
    set({ onlineUsers: users });
  },

  addOnlineUser: (user: OnlineUser) => {
    set((state) => ({
      onlineUsers: state.onlineUsers.some((u) => u.id === user.id)
        ? state.onlineUsers.map((u) => (u.id === user.id ? user : u))
        : [...state.onlineUsers, user],
    }));
  },

  removeOnlineUser: (userId: string) => {
    set((state) => ({
      onlineUsers: state.onlineUsers.filter((u) => u.id !== userId),
    }));
  },

  showToast: (message: string, options?: ToastOptions) => {
    const id = ++_toastSeq;
    const kind = options?.kind ?? 'info';
    const toast: Toast = {
      id,
      message,
      kind,
      durationMs: options?.durationMs ?? defaultToastDurationMs(kind, message),
      onUndo: options?.onUndo,
    };
    set((state) => ({ toasts: capToasts(state.toasts, toast).list }));
    return id;
  },

  dismissToast: (id: number) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  setTheme: (theme: ThemePreference) => {
    set({ theme, followSystemTheme: false });
  },

  setThemeMode: (mode: ThemeMode) => {
    if (mode === 'system') set({ followSystemTheme: true });
    else get().setTheme(mode);
  },

  applySystemScheme: (scheme) => {
    // Before hydration a set would persist the defaults over the saved record.
    if (!get().followSystemTheme || !useUIStore.persist.hasHydrated()) return;
    set({ theme: scheme === 'light' ? 'daylight' : 'stage' });
  },

  setHapticsEnabled: (hapticsEnabled: boolean) => {
    set({ hapticsEnabled });
  },

  setWrapShowHandle: (wrapShowHandle: boolean) => {
    set({ wrapShowHandle });
  },

  setIntroReplay: (introReplay: boolean) => {
    set({ introReplay });
  },

  dismissVerifyBanner: () => {
    set({ verifyBannerDismissed: true });
  },

  markCrewBadgeSeen: (crewId: string, patch: Partial<CrewBadgeSeen>) => {
    set((state) => {
      const prev = state.crewBadgeSeen[crewId];
      const next = { ...(prev ?? { pollIds: [], balanceCents: null }), ...patch };
      next.pollIds = next.pollIds.slice(-100);
      // Same entry: keep the state object so persist does not rewrite storage on every render.
      if (
        prev &&
        next.balanceCents === prev.balanceCents &&
        next.pollIds.length === prev.pollIds.length &&
        next.pollIds.every((id, i) => id === prev.pollIds[i])
      ) {
        return state;
      }
      return { crewBadgeSeen: { ...state.crewBadgeSeen, [crewId]: next } };
    });
  },
});

/** localStorage key; packages/web/index.html reads it before first paint. */
export const THEME_STORAGE_KEY = 'festie-ui-theme-v1';

/** 3 s (5 s for error and warning) floor; a long message gets 60 ms per character, capped at 10 s, so it can be read. */
export function defaultToastDurationMs(kind: Toast['kind'], message: string): number {
  const floor = kind === 'error' || kind === 'warning' ? 5000 : 3000;
  return Math.min(10000, Math.max(floor, 1500 + 60 * message.length));
}

export const useUIStore = create<UIStore>()(
  persist(uiStore, {
    name: THEME_STORAGE_KEY,
    storage: createJSONStorage(() => getStorage()),
    // A store saved before followSystemTheme existed chose its theme by hand: keep that choice fixed.
    merge: (persisted, current) => {
      const saved = (persisted ?? {}) as Partial<UIStore>;
      return { ...current, ...saved, followSystemTheme: saved.followSystemTheme ?? (saved.theme !== undefined ? false : current.followSystemTheme) };
    },
    partialize: (state) => ({
      theme: state.theme,
      followSystemTheme: state.followSystemTheme,
      hapticsEnabled: state.hapticsEnabled,
      wrapShowHandle: state.wrapShowHandle,
      crewBadgeSeen: state.crewBadgeSeen,
    }),
  }),
);
