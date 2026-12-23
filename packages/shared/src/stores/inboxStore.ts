import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { getStorage } from '../platform/storage';
import { api } from '../services/api';
import { mapErrorToUserMessage } from '../services/errors';
import { INBOX_COPY } from '../constants/inboxCopy';
import { reuseUnchanged, skipSameState } from './persistUnchanged';

export interface InboxItem {
  id: string;
  type: string;
  title: string;
  body: string;
  createdAt: string;
  /** The festival the row names; null or absent when it names none. */
  festivalName?: string | null;
  data: { deepLink?: string; setId?: string; festivalId?: string; crewId?: string };
}

const INBOX_LIMIT = 50;

/** Shown above saved rows when a refresh failed, so offline users know the list may be stale. */
export const INBOX_SAVED_NOTICE = 'Showing saved notifications. Reconnect to refresh.';

/** Seen-marker for an empty first load: a fast device clock must not hide later items. */
const EPOCH_ISO = '1970-01-01T00:00:00.000Z';

interface InboxState {
  items: InboxItem[];
  /** Device-local: items newer than this are unread. Persisted. */
  seenAt: string | null;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  /** User id the rows belong to; it outlives a session that ended without a sign-out. Persisted. */
  ownerId?: string;
  load: () => Promise<void>;
  markAllSeen: () => Promise<void>;
}

export function isInboxItemUnread(item: InboxItem, seenAt: string | null): boolean {
  if (seenAt == null) return false;
  return Date.parse(item.createdAt) > Date.parse(seenAt);
}

export function selectInboxUnread(s: { items: InboxItem[]; seenAt: string | null }): number {
  return s.items.filter((item) => isInboxItemUnread(item, s.seenAt)).length;
}

let inFlight: Promise<void> | null = null;

// The shell loads the inbox as it mounts, and the inbox page loads it again a moment later. The first load a
// session completes answers that one repeat call. Later calls (a push, the tab returning) always ask the server.
const FIRST_LOAD_REUSE_MS = 5000;
let firstLoadAt: number | null = null;

export const useInboxStore = create<InboxState>()(
  persist(
    (set, get) => ({
      items: [],
      seenAt: null,
      loaded: false,
      loading: false,
      error: null,

      load: () => {
        // A caller that awaits load() then markAllSeen() must see the running request's items.
        if (get().loading && inFlight) return inFlight;
        // `loaded` is false again after a logout, so a repeat call never reuses another account's answer.
        if (firstLoadAt !== null && get().loaded && Date.now() - firstLoadAt < FIRST_LOAD_REUSE_MS) {
          firstLoadAt = null;
          return Promise.resolve();
        }
        firstLoadAt = null;
        const firstOfSession = !get().loaded;
        // Clear the last failure so a retry shows only its pending state.
        set({ loading: true, error: null });
        const answer = async () => {
          try {
            const fetched = await api.get<InboxItem[]>(`/notifications/history?limit=${INBOX_LIMIT}`);
            // A logout while the request was out reset the store; its answer belongs to the account that left.
            if (inFlight !== request || !get().loading) return;
            // The same rows keep their array, so an unchanged refresh neither renders the list nor writes to disk.
            const shown = get().items;
            const items = JSON.stringify(fetched) === JSON.stringify(shown) ? shown : fetched;
            // First load starts from "all seen" so nobody opens to a badge of 50.
            const seenAt = get().seenAt ?? items[0]?.createdAt ?? EPOCH_ISO;
            set({ items, seenAt, loaded: true, loading: false, error: null });
            if (firstOfSession) firstLoadAt = Date.now();
          } catch (err) {
            if (inFlight !== request || !get().loading) return;
            set({ loading: false, error: mapErrorToUserMessage(err, INBOX_COPY.error) });
          }
        };
        const request: Promise<void> = answer().finally(() => {
          if (inFlight === request) inFlight = null;
        });
        inFlight = request;
        return request;
      },

      markAllSeen: async () => {
        const { seenAt, items } = get();
        const newest = items[0]?.createdAt;
        if (newest && (seenAt == null || Date.parse(newest) > Date.parse(seenAt))) {
          set({ seenAt: newest });
        }
        try {
          await api.post('/notifications/read', {});
        } catch (err) {
          console.warn('inbox: mark read failed', err);
        }
      },
    }),
    {
      name: 'festie-inbox',
      storage: skipSameState(createJSONStorage(() => getStorage())),
      // Items persist so a cold start without signal still shows what the user already received.
      partialize: reuseUnchanged((state: InboxState) => ({
        seenAt: state.seenAt,
        items: state.items.slice(0, INBOX_LIMIT),
        ownerId: state.ownerId,
      })),
      merge: (persisted, current) => {
        const saved = persisted as Partial<InboxState> | undefined;
        // Async storage can answer after another account signed in.
        if (current.ownerId && saved?.ownerId && saved.ownerId !== current.ownerId) return current;
        return { ...current, ...saved, ownerId: current.ownerId ?? saved?.ownerId };
      },
    },
  ),
);

// A claim before async storage answered saved an empty inbox over the blob, so save the restored rows again.
useInboxStore.persist.onFinishHydration(() => useInboxStore.setState({}));

/** Tie the inbox to the signed-in user; another account's rows and seen marker go first. */
export function claimInbox(userId: string): void {
  const { ownerId } = useInboxStore.getState();
  if (ownerId === userId) return;
  useInboxStore.setState({
    ...(ownerId && { items: [], seenAt: null, loaded: false, loading: false, error: null }),
    ownerId: userId,
  });
}
