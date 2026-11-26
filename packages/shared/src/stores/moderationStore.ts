import { create } from 'zustand';
import { api } from '../services/api';
import { useAuthStore } from './authStore';

/**
 * Users the signed-in user has blocked, backed by /moderation/blocks.
 * Writes are online only and skip the offline queue. A failed write throws and leaves the
 * list unchanged: there is no optimistic block.
 */
interface ModerationState {
  blockedUserIds: string[];
  loaded: boolean;
  load: () => Promise<void>;
  block: (userId: string) => Promise<void>;
  unblock: (userId: string) => Promise<void>;
  isBlocked: (userId: string | null | undefined) => boolean;
}

// Several callers can ask for a load at once (each crew room join), so they share one request.
let inflight: { userId: string; promise: Promise<void> } | null = null;

export const useModerationStore = create<ModerationState>((set, get) => ({
  blockedUserIds: [],
  loaded: false,

  load: () => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return Promise.resolve();
    if (inflight?.userId === userId) return inflight.promise;
    const promise = api
      .get<{ blocks: { userId: string }[] }>('/moderation/blocks')
      .then((res) => {
        // A sign-out or account switch while the request ran makes this snapshot someone else's.
        if (useAuthStore.getState().user?.id !== userId) return;
        set({ blockedUserIds: (res.blocks ?? []).map((b) => b.userId), loaded: true });
      })
      .finally(() => {
        if (inflight?.promise === promise) inflight = null;
      });
    inflight = { userId, promise };
    return promise;
  },

  block: async (userId) => {
    await api.post('/moderation/blocks', { userId });
    set((s) => ({ blockedUserIds: s.blockedUserIds.includes(userId) ? s.blockedUserIds : [userId, ...s.blockedUserIds] }));
  },

  unblock: async (userId) => {
    await api.delete(`/moderation/blocks/${encodeURIComponent(userId)}`);
    set((s) => ({ blockedUserIds: s.blockedUserIds.filter((id) => id !== userId) }));
  },

  isBlocked: (userId) => !!userId && get().blockedUserIds.includes(userId),
}));
