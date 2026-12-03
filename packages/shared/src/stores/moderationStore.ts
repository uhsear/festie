import { create } from 'zustand';
import { api } from '../services/api';
import { useAuthStore } from './authStore';
import type { BlockedFlag, BlockedUser, BlockListResponse } from '../types/moderation';

/**
 * Users the signed-in user has blocked, backed by /moderation/blocks.
 * Writes are online only and skip the offline queue. A failed write throws and leaves the
 * list unchanged: there is no optimistic block.
 */
interface ModerationState {
  blockedUserIds: string[];
  /** The same people with display names, as of the last load. A block made since then appears after the next load. */
  blockedUsers: BlockedUser[];
  loaded: boolean;
  load: () => Promise<void>;
  block: (userId: string) => Promise<void>;
  unblock: (userId: string) => Promise<void>;
  isBlocked: (userId: string | null | undefined) => boolean;
}

// Several callers can ask for a load at once (each crew room join), so they share one request.
let inflight: { userId: string; promise: Promise<void> } | null = null;
// Counts successful block and unblock writes, so a load that started before one cannot undo it.
let writes = 0;

export const useModerationStore = create<ModerationState>((set, get) => ({
  blockedUserIds: [],
  blockedUsers: [],
  loaded: false,

  load: () => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return Promise.resolve();
    if (inflight?.userId === userId) return inflight.promise;
    const writesAtStart = writes;
    const promise = api
      .get<BlockListResponse>('/moderation/blocks')
      .then((res) => {
        // A sign-out or account switch while the request ran makes this snapshot someone else's.
        if (useAuthStore.getState().user?.id !== userId) return;
        const blocks = res.blocks ?? [];
        const ids = blocks.map((b) => b.userId);
        // A write landed while this read ran, so the local list is newer: keep it and read again.
        if (writes !== writesAtStart) {
          set({ loaded: true });
          inflight = null;
          get().load().catch((err) => console.warn('[moderation] block list reload failed', err));
          return;
        }
        set({ blockedUserIds: ids, blockedUsers: blocks, loaded: true });
      })
      .finally(() => {
        if (inflight?.promise === promise) inflight = null;
      });
    inflight = { userId, promise };
    return promise;
  },

  block: async (userId) => {
    await api.post<BlockedFlag>('/moderation/blocks', { userId });
    writes++;
    set((s) => ({ blockedUserIds: s.blockedUserIds.includes(userId) ? s.blockedUserIds : [userId, ...s.blockedUserIds] }));
  },

  unblock: async (userId) => {
    await api.delete<BlockedFlag>(`/moderation/blocks/${encodeURIComponent(userId)}`);
    writes++;
    set((s) => ({
      blockedUserIds: s.blockedUserIds.filter((id) => id !== userId),
      blockedUsers: s.blockedUsers.filter((b) => b.userId !== userId),
    }));
  },

  isBlocked: (userId) => !!userId && get().blockedUserIds.includes(userId),
}));
